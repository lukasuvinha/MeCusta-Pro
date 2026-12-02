-- Testes de ingrediente e ingrediente_preco (migration 3).
-- Cria duas confeitarias de teste (A e B) dentro da transação; o rollback no fim desfaz tudo.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

insert into public.confeitaria (id, nome, producao_mensal_estimada) values
  ('a0000000-0000-0000-0000-000000000001', 'Teste A', 100),
  ('b0000000-0000-0000-0000-000000000001', 'Teste B', 100);
insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('a0000000-0000-0000-0000-0000000000f1', 'a0000000-0000-0000-0000-000000000001', 'Ovo', 'un'),
  ('b0000000-0000-0000-0000-0000000000f1', 'b0000000-0000-0000-0000-000000000001', 'Ovo', 'un');

-- estrutura
select has_table('public', 'ingrediente', 'tabela ingrediente existe');
select has_table('public', 'ingrediente_preco', 'tabela ingrediente_preco existe');
select fk_ok('public', 'ingrediente_preco', array['confeitaria_id', 'ingrediente_id'],
             'public', 'ingrediente',       array['confeitaria_id', 'id'],
             'preço -> ingrediente é FK composta (confeitaria_id, id)');
select has_trigger('public', 'ingrediente', 'ingrediente_confeitaria_imutavel', 'trigger de dono imutável em ingrediente');
select has_trigger('public', 'ingrediente_preco', 'ingrediente_preco_confeitaria_imutavel', 'trigger de dono imutável em ingrediente_preco');

-- caminho feliz
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade, observacoes)
                   values ('a0000000-0000-0000-0000-000000000001', 'Óleo', 'ml', 'Comprar de 900 ml') $$,
  'ingrediente em ml com observação');
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                   values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000f1', 30, 32.00, '2026-11-01') $$,
  'preço válido');
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                   values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000f1', 30, 0, '2026-11-02') $$,
  'preço zero é aceito (brinde)');
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('b0000000-0000-0000-0000-000000000001', 'Óleo', 'ml') $$,
  'mesmo nome em OUTRA confeitaria é aceito');

-- entradas ruins
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade) values ('a0000000-0000-0000-0000-000000000001', 'Farinha', 'kg') $$,
  '23514', null, 'unidade kg é recusada');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade) values ('a0000000-0000-0000-0000-000000000001', 'Farinha', 'G') $$,
  '23514', null, 'unidade G (maiúscula) é recusada');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade) values ('a0000000-0000-0000-0000-000000000001', 'Farinha', '') $$,
  '23514', null, 'unidade vazia é recusada');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade) values ('a0000000-0000-0000-0000-000000000001', 'ovo', 'un') $$,
  '23505', null, 'nome duplicado ignorando maiúsculas é recusado (23505 = unique_violation)');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade, observacoes) values ('a0000000-0000-0000-0000-000000000001', 'Sal', 'g', repeat('x', 501)) $$,
  '23514', null, 'observação com 501 caracteres é recusada');
select throws_ok($$ insert into public.ingrediente (nome, unidade) values ('Sal', 'g') $$,
  '23502', null, 'ingrediente sem confeitaria é recusado');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem)
                    values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000f1', 30, -1) $$,
  '23514', null, 'preço negativo é recusado');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem)
                    values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000f1', 0, 10) $$,
  '23514', null, 'embalagem com quantidade 0 é recusada (divisão por zero)');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem)
                    values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000f1', 'NaN', 10) $$,
  '23514', null, 'embalagem NaN é recusada');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('a0000000-0000-0000-0000-000000000001', 'a0000000-0000-0000-0000-0000000000f1', 30, 35, '2026-11-01') $$,
  '23505', null, 'dois preços com o mesmo vigente_desde são recusados');

-- arquivado libera o nome
update public.ingrediente set arquivado_em = now() where id = 'a0000000-0000-0000-0000-0000000000f1';
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade) values ('a0000000-0000-0000-0000-000000000001', 'Ovo', 'un') $$,
  'nome de ingrediente ARQUIVADO pode ser reutilizado');

-- integridade entre confeitarias
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem)
                    values ('a0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-0000000000f1', 12, 10) $$,
  '23503', null, 'preço da A apontando para ingrediente da B é recusado (23503 = foreign_key_violation)');
select throws_ok($$ update public.ingrediente set confeitaria_id = 'a0000000-0000-0000-0000-000000000001'
                    where id = 'b0000000-0000-0000-0000-0000000000f1' $$,
  '23514', null, 'mover ingrediente SOLTO para outra confeitaria é recusado pelo trigger');
select throws_ok($$ update public.ingrediente_preco set confeitaria_id = 'b0000000-0000-0000-0000-000000000001'
                    where ingrediente_id = 'a0000000-0000-0000-0000-0000000000f1' $$,
  '23514', null, 'mover preço para outra confeitaria é recusado');

-- apagar ingrediente sem uso leva o histórico junto (D4, CASCADE)
delete from public.ingrediente where id = 'a0000000-0000-0000-0000-0000000000f1';
select is_empty($$ select 1 from public.ingrediente_preco where ingrediente_id = 'a0000000-0000-0000-0000-0000000000f1' $$,
  'apagar ingrediente sem uso apaga o histórico de preço junto');

select * from finish();
rollback;
