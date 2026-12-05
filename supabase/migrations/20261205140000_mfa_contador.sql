-- =====================================================================================
-- Migration — contador de CÓDIGOS ERRADOS do app autenticador (Fase 3, plano 03-06, AUTH-08)
-- =====================================================================================
-- O PROBLEMA. Depois de acertar a senha de uma conta com TOTP, a sessão ainda é aal1 e o app pede o código de 6 dígitos.
-- Um código tem 1 milhão de combinações, e o Auth aceita mais de um valor ao mesmo tempo (o da janela de 30 s e os vizinhos).
-- Quem tem a senha roubada tentaria no chute. O app precisa freiar isso como já freia a senha (B2, migration
-- `tentativa_login`): mesma janela deslizante de 1 hora, mesma escada de espera (30 s na 6ª falha, dobrando, teto de
-- 600 s), nunca bloqueio permanente, código certo zera. O contador reaproveita a MESMA tabela, com um terceiro tipo de
-- chave: 'mfa'.
--
-- A DIFERENÇA DE DESENHO, e por que ela é melhor que a do contador de senha:
--
-- * O contador de SENHA recebe um HMAC do e-mail que o servidor calcula (o banco não conhece o segredo do HMAC). Como o
--   banco não consegue conferir de quem é o hash, as funções de lá aceitam qualquer hash válido (um resíduo conhecido).
-- * Aqui quem erra o código JÁ TEM SESSÃO (aal1), e o banco sabe quem é: `auth.uid()`, o campo `sub` do JWT que o PostgREST
--   validou. Então as 3 funções `mfa_*` NÃO TÊM PARÂMETRO: calculam a chave dentro do banco, como sha256('mfa:' + id da
--   usuária). Não existe valor que o cliente possa informar para mexer no contador de outra pessoa: o resíduo some por
--   construção. (O id é um UUID aleatório, não um dado pessoal; guardar o hash e não o id é só para a tabela não ter
--   nenhum identificador em texto.)
--
-- LIMITE DESTE CONTADOR (vale ler, é conceito de segurança): ele freia quem usa o NOSSO app. Quem fala direto com a API do
-- Auth (`/auth/v1/factors/<id>/verify`, aberta ao mundo) não passa por aqui; para esse caminho só valem os limites do
-- próprio Auth (rate limit por IP). O Supabase só deixaria o banco decidir esse caminho com o "MFA verification hook" (plano
-- pago), que não está no escopo. O atacante precisa antes da senha e do CAPTCHA do login. Fica registrado como resíduo.
--
-- Conceitos de banco, além dos já explicados na migration `tentativa_login` (HMAC, janela deslizante, SECURITY DEFINER,
-- `search_path` vazio, revoke/grant, RLS sem policy, limpeza por idade):
--
-- * `ALTER TABLE ... DROP CONSTRAINT` + `ADD CONSTRAINT`. Um CHECK não se "edita": derruba-se e cria-se de novo com a lista
--   nova. As linhas que já existem são conferidas contra a regra nova (todas são 'email' ou 'ip', então passam).
-- * `sha256(bytea)` e `convert_to`. O Postgres já traz `sha256` (desde a versão 11), então não precisa de extensão. O hash
--   é de bytes, não de texto: `convert_to(texto, 'UTF8')` faz a conversão. `encode(..., 'hex')` dá os 64 hexadecimais que o
--   CHECK da tabela exige. Com `search_path = ''`, as funções de `pg_catalog` (sha256, encode, convert_to, now) continuam
--   achadas: o Postgres sempre procura em `pg_catalog` primeiro, mesmo com o caminho vazio.
-- =====================================================================================

-- A tabela passa a aceitar o tipo 'mfa'. O nome da constraint é o que a migration `tentativa_login` deu.
alter table interno.tentativa_login drop constraint tentativa_login_tipo_check;
alter table interno.tentativa_login
  add constraint tentativa_login_tipo_check check (chave_tipo in ('email', 'ip', 'mfa'));

comment on table interno.tentativa_login is
  'Falhas de login (B2) e de código do app autenticador (AUTH-08). Uma linha por falha e por tipo (email/ip/mfa), com um hash; nunca o valor em texto. Só as funções public.login_* e public.mfa_* acessam. Apagada após 24 h.';

