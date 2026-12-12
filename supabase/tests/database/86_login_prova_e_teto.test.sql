-- =====================================================================================
-- 86_login_prova_e_teto — F1 da auditoria 019 (Fase 3.1, plano 01)
-- =====================================================================================
-- O ataque (019, F1): a URL e a chave `anon` do Supabase são públicas. Qualquer pessoa chamava
-- `login_registrar_falha` direto, com hashes inventados, 579 vezes por segundo, e enchia o disco do banco.
--
-- A correção provada aqui:
--   1. PROVA DE ORIGEM: as 3 funções que o `anon` executa (`login_situacao`, `login_registrar_falha`,
--      `login_alerta_admin_devido`) recebem um 3º parâmetro, a prova. O banco compara o SHA-256 dela com o
--      SHA-256 do segredo guardado no Vault (`login_prova_worker`). Só o Worker conhece o segredo.
--      Sem prova, com prova errada ou SEM SEGREDO NO VAULT: 42501 "origem não comprovada", e nada é gravado.
--      A prova é conferida ANTES do formato do hash: quem não tem a prova não aprende nada nem sobre o formato.
--   2. TETO GLOBAL: com 20 000 linhas na última hora, só a linha de e-mail é gravada (a de IP para). Até a Fase 3.1
--      plano 07 a gravação era recusada (54000) e o login caía para todos (A1 da 022); o teto em dois níveis, com o
--      teto duro, está no pgTAP 91.
--   3. RETENÇÃO: linha de IP vive 1 h (só a janela de contagem a usa); a de e-mail, 24 h (o aviso à dona
--      conta as falhas de 24 h).
--
-- O segredo do teste é aleatório e vive só nesta transação: o `rollback` do fim apaga o segredo de teste e
-- devolve o que estava no Vault antes (o do ambiente de desenvolvimento, que este teste nunca lê nem imprime).
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

delete from interno.tentativa_login;

-- Segredo de teste no Vault (o nome é único: tira o do ambiente de dev, dentro da transação).
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste 86');

create temp table h as
select encode(sha256('f1-email'::bytea), 'hex') as e, encode(sha256('f1-ip'::bytea), 'hex') as i,
       encode(sha256('f1-email-2'::bytea), 'hex') as e2;
grant select on h, prova to anon, authenticated;

-- ---------------------------------------------------------------------------------
-- 1. O ataque do F1: chamar como anon, sem a prova
-- ---------------------------------------------------------------------------------
set local role anon;

select throws_ok($$ select public.login_registrar_falha((select e from h), (select i from h), null) $$,
  '42501', 'origem não comprovada', 'F1: anon sem prova (null) não grava falha');
select throws_ok($$ select public.login_registrar_falha((select e from h), (select i from h), '') $$,
  '42501', 'origem não comprovada', 'F1: prova vazia é recusada');
select throws_ok($$ select public.login_registrar_falha((select e from h), (select i from h), 'chute') $$,
  '42501', 'origem não comprovada', 'F1: prova errada é recusada');
select throws_ok($$ select public.login_registrar_falha((select e from h), (select i from h), repeat('a', 10000)) $$,
  '42501', 'origem não comprovada', 'F1: prova gigante é recusada com a mesma mensagem (nada ecoado)');
select throws_ok($$ select public.login_registrar_falha((select e from h), (select i from h), upper((select p from prova))) $$,
  '42501', 'origem não comprovada', 'F1: prova quase certa (maiúsculas) é recusada');
select throws_ok($$ select public.login_situacao((select e from h), (select i from h), 'chute') $$,
  '42501', 'origem não comprovada', 'login_situacao também exige a prova');
select throws_ok($$ select public.login_alerta_admin_devido((select e from h), 'chute') $$,
  '42501', 'origem não comprovada', 'login_alerta_admin_devido também exige a prova');
select throws_ok($$ select public.login_registrar_falha(repeat('a', 63), 'x', 'chute') $$,
  '42501', 'origem não comprovada', 'a prova vem ANTES do formato: sem ela, nem o erro de formato aparece');

reset role;
select is((select count(*)::int from interno.tentativa_login), 0, 'F1: nenhuma das chamadas sem prova gravou linha');

-- ---------------------------------------------------------------------------------
-- 2. Com a prova certa, funciona como antes
-- ---------------------------------------------------------------------------------
set local role anon;
select lives_ok($$ select public.login_registrar_falha((select e from h), (select i from h), (select p from prova)) $$,
  'com a prova certa, anon grava a falha');
