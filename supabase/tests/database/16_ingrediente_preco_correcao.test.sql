-- =====================================================================================
-- 16_ingrediente_preco_correcao — registro imutável de correções de preço + view de impacto
-- (Fase 2, plano 02-06, decisão D5, casos de abuso 7 e 15)
-- =====================================================================================
-- Regra: o preço de embalagem é editável (erro de digitação acontece), mas TODA correção de
-- qtd_embalagem ou preco_embalagem deixa uma linha em ingrediente_preco_correcao: valores antigos
-- e novos, quem corrigiu (auth.uid()) e quando. Quem grava é só o trigger; ninguém edita nem apaga.
--
-- Camadas: estrutura (catálogo), unidade (o trigger), caso 15 (imutabilidade com o trigger ativo),
-- RESTRICT (caso 8), integração (as views refletem o preço novo; a view de impacto) .
-- Ataques de outra confeitaria e de escrita direta ficam no 79_ataque_historico.
-- Alvos criados pelo teste (prefixo 7a000000-), nunca linhas do seed, exceto o preço do Leite
-- condensado na integração (lido do seed por nome: o gabarito do impacto é 5 receitas e 5 produtos).
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

-- ---- preparação como postgres ----
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona');

insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('7a000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Alvo com correção', 'g'),
  ('7a000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'Alvo sem correção', 'g'),
  ('7a000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'Alvo do admin',     'g');
insert into public.ingrediente_preco (id, confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde) values
  ('7a000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000001', 1000, 6.79, now() - interval '10 days'),
  ('7a000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000002', 500, 3.00, now() - interval '10 days'),
  ('7a000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000003', 200, 2.50, now() - interval '10 days');

-- Gabaritos lidos como postgres (ignora o RLS) para comparar depois com o que a Ana enxerga.
create temp table antes as
  select (select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a') as ingredientes_da_a,
         (select vp.custo_total from public.v_produto_preco vp
           where vp.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and vp.nome = 'Brigadeiro Tradicional') as custo_brigadeiro;
grant select on antes to authenticated;

-- ---------------- estrutura (catálogo) ----------------
select fk_ok('public', 'ingrediente_preco_correcao', array['confeitaria_id', 'ingrediente_preco_id'],
             'public', 'ingrediente_preco', array['confeitaria_id', 'id'],
  'a FK do registro é COMPOSTA (confeitaria_id, ingrediente_preco_id) -> ingrediente_preco (confeitaria_id, id)');
select col_is_unique('public', 'ingrediente_preco', array['confeitaria_id', 'id'],
  'ingrediente_preco tem unique (confeitaria_id, id): é o alvo obrigatório da FK composta');
select is((select confdeltype::text from pg_constraint where conname = 'ingrediente_preco_correcao_preco_fk'),
  'r', 'a FK do registro é RESTRICT: preço com correção nunca é apagado (só arquiva-se o ingrediente)');
select has_function('interno', 'registrar_correcao_de_preco', 'a função do registro mora no schema interno');
select hasnt_function('public', 'registrar_correcao_de_preco', 'e NÃO existe em public (a API só expõe public)');
select ok(
  (select p.prosecdef and array_to_string(p.proconfig, ',') like '%search_path=%'
          and not has_function_privilege('anon', p.oid, 'EXECUTE')
          and not has_function_privilege('authenticated', p.oid, 'EXECUTE')
   from pg_proc p where p.oid = 'interno.registrar_correcao_de_preco()'::regprocedure),
  'a função do registro é SECURITY DEFINER, fixa o search_path e não tem EXECUTE para anon nem authenticated');
select has_trigger('public', 'ingrediente_preco', 'ingrediente_preco_registra_correcao',
  'o trigger de registro existe em ingrediente_preco');
select is((select count(*)::int from pg_trigger t
           where t.tgrelid = 'public.ingrediente_preco_correcao'::regclass
             and t.tgname in ('correcao_imutavel_linha', 'correcao_imutavel_truncate')
             and not t.tgisinternal and t.tgenabled = 'O'),
  2, 'os 2 triggers de imutabilidade (linha e TRUNCATE) existem e estão ativos');

-- ---------------- unidade: o trigger de registro ----------------
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
update public.ingrediente_preco set preco_embalagem = 7.00 where id = '7a000000-0000-0000-0000-000000000011';

select is((select count(*)::int from public.ingrediente_preco_correcao where ingrediente_preco_id = '7a000000-0000-0000-0000-000000000011'),
  1, 'Ana corrige o preço da embalagem: exatamente 1 linha no registro');
select results_eq(
  $$ select qtd_antiga::numeric, preco_antigo::numeric, qtd_nova::numeric, preco_novo::numeric, corrigido_por
     from public.ingrediente_preco_correcao where ingrediente_preco_id = '7a000000-0000-0000-0000-000000000011' $$,
  $$ values (1000::numeric, 6.79::numeric, 1000::numeric, 7.00::numeric, 'aaaaaaaa-0000-0000-0000-000000000001'::uuid) $$,
  'a linha guarda qtd e preço antigos e novos e corrigido_por = auth.uid() da Ana (lido no servidor)');
select is((select corrigido_em from public.ingrediente_preco_correcao where ingrediente_preco_id = '7a000000-0000-0000-0000-000000000011'),
  now(), 'corrigido_em é a hora do banco (now() é constante dentro da transação do teste)');

update public.ingrediente_preco set preco_embalagem = 7.00, qtd_embalagem = 1000 where id = '7a000000-0000-0000-0000-000000000011';
select is((select count(*)::int from public.ingrediente_preco_correcao where ingrediente_preco_id = '7a000000-0000-0000-0000-000000000011'),
  1, 'UPDATE com os mesmos valores NÃO grava nada (a cláusula WHEN só dispara se mudou de fato)');

update public.ingrediente_preco set qtd_embalagem = 500 where id = '7a000000-0000-0000-0000-000000000011';
select is((select count(*)::int from public.ingrediente_preco_correcao where ingrediente_preco_id = '7a000000-0000-0000-0000-000000000011'),
  2, 'corrigir só a quantidade da embalagem também grava uma linha');

select tests.sair();
update public.ingrediente_preco set preco_embalagem = 2.75 where id = '7a000000-0000-0000-0000-000000000013';
select ok((select count(*) = 1 and bool_and(corrigido_por is null and preco_antigo = 2.50 and preco_novo = 2.75)
           from public.ingrediente_preco_correcao where ingrediente_preco_id = '7a000000-0000-0000-0000-000000000013'),
  'correção feita pelo admin (postgres, sem JWT): 1 linha com corrigido_por nulo');

-- ---------------- caso 15: imutável para todos, com o trigger ativo ----------------
-- Conferimos a MENSAGEM do trigger e não só o código: sem isso, um 42501 de "permission denied" por falta de
-- grant passaria como se fosse a imutabilidade (o teste "passaria pelo motivo errado").
select throws_ok($$ update public.ingrediente_preco_correcao set preco_novo = 1 $$,
  '42501', 'registro imutável (ingrediente_preco_correcao): UPDATE não é permitido', 'caso 15: até o postgres é barrado no UPDATE');
select throws_ok($$ delete from public.ingrediente_preco_correcao $$,
  '42501', 'registro imutável (ingrediente_preco_correcao): DELETE não é permitido', 'caso 15: até o postgres é barrado no DELETE');
select throws_ok($$ truncate table public.ingrediente_preco_correcao $$,
  '42501', 'registro imutável (ingrediente_preco_correcao): TRUNCATE não é permitido', 'caso 15: até o postgres é barrado no TRUNCATE');

set local role service_role;
select throws_ok($$ update public.ingrediente_preco_correcao set preco_novo = 1 $$,
  '42501', 'registro imutável (ingrediente_preco_correcao): UPDATE não é permitido', 'caso 15: service_role é barrada no UPDATE');
select throws_ok($$ delete from public.ingrediente_preco_correcao $$,
  '42501', 'registro imutável (ingrediente_preco_correcao): DELETE não é permitido', 'caso 15: service_role é barrada no DELETE');
select throws_ok($$ truncate table public.ingrediente_preco_correcao $$,
  '42501', 'registro imutável (ingrediente_preco_correcao): TRUNCATE não é permitido', 'caso 15: service_role é barrada no TRUNCATE');
reset role;

-- ---------------- RESTRICT (caso 8) ----------------
select throws_ok($$ delete from public.ingrediente where id = '7a000000-0000-0000-0000-000000000001' $$,
  '23503', null, 'caso 8: ingrediente com preço corrigido não pode ser apagado (RESTRICT do registro)');
select is((select count(*)::int from public.ingrediente where id = '7a000000-0000-0000-0000-000000000001'),
  1, 'e o ingrediente com correção continua existindo (a exceção não apagou nada)');
select lives_ok($$ delete from public.ingrediente where id = '7a000000-0000-0000-0000-000000000002' $$,
  'controle: ingrediente SEM correção continua apagável pelo admin (o histórico de preço vai junto, CASCADE da D4)');

-- ---------------- integração: as views refletem o preço corrigido ----------------
-- O gabarito de ingredientes da A é relido AGORA (como postgres): o teste acima apagou um dos alvos.
update antes set ingredientes_da_a =
  (select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a');
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
update public.ingrediente_preco set preco_embalagem = 7.00
  where ingrediente_id = (select id from public.ingrediente where nome = 'Leite condensado' and confeitaria_id = '00000000-0000-0000-0000-00000000000a');

select is((select custo_por_unidade from public.v_ingrediente_custo_atual where nome = 'Leite condensado'),
  7.00::numeric / 395.000::numeric, 'integração: depois da correção, v_ingrediente_custo_atual (lida como Ana) usa 7,00 / 395');
select cmp_ok((select vp.custo_total from public.v_produto_preco vp where vp.nome = 'Brigadeiro Tradicional'),
  '>', (select custo_brigadeiro from antes),
  'integração: v_produto_preco (lida como Ana) mostra o custo do Brigadeiro Tradicional maior depois da correção do leite condensado');
select is((select count(*)::int from public.ingrediente_preco_correcao where corrigido_por = 'aaaaaaaa-0000-0000-0000-000000000001'),
  3, 'integração: Ana lê as 3 correções dela (2 no alvo e 1 no leite condensado)');

-- ---------------- view de impacto ----------------
select results_eq(
  $$ select qtd_receitas::int, qtd_produtos::int from public.v_ingrediente_impacto where nome = 'Leite condensado' $$,
  $$ values (5, 5) $$,
  'impacto (lido como Ana): Leite condensado afeta 5 receitas e 5 produtos da A');
select is((select count(*)::int from public.v_ingrediente_impacto), (select ingredientes_da_a from antes),
  'impacto: uma linha por ingrediente da A (a mesma contagem do postgres)');
select is_empty($$ select 1 from public.v_ingrediente_impacto where confeitaria_id <> '00000000-0000-0000-0000-00000000000a' $$,
  'impacto: nenhuma linha de outra confeitaria');
select results_eq(
  $$ select qtd_receitas::int, qtd_produtos::int from public.v_ingrediente_impacto where ingrediente_id = '7a000000-0000-0000-0000-000000000001' $$,
  $$ values (0, 0) $$,
  'impacto: ingrediente sem uso aparece com 0 receitas e 0 produtos (e não some da lista)');
select tests.sair();

select * from finish();
rollback;