-- -------------------------------------------------------------------------------------
-- Auxiliar: a chave do contador desta usuária
-- -------------------------------------------------------------------------------------
-- Sem EXECUTE para a API: só as 3 funções abaixo (que rodam como dono) a chamam. Devolve NULL se não há sessão
-- (auth.uid() nulo faz a concatenação inteira ser nula), e as funções recusam antes de chegar aqui.
create function interno.mfa_chave()
returns text
language sql
stable
set search_path = ''
as $$
  select encode(sha256(convert_to('mfa:' || (select auth.uid())::text, 'UTF8')), 'hex')
$$;

comment on function interno.mfa_chave() is
  'Chave do contador de código TOTP: sha256("mfa:" + auth.uid()) em hexadecimal. Calculada no banco: o cliente não a informa. Sem EXECUTE para a API.';
revoke all on function interno.mfa_chave() from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- mfa_situacao: "preciso mostrar desafio? preciso esperar quanto?"
-- -------------------------------------------------------------------------------------
create function public.mfa_situacao(out desafio boolean, out espera_segundos integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_falhas  integer;
  v_ultima  timestamptz;
  v_atraso  integer;
begin
  -- Segunda trava, além do GRANT: sem sessão (sub ausente) não há de quem contar. 42501 = insufficient_privilege.
  if (select auth.uid()) is null then
    raise exception 'sessão exigida' using errcode = '42501';
  end if;

  select count(*), max(ocorrido_em)
    into v_falhas, v_ultima
    from interno.tentativa_login
   where chave_tipo = 'mfa'
     and chave_hash = interno.mfa_chave()
     and ocorrido_em > now() - interval '1 hour';

  -- A mesma escada do login por e-mail: desafio a partir da 4ª falha; espera a partir da 6ª (30 s, dobrando, teto 600 s).
  -- `least(v_falhas, 11)` limita o expoente ANTES da conta (1 << k estouraria com milhares de falhas).
  desafio := v_falhas >= 4;
  v_atraso := case
                when v_falhas < 6 then 0
                else least(600, 30 * (1 << (least(v_falhas, 11) - 6)))
              end;
  -- O que o servidor mostra é quanto FALTA esperar (atraso menos o tempo desde a última falha), para cima, nunca negativo.
  espera_segundos := case
                       when v_atraso = 0 then 0
                       else greatest(0, ceil(v_atraso - extract(epoch from (now() - v_ultima))))::integer
                     end;
end;
$$;

comment on function public.mfa_situacao() is
  'AUTH-08: {desafio, espera_segundos} dos códigos TOTP errados da usuária da sessão (janela de 1 h; escada do login por e-mail). Sem parâmetro: a chave vem de auth.uid(). Só lê.';

-- -------------------------------------------------------------------------------------
-- mfa_registrar_falha: soma um código errado e limpa o velho
-- -------------------------------------------------------------------------------------
create function public.mfa_registrar_falha()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'sessão exigida' using errcode = '42501';
  end if;

  insert into interno.tentativa_login (chave_tipo, chave_hash)
  values ('mfa', interno.mfa_chave());

  -- Limpeza por idade (a mesma da falha de senha): nada com mais de 24 h, de nenhum tipo.
  delete from interno.tentativa_login
   where ocorrido_em < now() - interval '24 hours';
end;
$$;

comment on function public.mfa_registrar_falha() is
  'AUTH-08: grava 1 linha (mfa) para a usuária da sessão e apaga as de mais de 24 h. Sem parâmetro.';

-- -------------------------------------------------------------------------------------
-- mfa_registrar_sucesso: código certo zera as falhas de código desta usuária
-- -------------------------------------------------------------------------------------
create function public.mfa_registrar_sucesso()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select auth.uid()) is null then
    raise exception 'sessão exigida' using errcode = '42501';
  end if;

  delete from interno.tentativa_login
   where chave_tipo = 'mfa'
     and chave_hash = interno.mfa_chave();
end;
$$;

comment on function public.mfa_registrar_sucesso() is
  'AUTH-08: apaga as falhas de código da usuária da sessão (só as dela). Sem parâmetro.';

-- -------------------------------------------------------------------------------------
-- Quem pode executar: só quem tem sessão. O visitante (anon) nunca precisa destas: o código só é pedido DEPOIS da senha.
-- -------------------------------------------------------------------------------------
revoke all on function public.mfa_situacao()          from public, anon, authenticated;
revoke all on function public.mfa_registrar_falha()   from public, anon, authenticated;
revoke all on function public.mfa_registrar_sucesso() from public, anon, authenticated;

grant execute on function public.mfa_situacao()          to authenticated;
grant execute on function public.mfa_registrar_falha()   to authenticated;
grant execute on function public.mfa_registrar_sucesso() to authenticated;
