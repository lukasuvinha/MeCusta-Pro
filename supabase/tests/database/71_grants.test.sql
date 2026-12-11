-- =====================================================================================
-- 71_grants — camada de baixo da defesa em profundidade (Fase 2, plano 02-02)
-- =====================================================================================
-- Fecha os achados A1 (TRUNCATE), A2 (anon com DML), A7 (MAINTAIN / LOCK TABLE) e A8 (funções
-- SECURITY DEFINER / RPC) da auditoria 004.
--
-- Conceito central: o Postgres decide em DUAS etapas, nesta ordem.
--   1) PRIVILÉGIO (GRANT): este papel pode tentar SELECT/INSERT/UPDATE/DELETE/TRUNCATE...
--      nesta tabela (ou nesta coluna)? Se não: erro 42501 ("permission denied").
--   2) RLS (policy): em quais LINHAS ele pode agir? Só é consultado se a etapa 1 passou.
-- O RLS NÃO cobre TRUNCATE nem LOCK TABLE: esses comandos não olham linha por linha, então
-- uma policy perfeita não os impede. Quem os impede é só o privilégio. Por isso esta camada
-- precisa de teste próprio, e por isso ela é a "rede de segurança" caso uma policy saia errada.
--
-- Estilo: dois tipos de teste.
--   * META-TESTES: perguntam ao CATÁLOGO do Postgres (pg_class, pg_proc) "existe alguma
--     relação/função fora da regra?". Pegam também objetos criados no FUTURO que esqueçam a regra.
--     Usam has_table_privilege / has_any_column_privilege / has_function_privilege e NUNCA
--     as views de grants do information_schema, que não mostram o privilégio MAINTAIN (armadilha 8).
--   * ATAQUES: executam o comando de verdade como anon/authenticated e esperam 42501.
--
-- O teste de objetos futuros (default privileges) é COMPORTAMENTAL: o próprio teste cria uma
-- tabela, uma sequência e uma função como postgres (o papel das migrations) e confere que
-- elas já nascem fechadas. O rollback do arquivo desfaz tudo.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