select is(to_jsonb(public.login_situacao((select e from h), (select i from h), (select p from prova))),
  '{"desafio": false, "espera_segundos": 0}'::jsonb, 'com a prova certa, anon lê a situação');
select is(public.login_alerta_admin_devido((select e from h), (select p from prova)), false,
  'com a prova certa, o alerta responde (false: longe do teto)');
reset role;
select is((select count(*)::int from interno.tentativa_login), 2, 'a falha com prova gravou as 2 linhas (e-mail e IP)');

-- ---------------------------------------------------------------------------------
-- 3. Segredo ausente no Vault = falha FECHADA
-- ---------------------------------------------------------------------------------
delete from vault.secrets where name = 'login_prova_worker';
set local role anon;
select throws_ok($$ select public.login_registrar_falha((select e from h), (select i from h), (select p from prova)) $$,
  '42501', 'origem não comprovada', 'sem segredo no Vault, até a prova "certa" é recusada (falha fechada)');
select throws_ok($$ select public.login_registrar_falha((select e from h), (select i from h), null) $$,
  '42501', 'origem não comprovada', 'sem segredo no Vault, prova nula também (null = null não abre a porta)');
reset role;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste 86');

-- ---------------------------------------------------------------------------------
-- 4. Teto global: 20 000 linhas na última hora
-- ---------------------------------------------------------------------------------
-- Linhas inseridas direto (como postgres) para simular a enxurrada. `ocorrido_em` = now() (dentro da janela).
insert into interno.tentativa_login (chave_tipo, chave_hash)
select 'ip', encode(sha256(('enxurrada-' || n)::bytea), 'hex') from generate_series(1, 19998) n;
select is((select count(*)::int from interno.tentativa_login), 20000, 'preparação: 20 000 linhas na última hora');

set local role anon;
select lives_ok($$ select public.login_registrar_falha((select e2 from h), (select i from h), (select p from prova)) $$,
  'no teto, a gravação NÃO é recusada (sem 54000 desde o plano 08: A1 da 022)');
reset role;
select is((select count(*)::int from interno.tentativa_login), 20001, 'no teto, só a linha de e-mail entra (a de IP para)');

-- O teto olha só a última hora: recuando as linhas para fora da janela, volta a gravar.
update interno.tentativa_login set ocorrido_em = now() - interval '2 hours' where chave_hash <> (select e from h);
set local role anon;
select lives_ok($$ select public.login_registrar_falha((select e2 from h), (select i from h), (select p from prova)) $$,
  'abaixo do teto (linhas antigas fora da janela), grava de novo');
reset role;

-- ---------------------------------------------------------------------------------
-- 5. Retenção: IP 1 h, e-mail 24 h
-- ---------------------------------------------------------------------------------
delete from interno.tentativa_login;
insert into interno.tentativa_login (chave_tipo, chave_hash, ocorrido_em) values
  ('ip',    encode(sha256('ip-61min'::bytea), 'hex'),    now() - interval '61 minutes'),
  ('ip',    encode(sha256('ip-59min'::bytea), 'hex'),    now() - interval '59 minutes'),
  ('email', encode(sha256('email-23h'::bytea), 'hex'),   now() - interval '23 hours'),
  ('email', encode(sha256('email-25h'::bytea), 'hex'),   now() - interval '25 hours');
set local role anon;
select public.login_registrar_falha((select e from h), (select i from h), (select p from prova));
reset role;
select is((select count(*)::int from interno.tentativa_login where chave_hash = encode(sha256('ip-61min'::bytea), 'hex')), 0,
  'linha de IP com 61 min some na limpeza');
select is((select count(*)::int from interno.tentativa_login where chave_hash = encode(sha256('ip-59min'::bytea), 'hex')), 1,
  'linha de IP com 59 min fica (ainda está na janela de contagem)');
select is((select count(*)::int from interno.tentativa_login where chave_hash = encode(sha256('email-23h'::bytea), 'hex')), 1,
  'linha de e-mail com 23 h fica (o aviso à dona conta 24 h)');
select is((select count(*)::int from interno.tentativa_login where chave_hash = encode(sha256('email-25h'::bytea), 'hex')), 0,
  'linha de e-mail com 25 h some');

-- ---------------------------------------------------------------------------------
-- 6. A conferência da prova não é chamável pela API
-- ---------------------------------------------------------------------------------
select ok(not has_function_privilege('anon', 'interno.login_prova_valida(text)', 'EXECUTE')
      and not has_function_privilege('authenticated', 'interno.login_prova_valida(text)', 'EXECUTE'),
  'interno.login_prova_valida: nem anon nem authenticated executam (não vira oráculo de prova)');

select * from finish();
rollback;
