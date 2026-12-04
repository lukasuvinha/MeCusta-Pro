-- =====================================================================================
-- 15_membro — unidade + ataque da tabela `membro` (Fase 2: A3, D2, D10, D11)
-- =====================================================================================
-- `membro` é a tabela mais sensível da fase: quem controla o vínculo controla o acesso a
-- TODAS as outras tabelas (as policies perguntam a ela "esta usuária é dona de qual confeitaria?").
-- Se a Bia pudesse escrever em `membro`, bastaria um INSERT para virar dona da confeitaria A.
-- Esse é o achado A3 da auditoria 004 (caso de abuso 4 do CLAUDE.md: tomada de confeitaria).
--
-- Regras provadas aqui:
--   D2  : ninguém do app cria, altera ou apaga vínculo; só o admin (postgres) cria;
--   D10 : o papel só aceita 'dona';
--   D11 : uma usuária pode ter vínculo com várias confeitarias e vê só as dela.
--
-- Como nos outros arquivos de ataque: o mesmo comando feito pelo admin (controle positivo) passa;
-- feito pela Bia, é barrado. E UPDATE/DELETE que o RLS esconde não dá erro, então a prova
-- de "não mudou nada" é lida como postgres no fim.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

-- ---- preparação como postgres (admin) ----
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
select tests.criar_usuaria('caio@exemplo.test', 'cccccccc-0000-0000-0000-000000000001');

-- ---------------- unidade: estrutura ----------------
select has_table('public', 'membro', 'tabela membro existe');
select col_is_pk('public', 'membro', array['confeitaria_id', 'user_id'],
  'a chave primária é o PAR (confeitaria_id, user_id): sem vínculo duplicado e uma usuária em N confeitarias (D11)');
select has_index('public', 'membro', 'membro_user_idx', array['user_id', 'confeitaria_id']::name[],
  'índice (user_id, confeitaria_id) existe: é por ele que as policies buscam "as confeitarias desta usuária"');
-- confdeltype 'r' = ON DELETE RESTRICT (decisão a confirmar 7): conferido no catálogo, não por comportamento.
select is((select confdeltype::text from pg_constraint
           where conrelid = 'public.membro'::regclass and contype = 'f' and confrelid = 'public.confeitaria'::regclass),
  'r', 'FK membro -> confeitaria é ON DELETE RESTRICT');
select is((select confdeltype::text from pg_constraint
           where conrelid = 'public.membro'::regclass and contype = 'f' and confrelid = 'auth.users'::regclass),
  'r', 'FK membro -> auth.users é ON DELETE RESTRICT');

-- ---------------- unidade: controle positivo (o admin cria vínculo) ----------------
select lives_ok($$ insert into public.membro (confeitaria_id, user_id, papel)
                   values ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona') $$,
  'controle: o admin (postgres) cria o vínculo da Ana com a A');
select lives_ok($$ insert into public.membro (confeitaria_id, user_id, papel)
                   values ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona') $$,
  'controle: o admin cria o vínculo da Bia com a B');

-- ---------------- unidade: entradas ruins (como admin; só as constraints) ----------------
select throws_ok($$ insert into public.membro (confeitaria_id, user_id, papel)
                    values ('00000000-0000-0000-0000-00000000000a', 'cccccccc-0000-0000-0000-000000000001', 'ajudante') $$,
  '23514', null, 'D10: papel "ajudante" é recusado (só existe dona no MVP)');
select throws_ok($$ insert into public.membro (confeitaria_id, user_id, papel)
                    values ('00000000-0000-0000-0000-00000000000a', 'cccccccc-0000-0000-0000-000000000001', null) $$,
  '23502', null, 'papel nulo é recusado (23502 = not_null_violation)');
select throws_ok($$ insert into public.membro (confeitaria_id, user_id, papel)
                    values ('00000000-0000-0000-0000-00000000000a', 'dddddddd-0000-0000-0000-000000000001', 'dona') $$,
  '23503', null, 'vínculo com usuária que não existe em auth.users é recusado (23503 = foreign_key_violation)');
select throws_ok($$ insert into public.membro (confeitaria_id, user_id, papel)
                    values ('00000000-0000-0000-0000-0000000000ff', 'cccccccc-0000-0000-0000-000000000001', 'dona') $$,
  '23503', null, 'vínculo com confeitaria que não existe é recusado');
select throws_ok($$ insert into public.membro (confeitaria_id, user_id, papel)
                    values ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona') $$,
  '23505', null, 'vínculo duplicado é recusado (23505 = unique_violation, pela PK composta)');
