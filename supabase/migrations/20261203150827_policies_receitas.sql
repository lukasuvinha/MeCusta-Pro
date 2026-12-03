-- =====================================================================================
-- Migration — grants por coluna e policies de categoria, receita e receita_ingrediente (Fase 2, plano 02-04)
-- =====================================================================================
-- Um assunto só: a aba Receitas (a cadeia categoria -> receita -> composição), como a migration
-- 4 da Fase 1 que criou as três tabelas. Cada tabela recebe a sua matriz exata: GRANT por
-- coluna + policies, na mesma migration.
--
-- O que apaga e o que arquiva (D4):
-- * `categoria` e `receita` NÃO têm DELETE para ninguém do app. Elas arquivam (`arquivado_em`):
--   apagar perderia o histórico (produtos e vendas apontam para receitas) e a FK com RESTRICT
--   recusaria de qualquer forma quando houvesse uso. Sem o grant, o erro é claro (42501) e não
--   depende de haver filho apontando.
-- * `receita_ingrediente` (a composição) TEM DELETE: ela é PARTE da receita, nada aponta para
--   ela, e "tirar o ingrediente X da receita" é exatamente apagar a linha. É a única tabela
--   desta migration com policy de DELETE.
--
-- Por que a composição só deixa editar `quantidade`:
-- * A chave primária da linha é (receita_id, ingrediente_id). Trocar a receita ou o ingrediente
--   de uma linha existente não é "corrigir", é OUTRA linha: apaga-se esta e cria-se a nova
--   (decisão 9). Também fora: `confeitaria_id` (dono) e `criado_em` (histórico).
--
-- Conceitos de banco:
-- * GRANT x RLS, duas portas em sequência. O GRANT pergunta "este papel pode tentar este
--   comando, nesta coluna?"; se não, 42501 e a policy nem é consultada. A policy pergunta
--   "em quais linhas?". Linha escondida pelo RLS em UPDATE/DELETE não dá erro: afeta 0 linhas.
-- * Privilégio de tabela e de coluna se SOMAM. Por isso o `revoke all` vem primeiro em cada
--   tabela: se o papel ainda tivesse UPDATE na tabela inteira, `grant update (coluna)` não
--   restringiria nada.
-- * USING x WITH CHECK:
--     USING      = quais linhas JÁ EXISTENTES a usuária pode mirar (SELECT, UPDATE, DELETE);
--     WITH CHECK = como a linha PODE FICAR depois do INSERT/UPDATE.
--   O UPDATE usa os dois. O DELETE só tem USING: não existe "linha depois" para conferir.
-- * Ligação cruzada (caso 3): quem impede uma composição da B de apontar para uma receita ou
--   ingrediente da A são as FKs COMPOSTAS da Fase 1, (confeitaria_id, receita_id) e
--   (confeitaria_id, ingrediente_id). A policy confere o dono da linha nova; a FK confere que
--   os pais têm o MESMO dono. As duas juntas fecham o caso.
-- * Forma única da policy (D1): subconsulta direta em `membro` com (select auth.uid()), sem
--   função SECURITY DEFINER. O `(select ...)` faz o Postgres avaliar auth.uid() uma vez por
--   consulta, não uma vez por linha.
-- =====================================================================================

-- ------------------------------- categoria -------------------------------
revoke all on public.categoria from anon, authenticated;
grant select on public.categoria to authenticated;
-- INSERT sem `id` (A10: escolher o id vira oráculo de UUID alheio) e sem `criado_em` (A6).
-- `arquivado_em` fora: categoria nasce ativa.
grant insert (confeitaria_id, nome) on public.categoria to authenticated;
-- UPDATE: renomear e arquivar/restaurar (coluna criada na migration categoria_arquivamento).
-- Restaurar com o nome já em uso por uma ativa dá 23505 (índice único parcial); a tela trata.
grant update (nome, arquivado_em) on public.categoria to authenticated;
-- Sem DELETE (D4): categoria arquiva.

create policy categoria_select on public.categoria
  for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy categoria_insert on public.categoria
  for insert to authenticated
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy categoria_update on public.categoria
  for update to authenticated
  using      (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())))
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

-- -------------------------------- receita --------------------------------
revoke all on public.receita from anon, authenticated;
grant select on public.receita to authenticated;
-- INSERT: o cadastro da receita (categoria, nome e rendimento por peso OU informado).
-- Sem id, criado_em nem arquivado_em: a receita nasce ativa e com id gerado pelo banco.
grant insert (confeitaria_id, categoria_id, nome, massa_pronta_g, peso_por_doce_g, rendimento_informado)
  on public.receita to authenticated;
-- UPDATE: tudo que é cadastro, mais o arquivamento. Nunca id, confeitaria_id nem criado_em.
-- Os CHECKs da Fase 1 (rendimento > 0, massa >= peso, tem algum rendimento) continuam valendo
-- depois do grant: valor absurdo atravessa a porta do privilégio e bate na constraint (23514).
grant update (categoria_id, nome, massa_pronta_g, peso_por_doce_g, rendimento_informado, arquivado_em)
  on public.receita to authenticated;
-- Sem DELETE (D4): receita arquiva.

create policy receita_select on public.receita
  for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy receita_insert on public.receita
  for insert to authenticated
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy receita_update on public.receita
  for update to authenticated
  using      (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())))
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

-- --------------------------- receita_ingrediente ---------------------------
revoke all on public.receita_ingrediente from anon, authenticated;
grant select on public.receita_ingrediente to authenticated;
-- INSERT: a linha nova da composição ("esta receita usa X deste ingrediente"). Sem criado_em (A6).
grant insert (confeitaria_id, receita_id, ingrediente_id, quantidade) on public.receita_ingrediente to authenticated;
-- UPDATE: só a quantidade (ver o cabeçalho: trocar receita ou ingrediente é outra linha).
grant update (quantidade) on public.receita_ingrediente to authenticated;
-- DELETE de tabela: tirar o ingrediente da receita. Só as linhas que a policy deixar enxergar.
grant delete on public.receita_ingrediente to authenticated;

create policy receita_ingrediente_select on public.receita_ingrediente
  for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy receita_ingrediente_insert on public.receita_ingrediente
  for insert to authenticated
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy receita_ingrediente_update on public.receita_ingrediente
  for update to authenticated
  using      (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())))
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

-- DELETE tem só USING: define quais linhas a usuária pode apagar. Sem esta policy o RLS negaria
-- o comando mesmo com o grant. Quem não é membro não enxerga a linha e o DELETE afeta 0 linhas.
create policy receita_ingrediente_delete on public.receita_ingrediente
  for delete to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));
