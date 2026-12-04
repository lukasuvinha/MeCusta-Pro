-- =====================================================================================
-- arquivado_em sem infinito (C1 da auditoria 013, Fase 2.1)
-- =====================================================================================
-- O problema: a dona arquiva um ingrediente, uma categoria, uma receita ou um produto preenchendo a coluna
-- `arquivado_em` (ela tem UPDATE nessa coluna). Nenhuma regra olhava o VALOR, então 'infinity' e '-infinity'
-- eram aceitos. É a mesma forma de dado ruim que o B5 fechou em `ingrediente_preco.vigente_desde`: uma
-- rotina futura do tipo "arquivados há mais de N dias" ou um relatório ordenado por data se comportaria de
-- forma estranha. É menos grave que o B5 porque é reversível (a dona desarquiva), por isso foi BAIXA.
--
-- A correção, igual à do B5 para o infinito (decisão do Lukas, 2026-12-04):
-- * Um CHECK por tabela: `isfinite(arquivado_em)`. Vale para QUALQUER papel (postgres e service_role
--   inclusive), porque não existe uso legítimo de data infinita, nem para o admin.
-- * `isfinite()` pode morar num CHECK porque é IMMUTABLE: dá sempre o mesmo resultado para o mesmo valor.
--   Um CHECK com now() não poderia (o resultado mudaria com o tempo, e restaurar um backup falharia).
-- * NULL continua significando "ativo": isfinite(NULL) dá NULL, e um CHECK só reprova quando a expressão
--   dá FALSE. Por isso não precisa escrever `arquivado_em is null or ...`.
-- * `alter table ... add constraint ... check` confere TODAS as linhas que já existem (a constraint nasce
--   validada). Se o seed tivesse um arquivado_em infinito, o `db reset` falharia aqui. Na nuvem vale o
--   mesmo no 1º `db push`: por isso o checklist de deploy da Fase 3 confere os dados antes.
--
-- O que esta migration NÃO faz (fora do pedido): não há teto de data nem trigger que fixa `now()`. Data finita
-- estranha (1970, ano 294276) continua aceita; o teste 19_arquivado_em caracteriza isso.
--
-- Ordem dos guardas num UPDATE da dona: GRANT da coluna -> USING da policy (a linha precisa ser dela) ->
-- trigger BEFORE -> WITH CHECK da policy -> CHECK da tabela. A Bia, dona de outra confeitaria, nem chega ao
-- CHECK: o USING já esconde a linha da A, o UPDATE afeta 0 linhas e nada vaza. A Ana, ao bater no CHECK,
-- recebe um DETAIL com a PRÓPRIA linha (dado que ela já pode ler), nunca dado de outra confeitaria.
-- =====================================================================================

alter table public.ingrediente add constraint ingrediente_arquivado_em_finito check (isfinite(arquivado_em));
alter table public.categoria   add constraint categoria_arquivado_em_finito   check (isfinite(arquivado_em));
alter table public.receita     add constraint receita_arquivado_em_finito     check (isfinite(arquivado_em));
alter table public.produto     add constraint produto_arquivado_em_finito     check (isfinite(arquivado_em));

comment on constraint ingrediente_arquivado_em_finito on public.ingrediente is
  'C1 (auditoria 013, Fase 2.1): arquivado_em nunca é infinity/-infinity, para nenhum papel. NULL = ativo.';
comment on constraint categoria_arquivado_em_finito on public.categoria is
  'C1 (auditoria 013, Fase 2.1): arquivado_em nunca é infinity/-infinity, para nenhum papel. NULL = ativa.';
comment on constraint receita_arquivado_em_finito on public.receita is
  'C1 (auditoria 013, Fase 2.1): arquivado_em nunca é infinity/-infinity, para nenhum papel. NULL = ativa.';
comment on constraint produto_arquivado_em_finito on public.produto is
  'C1 (auditoria 013, Fase 2.1): arquivado_em nunca é infinity/-infinity, para nenhum papel. NULL = ativo.';