-- Curiosidade: o Postgres devolve 23503 (foreign_key_violation) também para RESTRICT; o código 23001
-- (restrict_violation) existe na tabela de erros, mas a checagem de FK usa o 23503. A mensagem nomeia a FK.
select throws_ok($$ delete from auth.users where id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '23503', 'update or delete on table "users" violates foreign key constraint "membro_user_id_fkey" on table "membro"',
  'RESTRICT na prática: não se apaga usuária que ainda tem vínculo (a FK de membro segura)');

-- ---------------- leitura: cada uma enxerga só o próprio vínculo ----------------
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select is((select count(*)::int from public.membro), 1,
  'controle: Ana lê o próprio vínculo (1 linha) e nenhum outro');
select tests.sair();

select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');
select is((select count(*)::int from public.membro), 1, 'Bia vê só 1 linha em membro');
select is((select user_id::text from public.membro), 'bbbbbbbb-0000-0000-0000-000000000001',
  'e essa linha é a dela (não a da Ana)');
select tests.sair();

select tests.autenticar_como('cccccccc-0000-0000-0000-000000000001');
select is_empty($$ select 1 from public.membro $$, 'caso 6: Caio (sem vínculo) vê 0 linhas em membro');
select tests.sair();

set local role anon;
select throws_ok($$ select * from public.membro $$,
  '42501', null, 'visitante (anon) não lê membro: sem privilégio nenhum (42501)');
reset role;

-- ---------------- A3 / caso 4: a Bia tenta tomar a confeitaria A ----------------
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');

select throws_ok($$ insert into public.membro (confeitaria_id, user_id, papel)
                    values ('00000000-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona') $$,
  '42501', null, 'A3: Bia não se coloca como dona da A (sem GRANT de INSERT em membro)');
select throws_ok($$ update public.membro set confeitaria_id = '00000000-0000-0000-0000-00000000000a'
                    where user_id = 'bbbbbbbb-0000-0000-0000-000000000001' $$,
  '42501', null, 'A3: Bia não muda o próprio vínculo da B para a A (sem GRANT de UPDATE em confeitaria_id)');
select throws_ok($$ update public.membro set papel = 'dona'
                    where user_id = 'bbbbbbbb-0000-0000-0000-000000000001' $$,
  '42501', null, 'A3: Bia não mexe nem no próprio papel (sem GRANT de UPDATE em membro)');
select throws_ok($$ delete from public.membro where user_id = 'aaaaaaaa-0000-0000-0000-000000000001' $$,
  '42501', null, 'A3: Bia não apaga o vínculo da Ana (sem GRANT de DELETE em membro)');

select tests.sair();

-- a prova de que nada mudou é lida como postgres, por fora do RLS
select is((select count(*)::int from public.membro
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and user_id = 'aaaaaaaa-0000-0000-0000-000000000001'),
  1, 'conferido como postgres: o vínculo da Ana com a A continua lá');
select is((select count(*)::int from public.membro where user_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  1, 'conferido como postgres: Bia continua com exatamente 1 vínculo');
select is((select confeitaria_id::text from public.membro where user_id = 'bbbbbbbb-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-00000000000b', 'conferido como postgres: e esse vínculo é com a B, não com a A');

-- ---------------- D11: uma usuária em N confeitarias vê as dela e nunca as outras ----------------
-- A confeitaria C e o ingrediente dela são criados aqui, como admin, só para este arquivo.
insert into public.confeitaria (id, nome, producao_mensal_estimada)
  values ('00000000-0000-0000-0000-00000000000c', 'Confeitaria C do teste', 10);
insert into public.ingrediente (confeitaria_id, nome, unidade)
  values ('00000000-0000-0000-0000-00000000000c', 'Ingrediente da C', 'g');
select lives_ok($$ insert into public.membro (confeitaria_id, user_id, papel)
                   values ('00000000-0000-0000-0000-00000000000c', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona') $$,
  'controle: o admin dá à Ana um segundo vínculo, com a C');

select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select is((select count(*)::int from public.membro), 2, 'D11: Ana vê os 2 vínculos dela (A e C)');
select is((select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  14, 'D11: Ana vê os 14 ingredientes da A');
select is((select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000c'),
  1, 'D11: Ana vê o ingrediente da C');
select is((select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000b'),
  0, 'D11: e nenhum ingrediente da B');
select tests.sair();

select * from finish();
rollback;
