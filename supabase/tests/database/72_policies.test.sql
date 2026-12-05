-- =====================================================================================
-- 72_policies — meta-testes de policies e da matriz de grants por coluna (Fase 2, plano 02-05)
-- =====================================================================================
-- Os arquivos 73 a 77 provam, tabela por tabela, que a segurança FUNCIONA (ataques reais). Este
-- arquivo faz outra pergunta, ao CATÁLOGO do Postgres: "existe alguma policy ou grant FORA DA REGRA
-- do projeto?". Como consulta o catálogo (pg_policies, pg_class, has_column_privilege) em vez de
-- uma tabela específica, ele também vigia as tabelas que ainda vão nascer (02-06 em diante): quem
-- esquecer uma policy, escrever `using (true)` ou der `grant update` na tabela inteira derruba
-- este arquivo, mesmo sem ninguém ter escrito um teste de ataque para a tabela nova.
--
-- A regra vigiada (decisões D1, D4, D7 e armadilhas A2, A6, A10 da auditoria 004):
--   * toda tabela tem policy de SELECT, e TODA policy é `to authenticated` (nada para public/anon);
--   * nenhuma expressão sempre verdadeira; nenhuma policy `for all` (cada comando tem a sua);
--   * forma única: auth.uid() embrulhado em (select ...) e, fora `membro`, subconsulta em `membro`;
--   * nenhum INSERT/UPDATE de tabela inteira: só por coluna;
--   * id, criado_em e confeitaria_id nunca são atualizáveis; id e criado_em nunca são inseríveis;
--   * DELETE só existe onde a D4 manda (receita_ingrediente e custo_fixo), com policy correspondente.
--   * (plano 03-06, MFA) toda tabela tem a policy RESTRITIVA que exige aal2 de quem ativou o app autenticador.
--
-- Conceito: cada meta-teste é um `is_empty` sobre uma consulta que lista as VIOLAÇÕES. Se a regra
-- for quebrada, o diagnóstico do pgTAP já imprime QUAL tabela/policy escapou.
--
-- Como o Postgres mostra o `(select auth.uid())` no catálogo: reescrito como `( SELECT auth.uid() AS uid)`.
-- Esse é o texto procurado abaixo (conferido no banco local antes de escrever o teste).
--
-- Cada meta-teste tem um CONTROLE de que o universo olhado não está vazio: sem ele, um filtro errado
-- (schema trocado, relkind errado) faria todo teste "passar" por não encontrar nada.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

-- ---------------- controles: o universo olhado não está vazio ----------------
select cmp_ok((select count(*)::int from pg_policies where schemaname = 'public'),
  '>=', 20, 'controle: o meta-teste enxerga as policies de public (universo não vazio; só cresce)');
select cmp_ok((select count(*)::int from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'),
  '>=', 9, 'controle: o meta-teste enxerga as 9 tabelas de public (universo não vazio)');

-- ---------------- policies ----------------
-- Toda tabela tem ao menos uma policy de SELECT para {authenticated}. Sem ela ninguém lê a tabela
-- (RLS ligado + nenhuma policy = nega tudo), ou pior: a leitura vem de uma policy errada.
select is_empty(
  $$ select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and not exists (select 1 from pg_policies p
                       where p.schemaname = 'public' and p.tablename = c.relname
                         and p.cmd = 'SELECT' and p.roles = '{authenticated}') $$,
  'toda tabela de public tem policy de SELECT para {authenticated}');

-- Nenhuma policy para outro papel: `public` (todo mundo, o padrão quando se esquece o `to`) e `anon`
-- entram aqui. Esquecer o `to authenticated` é o furo A2: a policy valeria também para o visitante.
select is_empty(
  $$ select p.tablename || '.' || p.policyname || ' roles=' || p.roles::text
     from pg_policies p where p.schemaname = 'public' and p.roles <> '{authenticated}' $$,
  'A2: nenhuma policy de public vale para papel diferente de {authenticated} (nada para public nem anon)');

-- Expressão sempre verdadeira = RLS desligado na prática. pg_policies mostra `true` ou `(true)`.
select is_empty(
  $$ select p.tablename || '.' || p.policyname
     from pg_policies p where p.schemaname = 'public'
       and (lower(btrim(coalesce(p.qual, ''))) in ('true', '(true)')
            or lower(btrim(coalesce(p.with_check, ''))) in ('true', '(true)')) $$,
  'nenhuma policy tem USING ou WITH CHECK sempre verdadeiro');

-- `for all` cobre os 4 comandos numa policy só e esconde, por exemplo, um DELETE que ninguém concedeu.
-- A forma única é uma policy por comando.
select is_empty(
  $$ select p.tablename || '.' || p.policyname from pg_policies p
     where p.schemaname = 'public' and p.cmd = 'ALL' and p.permissive = 'PERMISSIVE' $$,
  'forma única: nenhuma policy PERMISSIVA "for all" (uma policy por comando; a restritiva do MFA é a exceção, conferida abaixo)');

-- auth.uid() sem o `(select ...)` é reavaliada a cada linha (lento) e foge do padrão. A consulta troca
-- o texto embrulhado por nada e vê se sobrou um `auth.uid()` solto; e exige o embrulhado em toda policy.
select is_empty(
  $$ select p.tablename || '.' || p.policyname
     from pg_policies p
     cross join lateral (select coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '') as expr) e
     where p.schemaname = 'public' and p.permissive = 'PERMISSIVE'
       and (e.expr not like '%( SELECT auth.uid() AS uid)%'
            or replace(e.expr, '( SELECT auth.uid() AS uid)', '') like '%auth.uid()%') $$,
  'D1: toda policy permissiva usa (select auth.uid()) embrulhado e nenhuma usa auth.uid() solto');

