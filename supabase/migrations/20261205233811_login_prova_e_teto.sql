-- =====================================================================================
-- login_prova_e_teto — F1 da auditoria 019 (Fase 3.1, plano 01; decisões P1, P2 e P3 de 2026-12-05)
-- =====================================================================================
-- O PROBLEMA (019, F1, ALTA): as funções do contador de login são chamáveis por `anon`, porque o servidor (Worker)
-- as usa antes de existir sessão. Mas a chave `anon` é PÚBLICA: qualquer pessoa que chame a API do Supabase direto,
-- sem passar pelo Worker (e pelo rate limit dele), gravava linhas à vontade. Medido: 579 chamadas/s, ~664 bytes cada.
-- Um banco cheio vira somente leitura e derruba o app inteiro.
--
-- A CORREÇÃO, em três partes:
--
-- 1. PROVA DE ORIGEM (P1, P3). O Worker passa um 3º parâmetro, a "prova": um segredo que só ele e o banco conhecem.
--    - No banco, o segredo mora no VAULT do Supabase (extensão `supabase_vault`): uma tabela `vault.secrets` cujo conteúdo
--      fica CRIPTOGRAFADO em disco, e a view `vault.decrypted_secrets` o devolve em texto só para quem tem permissão
--      (aqui, as funções SECURITY DEFINER, que rodam como o dono, `postgres`). Por que não numa migration ou numa tabela
--      comum: o repositório é público, e um segredo escrito aqui seria de todo mundo. O valor entra por fora: no local, o
--      script `scripts/gerar-dev-vars.mjs`; na nuvem, pelo painel (checklist do 03-09).
--    - A comparação é entre os RESUMOS SHA-256 (`digest`), não entre os textos. Comparar texto pode parar no primeiro
--      caractere diferente, e um atacante paciente mediria o tempo para descobrir o segredo letra a letra (ataque de
--      tempo). O resumo de uma prova errada não tem relação com o do segredo, então o tempo não ensina nada.
--    - FALHA FECHADA: sem segredo no Vault, NINGUÉM passa (nem com prova "certa", nem com prova nula: `null = null` é
--      NULL, e `coalesce(..., false)` o transforma em "recusado"). Configurar errado deixa o login fora do ar (503), o que
--      se nota na hora; o contrário (deixar passar) seria um furo silencioso.
--    - A prova é conferida ANTES do formato do hash: quem não tem a prova não aprende nada, nem que tipo de hash é aceito.
--
-- 2. TETO GLOBAL (P2). Mesmo com a prova, o Worker pode ser abusado por muitos IPs ao mesmo tempo. Com 20 000 linhas na
--    última hora, a gravação é recusada (54000 "teto global"); o Worker responde 503 e avisa o administrador (plano 03).
--    Troca consciente (decisão do Lukas): no teto, o LOGIN fica fora do ar até a hora passar, mas o banco não enche.
--    20 000 linhas = ~10 000 falhas por hora, muito acima do uso real de algumas confeitarias.
--
-- 3. RETENÇÃO (P2). A linha de IP só serve à janela de 1 h; passa a sair depois de 1 h. A de e-mail continua 24 h (o aviso
--    à dona conta as falhas de 24 h). Pior caso, com o teto: ~10 000 linhas de e-mail por hora x 24 h ≈ 240 000 linhas.
--
-- As assinaturas mudam (2 -> 3 parâmetros em duas funções, 1 -> 2 na terceira). No Postgres o nome + os tipos dos
-- parâmetros identificam a função, então a versão nova é OUTRA função: as antigas são apagadas aqui (DROP), senão
-- continuariam abertas para o `anon` sem prova. Nenhuma migration antiga é editada (regra do projeto).
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- Auxiliar: a prova confere?
-- -------------------------------------------------------------------------------------
-- SECURITY DEFINER para ler o Vault (a API não lê). `stable`: dentro de uma consulta a resposta não muda.
create function interno.login_prova_valida(p_prova text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
           (select extensions.digest(p_prova, 'sha256') = extensions.digest(s.decrypted_secret, 'sha256')
              from vault.decrypted_secrets s
             where s.name = 'login_prova_worker'
             limit 1),
           false)
$$;

comment on function interno.login_prova_valida(text) is
  'F1 (019): true se o SHA-256 da prova é igual ao do segredo login_prova_worker do Vault. Sem segredo ou prova nula = false (falha fechada). Sem EXECUTE para a API.';
revoke all on function interno.login_prova_valida(text) from public, anon, authenticated;

-- Atalho usado no começo de cada função pública: recusa com mensagem FIXA (nada do que veio é ecoado).
create function interno.login_exigir_prova(p_prova text)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not interno.login_prova_valida(p_prova) then
    raise exception 'origem não comprovada' using errcode = '42501';
  end if;
end;
$$;

comment on function interno.login_exigir_prova(text) is
  'F1 (019): levanta 42501 "origem não comprovada" se a prova não confere. Sem EXECUTE para a API.';
revoke all on function interno.login_exigir_prova(text) from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- Auxiliar: o teto global foi atingido?
-- -------------------------------------------------------------------------------------
-- Conta as linhas da última hora pelo índice de `ocorrido_em` (tentativa_login_ocorrido_em_idx, da migration de origem).
create function interno.login_teto_atingido()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) >= 20000   -- TETO GLOBAL (P2). Mudou aqui? Mude também o pgTAP 86 e o CLAUDE.md.
    from interno.tentativa_login
   where ocorrido_em > now() - interval '1 hour'
