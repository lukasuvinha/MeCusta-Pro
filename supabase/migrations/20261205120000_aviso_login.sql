-- =====================================================================================
-- Migration — a marca de "aviso enviado" do login (Fase 3, plano 03-05, decisão do Lukas de 2026-12-05, opção B)
-- =====================================================================================
-- O PROBLEMA. O contador de falhas (migration anterior) freia quem erra a senha. Falta AVISAR alguém, sem criar um jeito
-- de descobrir quais e-mails têm conta. Dois avisos, cada um no máximo 1 vez a cada 24 h por e-mail:
--
--   ADMIN  alerta imediato ao administrador quando um e-mail chega ao TETO de tentativas (11 falhas na última hora, a
--          partir da qual a espera já é a máxima, 600 s). O destinatário é SEMPRE o administrador (um endereço fixo, que
--          só o servidor conhece), então o alerta sai exista a conta ou não: não há o que descobrir por ele.
--   DONA   no login CERTO, se houve falhas nas últimas 24 h, a dona recebe "houve N tentativas falhas, foi você?". A conta
--          existe (acabou de entrar), então também não há o que descobrir.
--
-- POR QUE NÃO "AVISAR A DONA AO CHEGAR AO TETO, SÓ SE A CONTA EXISTIR" (o texto original do plano). O servidor só tem a
-- chave `anon`, que é PÚBLICA. Qualquer função que ele chame para saber "esta conta existe?", qualquer visitante chama
-- também, direto na API. Seria um oráculo de enumeração de contas: bastaria chamar com e-mails de uma lista. E o banco
-- não consegue conferir que um hash é de um e-mail (o segredo do HMAC fica no servidor), então nem dá para limitar o
-- oráculo ao que o servidor "tem direito" de perguntar. Por isso as duas funções abaixo NUNCA olham se a conta existe:
-- só enxergam hashes e contadores.
--
-- O QUE O BANCO FAZ: decide ("deve avisar?"), grava a marca ("já avisei") e devolve true / N. QUEM ENVIA O E-MAIL é o
-- servidor. Consequência assumida: a marca é gravada ANTES do envio; se o envio falhar, aquele aviso se perde por 24 h
-- (o servidor registra o erro no log). Desfazer a marca exigiria uma 3ª função chamável por anon, que serviria a quem
-- quisesse reabrir o alerta em loop.
--
-- Conceitos de banco usados aqui (os de SECURITY DEFINER, search_path vazio, revoke from public e RLS sem policy são os
-- da migration do contador, leia os comentários dela):
--
-- * LOCK CONSULTIVO (`pg_advisory_xact_lock`). "No máximo 1 por 24 h" é "se não existe marca recente, grave uma". Duas
--   chamadas simultâneas poderiam ver "não existe" ao mesmo tempo e gravar as duas: 2 e-mails. O lock consultivo é uma
--   trava que NÃO está ligada a nenhuma linha: o programa escolhe um número, e quem pedir o mesmo número espera a
--   transação anterior terminar. Aqui o número vem do tipo + hash, então só chamadas do MESMO e-mail se enfileiram. É
--   `xact`: a trava solta sozinha no fim da transação (da função, no caso de uma RPC).
--
-- * `hashtextextended(texto, semente)` transforma o texto num bigint, que é o que o lock consultivo aceita.
--
-- * CHECK com lista fechada (`tipo in ('dona', 'admin')`) e com o formato do hash, igual à tabela do contador: rede de
--   segurança se um INSERT chegar por outro caminho.
-- =====================================================================================

create table interno.aviso_login (
  id          bigint generated always as identity primary key,
  tipo        text        not null,
  chave_hash  text        not null,
  enviado_em  timestamptz not null default now(),

  constraint aviso_login_tipo_check check (tipo in ('dona', 'admin')),
  constraint aviso_login_hash_check check (chave_hash ~ '^[0-9a-f]{64}$')
);

comment on table interno.aviso_login is
  'Marca de "aviso já enviado" (plano 03-05): uma linha por aviso (tipo dona ou admin) e por HMAC de e-mail. Só as funções public.login_alerta_admin_devido e public.login_aviso_dona_devido acessam. Apagada após 24 h.';

-- Índice da consulta "existe marca deste tipo e deste e-mail nas últimas 24 h?": igualdade primeiro, faixa por último.
create index aviso_login_chave_idx on interno.aviso_login (tipo, chave_hash, enviado_em desc);
-- Índice da limpeza por idade (que não conhece tipo nem hash).
create index aviso_login_enviado_em_idx on interno.aviso_login (enviado_em);

