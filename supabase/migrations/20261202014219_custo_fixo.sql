-- =====================================================================================
-- Migration 5 — custo_fixo (aba Custos Fixos)
-- =====================================================================================
-- Contas da casa (energia, gás, internet, aluguel) e a parte que cabe à confeitaria.
-- Custo fixo mensal = Σ (valor_mensal × percentual_confeitaria); dividido pela produção
-- estimada vira o custo fixo por unidade (view v_custo_fixo_unitario).
--
-- Sem arquivado_em e sem UNIQUE (confeitaria_id, id): nenhuma tabela aponta para custo_fixo,
-- então apagar uma linha não quebra nada (as vendas da Fase 6 guardam o custo em snapshot).
-- =====================================================================================

create table public.custo_fixo (
  id                      uuid primary key default gen_random_uuid(),
  confeitaria_id          uuid not null references public.confeitaria (id) on delete restrict,
  nome                    public.nome_curto not null,
  -- >= 0: aluguel 0,00 é válido (está na planilha).
  valor_mensal            public.dinheiro not null,
  -- Fração 0..1 (0,3 = 30% da conta de gás é da confeitaria).
  percentual_confeitaria  public.fracao not null,
  criado_em               timestamptz not null default now()
);

create unique index custo_fixo_nome_unico on public.custo_fixo (confeitaria_id, lower(nome));

comment on table public.custo_fixo is 'Conta mensal da casa e a fração dela que é custo da confeitaria.';

alter table public.custo_fixo enable row level security;

create trigger custo_fixo_confeitaria_imutavel
  before update of confeitaria_id on public.custo_fixo
  for each row execute function public.impedir_troca_de_confeitaria();
