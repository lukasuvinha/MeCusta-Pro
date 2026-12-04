-- =====================================================================================
-- Migration — grants por coluna e policies de custo_fixo (Fase 2, plano 02-05)
-- =====================================================================================
-- Um assunto só: a aba Custos Fixos (contas da casa e a fração delas que é da confeitaria).
--
-- Custo fixo PODE ser apagado (D4):
-- * Nada aponta para `custo_fixo`: nenhuma FK de outra tabela chega nele, e as vendas da Fase 6
--   guardam o custo em snapshot (cópia dos números no momento da venda). Apagar uma conta não
--   quebra histórico algum, então "arquivar" seria só trabalho a mais. É a mesma lógica da
--   composição da receita (`receita_ingrediente`), a outra tabela com DELETE.
-- * Efeito esperado de apagar: `v_custo_fixo_unitario` passa a somar uma conta a menos, e o
--   preço sugerido dos produtos muda na hora (a view recalcula a cada leitura).
--
-- Colunas editáveis: nome, valor_mensal e percentual_confeitaria. `id`, `criado_em` e
-- `confeitaria_id` são estruturais (D7): trocar o dono "doaria" a conta para outra confeitaria.
--
-- Conceitos de banco:
-- * GRANT x RLS, duas portas em sequência. O GRANT pergunta "este papel pode tentar este
--   comando, nesta coluna?"; se não, 42501 e a policy nem é consultada. A policy pergunta
--   "em quais linhas?". Linha escondida pelo RLS em UPDATE/DELETE não dá erro: afeta 0 linhas.
-- * Privilégio de tabela e de coluna se SOMAM. Por isso o `revoke all` vem primeiro: se o
--   papel ainda tivesse UPDATE na tabela inteira, `grant update (coluna)` não restringiria nada.
-- * USING x WITH CHECK:
--     USING      = quais linhas JÁ EXISTENTES a usuária pode mirar (SELECT, UPDATE, DELETE);
--     WITH CHECK = como a linha PODE FICAR depois do INSERT/UPDATE.
--   O DELETE só tem USING: não existe "linha depois" para conferir.
-- * Forma única da policy (D1): subconsulta direta em `membro` com (select auth.uid()), sem
--   função SECURITY DEFINER. O `(select ...)` faz o Postgres avaliar auth.uid() uma vez por
--   consulta, não uma vez por linha.
-- =====================================================================================

revoke all on public.custo_fixo from anon, authenticated;
grant select on public.custo_fixo to authenticated;
-- INSERT sem `id` (A10: escolher o id vira oráculo de UUID alheio) e sem `criado_em` (A6).
grant insert (confeitaria_id, nome, valor_mensal, percentual_confeitaria) on public.custo_fixo to authenticated;
-- UPDATE: o que é cadastro. Os domínios da Fase 1 (dinheiro >= 0, fração entre 0 e 1) continuam
-- valendo depois do grant: valor absurdo atravessa a porta do privilégio e bate na constraint (23514).
grant update (nome, valor_mensal, percentual_confeitaria) on public.custo_fixo to authenticated;
-- DELETE de tabela (D4): só as linhas que a policy de DELETE deixar enxergar.
grant delete on public.custo_fixo to authenticated;

create policy custo_fixo_select on public.custo_fixo
  for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy custo_fixo_insert on public.custo_fixo
  for insert to authenticated
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy custo_fixo_update on public.custo_fixo
  for update to authenticated
  using      (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())))
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

-- DELETE tem só USING. Sem esta policy o RLS negaria o comando mesmo com o grant. Quem não é
-- membro não enxerga a linha e o DELETE afeta 0 linhas (sem erro).
create policy custo_fixo_delete on public.custo_fixo
  for delete to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));
