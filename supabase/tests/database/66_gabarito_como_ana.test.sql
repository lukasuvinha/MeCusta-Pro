-- =====================================================================================
-- 66_gabarito_como_ana — o gabarito da planilha lido COMO A DONA, pelas views sob RLS (Fase 2, plano 02-08)
-- =====================================================================================
-- O 60_gabarito confere os 13 números da planilha como "postgres", que tem BYPASSRLS: ele prova que a
-- FÓRMULA está certa, mas não que a dona enxerga o mesmo número. Este arquivo repete as mesmas 13
-- asserções, com os MESMOS valores, depois de virar a Ana (papel `authenticated` + JWT com o id dela).
-- Aí o resultado passa por GRANT, por RLS das tabelas de baixo e por `security_invoker` das views.
--
-- A régua: o gabarito é a régua do projeto. Se um número bater no 60 e NÃO bater aqui, o problema é a
-- policy (filtrando demais, ou a Ana sem vínculo) ou a view (sem security_invoker), NUNCA o número.
-- Não mude valor esperado deste arquivo para "fazer passar".
--
-- Depois, o caso de abuso 12 (views): como a Bia (dona da B) e como o Caio (logado, sem confeitaria), cada
-- uma das 5 views de public, filtrada pela confeitaria A, tem de devolver 0 linhas. View sem
-- `security_invoker` roda com os direitos do dono (postgres, BYPASSRLS) e devolveria a A inteira.
-- Há um controle positivo para a Bia: ela vê a PRÓPRIA B pela view (senão "0 linhas da A" poderia ser
-- só view quebrada ou vazia).
--
-- Conceito: papel (role) + claims. `tests.autenticar_como` faz o que o PostgREST faz em cada requisição:
-- guarda o JWT numa variável de sessão (auth.uid() lê o "sub") e troca para o papel `authenticated`.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- ---- preparação como postgres: usuárias e vínculos (Ana->A, Bia->B, Caio sem vínculo) ----
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
select tests.criar_usuaria('caio@exemplo.test', 'cccccccc-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

-- ======================= Ana (dona da A): as 13 asserções do 60_gabarito =======================
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');

-- a dona enxerga a planilha inteira (contagens iguais às do 60, que lê como postgres)
select results_eq(
  $$ select
       (select count(*) from public.ingrediente         where confeitaria_id = '00000000-0000-0000-0000-00000000000a')::int,
       (select count(*) from public.receita             where confeitaria_id = '00000000-0000-0000-0000-00000000000a')::int,
       (select count(*) from public.receita_ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a')::int,
       (select count(*) from public.produto             where confeitaria_id = '00000000-0000-0000-0000-00000000000a')::int $$,
  $$ values (14, 6, 30, 6) $$,
  'como Ana: 14 ingredientes, 6 receitas, 30 linhas de composição, 6 produtos');

select results_eq(
  $$ select round(custo_fixo_mensal, 2), round(custo_fixo_por_unidade, 2)
     from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  $$ values (68.00, 0.34) $$,
  'como Ana: custo fixo mensal 68,00 e por unidade 0,34');

select is(
  (select rendimento_usado from public.v_receita_custo
   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  28::numeric,
  'como Ana: Brigadeiro Tradicional: rendimento usado = floor(510 / 18) = 28');

select is(
  (select round(custo_total, 4) from public.v_produto_preco
   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  2.0760,
  'como Ana: sem arredondar no meio: custo total exato 2,07595… (4 casas = 2,0760)');

select is(
  (select round(preco_sugerido, 2) from public.v_produto_preco
   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  4.15,
  'como Ana: sugerido = 4,15 (e não 4,16, que sairia se o custo fosse arredondado antes de multiplicar)');

-- Mesma view temporária do 60. O papel authenticated pode criar objeto temporário (privilégio TEMP do banco)
-- e a view é dele; as views de baixo são security_invoker, então a leitura continua passando pelo RLS da Ana.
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
  $$ values (20.61, 0.74, 2.08, 4.15, 2.17, 1.05, 4.40, 16.00, 8.30, 0.93) $$, 'como Ana, gabarito: Brigadeiro Tradicional');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Beijinho' $$,
  $$ values (10.91, 0.36, 1.70, 3.41, 2.05, 1.20, 3.89, 14.50, 6.81, 1.13) $$, 'como Ana, gabarito: Beijinho');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Brigadeiro de Ninho' $$,
  $$ values (11.87, 0.40, 1.74, 3.47, 2.76, 1.59, 4.66, 16.00, 6.94, 1.30) $$, 'como Ana, gabarito: Brigadeiro de Ninho');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Brigadeiro de Maracujá' $$,
  $$ values (11.47, 0.46, 1.80, 3.60, 2.70, 1.50, 4.66, 17.00, 7.20, 1.36) $$, 'como Ana, gabarito: Brigadeiro de Maracujá');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Brownie Tradicional' $$,
  $$ values (14.92, 1.24, 2.98, 5.97, 5.02, 1.68, 8.29, 14.00, 5.97, 1.35) $$, 'como Ana, gabarito: Brownie Tradicional');
