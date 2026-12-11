-- =====================================================================================
-- 82_aviso_login — a marca de "aviso enviado" e as 2 funções que decidem quando avisar (Fase 3, plano 03-05, opção B)
-- =====================================================================================
-- Dois avisos, cada um no máximo 1 vez a cada 24 h POR E-MAIL (por hash):
--   * ADMIN: alerta imediato ao administrador quando o e-mail chega ao TETO de tentativas (11 falhas na última hora: a
--     partir da 11ª a espera já é a máxima, 600 s). Decidido sem consultar se a conta existe.
--   * DONA: no login CERTO, se houve falhas nas últimas 24 h, avisa "houve N tentativas falhas, foi você?".
-- O banco só decide (devolve true / N) e grava a marca; quem envia o e-mail é o servidor.
-- Este arquivo prova a REGRA (limiares, 24 h, independência entre e-mails e entre os dois tipos). Os ataques estão no 83.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(33);

-- F1 (019, Fase 3.1): as funções login_* chamadas por anon exigem a prova do Worker. Segredo aleatório de teste no Vault,
-- só nesta transação (o rollback devolve o do ambiente de dev, que este teste nunca lê).
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste pgTAP');
grant select on prova to anon, authenticated;

-- Ponto de partida conhecido (vale só dentro desta transação; rollback no fim).
delete from interno.tentativa_login;
delete from interno.aviso_login;

create temp table h as
select encode(sha256('email-a'::bytea), 'hex') as ea, encode(sha256('email-b'::bytea), 'hex') as eb,
       encode(sha256('email-c'::bytea), 'hex') as ec, encode(sha256('ip-1'::bytea), 'hex') as i1;
grant select on h to anon, authenticated;
select tests.criar_usuaria('dona-teste@exemplo.test', 'dddddddd-0000-0000-0000-000000000002');

-- ---------------- ESTRUTURA ----------------
select has_table('interno', 'aviso_login', 'a tabela interno.aviso_login existe');
select ok((select relrowsecurity from pg_class where oid = 'interno.aviso_login'::regclass), 'RLS ligado na tabela da marca');
select is_empty($$ select 1 from pg_policies where schemaname = 'interno' and tablename = 'aviso_login' $$,
  'RLS sem nenhuma policy (ninguém da API lê nem escreve)');
select ok(not has_table_privilege('anon', 'interno.aviso_login', 'SELECT, INSERT, UPDATE, DELETE')
      and not has_table_privilege('authenticated', 'interno.aviso_login', 'SELECT, INSERT, UPDATE, DELETE'),
  'anon e authenticated não têm privilégio algum na tabela');
select throws_ok($$ insert into interno.aviso_login (tipo, chave_hash) values ('cpf', repeat('a', 64)) $$, '23514', null,
  'CHECK: só os tipos "dona" e "admin" existem');
select throws_ok($$ insert into interno.aviso_login (tipo, chave_hash) values ('admin', repeat('A', 64)) $$, '23514', null,
  'CHECK: hash maiúsculo recusado');
select throws_ok($$ insert into interno.aviso_login (tipo, chave_hash) values ('admin', repeat('a', 63)) $$, '23514', null,
  'CHECK: hash de 63 caracteres recusado');

-- ---------------- EXECUTE (quem pode chamar o quê) ----------------
select ok(has_function_privilege('anon', 'public.login_alerta_admin_devido(text,text)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.login_alerta_admin_devido(text,text)', 'EXECUTE'),
  'login_alerta_admin_devido: anon e authenticated executam (o servidor a chama antes de existir sessão)');
select ok(not has_function_privilege('anon', 'public.login_aviso_dona_devido(text,bigint)', 'EXECUTE')
      and has_function_privilege('authenticated', 'public.login_aviso_dona_devido(text,bigint)', 'EXECUTE'),
  'login_aviso_dona_devido: só authenticated executa');
select is_empty(
  $$ select p.proname from pg_proc p, aclexplode(p.proacl) a
     where p.oid in ('public.login_alerta_admin_devido(text,text)'::regprocedure, 'public.login_aviso_dona_devido(text,bigint)'::regprocedure)
       and a.grantee = 0 $$,
  'nenhuma das 2 funções dá EXECUTE a PUBLIC');
select is_empty(
  $$ select p.proname from pg_proc p
     where p.oid in ('public.login_alerta_admin_devido(text,text)'::regprocedure, 'public.login_aviso_dona_devido(text,bigint)'::regprocedure)
       and (not p.prosecdef or not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false)) $$,
  'as 2 funções são SECURITY DEFINER com search_path fixo');

-- ---------------- ALERTA AO ADMIN: o teto ----------------
-- 10 falhas do e-mail "a": ainda NÃO é o teto (espera de 480 s).
select public.login_registrar_falha((select ea from h), (select i1 from h), (select p from prova)) from generate_series(1, 10);
select is(public.login_alerta_admin_devido((select ea from h), (select p from prova)), false, 'ADMIN: com 10 falhas ainda não é o teto: não avisa');
select is((select count(*)::int from interno.aviso_login), 0, 'ADMIN: e nada foi marcado');
-- a 11ª falha leva a espera ao máximo (30 * 2^5 = 960, cortado em 600).
select public.login_registrar_falha((select ea from h), (select i1 from h), (select p from prova));
select is((select espera_segundos from public.login_situacao((select ea from h), (select i1 from h), (select p from prova))) between 595 and 600, true,
  'consistência: com 11 falhas a espera é a máxima (600 s), o mesmo teto que o alerta usa');
