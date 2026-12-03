-- =====================================================================================
-- 18_vigente_desde — regra D6: a dona não lança preço com mais de 1 dia no passado (Fase 2, plano 02-06)
-- =====================================================================================
-- Por que a regra existe: o preço vigente é "o mais recente com vigente_desde <= now()". Se a dona
-- pudesse lançar um preço com data de 3 meses atrás, ele passaria a ser o preço vigente DE TRÁS PARA
-- FRENTE e reescreveria, em silêncio, o custo de tudo que já foi calculado (e, na Fase 6, discordaria
-- das vendas já gravadas). Data futura é livre (reajuste agendado). Admin (postgres) e service_role
-- continuam livres: o seed e as migrations precisam de datas antigas.
--
-- Camadas deste arquivo: unidade (o trigger por papel), integração (preço futuro não muda a view) e
-- a ordem dos guardas (Armadilha 2: o trigger BEFORE roda ANTES do WITH CHECK do RLS).
-- Alvos criados pelo teste (prefixo 7a000000-), nunca linhas do seed.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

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

set local role service_role;
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000002', 1, 1, now() - interval '1 year') $$,
  'admin: service_role lança preço de 1 ano atrás (a regra vale só para authenticated)');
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
select tests.sair();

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
