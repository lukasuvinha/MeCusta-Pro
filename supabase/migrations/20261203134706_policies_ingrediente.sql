-- =====================================================================================
-- Migration — grants por coluna e policies de ingrediente (Fase 2, tracer)
-- =====================================================================================
-- Primeira tabela de negócio a receber isolamento por confeitaria. A mesma receita será
-- repetida nas outras tabelas (planos seguintes): GRANT por coluna + policies, juntos.
--
-- Conceitos:
-- * Duas camadas de defesa, avaliadas nesta ordem:
--     1) GRANT: quem pode fazer SELECT/INSERT/UPDATE/DELETE, e em QUAIS COLUNAS;
--     2) RLS: em quais LINHAS (policies).
--   Se o GRANT falha, o erro é 42501 (permission denied) e a policy nem é consultada.
-- * Privilégio de tabela x de coluna é ADITIVO: se authenticated tem INSERT na tabela inteira,
--   um `grant insert (nome)` não restringe nada. Por isso REVOGAMOS tudo antes e só depois
--   concedemos coluna por coluna.
-- * USING x WITH CHECK:
--     USING      = quais linhas JÁ EXISTENTES a usuária enxerga/pode mirar (SELECT, UPDATE, DELETE);
--     WITH CHECK = como a linha PODE FICAR depois do INSERT/UPDATE.
--   No UPDATE usamos os dois: ela só mira linhas da própria confeitaria (USING) e o resultado
--   continua sendo da própria confeitaria (WITH CHECK).
-- * Forma única da policy (D1): subconsulta direta em `membro` com (select auth.uid()), sem
--   função SECURITY DEFINER. Todas as tabelas usam exatamente esta forma.
-- * O anon (visitante) NÃO é tocado aqui: a migration "grants_base" do plano seguinte fecha o
--   visitante em todas as tabelas de uma vez.
-- =====================================================================================

-- Começa do zero para authenticated: some o privilégio de tabela inteira herdado do padrão do Supabase.
revoke all on public.ingrediente from authenticated;

-- Leitura: a coluna toda, mas só das linhas que a policy deixar.
grant select on public.ingrediente to authenticated;

-- INSERT: sem `id` e sem `criado_em` (A6/A10). Se a usuária pudesse escolher o id, a resposta
-- do banco ("já existe" x "criado") viraria um oráculo para descobrir ids de outras confeitarias.
-- Sem o privilégio na coluna, o erro é 42501 antes de qualquer checagem de chave.
-- `arquivado_em` fica de fora: ingrediente nasce ativo.
grant insert (confeitaria_id, nome, unidade, observacoes) on public.ingrediente to authenticated;

-- UPDATE: nunca id, confeitaria_id nem criado_em (A6). Também não `unidade` (decisão 8):
-- trocar g por un depois de haver receitas reprecificaria todas elas com a quantidade errada;
-- quem errou a unidade arquiva o ingrediente e cria outro.
grant update (nome, observacoes, arquivado_em) on public.ingrediente to authenticated;

-- Sem DELETE (D4): ingrediente não se apaga, se arquiva (arquivado_em).

create policy ingrediente_select on public.ingrediente
  for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy ingrediente_insert on public.ingrediente
  for insert to authenticated
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy ingrediente_update on public.ingrediente
  for update to authenticated
  using      (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())))
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));