select results_eq($$ select custo_receita, custo_un, custo_total, sugerido, lucro_un, markup_real, cartao, preco_caixa, custo_caixa, markup_caixa
                     from gabarito_calculado where nome = 'Brownie Recheado' $$,
  $$ values (35.29, 2.94, 4.68, 9.36, 7.32, 1.56, 12.44, 22.00, 9.36, 1.35) $$, 'como Ana, gabarito: Brownie Recheado');

select is((select count(*)::int from public.v_produto_preco
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and markup_desejado is null and markup_aplicado = 1),
  6, 'como Ana: os 6 produtos sem markup próprio usam o markup padrão de 100%');

select is((select round(custo_por_unidade, 6) from public.v_ingrediente_custo_atual
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Ovo'),
  round(32.00 / 30, 6), 'como Ana: Ovo da A custa 32,00/30 (o Ovo da B, 9,00/12, não interfere)');

-- view de impacto (02-06) lida como Ana: só a A, e o Leite condensado afeta 5 receitas e 5 produtos
select results_eq(
  $$ select qtd_receitas::int, qtd_produtos::int from public.v_ingrediente_impacto where nome = 'Leite condensado' $$,
  $$ values (5, 5) $$,
  'como Ana: v_ingrediente_impacto mostra Leite condensado com 5 receitas e 5 produtos');
select is_empty(
  $$ select 1 from public.v_ingrediente_impacto where confeitaria_id <> '00000000-0000-0000-0000-00000000000a' $$,
  'como Ana: v_ingrediente_impacto não tem nenhuma linha fora da A (caso 12)');
select tests.sair();

-- ======================= Bia (dona da B): as 5 views, filtradas pela A =======================
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');
select is_empty($$ select 1 from public.v_ingrediente_custo_atual where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Bia lê 0 linhas da A em v_ingrediente_custo_atual');
select is_empty($$ select 1 from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Bia lê 0 linhas da A em v_custo_fixo_unitario');
select is_empty($$ select 1 from public.v_receita_custo where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Bia lê 0 linhas da A em v_receita_custo');
select is_empty($$ select 1 from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Bia lê 0 linhas da A em v_produto_preco');
select is_empty($$ select 1 from public.v_ingrediente_impacto where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Bia lê 0 linhas da A em v_ingrediente_impacto');
-- Sem filtro algum: tudo o que a Bia lê em qualquer view é da B (nenhuma linha da A escapa por "select *").
select is_empty(
  $$ select 1 from public.v_ingrediente_custo_atual where confeitaria_id <> '00000000-0000-0000-0000-00000000000b'
     union all select 1 from public.v_custo_fixo_unitario where confeitaria_id <> '00000000-0000-0000-0000-00000000000b'
     union all select 1 from public.v_receita_custo       where confeitaria_id <> '00000000-0000-0000-0000-00000000000b'
     union all select 1 from public.v_produto_preco       where confeitaria_id <> '00000000-0000-0000-0000-00000000000b'
     union all select 1 from public.v_ingrediente_impacto where confeitaria_id <> '00000000-0000-0000-0000-00000000000b' $$,
  'caso 12: sem filtro algum, as 5 views só devolvem linhas da B para a Bia');
-- Controle positivo: a Bia enxerga o custo fixo da PRÓPRIA B (o seed dá custo fixo à B). Sem isto, os
-- "0 linhas" acima poderiam ser só uma view quebrada para todo mundo.
select cmp_ok((select count(*)::int from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000b'),
  '>=', 1, 'controle: Bia lê a própria B em v_custo_fixo_unitario (a view funciona para ela)');
select tests.sair();

-- ======================= Caio (logado, SEM vínculo): as 5 views, filtradas pela A =======================
select tests.autenticar_como('cccccccc-0000-0000-0000-000000000001');
select is_empty($$ select 1 from public.v_ingrediente_custo_atual where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Caio lê 0 linhas da A em v_ingrediente_custo_atual');
select is_empty($$ select 1 from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Caio lê 0 linhas da A em v_custo_fixo_unitario');
select is_empty($$ select 1 from public.v_receita_custo where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Caio lê 0 linhas da A em v_receita_custo');
select is_empty($$ select 1 from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Caio lê 0 linhas da A em v_produto_preco');
select is_empty($$ select 1 from public.v_ingrediente_impacto where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 12: Caio lê 0 linhas da A em v_ingrediente_impacto');
select is_empty(
  $$ select 1 from public.v_ingrediente_custo_atual
     union all select 1 from public.v_custo_fixo_unitario
     union all select 1 from public.v_receita_custo
     union all select 1 from public.v_produto_preco
     union all select 1 from public.v_ingrediente_impacto $$,
  'caso 12: sem vínculo, Caio não lê nenhuma linha em nenhuma das 5 views (nem da B)');
select tests.sair();

-- Controle de que o isolamento acima não é "o seed sumiu": de volta como postgres, as views têm dados da A.
select isnt_empty($$ select 1 from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'controle: como postgres (BYPASSRLS), a view v_produto_preco tem os produtos da A');

select * from finish();
rollback;
