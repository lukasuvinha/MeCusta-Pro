-- =====================================================================================
-- 83_aviso_login_ataques — as funções de aviso sob ataque (Fase 3, plano 03-05, opção B)
-- =====================================================================================
-- Pergunta: o que um atacante com a chave anon (pública) consegue com estas funções?
--   1) ler, escrever ou esvaziar a tabela da marca? (schema interno fechado, sem GRANT, RLS sem policy)
--   2) chamar a função da DONA sem sessão? (sem EXECUTE para anon; e a própria função exige sessão)
--   3) mandar hash fora do formato (inflar a tabela, texto de e-mail no lugar do hash)?
--   4) descobrir se uma CONTA EXISTE? Nenhuma das 2 funções recebe e-mail em texto nem consulta auth.users: só enxergam
--      hashes e contadores que o PRÓPRIO atacante pode inflar. Não há oráculo de existência (decisão do Lukas, 2026-12-05).
-- Cada ataque confere a MENSAGEM do erro: 42501 é o mesmo para "sem EXECUTE", "sem USAGE" e "a função recusou".
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

-- F1 (019, Fase 3.1): as funções login_* chamadas por anon exigem a prova do Worker. Segredo aleatório de teste no Vault,
-- só nesta transação (o rollback devolve o do ambiente de dev, que este teste nunca lê).
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste pgTAP');
grant select on prova to anon, authenticated;

delete from interno.tentativa_login;
delete from interno.aviso_login;

create temp table h as
select encode(sha256('email-a'::bytea), 'hex') as ea, encode(sha256('ip-1'::bytea), 'hex') as i1;
grant select on h to anon, authenticated;
select tests.criar_usuaria('dona-teste@exemplo.test', 'dddddddd-0000-0000-0000-000000000003');

-- alvo: um e-mail com 11 falhas (teto) e uma marca de admin já gravada
select public.login_registrar_falha((select ea from h), (select i1 from h), (select p from prova)) from generate_series(1, 11);
select public.login_alerta_admin_devido((select ea from h), (select p from prova));

-- ---------------- 1) a tabela ----------------
select ok(not has_schema_privilege('anon', 'interno', 'USAGE') and not has_schema_privilege('authenticated', 'interno', 'USAGE'),
  'META: anon e authenticated seguem sem USAGE no schema interno');
set local role anon;
select throws_ok($$ select * from interno.aviso_login $$, '42501', 'permission denied for schema interno', 'anon não lê a tabela da marca');
select throws_ok($$ insert into interno.aviso_login (tipo, chave_hash) values ('admin', repeat('a', 64)) $$, '42501',
  'permission denied for schema interno', 'anon não grava marca direto (nem para calar o alerta de um e-mail)');
select throws_ok($$ delete from interno.aviso_login $$, '42501', 'permission denied for schema interno',
  'anon não apaga a marca (para fazer o admin receber o alerta de novo, em loop)');
select throws_ok($$ update interno.aviso_login set enviado_em = now() - interval '2 days' $$, '42501',
  'permission denied for schema interno', 'anon não recua a marca');
select throws_ok($$ truncate interno.aviso_login $$, '42501', 'permission denied for schema interno', 'anon não esvazia a tabela');
reset role;
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000003');
select throws_ok($$ select * from interno.aviso_login $$, '42501', 'permission denied for schema interno', 'authenticated também não lê');
select throws_ok($$ delete from interno.aviso_login $$, '42501', 'permission denied for schema interno', 'authenticated também não apaga');
select tests.sair();
select is((select count(*)::int from interno.aviso_login), 1, 'e a marca do alvo continua lá (1 linha)');

-- ---------------- 2) a função da dona ----------------
set local role anon;
select throws_ok($$ select public.login_aviso_dona_devido((select ea from h)) $$, '42501',
  'permission denied for function login_aviso_dona_devido', 'anon não chama a função da dona (sem EXECUTE)');
reset role;
set local role authenticated;
select throws_ok($$ select public.login_aviso_dona_devido((select ea from h)) $$, '42501', 'sessão exigida',
  'authenticated SEM sessão (sem sub no JWT): a própria função recusa');
reset role;
select is((select count(*)::int from interno.aviso_login where tipo = 'dona'), 0, 'nenhuma marca da dona foi gravada pelos ataques');

-- ---------------- 3) hash fora do formato ----------------
create temp table ruins (rotulo text, valor text);
insert into ruins values
  ('63 caracteres', repeat('a', 63)), ('65 caracteres', repeat('a', 65)), ('maiúsculo', repeat('A', 64)),
  ('não hexadecimal', repeat('g', 64)), ('vazio', ''), ('com quebra de linha', repeat('a', 63) || chr(10)),
  ('10 000 caracteres', repeat('a', 10000)), ('e-mail em texto', 'ana@exemplo.test'), ('NULL', null);
create temp table escapou (onde text);
grant insert on escapou to anon, authenticated;
grant select on ruins to anon, authenticated;
set local role anon;
do $$
declare r record; obtido text;
begin
  for r in select rotulo, valor from ruins loop
    begin perform public.login_alerta_admin_devido(r.valor, (select p from prova)); insert into escapou values ('alerta/' || r.rotulo);
    exception when others then get stacked diagnostics obtido = returned_sqlstate;
      if obtido <> '22023' then insert into escapou values ('alerta/' || r.rotulo || '/' || obtido); end if;
    end;
  end loop;
