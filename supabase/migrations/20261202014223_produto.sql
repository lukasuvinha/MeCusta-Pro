-- =====================================================================================
-- Migration 6 — produto (aba Precificação)
-- =====================================================================================
-- O produto é o que se vende: uma receita + embalagem + mão de obra + preço praticado.
-- Custo total, preço sugerido, lucro, markup real, preço no cartão e caixa são CALCULADOS
-- na view v_produto_preco, nunca gravados aqui (fonte única da verdade).
--
-- Caixa opcional (D5): unidades_por_caixa e desconto_caixa os dois NULL = "não vende em caixa".
-- =====================================================================================

create table public.produto (
  id                  uuid primary key default gen_random_uuid(),
  confeitaria_id      uuid not null references public.confeitaria (id) on delete restrict,
  receita_id          uuid not null,
  nome                public.nome_curto not null,
  custo_embalagem     public.dinheiro not null default 0,
  custo_mao_de_obra   public.dinheiro not null default 0,
  -- NULL = usa o markup_padrao da confeitaria.
  markup_desejado     public.markup,
  preco_praticado     public.dinheiro not null,
  unidades_por_caixa  integer,
  desconto_caixa      public.dinheiro,
  arquivado_em        timestamptz,
  criado_em           timestamptz not null default now(),

  constraint produto_confeitaria_id_id_key unique (confeitaria_id, id),
  -- RESTRICT: receita usada em produto não pode ser apagada (caso 8).
  constraint produto_receita_fk
    foreign key (confeitaria_id, receita_id)
    references public.receita (confeitaria_id, id) on delete restrict,

  constraint produto_unidades_por_caixa_positiva check (unidades_por_caixa > 0),
  constraint produto_caixa_completa check ((unidades_por_caixa is null) = (desconto_caixa is null)),
  -- Desconto maior que o valor da caixa daria preço da caixa negativo (A18).
  constraint produto_desconto_caixa_ate_o_preco check (desconto_caixa <= unidades_por_caixa * preco_praticado)
);

create unique index produto_nome_unico_ativo
  on public.produto (confeitaria_id, lower(nome))
  where arquivado_em is null;

create index produto_receita_idx on public.produto (confeitaria_id, receita_id);

comment on table public.produto is 'Produto vendido. Valores calculados ficam na view v_produto_preco.';
comment on column public.produto.markup_desejado is 'Markup próprio (1 = 100%). NULL = usa o markup padrão da confeitaria.';

alter table public.produto enable row level security;

create trigger produto_confeitaria_imutavel
  before update of confeitaria_id on public.produto
  for each row execute function public.impedir_troca_de_confeitaria();