$$;

comment on function interno.login_teto_atingido() is
  'F1 (019): true com 20 000 linhas ou mais na última hora em interno.tentativa_login. Sem EXECUTE para a API.';
revoke all on function interno.login_teto_atingido() from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- Saem as versões sem prova
-- -------------------------------------------------------------------------------------
drop function public.login_situacao(text, text);
drop function public.login_registrar_falha(text, text);
drop function public.login_alerta_admin_devido(text);

-- -------------------------------------------------------------------------------------
-- login_situacao (com prova): mesma regra de antes (migration tentativa_login)
-- -------------------------------------------------------------------------------------
create function public.login_situacao(
  p_email_hash text,
  p_ip_hash text,
  p_prova text,
  out desafio boolean,
  out espera_segundos integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_falhas_email integer;
  v_falhas_ip    integer;
  v_ultima_email timestamptz;
  v_atraso       integer;
begin
  perform interno.login_exigir_prova(p_prova);   -- 1º a prova, depois o formato

  if not interno.login_hash_valido(p_email_hash) or not interno.login_hash_valido(p_ip_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  select count(*)         filter (where chave_tipo = 'email'),
         count(*)         filter (where chave_tipo = 'ip'),
         max(ocorrido_em) filter (where chave_tipo = 'email')
    into v_falhas_email, v_falhas_ip, v_ultima_email
    from interno.tentativa_login
   where ocorrido_em > now() - interval '1 hour'
     and ((chave_tipo = 'email' and chave_hash = p_email_hash)
       or (chave_tipo = 'ip'    and chave_hash = p_ip_hash));

  desafio := v_falhas_email >= 4 or v_falhas_ip >= 10;

  v_atraso := case
                when v_falhas_email < 6 then 0
                else least(600, 30 * (1 << (least(v_falhas_email, 11) - 6)))
              end;

  espera_segundos := case
                       when v_atraso = 0 then 0
                       else greatest(0, ceil(v_atraso - extract(epoch from (now() - v_ultima_email))))::integer
                     end;
end;
$$;

comment on function public.login_situacao(text, text, text) is
  'B2 + F1: exige a prova do Worker. Devolve {desafio, espera_segundos} da janela de 1 h (desafio: >= 4 falhas do e-mail ou >= 10 do IP; espera: 30 s na 6ª falha, dobrando, teto 600 s). Só lê.';

-- -------------------------------------------------------------------------------------
-- login_registrar_falha (com prova e teto)
-- -------------------------------------------------------------------------------------
create function public.login_registrar_falha(p_email_hash text, p_ip_hash text, p_prova text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform interno.login_exigir_prova(p_prova);

  if not interno.login_hash_valido(p_email_hash) or not interno.login_hash_valido(p_ip_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  -- Teto ANTES de gravar. 54000 = program_limit_exceeded; a mensagem fixa deixa o Worker distinguir o teto de outra
  -- falha (e avisar o administrador).
  if interno.login_teto_atingido() then
    raise exception 'teto global' using errcode = '54000';
  end if;

  insert into interno.tentativa_login (chave_tipo, chave_hash)
  values ('email', p_email_hash),
         ('ip',    p_ip_hash);

  -- Limpeza por idade: IP depois de 1 h, e-mail depois de 24 h.
  delete from interno.tentativa_login
   where (chave_tipo = 'ip' and ocorrido_em < now() - interval '1 hour')
      or ocorrido_em < now() - interval '24 hours';
end;
$$;

comment on function public.login_registrar_falha(text, text, text) is
  'B2 + F1: exige a prova do Worker; recusa (54000 "teto global") com 20 000 linhas na última hora; grava 2 linhas (email e ip); apaga IP com mais de 1 h e tudo com mais de 24 h.';

-- -------------------------------------------------------------------------------------
-- login_alerta_admin_devido (com prova): mesma regra de antes (migration aviso_login)
-- -------------------------------------------------------------------------------------
create function public.login_alerta_admin_devido(p_email_hash text, p_prova text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_falhas integer;
begin
  perform interno.login_exigir_prova(p_prova);

  if not interno.login_hash_valido(p_email_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('aviso:admin:' || p_email_hash, 0));

  delete from interno.aviso_login where enviado_em < now() - interval '24 hours';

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

comment on function public.login_alerta_admin_devido(text, text) is
  'Plano 03-05 + F1: exige a prova do Worker. true UMA vez por e-mail (hash) e por 24 h quando ele tem >= 11 falhas na última hora. Grava a marca. Nunca consulta se a conta existe.';

-- -------------------------------------------------------------------------------------
-- Quem pode executar o quê
-- -------------------------------------------------------------------------------------
revoke all on function public.login_situacao(text, text, text)        from public, anon, authenticated;
revoke all on function public.login_registrar_falha(text, text, text) from public, anon, authenticated;
revoke all on function public.login_alerta_admin_devido(text, text)   from public, anon, authenticated;

grant execute on function public.login_situacao(text, text, text)        to anon, authenticated;
grant execute on function public.login_registrar_falha(text, text, text) to anon, authenticated;
grant execute on function public.login_alerta_admin_devido(text, text)   to anon, authenticated;
