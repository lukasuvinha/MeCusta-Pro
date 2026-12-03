-- Meta-testes de estrutura: consultam o CATÁLOGO do Postgres (pg_class, pg_trigger,
-- information_schema) em vez de uma tabela específica. Por isso também pegam tabelas e views
-- criadas no FUTURO que esquecerem uma regra do projeto.
begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

select tables_are('public',
  array['confeitaria', 'ingrediente', 'ingrediente_preco', 'categoria', 'receita',
        'receita_ingrediente', 'custo_fixo', 'produto', 'membro', 'ingrediente_preco_correcao'],
  'schema public tem exatamente as 10 tabelas (8 da Fase 1 + membro + registro de correção de preço)');

select views_are('public',
  array['v_ingrediente_custo_atual', 'v_custo_fixo_unitario', 'v_receita_custo', 'v_produto_preco',
        'v_ingrediente_impacto'],
  'schema public tem exatamente as 5 views (4 da Fase 1 + impacto de correção de preço)');

-- relkind 'r' = tabela comum; relrowsecurity = RLS ligado
select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity $$,
  'TODA tabela do schema public tem RLS ligado');

-- relkind 'v' = view; reloptions guarda opções como security_invoker=true
select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'v'
       and not coalesce(c.reloptions @> array['security_invoker=true'], false) $$,
  'TODA view do schema public tem security_invoker = true (senão ignoraria o RLS)');

-- toda tabela de negócio (todas menos a própria confeitaria) tem confeitaria_id NOT NULL
select is_empty(
  $$ select t.table_name from information_schema.tables t
     where t.table_schema = 'public' and t.table_type = 'BASE TABLE' and t.table_name <> 'confeitaria'
       and not exists (select 1 from information_schema.columns c
                       where c.table_schema = 'public' and c.table_name = t.table_name
                         and c.column_name = 'confeitaria_id' and c.is_nullable = 'NO') $$,
  'toda tabela de negócio tem confeitaria_id NOT NULL');

-- e todas têm o trigger que impede trocar o dono
select is_empty(
  $$ select t.table_name from information_schema.tables t
     where t.table_schema = 'public' and t.table_type = 'BASE TABLE' and t.table_name <> 'confeitaria'
       and not exists (select 1 from pg_trigger tg join pg_proc p on p.oid = tg.tgfoid
                       where tg.tgrelid = ('public.' || t.table_name)::regclass
                         and p.proname = 'impedir_troca_de_confeitaria') $$,
  'toda tabela de negócio tem o trigger impedir_troca_de_confeitaria');

-- nenhuma FK do schema usa CASCADE além das duas decididas na D4
select set_eq(
  $$ select conrelid::regclass::text || ' -> ' || confrelid::regclass::text
     from pg_constraint where contype = 'f' and connamespace = 'public'::regnamespace and confdeltype = 'c' $$,
  array['ingrediente_preco -> ingrediente', 'receita_ingrediente -> receita'],
  'só as FKs "parte de" (D4) usam ON DELETE CASCADE; o resto é RESTRICT/NO ACTION');

-- funções do schema public fixam o search_path (boa prática de segurança)
select is_empty(
  $$ select p.proname from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false) $$,
  'toda função do public fixa o search_path');

select * from finish();
rollback;
