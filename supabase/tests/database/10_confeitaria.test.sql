-- Testes da tabela confeitaria (migration 2): caminho feliz e entradas ruins.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

select has_table('public', 'confeitaria', 'tabela confeitaria existe');
select col_is_pk('public', 'confeitaria', 'id', 'id é a chave primária');

-- caminho feliz + defaults
select lives_ok(
  $$ insert into public.confeitaria (id, nome, producao_mensal_estimada)
     values ('10000000-0000-0000-0000-000000000001', 'Teste Defaults', 50) $$,
  'insert mínimo funciona');
select results_eq(
  $$ select markup_padrao, taxa_cartao, meta_lucro_mensal::numeric
     from public.confeitaria where id = '10000000-0000-0000-0000-000000000001' $$,
  $$ values (1::public.markup, 0::public.fracao, 0::numeric) $$,
  'defaults: markup 100%, taxa 0, meta 0');

-- entradas ruins
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values ('X', 0) $$,
  '23514', null, 'produção estimada 0 é recusada (divisão por zero no custo fixo/un)');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values ('X', -10) $$,
  '23514', null, 'produção estimada negativa é recusada');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada, taxa_cartao) values ('X', 10, 1) $$,
  '23514', null, 'taxa do cartão = 100% é recusada (divisão por zero no preço no cartão)');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada, taxa_cartao) values ('X', 10, 1.5) $$,
  '23514', null, 'taxa do cartão > 100% é recusada');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada, markup_padrao) values ('X', 10, -1) $$,
  '23514', null, 'markup padrão negativo é recusado');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada, meta_lucro_mensal) values ('X', 10, 'NaN') $$,
  '23514', null, 'meta NaN é recusada');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values (null, 10) $$,
  '23502', null, 'nome nulo é recusado (23502 = not_null_violation)');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values (repeat('x', 81), 10) $$,
  '23514', null, 'nome com 81 caracteres é recusado');

select * from finish();
rollback;
