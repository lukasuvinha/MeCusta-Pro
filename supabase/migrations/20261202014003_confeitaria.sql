-- =====================================================================================
-- Migration 2 — confeitaria (a aba "Início" da planilha)
-- =====================================================================================
-- É o "inquilino" (tenant) do sistema: toda outra tabela de negócio aponta para cá via
-- confeitaria_id. Por isso ela mesma não tem confeitaria_id.
--
-- Conceitos:
-- * PRIMARY KEY (PK): identifica a linha; implica NOT NULL + UNIQUE + índice.
-- * uuid com gen_random_uuid(): id aleatório de 128 bits. Não é adivinhável (id 2 não fica
--   "ao lado" do id 1) e não revela quantas confeitarias existem (decisão D1).
-- * DEFAULT: valor usado quando o INSERT não informa a coluna.
-- * CHECK com nome (constraint xxx check ...): o nome aparece na mensagem de erro, o que
--   ajuda a descobrir qual regra foi violada.
-- =====================================================================================

create table public.confeitaria (
  id                        uuid primary key default gen_random_uuid(),
  nome                      public.nome_curto not null,
  -- 1 = 100%. Domínio markup: 0 a 10.
  markup_padrao             public.markup not null default 1,
  -- Fração (0,035 = 3,5%). Precisa ser < 1: o preço no cartão divide por (1 - taxa),
  -- e taxa = 1 seria divisão por zero (A16). O domínio fracao aceita 1; esta tabela restringe mais.
  taxa_cartao               public.fracao not null default 0,
  -- Divisor do custo fixo por unidade: > 0 (caso de abuso 6). integer porque são unidades inteiras.
  producao_mensal_estimada  integer not null,
  meta_lucro_mensal         public.dinheiro not null default 0,
  criado_em                 timestamptz not null default now(),

  constraint confeitaria_taxa_cartao_menor_que_1 check (taxa_cartao < 1),
  constraint confeitaria_producao_positiva       check (producao_mensal_estimada > 0)
);

comment on table public.confeitaria is 'Confeitaria (inquilino). Configurações da aba Início da planilha.';
comment on column public.confeitaria.markup_padrao is 'Markup usado quando o produto não tem markup próprio. 1 = 100%.';
comment on column public.confeitaria.taxa_cartao is 'Taxa da maquininha como fração (0,035 = 3,5%). Menor que 1.';

-- RLS ligado na mesma migration que cria a tabela (regra do projeto).
-- Sem nenhuma policy, ninguém além de papéis com BYPASSRLS (postgres, service_role) vê ou grava
-- linhas. As policies chegam na Fase 2.
alter table public.confeitaria enable row level security;