-- Fora a própria `membro` (que compara user_id com a usuária), toda policy confere o dono da linha
-- consultando o vínculo em `membro`. Policy que não cita `membro` não está ligada a vínculo nenhum.
select is_empty(
  $$ select p.tablename || '.' || p.policyname
     from pg_policies p where p.schemaname = 'public' and p.tablename <> 'membro' and p.permissive = 'PERMISSIVE'
       and (coalesce(p.qual, '') || ' ' || coalesce(p.with_check, '')) not like '%membro%' $$,
  'D1: toda policy permissiva fora de membro cita a tabela membro (dono conferido pelo vínculo)');

-- ---------------- MFA (plano 03-06): a policy RESTRITIVA de aal2 ----------------
-- Quem ativou o app autenticador só usa os dados com sessão aal2, e isso mora no banco (migration *_mfa_exige_aal2).
-- As policies restritivas somam por AND com as permissivas: nunca abrem nada, só estreitam. As três regras abaixo
-- fecham a porta de uma tabela FUTURA nascer sem ela (e o ataque do 84 prova que, com ela, o aal1 não passa).
--
-- (a) TODA tabela de public tem uma policy RESTRITIVA `for all` para {authenticated} que cita a função do nível
--     exigido e o valor 'aal2'. Se alguém criar a tabela de vendas e esquecer, ou escrever a policy como PERMISSIVA
--     (que soma por OR e não barra nada), este teste reprova e diz qual tabela.
select is_empty(
  $$ select c.relname from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and not exists (select 1 from pg_policies p
                       where p.schemaname = 'public' and p.tablename = c.relname
                         and p.permissive = 'RESTRICTIVE' and p.cmd = 'ALL' and p.roles = '{authenticated}'
                         and p.qual like '%interno.aal_exigido()%' and p.qual like '%aal2%'
                         and p.qual like '%aal1%') $$,
  'MFA: toda tabela de public tem a policy restritiva de aal2 (for all, {authenticated}, cita interno.aal_exigido())');

-- (b) Toda restritiva do projeto é uma dessas: restritiva com outra forma (por exemplo `using (true)`, que não exige
--     nada) é uma exceção que alguém tem de decidir de propósito, não passar batida.
select is_empty(
  $$ select p.tablename || '.' || p.policyname from pg_policies p
     where p.schemaname = 'public' and p.permissive = 'RESTRICTIVE'
       and not (p.cmd = 'ALL' and p.roles = '{authenticated}' and p.qual like '%interno.aal_exigido()%'
                and p.qual like '%aal2%' and p.qual like '%aal1%') $$,
  'MFA: nenhuma policy restritiva de public foge da forma "exige aal2 de quem tem fator verificado"');

-- (c) Controle de que o universo não está vazio: hoje são 10 (uma por tabela). Só cresce.
select cmp_ok((select count(*)::int from pg_policies where schemaname = 'public' and permissive = 'RESTRICTIVE'),
  '>=', 10, 'controle: o meta-teste enxerga as 10 policies restritivas de aal2 (universo não vazio; só cresce)');

