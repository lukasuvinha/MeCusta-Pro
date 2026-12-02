-- Testes de custo_fixo (migration 5).
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

insert into public.confeitaria (id, nome, producao_mensal_estimada) values
  ('a0000000-0000-0000-0000-000000000001', 'Teste A', 100),
  ('b0000000-0000-0000-0000-000000000001', 'Teste B', 100);
insert into public.custo_fixo (id, confeitaria_id, nome, valor_mensal, percentual_confeitaria) values
  ('a0000000-0000-0000-0000-0000000000d1', 'a0000000-0000-0000-0000-000000000001', 'Energia', 220, 0.1);

select has_table('public', 'custo_fixo', 'tabela custo_fixo existe');
select lives_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                   values ('a0000000-0000-0000-0000-000000000001', 'Aluguel', 0, 0) $$,
  'aluguel 0,00 a 0% é aceito (está na planilha)');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('a0000000-0000-0000-0000-000000000001', 'Gás', -1, 0.3) $$, '23514', null, 'valor negativo é recusado');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('a0000000-0000-0000-0000-000000000001', 'Gás', 120, 1.01) $$, '23514', null, 'percentual > 100% é recusado');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('a0000000-0000-0000-0000-000000000001', 'Gás', 120, -0.1) $$, '23514', null, 'percentual < 0 é recusado');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('a0000000-0000-0000-0000-000000000001', 'Gás', 120, 'NaN') $$, '23514', null, 'percentual NaN é recusado');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('a0000000-0000-0000-0000-000000000001', 'ENERGIA', 10, 0.1) $$, '23505', null, 'nome duplicado é recusado');
select throws_ok($$ update public.custo_fixo set confeitaria_id = 'b0000000-0000-0000-0000-000000000001'
                    where id = 'a0000000-0000-0000-0000-0000000000d1' $$,
  '23514', null, 'mover custo fixo (linha solta, sem FK que pegue) é recusado pelo trigger');
select lives_ok($$ delete from public.custo_fixo where id = 'a0000000-0000-0000-0000-0000000000d1' $$,
  'apagar custo fixo é permitido (nada depende dele)');

select * from finish();
rollback;
