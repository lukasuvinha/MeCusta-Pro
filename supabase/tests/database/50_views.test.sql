-- Testes de comportamento das views (migration 7): casos de borda das fórmulas.
-- Os números da planilha ficam no 60_gabarito; aqui ficam os casos que a planilha não cobre.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- Cenário: confeitaria T, produção 10/mês, um custo fixo de 50 × 20% = 10 -> 1,00 por unidade.
insert into public.confeitaria (id, nome, producao_mensal_estimada, markup_padrao, taxa_cartao) values
  ('c0000000-0000-0000-0000-000000000001', 'Teste Views', 10, 1, 0.05);
insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria) values
  ('c0000000-0000-0000-0000-000000000001', 'Luz', 50, 0.2);
insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('c0000000-0000-0000-0000-0000000000f1', 'c0000000-0000-0000-0000-000000000001', 'Açúcar', 'g'),
  ('c0000000-0000-0000-0000-0000000000f2', 'c0000000-0000-0000-0000-000000000001', 'Sem preço', 'g');
-- três preços do açúcar: antigo, atual e futuro (reajuste agendado)
insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde) values
  ('c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000f1', 1000, 2.00, now() - interval '60 days'),
  ('c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000f1', 1000, 4.00, now() - interval '1 day'),
  ('c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000f1', 1000, 9.00, now() + interval '30 days');
insert into public.receita (id, confeitaria_id, nome, rendimento_informado, massa_pronta_g, peso_por_doce_g) values
  ('c0000000-0000-0000-0000-0000000000e1', 'c0000000-0000-0000-0000-000000000001', 'Calda', 10, null, null),
  ('c0000000-0000-0000-0000-0000000000e2', 'c0000000-0000-0000-0000-000000000001', 'Com furo', 10, null, null),
  ('c0000000-0000-0000-0000-0000000000e3', 'c0000000-0000-0000-0000-000000000001', 'Vazia', 4, null, null),
  ('c0000000-0000-0000-0000-0000000000e4', 'c0000000-0000-0000-0000-000000000001', 'Por peso', 99, 100, 30);
insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade) values
  ('c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000e1', 'c0000000-0000-0000-0000-0000000000f1', 500),
  ('c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000e2', 'c0000000-0000-0000-0000-0000000000f1', 500),
  ('c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000e2', 'c0000000-0000-0000-0000-0000000000f2', 100);
insert into public.produto (id, confeitaria_id, receita_id, nome, preco_praticado, markup_desejado, unidades_por_caixa, desconto_caixa) values
  ('c0000000-0000-0000-0000-0000000000a1', 'c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000e1', 'Calda', 5.00, null, null, null),
  ('c0000000-0000-0000-0000-0000000000a2', 'c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000e1', 'Calda premium', 6.00, 2.5, 3, 1.00),
  ('c0000000-0000-0000-0000-0000000000a3', 'c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000e2', 'Com furo', 5.00, null, null, null);

-- v_ingrediente_custo_atual
select is((select custo_por_unidade from public.v_ingrediente_custo_atual where ingrediente_id = 'c0000000-0000-0000-0000-0000000000f1'),
  0.004::numeric, 'usa o preço mais recente que já vale (4,00/1000), ignorando o antigo e o futuro');
select ok((select custo_por_unidade is null and preco_embalagem is null from public.v_ingrediente_custo_atual where ingrediente_id = 'c0000000-0000-0000-0000-0000000000f2'),
  'ingrediente sem preço aparece na lista com custo NULL');

-- v_custo_fixo_unitario
select results_eq($$ select custo_fixo_mensal, custo_fixo_por_unidade from public.v_custo_fixo_unitario where confeitaria_id = 'c0000000-0000-0000-0000-000000000001' $$,
  $$ values (10::numeric, 1::numeric) $$, 'custo fixo: 50 × 20% = 10/mês; ÷ 10 un = 1,00/un');
insert into public.confeitaria (id, nome, producao_mensal_estimada) values ('c0000000-0000-0000-0000-000000000002', 'Sem custos', 10);
select results_eq($$ select custo_fixo_mensal, custo_fixo_por_unidade from public.v_custo_fixo_unitario where confeitaria_id = 'c0000000-0000-0000-0000-000000000002' $$,
  $$ values (0::numeric, 0::numeric) $$, 'confeitaria sem custos fixos -> 0 (não NULL)');