alter table interno.aviso_login enable row level security;
revoke all on interno.aviso_login from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- login_alerta_admin_devido: "este e-mail chegou ao teto e o admin ainda não foi avisado hoje?"
-- -------------------------------------------------------------------------------------
-- Chamável por anon: o servidor a usa logo depois de registrar uma falha, antes de existir sessão. Devolve true UMA vez
-- por e-mail e por 24 h (e já grava a marca); nas outras vezes, false. 11 = a falha em que a escada do contador chega a
-- 600 s (30 * 2^5 = 960, cortado no teto); o pgTAP 82 confere que os dois números continuam juntos.
create function public.login_alerta_admin_devido(p_email_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_falhas integer;
begin
  if not interno.login_hash_valido(p_email_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  -- Fila por e-mail: chamadas simultâneas do mesmo hash esperam a anterior terminar (ver o comentário do topo).
  perform pg_advisory_xact_lock(hashtextextended('aviso:admin:' || p_email_hash, 0));

  -- Limpeza por idade (nada de marca com mais de 24 h).
  delete from interno.aviso_login where enviado_em < now() - interval '24 hours';

  -- Teto: as falhas do E-MAIL na última hora (as linhas de IP nunca contam aqui).
  select count(*) into v_falhas
    from interno.tentativa_login
   where chave_tipo = 'email' and chave_hash = p_email_hash
     and ocorrido_em > now() - interval '1 hour';
  if v_falhas < 11 then
    return false;
  end if;

  if exists (select 1 from interno.aviso_login
              where tipo = 'admin' and chave_hash = p_email_hash
                and enviado_em > now() - interval '24 hours') then
    return false;
  end if;

  insert into interno.aviso_login (tipo, chave_hash) values ('admin', p_email_hash);
  return true;
end;
$$;

comment on function public.login_alerta_admin_devido(text) is
  'Plano 03-05: true UMA vez por e-mail (hash) e por 24 h quando ele tem >= 11 falhas na última hora (teto da espera). Grava a marca. Nunca consulta se a conta existe.';

-- -------------------------------------------------------------------------------------
-- login_aviso_dona_devido: "a dona acabou de entrar: devo avisá-la das falhas das últimas 24 h?"
-- -------------------------------------------------------------------------------------
-- Só `authenticated`, e ainda exige sessão por dentro. Devolve N (quantas falhas do e-mail nas últimas 24 h) UMA vez por
-- e-mail e por 24 h, e 0 nas outras vezes ou quando não houve falha. O servidor a chama ANTES de `login_registrar_sucesso`,
-- que apaga as falhas do e-mail. RESÍDUO igual ao do sucesso: o banco não confere de quem é o hash.
create function public.login_aviso_dona_devido(p_email_hash text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_falhas integer;
begin
  -- Segunda trava, além do GRANT: exige sessão (auth.uid() lê o JWT validado pelo PostgREST).
  if auth.uid() is null then
    raise exception 'sessão exigida' using errcode = '42501';
  end if;
  if not interno.login_hash_valido(p_email_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('aviso:dona:' || p_email_hash, 0));
  delete from interno.aviso_login where enviado_em < now() - interval '24 hours';

  select count(*) into v_falhas
    from interno.tentativa_login
   where chave_tipo = 'email' and chave_hash = p_email_hash
     and ocorrido_em > now() - interval '24 hours';
  if v_falhas = 0 then
    return 0;
  end if;

  if exists (select 1 from interno.aviso_login
              where tipo = 'dona' and chave_hash = p_email_hash
                and enviado_em > now() - interval '24 hours') then
    return 0;
  end if;

  insert into interno.aviso_login (tipo, chave_hash) values ('dona', p_email_hash);
  return v_falhas;
end;
$$;

comment on function public.login_aviso_dona_devido(text) is
  'Plano 03-05: devolve N (falhas do e-mail nas últimas 24 h) UMA vez por e-mail e por 24 h; 0 nas outras. Só authenticated, exige sessão. Grava a marca. Resíduo: o banco não confere de quem é o hash.';

-- -------------------------------------------------------------------------------------
-- Quem pode executar o quê
-- -------------------------------------------------------------------------------------
revoke all on function public.login_alerta_admin_devido(text) from public, anon, authenticated;
revoke all on function public.login_aviso_dona_devido(text)   from public, anon, authenticated;

grant execute on function public.login_alerta_admin_devido(text) to anon, authenticated;
grant execute on function public.login_aviso_dona_devido(text)   to authenticated;
