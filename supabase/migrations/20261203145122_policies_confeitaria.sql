-- =====================================================================================
-- Migration — grants por coluna e policies de confeitaria (Fase 2, decisões D3, D7, D11)
-- =====================================================================================
-- `confeitaria` é o INQUILINO (tenant): todas as outras tabelas apontam para ela por
-- `confeitaria_id`. Por isso aqui a policy compara o próprio `id` com os vínculos da usuária
-- em `membro` (nas outras tabelas a comparação é `confeitaria_id in (...)`).
--
-- O que a dona pode (e o que ninguém pode):
-- * LER a própria confeitaria (e, se tiver vínculo em mais de uma, todas elas: D11).
-- * ALTERAR só 5 colunas: nome, markup_padrao, taxa_cartao, producao_mensal_estimada e
--   meta_lucro_mensal (D7). `id` e `criado_em` nunca (A6): trocar o id soltaria os filhos,
--   e criado_em é histórico.
-- * NÃO CRIAR e NÃO APAGAR (D3): a confeitaria nasce com o convite, feito pelo admin pelo
--   Studio/CLI (que usam postgres, não o papel `authenticated`). Sem INSERT no grant, o caso 5
--   (criar confeitarias em massa) e o A4 da auditoria 004 ficam fechados também no banco,
--   não só pela tela de cadastro fechado.
--
-- Conceitos:
-- * Duas portas em sequência: GRANT (posso tentar? em quais colunas?) e depois RLS (em quais
--   linhas?). Sem o grant, o erro é 42501 e a policy nem é consultada; com o grant e sem linha
--   visível, o UPDATE/DELETE "dá certo" afetando 0 linhas.
-- * Privilégio de tabela e de coluna se SOMAM: `grant update (nome)` não restringe nada se a
--   tabela inteira já tem UPDATE. Por isso o `revoke all` vem primeiro.
-- * USING x WITH CHECK: USING escolhe as linhas que a usuária pode mirar; WITH CHECK confere
--   como a linha fica depois do UPDATE. Aqui os dois têm o mesmo predicado. Como `id` não é
--   editável, o WITH CHECK é cinto de segurança (defesa em profundidade), não a barreira principal.
-- * Sem policy de INSERT nem de DELETE: com RLS ligado e nenhuma policy para o comando, o
--   comando é negado. Somado ao grant ausente, são duas camadas dizendo "não".
-- =====================================================================================

-- Zera o que authenticated tinha (o padrão do Supabase dá tudo) e concede só a matriz abaixo.
-- O anon já está sem nada desde a migration grants_base.
revoke all on public.confeitaria from anon, authenticated;

-- Leitura: todas as colunas, mas só das linhas que a policy deixar.
grant select on public.confeitaria to authenticated;

-- UPDATE só nas 5 colunas de configuração (D7).
grant update (nome, markup_padrao, taxa_cartao, producao_mensal_estimada, meta_lucro_mensal)
  on public.confeitaria to authenticated;

-- Forma única das policies do projeto (D1): subconsulta direta em `membro` com (select auth.uid()),
-- sem função SECURITY DEFINER. O `(select auth.uid())` entre parênteses faz o Postgres avaliar
-- a função uma vez por consulta, e não uma vez por linha.
create policy confeitaria_select on public.confeitaria
  for select to authenticated
  using (id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy confeitaria_update on public.confeitaria
  for update to authenticated
  using      (id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())))
  with check (id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));
