-- GABARITO DA PLANILHA V1 (seções 3 e 9 do ESCOPO; tabela do prompt da Fase 1).
-- Lê os dados do seed.sql ("Minha Confeitaria"). Compara com round(valor, 2): o banco calcula
-- sem arredondar e o arredondamento acontece só aqui, como aconteceria na tela.
-- Markups em fração arredondada a 2 casas (105% = 1,05).
-- Se algo divergir: a FÓRMULA está errada. Nunca afrouxar este teste.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

-- o seed carregou a planilha inteira
select results_eq(
  $$ select
       (select count(*) from public.ingrediente         where confeitaria_id = '00000000-0000-0000-0000-00000000000a')::int,
       (select count(*) from public.receita             where confeitaria_id = '00000000-0000-0000-0000-00000000000a')::int,
       (select count(*) from public.receita_ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a')::int,
       (select count(*) from public.produto             where confeitaria_id = '00000000-0000-0000-0000-00000000000a')::int $$,
  $$ values (14, 6, 30, 6) $$,
  'seed: 14 ingredientes, 6 receitas, 30 linhas de composição, 6 produtos');

select results_eq(
  $$ select round(custo_fixo_mensal, 2), round(custo_fixo_por_unidade, 2)
     from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  $$ values (68.00, 0.34) $$,
  'custo fixo mensal 68,00 e por unidade 0,34');

select is(
  (select rendimento_usado from public.v_receita_custo
   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  28::numeric,
  'Brigadeiro Tradicional: rendimento usado = floor(510 / 18) = 28');

select is(
  (select round(custo_total, 4) from public.v_produto_preco
   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  2.0760,
  'sem arredondar no meio: custo total exato 2,07595… (4 casas = 2,0760)');

select is(
  (select round(preco_sugerido, 2) from public.v_produto_preco
   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  4.15,
  'sugerido = 4,15 (e não 4,16, que sairia se o custo fosse arredondado para 2,08 antes de multiplicar)');

-- uma linha por produto, colunas na ordem da tabela do gabarito:
-- custo receita | custo/un | custo total | sugerido | lucro/un | markup real | cartão | preço caixa | custo caixa | markup caixa
create temporary view gabarito_calculado as
select nome,
       round(custo_receita, 2)              as custo_receita,
       round(custo_receita_por_unidade, 2)  as custo_un,
       round(custo_total, 2)                as custo_total,
       round(preco_sugerido, 2)             as sugerido,
       round(lucro_por_unidade, 2)          as lucro_un,
       round(markup_real, 2)                as markup_real,
       round(preco_cartao, 2)               as cartao,
       round(preco_caixa, 2)                as preco_caixa,
       round(custo_caixa, 2)                as custo_caixa,
       round(markup_caixa, 2)               as markup_caixa
from public.v_produto_preco
where confeitaria_id = '00000000-0000-0000-0000-00000000000a';

select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Brigadeiro Tradicional' $$,
  $$ values (20.61, 0.74, 2.08, 4.15, 2.17, 1.05, 4.40, 16.00, 8.30, 0.93) $$, 'gabarito: Brigadeiro Tradicional');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Beijinho' $$,
  $$ values (10.91, 0.36, 1.70, 3.41, 2.05, 1.20, 3.89, 14.50, 6.81, 1.13) $$, 'gabarito: Beijinho');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Brigadeiro de Ninho' $$,
  $$ values (11.87, 0.40, 1.74, 3.47, 2.76, 1.59, 4.66, 16.00, 6.94, 1.30) $$, 'gabarito: Brigadeiro de Ninho');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Brigadeiro de Maracujá' $$,
  $$ values (11.47, 0.46, 1.80, 3.60, 2.70, 1.50, 4.66, 17.00, 7.20, 1.36) $$, 'gabarito: Brigadeiro de Maracujá');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Brownie Tradicional' $$,
  $$ values (14.92, 1.24, 2.98, 5.97, 5.02, 1.68, 8.29, 14.00, 5.97, 1.35) $$, 'gabarito: Brownie Tradicional');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Brownie Recheado' $$,
  $$ values (35.29, 2.94, 4.68, 9.36, 7.32, 1.56, 12.44, 22.00, 9.36, 1.35) $$, 'gabarito: Brownie Recheado');

-- markup aplicado: todos os produtos do seed têm markup_desejado vazio -> usam o padrão (100%)
select is((select count(*)::int from public.v_produto_preco
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and markup_desejado is null and markup_aplicado = 1),
  6, 'os 6 produtos sem markup próprio usam o markup padrão de 100%');

-- isolamento nos cálculos: a B tem "Ovo" com outro preço; o custo da A não pode usar o da B
select is((select round(custo_por_unidade, 6) from public.v_ingrediente_custo_atual
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Ovo'),
  round(32.00 / 30, 6), 'Ovo da A custa 32,00/30 (o Ovo da B, 9,00/12, não interfere)');

select * from finish();
rollback;
