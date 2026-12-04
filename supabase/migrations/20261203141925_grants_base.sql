-- =====================================================================================
-- Migration — grants_base: a camada de baixo da defesa em profundidade (Fase 2, plano 02-02)
-- =====================================================================================
-- Fecha os achados A1 (TRUNCATE), A2 (visitante com DML), A7 (MAINTAIN / LOCK TABLE) e A8
-- (funções chamáveis como RPC) da auditoria 004, e deixa os objetos FUTUROS já nascendo fechados.
--
-- Conceitos de banco (estude este bloco):
--
-- * PRIVILÉGIO (GRANT) x LINHA (RLS). São duas portas em sequência. A primeira pergunta "este
--   papel pode tentar este comando nesta tabela/coluna?" (GRANT). Se sim, a segunda pergunta
--   "em quais linhas?" (policies de RLS). Se a primeira porta nega, o erro é 42501 e a policy
--   nem é consultada.
--
-- * Por que o RLS não cobre TRUNCATE (A1). O RLS filtra LINHAS; TRUNCATE esvazia a tabela inteira
--   sem olhar linha nenhuma (e também não dispara triggers de linha). Uma policy perfeita não o
--   impede. Só o privilégio TRUNCATE impede. O Supabase concede TRUNCATE a anon e authenticated
--   por padrão em toda tabela nova; precisamos tirar.
--
-- * MAINTAIN (A7). Privilégio novo do PostgreSQL 17 (letra "m" no ACL; faz parte de ALL). Inclui
--   VACUUM, ANALYZE, REINDEX, CLUSTER, REFRESH MATERIALIZED VIEW e LOCK TABLE em qualquer modo.
--   LOCK TABLE ... ACCESS EXCLUSIVE trava todas as leituras e escritas da tabela até o fim da
--   transação: uma negação de serviço barata. No PG17 esse LOCK exige UPDATE, DELETE, TRUNCATE
--   ou MAINTAIN no nível da TABELA. (Privilégio por coluna não vale para LOCK.)
--
-- * NÃO revogamos INSERT/UPDATE/DELETE de tabela do authenticated aqui, de propósito. Um
--   `revoke ... on tabela` também apaga os grants por COLUNA que a migration de cada assunto
--   concedeu (ex.: os de `ingrediente`, plano 02-01). Cada tabela recebe a sua matriz exata
--   (revoke all + grant por coluna) na migration do próprio assunto, planos 02-03 a 02-06.
--
-- * ALTER DEFAULT PRIVILEGES. Os privilégios acima só alcançam objetos que JÁ existem. Para os
--   futuros, o Postgres consulta uma lista de "privilégios padrão" por papel criador e por
--   schema. As migrations rodam como `postgres`, então é o padrão de `postgres` em `public` que
--   importa. O Supabase deixa essa lista dando tudo a anon, authenticated e service_role: sem
--   mexer nela, toda tabela criada por uma migration futura nasceria aberta para o visitante.
--   (O padrão de `supabase_admin` não é nosso: ele vale para objetos que as extensões criam.)
--
-- * EXECUTE de funções e o pseudo-papel PUBLIC. Toda função nova nasce com EXECUTE para PUBLIC
--   (= todos os papéis). Em `public`, o PostgREST transforma função em RPC (/rest/v1/rpc/nome)
--   para quem tiver EXECUTE (A8). Detalhe importante: o EXECUTE de PUBLIC só some se o
--   `alter default privileges ... revoke execute on functions from public` for GLOBAL (sem
--   "in schema"): um padrão por schema é SOMADO ao global, não o substitui. É a recomendação
--   da documentação de hardening do Supabase. Função de TRIGGER não precisa de EXECUTE para o
--   papel que dispara o trigger (a checagem é só no CREATE TRIGGER), então tirar é seguro.
--
-- * service_role NÃO é tocado (decisão fixa da fase, OQ10): é a chave de admin/ferramentas
--   (BYPASSRLS), usada só no servidor e pelos testes locais. Nunca vai ao navegador.
--
-- * A partir daqui, cada migration de assunto concede só o que precisa. Grants explícitos
--   deixam o banco local e o Supabase Cloud iguais, mesmo que os padrões da nuvem sejam outros.
-- =====================================================================================

-- 1) Visitante (anon): nenhum privilégio em nenhuma tabela ou view já existente (A2, D7).
--    A chave anon é pública; quem está na internet a tem. Só o login muda o papel.
revoke all on all tables in schema public from anon;

-- 2) Logada (authenticated): sem os privilégios que ignoram o RLS (TRUNCATE, MAINTAIN) ou que
--    não servem para nada aqui (REFERENCES permite criar FK apontando para a tabela; TRIGGER
--    permite criar trigger nela). "all tables" inclui as views.
revoke truncate, references, trigger, maintain on all tables in schema public from authenticated;

-- 3) Views: só leitura. Uma view simples é "atualizável" no Postgres: sem esta revogação,
--    INSERT/UPDATE/DELETE na view chegariam à tabela por baixo (e, com security_invoker, ainda
--    passariam pelo RLS dela, mas não há motivo para existir o caminho).
--    Lista explícita (e não "all tables") para não tocar nas tabelas, que têm matriz própria.
revoke all on public.v_ingrediente_custo_atual from authenticated;
revoke all on public.v_custo_fixo_unitario     from authenticated;
revoke all on public.v_receita_custo           from authenticated;
revoke all on public.v_produto_preco           from authenticated;
grant select on public.v_ingrediente_custo_atual to authenticated;
grant select on public.v_custo_fixo_unitario     to authenticated;
grant select on public.v_receita_custo           to authenticated;
grant select on public.v_produto_preco           to authenticated;

-- 4) Sequências: nenhuma tabela usa sequência hoje (os ids são gen_random_uuid()), mas as
--    padrão do Supabase daria USAGE/UPDATE (nextval/setval) a quem fosse logada.
revoke all on all sequences in schema public from anon, authenticated;

-- 5) Funções já existentes em public: ninguém da API as executa (A8). A função de trigger
--    public.impedir_troca_de_confeitaria() continua disparando normalmente.
revoke execute on all functions in schema public from public, anon, authenticated;

-- 6) Objetos FUTUROS criados por postgres (o papel das migrations).
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
-- GLOBAL (sem "in schema"): é o único que remove o EXECUTE de PUBLIC em função nova (ver acima).
alter default privileges for role postgres revoke execute on functions from public;