-- ---------------- META: o universo olhado não está vazio (controle de que os meta-testes não são vácuo) ----------------
-- Sem este controle, um filtro errado (schema trocado, relkind errado) faria todo meta-teste
-- "passar" por não achar nada. >= 15 = 10 tabelas + 5 views da Fase 2 até aqui (o 02-06 trouxe o registro de correção e a view de impacto); só cresce.
select cmp_ok(
  (select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p','f')),
  '>=', 15, 'controle: o meta-teste enxerga as 10 tabelas e as 5 views de public (universo não vazio)');

-- ---------------- META: visitante (anon) sem NENHUM privilégio (A2, D7) ----------------
-- Tabela inteira OU qualquer coluna, em qualquer relação de public. Resultado esperado: vazio.
select is_empty(
  $$ select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p','f')
       and (has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
            or has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')) $$,
  'A2: anon não tem nenhum privilégio (tabela ou coluna) em nenhuma relação de public');

-- ---------------- META: authenticated sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN (A1, A7, D7) ----------------
-- Uma linha por (relação, privilégio): se falhar, o diagnóstico já mostra QUAL privilégio
-- escapou (has_table_privilege com lista devolve true se QUALQUER um vale; armadilha 10).
-- MAINTAIN é novo no PG17 e inclui VACUUM/ANALYZE/REINDEX/CLUSTER/LOCK TABLE.
select is_empty(
  $$ select c.relname || ' tem ' || p.priv
     from pg_class c cross join (values ('TRUNCATE'), ('REFERENCES'), ('TRIGGER'), ('MAINTAIN')) as p(priv)
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p','f')
       and (has_table_privilege('authenticated', c.oid, p.priv)
            or (p.priv = 'REFERENCES' and has_any_column_privilege('authenticated', c.oid, 'REFERENCES'))) $$,
  'A1/A7: authenticated não tem TRUNCATE, REFERENCES, TRIGGER nem MAINTAIN em nenhuma relação de public');

-- ---------------- META: views só leitura ----------------
-- Uma view de SELECT puro não deve aceitar escrita nem por coluna. (As views simples do Postgres
-- são "atualizáveis"; sem o privilégio, qualquer tentativa de escrita morre em 42501.)
select is_empty(
  $$ select c.relname || ' tem ' || p.priv
     from pg_class c cross join (values ('INSERT'), ('UPDATE'), ('DELETE')) as p(priv)
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
       and (has_table_privilege('authenticated', c.oid, p.priv)
            or (p.priv in ('INSERT', 'UPDATE') and has_any_column_privilege('authenticated', c.oid, p.priv))) $$,
  'views: authenticated não tem INSERT, UPDATE nem DELETE em nenhuma view de public');
-- Controle positivo: a leitura continua. Sem ele, "revoke all" total também passaria no teste acima.
select is_empty(
  $$ select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'v'
       and not has_table_privilege('authenticated', c.oid, 'SELECT') $$,
  'controle: toda view de public continua com SELECT para authenticated');

-- ---------------- META: sequências ----------------
-- Sequência é o contador por trás de colunas serial/identity. Dar USAGE/UPDATE nela deixaria
-- a usuária girar o contador (nextval/setval). Nenhuma tabela atual usa sequência (ids são
-- gen_random_uuid()), então o esperado é vazio hoje e a regra vale para o futuro.
select is_empty(
  $$ select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
       and (has_sequence_privilege('anon', c.oid, 'USAGE, SELECT, UPDATE')
            or has_sequence_privilege('authenticated', c.oid, 'USAGE, SELECT, UPDATE')) $$,
  'nenhuma sequência de public é acessível por anon ou authenticated');

-- ---------------- META: funções (A8) ----------------
-- Função em public vira RPC: o PostgREST a expõe em /rest/v1/rpc/<nome> para quem tiver EXECUTE.
-- O Postgres dá EXECUTE a PUBLIC (todo mundo) por padrão em função nova; a migration tira.
-- Função de TRIGGER não precisa de EXECUTE para o papel que dispara o trigger (a checagem
-- acontece só no CREATE TRIGGER), então tirar é seguro.
select cmp_ok(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace),
  '>=', 1, 'controle: o meta-teste de funções enxerga ao menos uma função em public');

-- EXCEÇÃO ÚNICA E NOMEADA (Fase 3, plano 03-03, decisão Q2 do 017): as 12 funções do login (5 do contador de senha, com a reserva do F2 e o desfazer do A1 da 022, 2 dos avisos no plano 03-05, o agrupamento de alertas do F8 e 3 do contador de código TOTP no 03-06, mais o mfa_pendente do F10) são RPCs
-- de propósito, porque o servidor chama antes de existir sessão. A lista é por ASSINATURA EXATA (regprocedure),
-- não por prefixo de nome: uma função nova `login_qualquer` ou uma sobrecarga com outro parâmetro NÃO herda a
-- exceção e reprova aqui. Quem confere o que cada uma pode (anon x authenticated) é o 80_tentativa_login.
select is_empty(
  $$ select p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.oid::regprocedure::text not in ('login_situacao(text,text,text)', 'login_registrar_falha(text,text,text)',
                                              'login_registrar_sucesso(text,text,bigint)', 'login_reservar_tentativa(text,text,text)', 'login_desfazer_reserva(text,text,bigint,bigint,text)', 'login_alerta_admin_devido(text,text)', 'login_alerta_admin_agrupar(text,text)',
                                              'login_aviso_dona_devido(text,bigint)', 'mfa_situacao()',
                                              'mfa_registrar_falha()', 'mfa_registrar_sucesso()', 'mfa_pendente()')
       and (has_function_privilege('anon', p.oid, 'EXECUTE')
            or has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'A8: nenhuma função de public (fora as 12 do login) é executável por anon nem por authenticated (nada mais vira RPC)');

select is_empty(
  $$ select p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef
       and p.oid::regprocedure::text not in ('login_situacao(text,text,text)', 'login_registrar_falha(text,text,text)',
                                              'login_registrar_sucesso(text,text,bigint)', 'login_reservar_tentativa(text,text,text)', 'login_desfazer_reserva(text,text,bigint,bigint,text)', 'login_alerta_admin_devido(text,text)', 'login_alerta_admin_agrupar(text,text)',
                                              'login_aviso_dona_devido(text,bigint)', 'mfa_situacao()',
                                              'mfa_registrar_falha()', 'mfa_registrar_sucesso()', 'mfa_pendente()') $$,
  'A8: nenhuma função SECURITY DEFINER existe em public, fora as 12 do login (a do registro de correções fica em "interno", plano 02-06)');

-- Controle positivo da exceção: sem ele, o teste acima passaria também se a lista de exceção tivesse errado de nome
-- e as 12 funções nem existissem. Aqui as 12 existem, são DEFINER e são as ÚNICAS RPCs de public.
select is(
  (select array_agg(p.oid::regprocedure::text order by p.oid::regprocedure::text) from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prosecdef),
  array['login_alerta_admin_agrupar(text,text)', 'login_alerta_admin_devido(text,text)', 'login_aviso_dona_devido(text,bigint)', 'login_desfazer_reserva(text,text,bigint,bigint,text)', 'login_registrar_falha(text,text,text)',
        'login_registrar_sucesso(text,text,bigint)', 'login_reservar_tentativa(text,text,text)', 'login_situacao(text,text,text)', 'mfa_pendente()', 'mfa_registrar_falha()', 'mfa_registrar_sucesso()',
        'mfa_situacao()'],
  'controle: as únicas SECURITY DEFINER de public são as 12 do login (5 do contador de senha, 3 dos avisos, 3 do contador de código TOTP e o mfa_pendente do F10)');

-- SECURITY DEFINER roda com os poderes do DONO da função, não de quem chama: se o search_path
-- não for fixo, quem chama pode plantar um objeto homônimo e sequestrar a função. Escopo:
-- funções DONAS de `postgres` (o papel das migrations, ou seja, as do projeto, em qualquer
-- schema). As camadas gerenciadas pelo Supabase (vault, pgbouncer, supabase_functions...)
-- têm donos próprios e não são nossas.
-- Toda SECURITY DEFINER do projeto tem search_path fixo, SEM exceção. EXECUTE da API: nenhuma, salvo as 12 funções
-- nomeadas do contador de login (mesma lista exata de cima).
select is_empty(
  $$ select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres'
       and (not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false)
            or (p.oid::regprocedure::text not in ('login_situacao(text,text,text)', 'login_registrar_falha(text,text,text)',
                                                  'login_registrar_sucesso(text,text,bigint)', 'login_reservar_tentativa(text,text,text)', 'login_desfazer_reserva(text,text,bigint,bigint,text)', 'login_alerta_admin_devido(text,text)', 'login_alerta_admin_agrupar(text,text)',
                                                  'login_aviso_dona_devido(text,bigint)', 'mfa_situacao()',
                                                  'mfa_registrar_falha()', 'mfa_registrar_sucesso()', 'mfa_pendente()',
                                                  'interno.aal_exigido()')
                and (has_function_privilege('anon', p.oid, 'EXECUTE')
                     or has_function_privilege('authenticated', p.oid, 'EXECUTE')))
            -- 2ª EXCEÇÃO NOMEADA (plano 03-06, MFA): `interno.aal_exigido()` é executada pelas policies *_exige_aal2 com os
            -- direitos de `authenticated`, então authenticated PRECISA do EXECUTE. Mas só ele: o visitante (anon) não.
            or (p.oid::regprocedure::text = 'interno.aal_exigido()' and has_function_privilege('anon', p.oid, 'EXECUTE'))) $$,
  'A8: toda SECURITY DEFINER do projeto (qualquer schema) tem search_path fixo e nenhum EXECUTE da API, fora as 12 do login e a interno.aal_exigido() (só authenticated)');

-- Controle positivo da 2ª exceção: ela existe, é DEFINER, tem search_path fixo e é executável SÓ por authenticated.
select ok((select p.prosecdef and array_to_string(p.proconfig, ',') like '%search_path=%'
                  and has_function_privilege('authenticated', p.oid, 'EXECUTE')
                  and not has_function_privilege('anon', p.oid, 'EXECUTE')
             from pg_proc p where p.oid = to_regprocedure('interno.aal_exigido()')),
  'controle: interno.aal_exigido() existe, é DEFINER com search_path fixo e só authenticated a executa');

-- ---------------- ATAQUES: A1 (TRUNCATE) ----------------
-- TRUNCATE apaga a tabela inteira e IGNORA o RLS (e os triggers de linha). Alvo: custo_fixo,
-- que ainda tem DELETE de tabela (D4); o privilégio que faltava era só o de TRUNCATE.
set local role authenticated;
select throws_ok($$ truncate table public.custo_fixo $$, '42501', null,
  'A1: authenticated não consegue TRUNCATE em custo_fixo (o RLS não cobriria este comando)');
reset role;
set local role anon;
select throws_ok($$ truncate table public.custo_fixo $$, '42501', null,
  'A1: anon não consegue TRUNCATE em custo_fixo');
reset role;
select ok(has_table_privilege('postgres', 'public.custo_fixo', 'TRUNCATE'),
  'controle: o dono (postgres, admin) continua podendo TRUNCATE; o revoke não é geral');

-- ---------------- ATAQUES: A7 (MAINTAIN / LOCK TABLE) ----------------
-- LOCK TABLE ... ACCESS EXCLUSIVE bloqueia TODAS as leituras e escritas da tabela até o fim da
-- transação: uma negação de serviço barata. No PG17 ele exige UPDATE, DELETE, TRUNCATE ou MAINTAIN
-- no nível da TABELA. Alvo: ingrediente, que desde o plano 02-01 só tem privilégios por COLUNA
-- (nenhum de tabela além do SELECT). As outras tabelas ainda têm UPDATE/DELETE de tabela e passam
-- a ficar assim nos planos 02-03 a 02-05; custo_fixo e receita_ingrediente mantêm DELETE de tabela
-- (D4) e continuam "trancáveis" por quem tiver CONEXÃO SQL direta como authenticated. O PostgREST
-- não expõe LOCK TABLE, então o resíduo não é alcançável pela API; fica anotado para a auditoria 02-09.
set local role authenticated;
select throws_ok($$ lock table public.ingrediente in access exclusive mode $$, '42501', null,
  'A7: authenticated não consegue LOCK TABLE ... ACCESS EXCLUSIVE em ingrediente');
-- Controle positivo: o modo fraco (ACCESS SHARE, o que um SELECT já pega) é permitido porque ela
-- tem SELECT. Prova que o 42501 acima vem do modo EXCLUSIVO e não de a tabela estar inacessível.
select lives_ok($$ lock table public.ingrediente in access share mode $$,
  'controle: authenticated consegue LOCK em modo ACCESS SHARE (só o modo exclusivo é barrado)');
reset role;
select lives_ok($$ lock table public.ingrediente in access exclusive mode $$,
  'controle: o dono (postgres) consegue LOCK ACCESS EXCLUSIVE; a recusa vale só para a API');

-- ---------------- ATAQUES: A2 (visitante) ----------------
set local role anon;
select throws_ok($$ select * from public.produto $$, '42501', null,
  'A2: anon não lê produto (42501 de privilégio, não "lista vazia" por RLS)');
-- Chamar função de trigger como RPC. Sem EXECUTE, o erro é 42501 já na chamada.
select throws_ok($$ select public.impedir_troca_de_confeitaria() $$, '42501', null,
  'A2/A8: anon não chama public.impedir_troca_de_confeitaria() como se fosse RPC');
reset role;
set local role authenticated;
select throws_ok($$ select public.impedir_troca_de_confeitaria() $$, '42501', null,
  'A8: authenticated também não chama a função de trigger como RPC');
reset role;

-- ---------------- COMPORTAMENTAL: default privileges (objetos FUTUROS nascem fechados) ----------------
-- ALTER DEFAULT PRIVILEGES vale para objetos criados DEPOIS, pelo papel indicado. As migrations
-- rodam como postgres, então é o default de postgres que importa. Aqui o teste faz o papel de
-- "migration do futuro": cria os objetos como postgres e confere que ninguém da API os enxerga.
create table public.t_default_privs_71 (id int);
create sequence public.s_default_privs_71;
create function public.f_default_privs_71() returns int language sql as $$ select 1 $$;

select ok(
  not has_table_privilege('anon', 'public.t_default_privs_71', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN'),
  'default privileges: tabela futura nasce sem nenhum privilégio para anon');
select ok(
  not has_table_privilege('authenticated', 'public.t_default_privs_71', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN'),
  'default privileges: tabela futura nasce sem nenhum privilégio para authenticated');
-- Controle: service_role (admin/ferramentas) NÃO foi tocado; é decisão fixa do plano (OQ10).
select ok(has_table_privilege('service_role', 'public.t_default_privs_71', 'SELECT'),
  'controle: service_role continua com SELECT na tabela futura (default dele intocado)');
select ok(
  not has_sequence_privilege('anon', 'public.s_default_privs_71', 'USAGE, SELECT, UPDATE')
  and not has_sequence_privilege('authenticated', 'public.s_default_privs_71', 'USAGE, SELECT, UPDATE'),
  'default privileges: sequência futura nasce fechada para anon e authenticated');
select ok(
  not has_function_privilege('anon', 'public.f_default_privs_71()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'public.f_default_privs_71()', 'EXECUTE'),
  'default privileges: função futura nasce sem EXECUTE (o EXECUTE de PUBLIC só some no default GLOBAL)');

select * from finish();
rollback;
