-- =====================================================================================
-- Migration 7 — views de custo e preço (fórmulas da seção 3 do ESCOPO)
-- =====================================================================================
-- Conceitos:
-- * VIEW = uma consulta guardada com nome. Não guarda dados: cada SELECT na view recalcula
--   tudo a partir das tabelas. Por isso o custo nunca fica "desatualizado" (fonte única da verdade).
-- * security_invoker = true: a view roda com as permissões de QUEM CONSULTA. Sem isso, ela roda
--   com as permissões do DONO da view (o postgres, que ignora o RLS) e vazaria os dados de todas
--   as confeitarias pela API (caso de abuso 9).
-- * SEM ARREDONDAR: nenhuma conta aqui usa round() nem converte para numeric(x,y). numeric sem
--   precisão declarada guarda o resultado completo da divisão. Arredondar é trabalho da tela (D3).
-- * nullif(x, 0): devolve NULL se x for 0. Dividir por NULL dá NULL em vez de erro.
--   Usado onde o divisor PODE ser zero legitimamente (custo total 0 -> markup real "indefinido").
-- * Colunas explícitas (nada de select *): a view expõe exatamente o que foi decidido.
--   Uma coluna nova numa tabela não aparece sozinha na API.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- 1) Custo atual de cada ingrediente = preço vigente da embalagem ÷ quantidade da embalagem
-- -------------------------------------------------------------------------------------
-- LEFT JOIN LATERAL: para cada ingrediente, roda a subconsulta "o preço mais recente que já vale"
-- (order by ... desc limit 1). LATERAL permite à subconsulta enxergar a linha atual (i).
-- LEFT ... ON TRUE: ingrediente sem preço continua na lista, com colunas de preço NULL.
create view public.v_ingrediente_custo_atual
with (security_invoker = true) as
select
  i.confeitaria_id,
  i.id                                    as ingrediente_id,
  i.nome,
  i.unidade,
  i.arquivado_em,
  p.qtd_embalagem,
  p.preco_embalagem,
  p.vigente_desde,
  -- qtd_embalagem > 0 é garantido pelo domínio quantidade: não precisa de nullif.
  p.preco_embalagem / p.qtd_embalagem     as custo_por_unidade
from public.ingrediente i
left join lateral (
  select ip.qtd_embalagem, ip.preco_embalagem, ip.vigente_desde
  from public.ingrediente_preco ip
  where ip.confeitaria_id = i.confeitaria_id
    and ip.ingrediente_id = i.id
    and ip.vigente_desde <= now()          -- D6: preço com data futura ainda não vale
  order by ip.vigente_desde desc
  limit 1
) p on true;

comment on view public.v_ingrediente_custo_atual is
  'Preço vigente e custo por unidade (g/ml/un) de cada ingrediente. Sem preço -> colunas NULL.';

-- -------------------------------------------------------------------------------------
-- 2) Custo fixo: mensal = Σ (valor × %); por unidade = mensal ÷ produção estimada
-- -------------------------------------------------------------------------------------
-- GROUP BY c.id: uma linha por confeitaria. Como id é a PK, o Postgres sabe que as outras
-- colunas de c dependem dela (dependência funcional) e deixa usá-las sem pôr no GROUP BY.
-- coalesce(sum(...), 0): confeitaria sem nenhum custo fixo -> sum() de zero linhas é NULL; vira 0.
create view public.v_custo_fixo_unitario
with (security_invoker = true) as
select
  c.id                                                                   as confeitaria_id,
  c.producao_mensal_estimada,
  coalesce(sum(cf.valor_mensal * cf.percentual_confeitaria), 0)          as custo_fixo_mensal,
  -- producao_mensal_estimada > 0 é garantido por CHECK.
  coalesce(sum(cf.valor_mensal * cf.percentual_confeitaria), 0)
    / c.producao_mensal_estimada                                         as custo_fixo_por_unidade
from public.confeitaria c
left join public.custo_fixo cf on cf.confeitaria_id = c.id
group by c.id;

comment on view public.v_custo_fixo_unitario is
  'Custo fixo mensal da confeitaria e o rateio por unidade produzida.';

