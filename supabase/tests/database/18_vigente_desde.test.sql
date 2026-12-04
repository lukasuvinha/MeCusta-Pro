-- =====================================================================================
-- 18_vigente_desde — regra D6 (piso de 1 dia) + B5 da auditoria 010 (sem infinito, teto de 1 ano) — Fase 2 e 2.1
-- =====================================================================================
-- Por que a regra existe: o preço vigente é "o mais recente com vigente_desde <= now()". Se a dona
-- pudesse lançar um preço com data de 3 meses atrás, ele passaria a ser o preço vigente DE TRÁS PARA
-- FRENTE e reescreveria, em silêncio, o custo de tudo que já foi calculado (e, na Fase 6, discordaria
-- das vendas já gravadas). Data futura é livre (reajuste agendado). Admin (postgres) e service_role
-- continuam livres: o seed e as migrations precisam de datas antigas.
--
-- B5 (Fase 2.1): 'infinity' e o ano 294276 eram aceitos numa linha que a dona não apaga nem corrige a data
-- (poluição permanente do histórico). Agora: (1) CHECK ingrediente_preco_vigente_finito barra infinito para
-- QUALQUER papel (postgres e service_role inclusive); (2) o trigger barra, só para a dona, data a mais de
-- 1 ano à frente (exatamente +1 ano passa). Como trigger e CHECK dão ambos 23514, os testes assertam a
-- MENSAGEM para provar quem barrou. A mensagem do CHECK usada aqui é só a PRIMÁRIA: o DETAIL dele traz a
-- linha, mas só é alcançável por postgres/service_role (a dona é barrada antes, pelo trigger).
--
-- Camadas deste arquivo: unidade (o trigger por papel), integração (preço futuro não muda a view) e
-- a ordem dos guardas (Armadilha 2: o trigger BEFORE roda ANTES do WITH CHECK do RLS).
-- Alvos criados pelo teste (prefixo 7a000000-), nunca linhas do seed.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(32);

-- ---- preparação como postgres: usuárias, vínculos e ingredientes-alvo (um por cenário, para
-- não esbarrar no unique (ingrediente_id, vigente_desde)) ----
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('7a000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Alvo admin',     'g'),
  ('7a000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'Alvo service',   'g'),
  ('7a000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'Alvo regra Ana', 'g'),
  ('7a000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000a', 'Alvo integração', 'g');

-- Preço-base do alvo de integração: 10 por 1 g = custo 10, vigente desde o passado (lançado como postgres).
insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde) values
  ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000004', 1, 10, now() - interval '30 days');

-- ---------------- unidade: admin e service_role seguem livres ----------------
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000001', 1, 1, '2000-01-01') $$,
  'admin: postgres lança preço com vigente_desde 2000-01-01 (seed e migrations precisam de datas antigas)');

-- B5 (P2): como postgres, infinito é recusado pelo CHECK da tabela; data finita distante segue livre.
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000001', 1, 1, 'infinity') $$,
  '23514', 'new row for relation "ingrediente_preco" violates check constraint "ingrediente_preco_vigente_finito"',
  'B5: postgres não grava vigente_desde = infinity (CHECK ingrediente_preco_vigente_finito vale para todos os papéis)');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000001', 1, 1, '-infinity') $$,
  '23514', 'new row for relation "ingrediente_preco" violates check constraint "ingrediente_preco_vigente_finito"',
  'B5: postgres não grava vigente_desde = -infinity');
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000001', 1, 1, '3000-01-01') $$,
  'B5: postgres segue lançando data finita distante (3000-01-01): o CHECK barra só o infinito');

set local role service_role;
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000002', 1, 1, now() - interval '1 year') $$,
  'admin: service_role lança preço de 1 ano atrás (a regra vale só para authenticated)');