select is(public.login_alerta_admin_devido((select ea from h), (select p from prova)), true, 'ADMIN: com 11 falhas (teto) avisa');
select is((select count(*)::int from interno.aviso_login where tipo = 'admin' and chave_hash = (select ea from h)), 1,
  'ADMIN: grava UMA marca do tipo admin para o hash');
select is(public.login_alerta_admin_devido((select ea from h), (select p from prova)), false, 'ADMIN: no máximo 1 por 24 h: a 2ª chamada não avisa');
select public.login_registrar_falha((select ea from h), (select i1 from h), (select p from prova)) from generate_series(1, 5);
select is(public.login_alerta_admin_devido((select ea from h), (select p from prova)), false, 'ADMIN: mais falhas no mesmo dia também não geram outro aviso');
select is((select count(*)::int from interno.aviso_login where tipo = 'admin'), 1, 'ADMIN: continua 1 marca só');

-- depois de 24 h, avisa de novo (recuando a marca e as falhas para dentro da janela de 1 h de qualquer jeito)
update interno.aviso_login set enviado_em = now() - interval '25 hours';
select is(public.login_alerta_admin_devido((select ea from h), (select p from prova)), true, 'ADMIN: passadas 24 h, avisa de novo');
select is((select count(*)::int from interno.aviso_login where tipo = 'admin'), 1,
  'ADMIN: a marca velha foi apagada na limpeza e só a nova ficou');

-- falhas fora da janela de 1 h não contam para o teto
select public.login_registrar_falha((select eb from h), (select i1 from h), (select p from prova)) from generate_series(1, 11);
update interno.tentativa_login set ocorrido_em = now() - interval '61 minutes' where chave_hash = (select eb from h);
select is(public.login_alerta_admin_devido((select eb from h), (select p from prova)), false, 'ADMIN: 11 falhas de mais de 1 h atrás não são o teto (janela deslizante)');

-- cada e-mail tem a sua marca
select public.login_registrar_falha((select ec from h), (select i1 from h), (select p from prova)) from generate_series(1, 11);
select is(public.login_alerta_admin_devido((select ec from h), (select p from prova)), true, 'ADMIN: outro e-mail no teto avisa por conta própria (a marca é por hash)');
-- as falhas de IP não contam: só as do e-mail
select is(public.login_alerta_admin_devido((select i1 from h), (select p from prova)), false, 'ADMIN: hash de IP (linhas "ip") nunca dispara o alerta de e-mail');

-- ---------------- AVISO À DONA: login certo ----------------
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000002');
select is(public.login_aviso_dona_devido(encode(sha256('sem-falhas'::bytea), 'hex')), 0, 'DONA: sem falhas nas últimas 24 h: 0 (não avisa)');
select tests.sair();
select public.login_registrar_falha(encode(sha256('dona-1'::bytea), 'hex'), (select i1 from h), (select p from prova)) from generate_series(1, 3);
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000002');
select is(public.login_aviso_dona_devido(encode(sha256('dona-1'::bytea), 'hex')), 3, 'DONA: com 3 falhas nas últimas 24 h devolve 3 (o N do e-mail)');
select is(public.login_aviso_dona_devido(encode(sha256('dona-1'::bytea), 'hex')), 0, 'DONA: no máximo 1 por 24 h: a 2ª chamada devolve 0');
select tests.sair();
select is((select count(*)::int from interno.aviso_login where tipo = 'dona' and chave_hash = encode(sha256('dona-1'::bytea), 'hex')), 1,
  'DONA: uma marca do tipo dona');

update interno.aviso_login set enviado_em = now() - interval '25 hours' where tipo = 'dona';
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000002');
select is(public.login_aviso_dona_devido(encode(sha256('dona-1'::bytea), 'hex')), 3, 'DONA: passadas 24 h, avisa de novo');
select tests.sair();

-- falhas de mais de 24 h não contam
select public.login_registrar_falha(encode(sha256('dona-2'::bytea), 'hex'), (select i1 from h), (select p from prova)) from generate_series(1, 4);
update interno.tentativa_login set ocorrido_em = now() - interval '25 hours' where chave_hash = encode(sha256('dona-2'::bytea), 'hex');
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000002');
select is(public.login_aviso_dona_devido(encode(sha256('dona-2'::bytea), 'hex')), 0, 'DONA: falhas de mais de 24 h não contam');
select tests.sair();

-- só as linhas do e-mail contam (as do IP, com o mesmo texto de hash, não)
select public.login_registrar_falha(encode(sha256('dona-3'::bytea), 'hex'), encode(sha256('ip-3'::bytea), 'hex'), (select p from prova)) from generate_series(1, 2);
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000002');
select is(public.login_aviso_dona_devido(encode(sha256('ip-3'::bytea), 'hex')), 0, 'DONA: um hash de IP não dá falhas de e-mail (só as linhas "email" contam)');
select tests.sair();

-- os dois tipos de marca são independentes
select is((select count(*)::int from interno.aviso_login where tipo = 'admin' and chave_hash = (select ea from h)), 1,
  'independência: a marca admin do e-mail "a" existe');
select public.login_registrar_falha((select ea from h), (select i1 from h), (select p from prova));
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000002');
select cmp_ok(public.login_aviso_dona_devido((select ea from h)), '>', 0,
  'independência: a marca admin não impede o aviso à dona do mesmo e-mail');
select tests.sair();

select * from finish();
rollback;
