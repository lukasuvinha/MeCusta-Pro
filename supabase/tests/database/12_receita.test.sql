-- Testes de categoria, receita e receita_ingrediente (migration 4).
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

insert into public.confeitaria (id, nome, producao_mensal_estimada) values
  ('a0000000-0000-0000-0000-000000000001', 'Teste A', 100),
  ('b0000000-0000-0000-0000-000000000001', 'Teste B', 100);
insert into public.categoria (id, confeitaria_id, nome) values
  ('a0000000-0000-0000-0000-0000000000c1', 'a0000000-0000-0000-0000-000000000001', 'Brigadeiros'),
  ('b0000000-0000-0000-0000-0000000000c1', 'b0000000-0000-0000-0000-000000000001', 'Bolos');
insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('a0000000-0000-0000-0000-0000000000f1', 'a0000000-0000-0000-0000-000000000001', 'Leite condensado', 'g'),
  ('b0000000-0000-0000-0000-0000000000f1', 'b0000000-0000-0000-0000-000000000001', 'Farinha', 'g');
insert into public.receita (id, confeitaria_id, categoria_id, nome, rendimento_informado) values
  ('a0000000-0000-0000-0000-0000000000e1', 'a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000c1', 'Beijinho', 30),
  ('b0000000-0000-0000-0000-0000000000e1', 'b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-0000000000c1', 'Bolo', 10);

-- estrutura
select has_table('public', 'categoria', 'tabela categoria existe');
select has_table('public', 'receita', 'tabela receita existe');
select has_table('public', 'receita_ingrediente', 'tabela receita_ingrediente existe');
select col_is_pk('public', 'receita_ingrediente', array['receita_id', 'ingrediente_id'], 'PK composta da composição');
select fk_ok('public', 'receita_ingrediente', array['confeitaria_id', 'receita_id'],
             'public', 'receita', array['confeitaria_id', 'id'], 'composição -> receita é FK composta');
select fk_ok('public', 'receita_ingrediente', array['confeitaria_id', 'ingrediente_id'],
             'public', 'ingrediente', array['confeitaria_id', 'id'], 'composição -> ingrediente é FK composta');
select fk_ok('public', 'receita', array['confeitaria_id', 'categoria_id'],
             'public', 'categoria', array['confeitaria_id', 'id'], 'receita -> categoria é FK composta');

-- caminho feliz
select lives_ok($$ insert into public.receita (confeitaria_id, nome, massa_pronta_g, peso_por_doce_g)
                   values ('a0000000-0000-0000-0000-000000000001', 'Brigadeiro', 510, 18) $$,
  'receita só com rendimento por peso, sem categoria');
select lives_ok($$ insert into public.receita (confeitaria_id, nome, massa_pronta_g, peso_por_doce_g)
                   values ('a0000000-0000-0000-0000-000000000001', 'Docinho exato', 18, 18) $$,
  'massa igual ao peso (rende 1) é aceita');
select lives_ok($$ insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
                   values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'a0000000-0000-0000-0000-0000000000f1', 395) $$,
  'composição válida');

-- entradas ruins
select throws_ok($$ insert into public.receita (confeitaria_id, nome) values ('a0000000-0000-0000-0000-000000000001', 'Sem rendimento') $$,
  '23514', null, 'receita sem nenhum rendimento é recusada');
select throws_ok($$ insert into public.receita (confeitaria_id, nome, massa_pronta_g, rendimento_informado) values ('a0000000-0000-0000-0000-000000000001', 'Só massa', 500, 10) $$,
  '23514', null, 'massa sem peso é recusada');
select throws_ok($$ insert into public.receita (confeitaria_id, nome, massa_pronta_g, peso_por_doce_g) values ('a0000000-0000-0000-0000-000000000001', 'Peso zero', 500, 0) $$,
  '23514', null, 'peso por doce 0 é recusado');
select throws_ok($$ insert into public.receita (confeitaria_id, nome, massa_pronta_g, peso_por_doce_g) values ('a0000000-0000-0000-0000-000000000001', 'Massa menor', 10, 18) $$,
  '23514', null, 'massa menor que o peso (rendimento 0) é recusada');
select throws_ok($$ insert into public.receita (confeitaria_id, nome, rendimento_informado) values ('a0000000-0000-0000-0000-000000000001', 'Rende zero', 0) $$,
  '23514', null, 'rendimento informado 0 é recusado');
select throws_ok($$ insert into public.receita (confeitaria_id, nome, rendimento_informado) values ('a0000000-0000-0000-0000-000000000001', 'BEIJINHO', 5) $$,
  '23505', null, 'nome de receita duplicado (maiúsculas) é recusado');
select throws_ok($$ insert into public.categoria (confeitaria_id, nome) values ('a0000000-0000-0000-0000-000000000001', 'brigadeiros') $$,
  '23505', null, 'nome de categoria duplicado é recusado');
select throws_ok($$ insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
                    values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'a0000000-0000-0000-0000-0000000000f1', 10) $$,
  '23505', null, 'mesmo ingrediente duas vezes na receita é recusado');
select throws_ok($$ update public.receita_ingrediente set quantidade = 0 where receita_id = 'a0000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'quantidade 0 na composição é recusada');
select throws_ok($$ update public.receita_ingrediente set quantidade = -5 where receita_id = 'a0000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'quantidade negativa na composição é recusada');

-- integridade entre confeitarias
select throws_ok($$ insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
                    values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'b0000000-0000-0000-0000-0000000000f1', 100) $$,
  '23503', null, 'composição: receita da A + ingrediente da B é recusada');
select throws_ok($$ insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
                    values ('b0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'b0000000-0000-0000-0000-0000000000f1', 100) $$,
  '23503', null, 'composição: mesmo mentindo o confeitaria_id (B), a receita da A não casa');
select throws_ok($$ insert into public.receita (confeitaria_id, categoria_id, nome, rendimento_informado)
                    values ('a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-0000000000c1', 'Cruzada', 5) $$,
  '23503', null, 'receita da A com categoria da B é recusada');
select throws_ok($$ update public.receita set confeitaria_id = 'b0000000-0000-0000-0000-000000000001'
                    where id = 'a0000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'mover receita para outra confeitaria é recusado');
select throws_ok($$ update public.receita_ingrediente set confeitaria_id = 'b0000000-0000-0000-0000-000000000001'
                    where receita_id = 'a0000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'mover linha de composição para outra confeitaria é recusado');

-- apagar o que está em uso (caso 8)
select throws_ok($$ delete from public.ingrediente where id = 'a0000000-0000-0000-0000-0000000000f1' $$,
  '23503', null, 'apagar ingrediente usado em receita é recusado');
select throws_ok($$ delete from public.categoria where id = 'a0000000-0000-0000-0000-0000000000c1' $$,
  '23503', null, 'apagar categoria usada por receita é recusado');
select lives_ok($$ delete from public.receita where id = 'a0000000-0000-0000-0000-0000000000e1' $$,
  'apagar receita sem produto é permitido');
select is_empty($$ select 1 from public.receita_ingrediente where receita_id = 'a0000000-0000-0000-0000-0000000000e1' $$,
  'apagar receita leva a composição junto (CASCADE)');

select * from finish();
rollback;