end $$;
reset role;
select is_empty($$ select onde from escapou $$, 'alerta ao admin: hash fora do formato (9 formas hostis) é sempre 22023');
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000003');
do $$
declare r record; obtido text;
begin
  for r in select rotulo, valor from ruins loop
    begin perform public.login_aviso_dona_devido(r.valor); insert into escapou values ('dona/' || r.rotulo);
    exception when others then get stacked diagnostics obtido = returned_sqlstate;
      if obtido <> '22023' then insert into escapou values ('dona/' || r.rotulo || '/' || obtido); end if;
    end;
  end loop;
end $$;
select tests.sair();
select is_empty($$ select onde from escapou $$, 'aviso à dona: hash fora do formato é sempre 22023');
set local role anon;
select throws_ok($$ select public.login_alerta_admin_devido(repeat('a', 10000), (select p from prova)) $$, '22023', 'hash em formato inválido',
  'a mensagem é fixa: não ecoa o valor recebido (10 000 caracteres)');
reset role;
select is((select count(*)::int from interno.aviso_login), 1, 'nenhuma chamada recusada gravou marca');

-- ---------------- 4) enumeração: nada aqui consulta a existência de contas ----------------
select is_empty(
  $$ select p.proname from pg_proc p
     where p.oid in ('public.login_alerta_admin_devido(text,text)'::regprocedure, 'public.login_aviso_dona_devido(text,bigint)'::regprocedure)
       and (pg_get_functiondef(p.oid) ilike '%auth.users%' or pg_get_functiondef(p.oid) ilike '%auth.identities%') $$,
  'enumeração: nenhuma das 2 funções lê auth.users nem auth.identities (não dizem se uma conta existe)');
select is((select pronargs::int from pg_proc where oid = 'public.login_alerta_admin_devido(text,text)'::regprocedure), 2,
  'enumeração: o alerta ao admin recebe o hash e a prova do Worker (F1); não há como passar e-mail em texto');
select is((select pronargs::int from pg_proc where oid = 'public.login_aviso_dona_devido(text,bigint)'::regprocedure), 2,
  'enumeração: o aviso à dona recebe só o hash e o id da reserva deste login (F2, Fase 3.1); nada de e-mail em texto');

-- Um atacante que não conhece o hash de um e-mail real não consegue fazer o alerta dele disparar: hash aleatório sem falhas
-- registradas devolve false e NÃO grava nada. (Quem consegue 11 falhas para um hash inventado só gera alerta para esse hash.)
set local role anon;
select is(public.login_alerta_admin_devido(encode(sha256('inventado'::bytea), 'hex'), (select p from prova)), false,
  'hash inventado, sem falhas: false (e o alerta não revela nada sobre contas)');
reset role;
select is((select count(*)::int from interno.aviso_login), 1, 'e não gravou marca');

-- ---------------- RESÍDUOS CONHECIDOS (caracterização, não são bugs) ----------------
-- (a) Quem tem o hash de um e-mail com 11 falhas e chama o alerta ANTES do servidor consome a marca daquele e-mail por 24 h:
--     o admin deixa de receber aquele alerta (só aquele e-mail). Para ter o hash é preciso o segredo do HMAC do servidor, ou
--     inflar um hash inventado (e aí só se cala o alerta do próprio hash inventado).
-- (b) Uma dona logada que conheça o hash de outro e-mail pode consumir o aviso dele ou ver quantas falhas ele tem (N).
select public.login_registrar_falha(encode(sha256('alvo-2'::bytea), 'hex'), (select i1 from h), (select p from prova)) from generate_series(1, 11);
set local role anon;
select is(public.login_alerta_admin_devido(encode(sha256('alvo-2'::bytea), 'hex'), (select p from prova)), true,
  'RESÍDUO: quem conhece o hash consome o alerta daquele e-mail (o banco não sabe de quem é o hash)');
reset role;
select is((select count(*)::int from interno.aviso_login where tipo = 'admin'), 2, 'RESÍDUO: a marca do alvo-2 foi gravada');

select public.login_registrar_falha(encode(sha256('alvo-3'::bytea), 'hex'), (select i1 from h), (select p from prova)) from generate_series(1, 7);
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000003');
select is(public.login_aviso_dona_devido(encode(sha256('alvo-3'::bytea), 'hex')), 7,
  'RESÍDUO: authenticated com sessão lê o N de qualquer hash que conheça (e consome o aviso dele)');
select tests.sair();

-- ---------------- anon x authenticated no alerta: os dois podem, e dá o mesmo resultado ----------------
select public.login_registrar_falha(encode(sha256('alvo-4'::bytea), 'hex'), (select i1 from h), (select p from prova)) from generate_series(1, 11);
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000003');
select is(public.login_alerta_admin_devido(encode(sha256('alvo-4'::bytea), 'hex'), (select p from prova)), true, 'authenticated também chama o alerta (e recebe true)');
select tests.sair();
select is(public.login_alerta_admin_devido(encode(sha256('alvo-4'::bytea), 'hex'), (select p from prova)), false, 'e a marca vale para qualquer papel: a 2ª chamada é false');

select * from finish();
rollback;