-- B5 (P2): a service_role também não grava infinito; e o teto de 1 ano NÃO vale para ela (só para a dona).
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000002', 1, 1, 'infinity') $$,
  '23514', 'new row for relation "ingrediente_preco" violates check constraint "ingrediente_preco_vigente_finito"',
  'B5: service_role não grava vigente_desde = infinity');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000002', 1, 1, '-infinity') $$,
  '23514', 'new row for relation "ingrediente_preco" violates check constraint "ingrediente_preco_vigente_finito"',
  'B5: service_role não grava vigente_desde = -infinity');
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000002', 1, 1, '294276-01-01') $$,
  'B5: service_role segue lançando data finita distante (294276-01-01): o teto de 1 ano é só da dona');
reset role;

-- ---------------- regra: a dona (authenticated) ----------------
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');

select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, now() - interval '2 days') $$,
  '23514', 'vigente_desde não pode ser anterior a 1 dia atrás',
  'D6: Ana não lança preço de 2 dias atrás (23514, e pela mensagem da regra, não por outro CHECK)');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, now() - interval '1 year') $$,
  '23514', 'vigente_desde não pode ser anterior a 1 dia atrás',
  'D6: Ana não lança preço de 1 ano atrás (23514)');
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, now() - interval '23 hours') $$,
  'D6: Ana lança preço de 23 horas atrás (a tolerância de 1 dia cobre fuso e lançamento no dia seguinte)');
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, now() + interval '30 days') $$,
  'D6: Ana lança preço com data futura (reajuste agendado é livre)');

-- B5 (L2/P3): o teto. Payloads EXATOS da auditoria 010 ('infinity' e '294276-01-01') e a fronteira de 1 ano.
-- A mensagem do TRIGGER prova que a dona foi barrada por ele (ela nunca chega ao CHECK, que vem depois).
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, 'infinity') $$,
  '23514', 'vigente_desde não pode ser posterior a 1 ano à frente',
  'B5: Ana não lança preço com infinity (payload da auditoria; mensagem do trigger, não a do CHECK)');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, '294276-01-01') $$,
  '23514', 'vigente_desde não pode ser posterior a 1 ano à frente',
  'B5: Ana não lança preço no ano 294276 (payload da auditoria)');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, now() + interval '1 year 1 day') $$,
  '23514', 'vigente_desde não pode ser posterior a 1 ano à frente',
  'B5: Ana não lança preço com 1 ano e 1 dia à frente');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, now() + interval '1 year 1 second') $$,
  '23514', 'vigente_desde não pode ser posterior a 1 ano à frente',
  'B5 fronteira: Ana não lança preço com 1 ano e 1 segundo à frente');
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, now() + interval '1 year') $$,
  'B5 fronteira (P3): exatamente 1 ano à frente passa (now() é o mesmo dentro da transação do teste)');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, '-infinity') $$,
  '23514', 'vigente_desde não pode ser anterior a 1 dia atrás',
  'B5: -infinity da Ana cai na regra do passado, com a mensagem ANTIGA (byte a byte igual à da D6)');

-- ---------------- ordem dos guardas (Armadilha 2) ----------------
-- O trigger BEFORE INSERT roda antes do WITH CHECK da policy. Consequência documentada: a Bia, que
-- NÃO é da A, recebe a mensagem da REGRA DE DATA quando a data é inválida (a mensagem não cita dado
-- nenhum da linha, então nada da A vaza) e a mensagem do RLS quando a data é válida.
-- (a Ana não tem EXECUTE em autenticar_como: volta a postgres antes de trocar de usuária)
select tests.sair();
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, now() + interval '5 days') $$,
  '42501', null, 'ordem dos guardas: Bia com data válida na A recebe 42501 (RLS)');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, now() - interval '1 year') $$,
  '23514', 'vigente_desde não pode ser anterior a 1 dia atrás',
  'ordem dos guardas: Bia com data de 1 ano atrás na A recebe 23514 (o BEFORE roda antes do RLS; a mensagem não revela nada da A)');
-- B5: o BEFORE roda antes do WITH CHECK do RLS. A Bia, que não é da A, mandando infinity para a A recebe a
-- mensagem FIXA do teto (23514), que não cita dado nenhum da linha: nada da A vaza. Com data válida seria 42501.
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 1, 1, 'infinity') $$,
  '23514', 'vigente_desde não pode ser posterior a 1 ano à frente',
  'B5 ordem dos guardas: Bia com infinity na A recebe 23514 pela mensagem do teto (o BEFORE roda antes do RLS)');

