-- =====================================================================================
-- Migration 4 — categoria, receita e receita_ingrediente (abas Receitas e Composição)
-- =====================================================================================
-- Conceitos:
-- * Relação N:N (muitos-para-muitos): uma receita usa vários ingredientes e um ingrediente
--   aparece em várias receitas. Isso não cabe numa coluna; precisa de uma TABELA DE LIGAÇÃO
--   (receita_ingrediente), em que cada linha é "esta receita usa X deste ingrediente".
-- * PK COMPOSTA (receita_id, ingrediente_id): o mesmo ingrediente não aparece duas vezes na
--   mesma receita (a quantidade é somada numa linha só).
-- * A MESMA coluna confeitaria_id participa das DUAS FKs compostas da tabela de ligação.
--   Consequência: receita e ingrediente precisam ter o mesmo dono (caso de abuso 3).
-- * MATCH SIMPLE (padrão das FKs): se alguma coluna da FK for NULL, a FK não é checada.
--   Por isso receita.categoria_id pode ser NULL (receita sem categoria) mesmo com FK composta.
-- =====================================================================================

-- ---------------------------- categoria ----------------------------
create table public.categoria (
  id              uuid primary key default gen_random_uuid(),
  confeitaria_id  uuid not null references public.confeitaria (id) on delete restrict,
  nome            public.nome_curto not null,
  criado_em       timestamptz not null default now(),

  constraint categoria_confeitaria_id_id_key unique (confeitaria_id, id)
);

-- Categoria não tem arquivamento: unicidade vale para todas as linhas.
create unique index categoria_nome_unico on public.categoria (confeitaria_id, lower(nome));

comment on table public.categoria is 'Agrupamento de receitas (ex.: Brigadeiros, Brownies).';

alter table public.categoria enable row level security;

create trigger categoria_confeitaria_imutavel
  before update of confeitaria_id on public.categoria
  for each row execute function public.impedir_troca_de_confeitaria();

-- ---------------------------- receita ----------------------------
create table public.receita (
  id                    uuid primary key default gen_random_uuid(),
  confeitaria_id        uuid not null references public.confeitaria (id) on delete restrict,
  categoria_id          uuid,
  nome                  public.nome_curto not null,
  -- Rendimento por peso: massa pronta ÷ peso de cada doce, arredondado para baixo.
  massa_pronta_g        public.quantidade,
  peso_por_doce_g       public.quantidade,
  -- Rendimento informado: usado quando não há massa e peso.
  rendimento_informado  integer,
  arquivado_em          timestamptz,
  criado_em             timestamptz not null default now(),

  constraint receita_confeitaria_id_id_key unique (confeitaria_id, id),
  constraint receita_categoria_fk
    foreign key (confeitaria_id, categoria_id)
    references public.categoria (confeitaria_id, id) on delete restrict,

  constraint receita_rendimento_informado_positivo check (rendimento_informado > 0),
  -- Os dois ou nenhum: só massa (ou só peso) não permite calcular nada e confundiria a regra.
  constraint receita_massa_e_peso_juntos check ((massa_pronta_g is null) = (peso_por_doce_g is null)),
  -- massa < peso daria floor(massa/peso) = 0 -> divisão por zero no custo por unidade (A15).
  -- Quando os dois são NULL, a comparação dá NULL e o CHECK aceita (NULL não é falso).
  constraint receita_massa_maior_ou_igual_peso check (massa_pronta_g >= peso_por_doce_g),
  -- Precisa ter algum rendimento. Se tiver os dois tipos, vale o por peso (igual à planilha).
  constraint receita_tem_rendimento check (massa_pronta_g is not null or rendimento_informado is not null)
);

create unique index receita_nome_unico_ativo
  on public.receita (confeitaria_id, lower(nome))
  where arquivado_em is null;

create index receita_categoria_idx on public.receita (confeitaria_id, categoria_id);

comment on table public.receita is 'Receita. Rendimento por peso (massa e peso) tem prioridade sobre o informado.';

alter table public.receita enable row level security;

create trigger receita_confeitaria_imutavel
  before update of confeitaria_id on public.receita
  for each row execute function public.impedir_troca_de_confeitaria();

-- ---------------------------- receita_ingrediente (N:N) ----------------------------
create table public.receita_ingrediente (
  confeitaria_id  uuid not null references public.confeitaria (id) on delete restrict,
  receita_id      uuid not null,
  ingrediente_id  uuid not null,
  -- Na unidade do ingrediente (g, ml ou un). > 0 pelo domínio.
  quantidade      public.quantidade not null,
  criado_em       timestamptz not null default now(),

  constraint receita_ingrediente_pkey primary key (receita_id, ingrediente_id),
  -- CASCADE (D4): a composição é PARTE da receita. Apagar uma receita sem uso leva a composição junto.
  constraint receita_ingrediente_receita_fk
    foreign key (confeitaria_id, receita_id)
    references public.receita (confeitaria_id, id) on delete cascade,
  -- RESTRICT: ingrediente usado em alguma receita não pode ser apagado (caso 8). Arquive.
  constraint receita_ingrediente_ingrediente_fk
    foreign key (confeitaria_id, ingrediente_id)
    references public.ingrediente (confeitaria_id, id) on delete restrict
);

-- A PK (receita_id, ingrediente_id) já serve buscas por receita. Este índice serve o lado do
-- ingrediente: checar o RESTRICT e responder "em quais receitas este ingrediente aparece?".
create index receita_ingrediente_ingrediente_idx on public.receita_ingrediente (confeitaria_id, ingrediente_id);

comment on table public.receita_ingrediente is 'Composição: quanto de cada ingrediente uma receita usa (na unidade do ingrediente).';

alter table public.receita_ingrediente enable row level security;

create trigger receita_ingrediente_confeitaria_imutavel
  before update of confeitaria_id on public.receita_ingrediente
  for each row execute function public.impedir_troca_de_confeitaria();
