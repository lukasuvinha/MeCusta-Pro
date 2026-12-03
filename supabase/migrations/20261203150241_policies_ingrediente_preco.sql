-- =====================================================================================
-- Migration — grants por coluna e policies de ingrediente_preco (Fase 2, plano 02-04)
-- =====================================================================================
-- `ingrediente_preco` é o HISTÓRICO de preço de cada ingrediente: uma linha por compra ou
-- reajuste, e o preço que vale hoje é o mais recente com `vigente_desde <= now()`. É dado da
-- confeitaria como qualquer outro (tem `confeitaria_id`), então segue a mesma forma de policy
-- do `ingrediente`: a linha só é visível/alterável por quem é membro da confeitaria dela.
--
-- O que a dona pode e o que não pode (decisões D5, D7 e 9 do plano):
-- * LER todos os preços da própria confeitaria.
-- * LANÇAR preço novo (INSERT) informando ingrediente, quantidade, preço e a data de vigência.
--   Sem `id` e sem `criado_em`: se a usuária escolhesse o id, a resposta do banco ("já existe"
--   x "criado") viraria um oráculo para descobrir ids de outras confeitarias (A10).
-- * CORRIGIR o valor (UPDATE de `qtd_embalagem` e `preco_embalagem`): D5 diz que preço é editável
--   para consertar erro de digitação. O registro imutável de cada correção chega no plano 02-06.
-- * NÃO MUDAR `vigente_desde` nem `ingrediente_id` (colunas ESTRUTURAIS, decisão 9). A data
--   decide QUAL preço vale hoje: mudá-la reescreve o histórico (vira um preço do passado como se
--   fosse atual, ou o contrário). O ingrediente decide A QUEM o preço pertence: mudá-lo move o
--   preço para outro produto. Quem lançou na data errada lança outro preço com a data certa.
-- * NÃO APAGAR (sem DELETE): o histórico não some. Corrigir é editar o valor, não remover a linha.
--
-- Conceitos de banco:
-- * GRANT x RLS, duas portas em sequência. O GRANT pergunta "este papel pode tentar este
--   comando nesta coluna?"; se não, erro 42501 e a policy nem é consultada. A policy (RLS)
--   pergunta "em quais linhas?". Aqui as duas dizem não, cada uma para o seu motivo.
-- * Privilégio de tabela e de coluna se SOMAM. Por isso o `revoke all` vem primeiro: se o
--   papel ainda tivesse UPDATE na tabela inteira, o `grant update (colunas)` não restringiria nada.
-- * Ligação cruzada (caso 3): quem impede um preço da B apontar para um ingrediente da A não é
--   a policy, é a FK COMPOSTA da Fase 1 (confeitaria_id, ingrediente_id) -> ingrediente
--   (confeitaria_id, id). Mesmo com WITH CHECK passando, o par inexistente dá 23503.
-- * USING x WITH CHECK: USING escolhe as linhas já existentes que a usuária pode mirar (SELECT,
--   UPDATE); WITH CHECK confere como a linha fica depois do INSERT/UPDATE. O UPDATE usa os dois.
-- * Forma única da policy (D1): subconsulta direta em `membro` com (select auth.uid()), sem
--   função SECURITY DEFINER; o `(select ...)` faz o Postgres avaliar auth.uid() uma vez por
--   consulta, não uma vez por linha.
-- =====================================================================================

-- Começa do zero: some o privilégio de tabela inteira herdado do padrão do Supabase.
-- (Para o anon já não sobrou nada desde a migration grants_base; repetir aqui é inofensivo e
-- deixa a matriz desta tabela legível num arquivo só.)
revoke all on public.ingrediente_preco from anon, authenticated;

-- Leitura: todas as colunas, só das linhas que a policy deixar.
grant select on public.ingrediente_preco to authenticated;

-- INSERT: lista fechada de colunas. `vigente_desde` entra porque lançar "reajuste agendado"
-- (data futura, D6) é parte do uso normal; o que a usuária não faz depois é mudá-la.
grant insert (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
  on public.ingrediente_preco to authenticated;

-- UPDATE: só o valor. Nunca id, confeitaria_id, ingrediente_id, vigente_desde nem criado_em.
grant update (qtd_embalagem, preco_embalagem) on public.ingrediente_preco to authenticated;

-- Sem DELETE: o histórico de preço não se apaga.

create policy ingrediente_preco_select on public.ingrediente_preco
  for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy ingrediente_preco_insert on public.ingrediente_preco
  for insert to authenticated
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create policy ingrediente_preco_update on public.ingrediente_preco
  for update to authenticated
  using      (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())))
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));