-- ---------------- integração: preço futuro não muda o custo atual ----------------
select tests.sair();
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select is((select custo_por_unidade from public.v_ingrediente_custo_atual where ingrediente_id = '7a000000-0000-0000-0000-000000000004'),
  10::numeric, 'integração: antes do reajuste agendado, o custo atual do alvo é 10');
insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
  values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000004', 1, 99, now() + interval '30 days');
select is((select custo_por_unidade from public.v_ingrediente_custo_atual where ingrediente_id = '7a000000-0000-0000-0000-000000000004'),
  10::numeric, 'integração: Ana agenda preço 99 para daqui a 30 dias e o custo atual (lido como Ana) continua 10');
select is((select count(*)::int from public.ingrediente_preco where ingrediente_id = '7a000000-0000-0000-0000-000000000004'),
  2, 'integração: o preço futuro foi gravado (2 preços no histórico), só não vale ainda');

-- B5 integração com o dado REAL do seed: Ana agenda um reajuste do "Ovo" da A para daqui a 11 meses (dentro do
-- teto) e o preço "atual" que ela lê na view continua o do seed (32,00 por 30 un): futuro não vale ainda.
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                   values ('00000000-0000-0000-0000-00000000000a',
                     (select id from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Ovo'),
                     30, 99.99, now() + interval '11 months') $$,
  'B5 integração: Ana agenda reajuste do Ovo da A para daqui a 11 meses (dentro do teto de 1 ano)');
select is((select preco_embalagem::numeric from public.v_ingrediente_custo_atual
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Ovo'),
  32.00::numeric, 'B5 integração: v_ingrediente_custo_atual (lida como Ana) segue com o preço do seed (32,00) para o Ovo da A');
select tests.sair();

-- ---------------- fecho como postgres: o estado final do catálogo e dos dados ----------------
-- IN-03 (revisão da Fase 2.1): no lugar de contar linhas infinitas (garantido pela própria constraint, que a
-- asserção seguinte já confere), confere-se `convalidated`: true prova que o Postgres VALIDOU as linhas que já
-- existiam. Uma constraint criada com NOT VALID só vale para linhas novas e deixaria passar dado antigo.
select is((select convalidated from pg_constraint
           where conname = 'ingrediente_preco_vigente_finito' and conrelid = 'public.ingrediente_preco'::regclass),
  true, 'B5 fecho: a constraint ingrediente_preco_vigente_finito foi validada (não é NOT VALID)');
select ok(exists (select 1 from pg_constraint
                  where conname = 'ingrediente_preco_vigente_finito' and contype = 'c'
                    and conrelid = 'public.ingrediente_preco'::regclass),
  'B5 fecho: a constraint ingrediente_preco_vigente_finito existe em ingrediente_preco');
select is((select tgenabled::text from pg_trigger
           where tgname = 'ingrediente_preco_limita_vigente_desde' and tgrelid = 'public.ingrediente_preco'::regclass),
  'O', 'B5 fecho: o trigger ingrediente_preco_limita_vigente_desde continua ligado (create or replace não o remove)');

-- ---------------- unidade: a função não é RPC e é INVOKER ----------------
select ok(not has_function_privilege('anon', 'public.limitar_vigente_desde()', 'EXECUTE')
          and not has_function_privilege('authenticated', 'public.limitar_vigente_desde()', 'EXECUTE'),
  'a função limitar_vigente_desde não é executável por anon nem authenticated (não vira RPC)');
select ok(not (select prosecdef from pg_proc where oid = 'public.limitar_vigente_desde()'::regprocedure),
  'a função é SECURITY INVOKER: em DEFINER, current_user viraria postgres e a regra nunca valeria');
select ok((select array_to_string(proconfig, ',') like '%search_path=%' from pg_proc where oid = 'public.limitar_vigente_desde()'::regprocedure),
  'a função fixa o search_path');

select * from finish();
rollback;
