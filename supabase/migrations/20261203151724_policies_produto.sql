-- =====================================================================================
-- Migration — grants por coluna e policies de produto (Fase 2, plano 02-05)
-- =====================================================================================
-- Um assunto só: a aba Precificação (o que se vende: receita + embalagem + mão de obra + preço).
-- O custo total, o preço sugerido e o lucro NÃO moram aqui: são calculados em `v_produto_preco`.
--
-- Produto só ARQUIVA, não apaga (D4):
-- * As vendas da Fase 6 vão apontar para o produto (FK com RESTRICT) e o histórico de preço de
--   um produto vendido precisa continuar legível. Sem o grant de DELETE o erro é claro (42501)
--   e não depende de haver venda apontando. Arquivar = preencher `arquivado_em`; o nome fica
--   livre para outro produto ativo (índice único parcial).
--
-- `receita_id` NÃO é editável (decisão 9):
-- * A receita define o custo do produto. Trocá-la reescreveria, em silêncio, o custo e o lucro
--   de tudo que o produto já mostrou; é "outro produto". Quem errou a receita cria um produto
--   novo e arquiva este. O `receita_id` entra só no INSERT.
-- * Também fora do UPDATE: `id`, `criado_em` e `confeitaria_id` (D7).
-- * Fora do INSERT: `id`, `criado_em` (A6, A10) e `arquivado_em` (o produto nasce ativo).
--
-- Conceitos de banco:
-- * GRANT x RLS, duas portas em sequência (privilégio por coluna, depois policy por linha).
-- * Ligação cruzada (caso 3): a FK COMPOSTA (confeitaria_id, receita_id) da Fase 1 impede um
--   produto da B de apontar para uma receita da A. A policy confere o dono da linha nova; a FK
--   confere que a receita tem o MESMO dono. As duas juntas fecham o caso.
-- * Forma única da policy (D1): subconsulta direta em `membro` com (select auth.uid()).
-- =====================================================================================

revoke all on public.produto from anon, authenticated;
grant select on public.produto to authenticated;
grant insert (confeitaria_id, receita_id, nome, custo_embalagem, custo_mao_de_obra,
              markup_desejado, preco_praticado, unidades_por_caixa, desconto_caixa)
  on public.produto to authenticated;
-- UPDATE: tudo que é cadastro, mais o arquivamento. Nunca receita_id (decisão 9), id,
-- confeitaria_id nem criado_em. Os CHECKs da Fase 1 (caixa completa, desconto <= valor da caixa)
-- continuam valendo depois do grant.
grant update (nome, custo_embalagem, custo_mao_de_obra, markup_desejado, preco_praticado,
              unidades_por_caixa, desconto_caixa, arquivado_em)
  on public.produto to authenticated;
-- Sem DELETE (D4): produto arquiva.

create policy produto_select on public.produto
  for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy produto_insert on public.produto
  for insert to authenticated
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy produto_update on public.produto
  for update to authenticated
  using      (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())))
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));