-- -------------------------------------------------------------------------------------
-- 3) Custo da receita = Σ (quantidade × custo por unidade do ingrediente)
--    Rendimento usado = floor(massa ÷ peso) se houver massa e peso; senão o informado
--    Custo por unidade = custo da receita ÷ rendimento usado
-- -------------------------------------------------------------------------------------
-- CTE (with ... as): dá nome a um passo intermediário, para ler a consulta de cima para baixo.
-- count(*) filter (where ...): conta só as linhas que passam no filtro.
-- Ingrediente sem preço (D11/A17): sum() IGNORA nulos, então o custo sairia menor que o real
-- sem aviso. Por isso, se houver ao menos um ingrediente sem preço, custo_receita = NULL e a
-- coluna qtd_ingredientes_sem_preco explica o motivo. Receita sem ingredientes -> custo 0.
create view public.v_receita_custo
with (security_invoker = true) as
with composicao as (
  select
    ri.confeitaria_id,
    ri.receita_id,
    count(*)                                                as qtd_ingredientes,
    count(*) filter (where ic.custo_por_unidade is null)    as qtd_ingredientes_sem_preco,
    sum(ri.quantidade * ic.custo_por_unidade)               as soma_custos
  from public.receita_ingrediente ri
  join public.v_ingrediente_custo_atual ic
    on ic.confeitaria_id = ri.confeitaria_id
   and ic.ingrediente_id = ri.ingrediente_id
  group by ri.confeitaria_id, ri.receita_id
),
base as (
  select
    r.confeitaria_id,
    r.id                                          as receita_id,
    r.nome,
    r.categoria_id,
    r.arquivado_em,
    r.massa_pronta_g,
    r.peso_por_doce_g,
    r.rendimento_informado,
    -- floor = arredonda para BAIXO (510 ÷ 18 = 28,33 -> 28). Isto é regra de negócio (doces
    -- inteiros), não arredondamento de exibição. Fica numeric para não estourar integer.
    case
      when r.massa_pronta_g is not null and r.peso_por_doce_g is not null
        then floor(r.massa_pronta_g / r.peso_por_doce_g)
      else r.rendimento_informado
    end                                           as rendimento_usado,
    coalesce(c.qtd_ingredientes, 0)               as qtd_ingredientes,
    coalesce(c.qtd_ingredientes_sem_preco, 0)     as qtd_ingredientes_sem_preco,
    case
      when coalesce(c.qtd_ingredientes_sem_preco, 0) > 0 then null
      else coalesce(c.soma_custos, 0)
    end                                           as custo_receita
  from public.receita r
  left join composicao c
    on c.confeitaria_id = r.confeitaria_id
   and c.receita_id = r.id
)
select
  confeitaria_id,
  receita_id,
  nome,
  categoria_id,
  arquivado_em,
  massa_pronta_g,
  peso_por_doce_g,
  rendimento_informado,
  rendimento_usado,
  qtd_ingredientes,
  qtd_ingredientes_sem_preco,
  custo_receita,
  -- Os CHECKs da receita garantem rendimento_usado >= 1; o nullif é defesa extra.
  custo_receita / nullif(rendimento_usado, 0)     as custo_por_unidade
from base;

comment on view public.v_receita_custo is
  'Rendimento usado, custo da receita e custo por unidade. custo_receita NULL = falta preço de ingrediente.';

-- -------------------------------------------------------------------------------------
-- 4) Preço do produto (aba Precificação)
-- -------------------------------------------------------------------------------------
--   custo_total     = custo/un da receita + embalagem + mão de obra + custo fixo/un
--   markup_aplicado = markup_desejado ou, se NULL, markup_padrao da confeitaria
--   preco_sugerido  = custo_total × (1 + markup_aplicado)
--   lucro/un        = preço praticado − custo_total
--   markup_real     = lucro/un ÷ custo_total
--   preco_cartao    = preço praticado ÷ (1 − taxa do cartão)
--   preco_caixa     = un/caixa × preço praticado − desconto
--   custo_caixa     = un/caixa × custo_total
--   markup_caixa    = (preço caixa − custo caixa) ÷ custo caixa
create view public.v_produto_preco
with (security_invoker = true) as
with base as (
  select
    p.confeitaria_id,
    p.id                                                        as produto_id,
    p.nome,
    p.receita_id,
    p.arquivado_em,
    rc.custo_receita,
    rc.rendimento_usado,
    rc.custo_por_unidade                                        as custo_receita_por_unidade,
    p.custo_embalagem,
    p.custo_mao_de_obra,
    cfu.custo_fixo_por_unidade,
    rc.custo_por_unidade + p.custo_embalagem + p.custo_mao_de_obra
      + cfu.custo_fixo_por_unidade                              as custo_total,
    p.markup_desejado,
    coalesce(p.markup_desejado, c.markup_padrao)                as markup_aplicado,
    p.preco_praticado,
    c.taxa_cartao,
    p.unidades_por_caixa,
    p.desconto_caixa
  from public.produto p
  join public.confeitaria c
    on c.id = p.confeitaria_id
  join public.v_receita_custo rc
    on rc.confeitaria_id = p.confeitaria_id
   and rc.receita_id = p.receita_id
  join public.v_custo_fixo_unitario cfu
    on cfu.confeitaria_id = p.confeitaria_id
),
caixa as (
  select
    base.*,
    unidades_por_caixa * preco_praticado - desconto_caixa       as preco_caixa,
    unidades_por_caixa * custo_total                            as custo_caixa
  from base
)
select
  confeitaria_id,
  produto_id,
  nome,
  receita_id,
  arquivado_em,
  custo_receita,
  rendimento_usado,
  custo_receita_por_unidade,
  custo_embalagem,
  custo_mao_de_obra,
  custo_fixo_por_unidade,
  custo_total,
  markup_desejado,
  markup_aplicado,
  custo_total * (1 + markup_aplicado)                           as preco_sugerido,
  preco_praticado,
  preco_praticado - custo_total                                 as lucro_por_unidade,
  (preco_praticado - custo_total) / nullif(custo_total, 0)      as markup_real,
  -- taxa_cartao < 1 é garantido por CHECK na confeitaria.
  preco_praticado / (1 - taxa_cartao)                           as preco_cartao,
  unidades_por_caixa,
  desconto_caixa,
  preco_caixa,
  custo_caixa,
  (preco_caixa - custo_caixa) / nullif(custo_caixa, 0)          as markup_caixa
from caixa;

comment on view public.v_produto_preco is
  'Custo total, preço sugerido, lucro, markup real, preço no cartão e valores da caixa de cada produto. Sem arredondamento.';
