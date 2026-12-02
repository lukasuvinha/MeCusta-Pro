-- =====================================================================================
-- 65_integracao — testes de INTEGRAÇÃO no banco: uma mudança na ponta (preço de um ingrediente,
-- arquivamento) atravessa todas as camadas até o preço sugerido do produto.
--
-- Diferença para os outros arquivos: os testes 10–14 olham UMA tabela; 50 olha cada view; 60 confere
-- o gabarito parado. Aqui o dado se move e conferimos o efeito em cascata:
--   ingrediente_preco → v_ingrediente_custo_atual → v_receita_custo → v_produto_preco
--
-- Base: seed.sql ("Minha Confeitaria", A). Roda como postgres (superusuário, ignora RLS): o alvo aqui é a
-- regra de cálculo; quem pode ver o quê pela API é testado em tests/integracao/ (Vitest + HTTP).
-- Tudo dentro de uma transação desfeita no fim (rollback): o seed volta intacto para os outros testes.
--
-- Números: o Leite condensado custa 6,79 a lata de 395 g e 5 das 6 receitas usam exatamente 1 lata.
-- Subir para 7,90 (+1,11) soma exatamente 1,11 ao custo dessas 5 receitas; o Brownie Tradicional
-- (que não usa) não pode mudar. No produto: + 1,11 ÷ rendimento no custo total e, com markup 100%,
-- o dobro disso no preço sugerido.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

-- Fotografia ANTES de qualquer mudança (tabelas temporárias somem no fim da transação).
create temp table antes_receita as
  select nome, custo_receita, rendimento_usado
  from public.v_receita_custo where confeitaria_id = '00000000-0000-0000-0000-00000000000a';
create temp table antes_produto as
  select nome, custo_total, preco_sugerido, markup_aplicado
  from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a';

-- Sanidade: o ponto de partida é o gabarito da planilha (60_gabarito confere o resto).
select results_eq(
  $$ select round(custo_total, 2), round(preco_sugerido, 2) from antes_produto where nome = 'Brigadeiro Tradicional' $$,
  $$ values (2.08, 4.15) $$,
  'ponto de partida = gabarito: Brigadeiro Tradicional custo 2,08 e sugerido 4,15');

-- ---------------------------------------------------------------------------------------
-- 1) Novo preço de ingrediente → custo da receita → custo do produto → preço sugerido
-- ---------------------------------------------------------------------------------------
insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
select i.confeitaria_id, i.id, 395, 7.90, now()
from public.ingrediente i
where i.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and i.nome = 'Leite condensado';

select is(
  (select count(*)::int from public.ingrediente_preco ip join public.ingrediente i on i.id = ip.ingrediente_id
   where i.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and i.nome = 'Leite condensado'),
  2,
  'preço novo NÃO apaga o antigo: o histórico do ingrediente tem 2 linhas');

select results_eq(
  $$ select preco_embalagem::numeric, custo_por_unidade = 7.90 / 395 from public.v_ingrediente_custo_atual
     where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Leite condensado' $$,
  $$ values (7.90::numeric, true) $$,
  'camada 1 (ingrediente): o custo atual passa a ser o preço mais recente (7,90 / 395 g)');

select is(
  (select count(*)::int from public.v_receita_custo d join antes_receita a using (nome)
   -- round(…, 10): 6,79 / 395 é dízima; o Postgres guarda a divisão com ~20 casas, então 6,79/395×395 vira
   -- 6,7899999…9 e a diferença fica em 1,11 − 10⁻²⁰. Dez casas ainda são 10⁸ vezes mais finas que 1 centavo.
   where d.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and round(d.custo_receita - a.custo_receita, 10) = 1.11),
  5,
  'camada 2 (receita): as 5 receitas que usam 1 lata ficaram exatamente 1,11 mais caras');

select is(
  (select d.custo_receita - a.custo_receita from public.v_receita_custo d join antes_receita a using (nome)
   where d.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and d.nome = 'Brownie Tradicional'),
  0::numeric,
  'camada 2 (receita): a receita que NÃO usa o ingrediente não mudou (sem vazamento)');

