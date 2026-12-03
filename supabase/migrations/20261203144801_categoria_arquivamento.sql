-- =====================================================================================
-- Migration — categoria passa a arquivar em vez de apagar (Fase 2, decisão D4)
-- =====================================================================================
-- Motivo de negócio: apagar uma categoria quebraria o histórico (receitas que a usam) e, sem
-- arquivar, o nome dela ficaria preso para sempre. Com `arquivado_em` a dona "tira da lista"
-- sem perder nada, e pode reaproveitar o nome numa categoria nova. É o mesmo desenho que
-- ingrediente, receita e produto já têm.
--
-- Conceitos de banco:
-- * ÍNDICE ÚNICO PARCIAL: `create unique index ... where <condição>` só indexa as linhas que
--   cumprem a condição. A regra "não repete" passa a valer só entre categorias ATIVAS
--   (arquivado_em is null). Categorias arquivadas ficam fora do índice, então duas arquivadas
--   com o mesmo nome convivem em paz.
-- * `drop index` basta para remover a regra antiga: `categoria_nome_unico` foi criado com
--   CREATE UNIQUE INDEX, não com ADD CONSTRAINT, então não existe uma constraint ligada a ele
--   (se existisse, seria preciso `alter table ... drop constraint`).
-- * ADD COLUMN sem DEFAULT preenche as linhas existentes com NULL. Aqui NULL significa "ativa",
--   então toda categoria que já existe continua ativa, sem UPDATE nenhum.
-- * Restaurar (voltar arquivado_em para NULL) é um UPDATE que faz a linha ENTRAR no índice
--   parcial. Se já houver uma ativa com o mesmo nome (sem diferenciar maiúsculas, por causa do
--   lower(nome)), o Postgres recusa com 23505. A tela da Fase 4 precisa tratar esse erro.
--
-- Esta migration NÃO mexe em grant nem em policy de categoria: isso vem junto das policies dos
-- cadastros (plano 02-04), onde `arquivado_em` entra na lista de colunas editáveis.
-- =====================================================================================

alter table public.categoria add column arquivado_em timestamptz;

comment on column public.categoria.arquivado_em is
  'NULL = ativa. Preenchido = arquivada (tirada da lista sem apagar). O nome é único só entre as ativas.';

-- Substitui a regra antiga (nome único em todas as linhas) pela nova (só entre as ativas).
drop index public.categoria_nome_unico;

create unique index categoria_nome_unico_ativo
  on public.categoria (confeitaria_id, lower(nome))
  where arquivado_em is null;
