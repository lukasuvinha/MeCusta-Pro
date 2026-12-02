-- =====================================================================================
-- Migration 3 — ingrediente e ingrediente_preco (aba Ingredientes, com histórico)
-- =====================================================================================
-- Conceitos:
-- * FOREIGN KEY (FK): "esta coluna aponta para uma linha que existe em outra tabela".
--   ON DELETE RESTRICT = não deixa apagar o pai enquanto houver filhos (caso de abuso 8).
-- * UNIQUE (confeitaria_id, id): parece redundante (id já é único), mas é OBRIGATÓRIO para
--   que outra tabela possa ter uma FK composta apontando para o PAR (confeitaria_id, id).
--   Uma FK só pode referenciar colunas cobertas por PRIMARY KEY ou UNIQUE.
-- * FK COMPOSTA: (confeitaria_id, ingrediente_id) -> ingrediente (confeitaria_id, id).
--   O preço só pode apontar para um ingrediente QUE TENHA O MESMO confeitaria_id. Ligação
--   cruzada entre confeitarias (caso 3) fica impossível no próprio banco.
-- * ÍNDICE ÚNICO PARCIAL: unicidade só entre as linhas que passam no WHERE. Aqui: nome único
--   entre ingredientes ATIVOS da mesma confeitaria, sem diferenciar maiúsculas (lower(nome)).
--   Arquivar "Leite condensado" e criar outro com o mesmo nome continua possível (D10).
-- =====================================================================================

create table public.ingrediente (
  id              uuid primary key default gen_random_uuid(),
  confeitaria_id  uuid not null references public.confeitaria (id) on delete restrict,
  nome            public.nome_curto not null,
  -- Unidades base (DECISOES): quem compra em kg converte no cadastro. Allowlist fechada.
  unidade         text not null,
  observacoes     public.texto_longo,
  -- NULL = ativo. Preenchido = "tirado da lista" sem apagar (receitas antigas continuam funcionando).
  arquivado_em    timestamptz,
  criado_em       timestamptz not null default now(),

  constraint ingrediente_unidade_valida check (unidade in ('g', 'ml', 'un')),
  constraint ingrediente_confeitaria_id_id_key unique (confeitaria_id, id)
);

create unique index ingrediente_nome_unico_ativo
  on public.ingrediente (confeitaria_id, lower(nome))
  where arquivado_em is null;

comment on table public.ingrediente is 'Ingrediente da confeitaria. Preço fica no histórico (ingrediente_preco).';
comment on column public.ingrediente.unidade is 'g, ml ou un. Todas as quantidades deste ingrediente usam esta unidade.';

alter table public.ingrediente enable row level security;

create trigger ingrediente_confeitaria_imutavel
  before update of confeitaria_id on public.ingrediente
  for each row execute function public.impedir_troca_de_confeitaria();

-- -------------------------------------------------------------------------------------
-- Histórico de preço: cada compra/reajuste é uma linha nova; o preço atual é o mais recente
-- com vigente_desde <= agora (D6: preço futuro = reajuste agendado, ainda não vale).
-- Substitui o "Atualizado em" manual da planilha.
-- -------------------------------------------------------------------------------------
create table public.ingrediente_preco (
  id               uuid primary key default gen_random_uuid(),
  confeitaria_id   uuid not null references public.confeitaria (id) on delete restrict,
  ingrediente_id   uuid not null,
  -- Divisor do custo por unidade: > 0 garantido pelo domínio quantidade (caso 6).
  qtd_embalagem    public.quantidade not null,
  -- >= 0: preço zero é aceito (brinde, doação).
  preco_embalagem  public.dinheiro not null,
  vigente_desde    timestamptz not null default now(),
  criado_em        timestamptz not null default now(),

  -- FK composta. ON DELETE CASCADE (D4): o histórico é PARTE do ingrediente. Se um ingrediente
  -- SEM USO for apagado, o histórico vai junto. Ingrediente em uso continua protegido pelo
  -- RESTRICT de receita_ingrediente.
  constraint ingrediente_preco_ingrediente_fk
    foreign key (confeitaria_id, ingrediente_id)
    references public.ingrediente (confeitaria_id, id) on delete cascade,
  -- Sem empate: "o preço mais recente" é sempre um só (A21). Também serve de índice para a view.
  constraint ingrediente_preco_sem_empate unique (ingrediente_id, vigente_desde)
);

-- Índice para a FK composta: o Postgres NÃO cria índice automático no lado "filho" da FK.
-- Sem ele, apagar um ingrediente obrigaria a varrer a tabela inteira de preços.
create index ingrediente_preco_ingrediente_idx on public.ingrediente_preco (confeitaria_id, ingrediente_id);

comment on table public.ingrediente_preco is 'Histórico de preços de embalagem. O vigente é o mais recente com vigente_desde <= now().';

alter table public.ingrediente_preco enable row level security;

create trigger ingrediente_preco_confeitaria_imutavel
  before update of confeitaria_id on public.ingrediente_preco
  for each row execute function public.impedir_troca_de_confeitaria();