-- v_receita_custo
select results_eq($$ select custo_receita, custo_por_unidade, qtd_ingredientes::int from public.v_receita_custo where receita_id = 'c0000000-0000-0000-0000-0000000000e1' $$,
  $$ values (2::numeric, 0.2::numeric, 1) $$, 'receita: 500 g × 0,004 = 2,00; ÷ 10 = 0,20');
select results_eq($$ select custo_receita, custo_por_unidade, qtd_ingredientes_sem_preco::int from public.v_receita_custo where receita_id = 'c0000000-0000-0000-0000-0000000000e2' $$,
  $$ values (null::numeric, null::numeric, 1) $$, 'ingrediente sem preço -> custo NULL (nunca subestimar em silêncio) e contador = 1');
select results_eq($$ select custo_receita, qtd_ingredientes::int from public.v_receita_custo where receita_id = 'c0000000-0000-0000-0000-0000000000e3' $$,
  $$ values (0::numeric, 0) $$, 'receita sem ingredientes -> custo 0');
select is((select rendimento_usado from public.v_receita_custo where receita_id = 'c0000000-0000-0000-0000-0000000000e4'),
  3::numeric, 'por peso tem prioridade sobre o informado e arredonda para baixo: floor(100/30) = 3, não 99');

-- v_produto_preco
-- Calda: custo total = 0,20 + 0 + 0 + 1,00 = 1,20; markup padrão 100% -> sugerido 2,40
select results_eq($$ select custo_total, markup_aplicado::numeric, preco_sugerido, lucro_por_unidade from public.v_produto_preco where produto_id = 'c0000000-0000-0000-0000-0000000000a1' $$,
  $$ values (1.2::numeric, 1::numeric, 2.4::numeric, 3.8::numeric) $$, 'markup NULL no produto usa o padrão da confeitaria');
select is((select markup_aplicado::numeric from public.v_produto_preco where produto_id = 'c0000000-0000-0000-0000-0000000000a2'),
  2.5::numeric, 'markup desejado preenchido tem prioridade sobre o padrão');
select is((select preco_sugerido from public.v_produto_preco where produto_id = 'c0000000-0000-0000-0000-0000000000a2'),
  4.2::numeric, 'sugerido com markup 250%: 1,20 × 3,5 = 4,20');
select is((select preco_cartao from public.v_produto_preco where produto_id = 'c0000000-0000-0000-0000-0000000000a1'),
  5.00 / 0.95, 'preço no cartão = 5,00 ÷ (1 − 5%), sem arredondar');
select ok((select preco_caixa is null and custo_caixa is null and markup_caixa is null from public.v_produto_preco where produto_id = 'c0000000-0000-0000-0000-0000000000a1'),
  'produto sem caixa -> colunas de caixa NULL');
select results_eq($$ select preco_caixa, custo_caixa from public.v_produto_preco where produto_id = 'c0000000-0000-0000-0000-0000000000a2' $$,
  $$ values (17::numeric, 3.6::numeric) $$, 'caixa: 3 × 6,00 − 1,00 = 17,00; custo 3 × 1,20 = 3,60');
select ok((select custo_total is null and preco_sugerido is null and markup_real is null from public.v_produto_preco where produto_id = 'c0000000-0000-0000-0000-0000000000a3'),
  'produto cuja receita tem ingrediente sem preço -> custos e sugerido NULL, sem erro');

-- custo total zero: tudo grátis -> markup real indefinido (NULL), sem erro de divisão
delete from public.custo_fixo where confeitaria_id = 'c0000000-0000-0000-0000-000000000001';
insert into public.produto (id, confeitaria_id, receita_id, nome, preco_praticado, unidades_por_caixa, desconto_caixa) values
  ('c0000000-0000-0000-0000-0000000000a4', 'c0000000-0000-0000-0000-000000000001', 'c0000000-0000-0000-0000-0000000000e3', 'Grátis', 1.00, 2, 0);
select is((select custo_total from public.v_produto_preco where produto_id = 'c0000000-0000-0000-0000-0000000000a4'),
  0::numeric, 'custo total pode ser 0');
select lives_ok($$ select markup_real, markup_caixa from public.v_produto_preco $$, 'custo total 0 não gera erro de divisão');
select ok((select markup_real is null and markup_caixa is null from public.v_produto_preco where produto_id = 'c0000000-0000-0000-0000-0000000000a4'),
  'custo total 0 -> markup real e da caixa NULL (indefinido)');

select * from finish();
rollback;
