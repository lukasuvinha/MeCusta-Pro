-- Testes de produto (migration 6).
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

insert into public.confeitaria (id, nome, producao_mensal_estimada) values
  ('a0000000-0000-0000-0000-000000000001', 'Teste A', 100),
  ('b0000000-0000-0000-0000-000000000001', 'Teste B', 100);
insert into public.receita (id, confeitaria_id, nome, rendimento_informado) values
  ('a0000000-0000-0000-0000-0000000000e1', 'a0000000-0000-0000-0000-000000000001', 'Beijinho', 30),
  ('b0000000-0000-0000-0000-0000000000e1', 'b0000000-0000-0000-0000-000000000001', 'Bolo', 10);
insert into public.produto (id, confeitaria_id, receita_id, nome, preco_praticado, unidades_por_caixa, desconto_caixa) values
  ('a0000000-0000-0000-0000-0000000000a1', 'a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'Beijinho', 3.75, 4, 0.5);

select has_table('public', 'produto', 'tabela produto existe');
select fk_ok('public', 'produto', array['confeitaria_id', 'receita_id'],
             'public', 'receita', array['confeitaria_id', 'id'], 'produto -> receita é FK composta');

select lives_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado)
                   values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'Beijinho avulso', 4) $$,
  'produto sem caixa (os dois campos nulos) é aceito');
select lives_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado, unidades_por_caixa, desconto_caixa, markup_desejado)
                   values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'Caixa grátis', 2, 2, 4, 1.5) $$,
  'desconto igual ao valor da caixa (preço 0) é aceito; markup 150% é aceito');

select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado) values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'P1', -1) $$,
  '23514', null, 'preço praticado negativo é recusado');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado, custo_embalagem) values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'P2', 1, -0.4) $$,
  '23514', null, 'embalagem negativa é recusada');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado, markup_desejado) values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'P3', 1, 11) $$,
  '23514', null, 'markup desejado > 1000% é recusado');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado, unidades_por_caixa, desconto_caixa) values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'P4', 1, 0, 0) $$,
  '23514', null, 'caixa com 0 unidades é recusada');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado, unidades_por_caixa) values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'P5', 1, 4) $$,
  '23514', null, 'caixa sem desconto definido (só um dos campos) é recusada');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado, unidades_por_caixa, desconto_caixa) values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'P6', 1, 4, 4.01) $$,
  '23514', null, 'desconto maior que o valor da caixa é recusado (preço negativo)');
select throws_ok($$ update public.produto set preco_praticado = 0.10 where id = 'a0000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'baixar o preço deixando o desconto maior que a caixa também é recusado');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado) values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000e1', 'beijinho', 1) $$,
  '23505', null, 'nome duplicado de produto ativo é recusado');

select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado) values ('a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-0000000000e1', 'Cruzado', 1) $$,
  '23503', null, 'produto da A usando receita da B é recusado');
select throws_ok($$ update public.produto set confeitaria_id = 'b0000000-0000-0000-0000-000000000001', receita_id = 'b0000000-0000-0000-0000-0000000000e1'
                    where id = 'a0000000-0000-0000-0000-0000000000a1' $$,
  '23514', null, 'mover produto para B (trocando também a receita para uma da B) é recusado');
select throws_ok($$ delete from public.receita where id = 'a0000000-0000-0000-0000-0000000000e1' $$,
  '23503', null, 'apagar receita usada em produto é recusado');
select throws_ok($$ delete from public.confeitaria where id = 'a0000000-0000-0000-0000-000000000001' $$,
  '23503', null, 'apagar confeitaria com dados é recusado');

select * from finish();
rollback;