-- ---------------- grants por coluna ----------------
-- Privilégio de tabela inteira SOMA com os de coluna: um `grant update on public.x` anula todo o
-- trabalho de `grant update (coluna)` (armadilha 1, A6). INSERT idem.
select is_empty(
  $$ select c.relname || ' tem ' || p.priv || ' de tabela inteira'
     from pg_class c cross join (values ('INSERT'), ('UPDATE')) as p(priv)
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and has_table_privilege('authenticated', c.oid, p.priv) $$,
  'A6: nenhuma tabela dá INSERT ou UPDATE de tabela inteira a authenticated (só por coluna)');

-- Controle: quantos pares (tabela, coluna protegida) estão sob vigilância. Hoje são 24: as 9 tabelas
-- têm `criado_em` (9), 8 têm `confeitaria_id` (todas menos a própria confeitaria) e 7 têm `id`
-- (todas menos receita_ingrediente e membro, cujas chaves são compostas).
select cmp_ok(
  (select count(*)::int from pg_class c
   join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
   where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     and a.attname in ('id', 'criado_em', 'confeitaria_id')),
  '>=', 24, 'controle: o meta-teste enxerga os 24 pares (tabela, coluna protegida) de hoje');

-- id (chave), criado_em (histórico) e confeitaria_id (dono) nunca mudam depois de criados (D7, A6).
select is_empty(
  $$ select c.relname || '.' || a.attname || ' é atualizável'
     from pg_class c
     join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and a.attname in ('id', 'criado_em', 'confeitaria_id')
       and has_column_privilege('authenticated', c.oid, a.attnum, 'UPDATE') $$,
  'A6/D7: id, criado_em e confeitaria_id não são atualizáveis por authenticated em nenhuma tabela');

-- id e criado_em nascem do banco (A10: escolher o id vira oráculo de UUID alheio; A6: histórico).
-- confeitaria_id continua inserível: é por ele que a policy confere o dono.
select is_empty(
  $$ select c.relname || '.' || a.attname || ' é inserível'
     from pg_class c
     join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and a.attname in ('id', 'criado_em')
       and has_column_privilege('authenticated', c.oid, a.attnum, 'INSERT') $$,
  'A6/A10: id e criado_em não são inseríveis por authenticated em nenhuma tabela');

-- ---------------- DELETE só onde a D4 manda ----------------
-- Tudo o mais arquiva (`arquivado_em`) ou nem é do app (confeitaria, membro). Tabela nova que ganhar
-- DELETE derruba este teste e obriga a decidir de propósito (e a atualizar a lista).
select set_eq(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and has_table_privilege('authenticated', c.oid, 'DELETE') $$,
  $$ values ('receita_ingrediente'), ('custo_fixo') $$,
  'D4: DELETE só existe em receita_ingrediente e custo_fixo (o resto arquiva)');

-- Grant e policy andam juntos em cada comando. Grant sem policy = comando inútil (RLS nega tudo);
-- policy sem grant = código morto que "acorda" no dia em que alguém der o grant sem perceber.
select is_empty(
  $$ select c.relname || ' tem DELETE sem policy de DELETE'
     from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and has_table_privilege('authenticated', c.oid, 'DELETE')
       and not exists (select 1 from pg_policies p
                       where p.schemaname = 'public' and p.tablename = c.relname and p.cmd = 'DELETE') $$,
  'toda tabela com grant de DELETE tem policy de DELETE');

select is_empty(
  $$ select p.tablename || '.' || p.policyname || ' é policy de DELETE sem grant'
     from pg_policies p
     join pg_class c on c.relnamespace = 'public'::regnamespace and c.relname = p.tablename
     where p.schemaname = 'public' and p.cmd = 'DELETE'
       and not has_table_privilege('authenticated', c.oid, 'DELETE') $$,
  'nenhuma policy de DELETE existe sem o grant correspondente');

select is_empty(
  $$ select c.relname || ' tem INSERT por coluna sem policy de INSERT'
     from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and has_any_column_privilege('authenticated', c.oid, 'INSERT')
       and not exists (select 1 from pg_policies p
                       where p.schemaname = 'public' and p.tablename = c.relname and p.cmd = 'INSERT') $$,
  'toda tabela com INSERT por coluna tem policy de INSERT');

select is_empty(
  $$ select c.relname || ' tem UPDATE por coluna sem policy de UPDATE'
     from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and has_any_column_privilege('authenticated', c.oid, 'UPDATE')
       and not exists (select 1 from pg_policies p
                       where p.schemaname = 'public' and p.tablename = c.relname and p.cmd = 'UPDATE') $$,
  'toda tabela com UPDATE por coluna tem policy de UPDATE');

select * from finish();
rollback;