select is(
  (select count(*)::int
   from public.v_produto_preco d join antes_produto a using (nome) join antes_receita r using (nome)
   where d.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
     and round(d.custo_total - a.custo_total
               - case when nome = 'Brownie Tradicional' then 0 else 1.11 / r.rendimento_usado end, 12) = 0),
  6,
  'camada 3 (produto): custo total de cada um dos 6 produtos mudou exatamente 1,11 ÷ rendimento (ou 0)');

select is(
  (select count(*)::int
   from public.v_produto_preco d join antes_produto a using (nome)
   where d.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
     and round((d.preco_sugerido - a.preco_sugerido) - (d.custo_total - a.custo_total) * (1 + a.markup_aplicado), 12) = 0),
  6,
  'camada 4 (preço sugerido): variação = variação do custo × (1 + markup), nos 6 produtos');

select results_eq(
  $$ select round(custo_total, 2), round(preco_sugerido, 2) from public.v_produto_preco
     where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional' $$,
  $$ values (2.12, 4.23) $$,
  'ponta a ponta: Brigadeiro Tradicional vai de 2,08/4,15 para 2,12/4,23 (2,0760 + 1,11/28)');

-- Preço com data futura não vale ainda (D6), mesmo atravessando as camadas.
insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
select i.confeitaria_id, i.id, 395, 50.00, now() + interval '1 day'
from public.ingrediente i
where i.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and i.nome = 'Leite condensado';

select is(
  (select round(preco_sugerido, 2) from public.v_produto_preco
   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  4.23,
  'preço agendado para amanhã não chega ao preço sugerido de hoje');

-- ---------------------------------------------------------------------------------------
-- 2) Arquivar: some das listas (filtro arquivado_em is null), mas os cálculos não quebram
-- ---------------------------------------------------------------------------------------
create temp table antes_arquivar as
  select nome, custo_total, preco_sugerido
  from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a';

update public.ingrediente set arquivado_em = now()
where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Granulado';

select results_eq(
  $$ select count(*)::int, count(*) filter (where nome = 'Granulado')::int from public.v_ingrediente_custo_atual
     where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and arquivado_em is null $$,
  $$ values (13, 0) $$,
  'ingrediente arquivado sai da lista de ativos (14 → 13)');

select results_eq(
  $$ select qtd_ingredientes_sem_preco, custo_receita is not null from public.v_receita_custo
     where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional' $$,
  $$ values (0::bigint, true) $$,
  'receita que usa o ingrediente arquivado continua com preço de todos os itens (nada fica "sem preço")');

select is(
  (select count(*)::int from public.v_produto_preco d join antes_arquivar a using (nome)
   where d.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
     and d.custo_total = a.custo_total and d.preco_sugerido = a.preco_sugerido),
  6,
  'arquivar ingrediente não muda custo nem preço sugerido de nenhum dos 6 produtos');

update public.receita set arquivado_em = now()
where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brownie Tradicional';
update public.produto set arquivado_em = now()
where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brownie Tradicional';

select results_eq(
  $$ select (select count(*)::int from public.v_receita_custo
             where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and arquivado_em is null),
            (select count(*)::int from public.v_produto_preco
             where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and arquivado_em is null) $$,
  $$ values (5, 5) $$,
  'receita e produto arquivados saem das listas de ativos (6 → 5 cada)');

select isnt(
  (select preco_sugerido from public.v_produto_preco
   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brownie Tradicional'),
  null,
  'produto arquivado continua calculável (histórico e relatórios não quebram)');

-- ---------------------------------------------------------------------------------------
-- 3) Desfazer as mudanças de preço → o gabarito volta a bater, em todos os produtos
-- ---------------------------------------------------------------------------------------
delete from public.ingrediente_preco ip using public.ingrediente i
where ip.ingrediente_id = i.id and i.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
  and i.nome = 'Leite condensado' and ip.preco_embalagem in (7.90, 50.00);

select results_eq(
  $$ select round(custo_total, 2), round(preco_sugerido, 2) from public.v_produto_preco
     where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional' $$,
  $$ values (2.08, 4.15) $$,
  'sem o preço novo, o Brigadeiro Tradicional volta ao gabarito (2,08 / 4,15)');

select set_eq(
  $$ select nome, custo_total, preco_sugerido from public.v_produto_preco
     where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  $$ select nome, custo_total, preco_sugerido from antes_produto $$,
  'os 6 produtos voltam EXATAMENTE aos valores iniciais (mesmo com itens arquivados)');

select * from finish();
rollback;
