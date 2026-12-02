-- Acesso de anon (visitante) e authenticated (logado) com RLS ligado e SEM policies (Fase 1).
--
-- Por que os outros testes enxergam tudo: o supabase test db conecta como "postgres", que tem
-- o atributo BYPASSRLS (ignora o RLS). Este arquivo troca de papel com `set local role` para
-- testar como a API veria: o PostgREST usa exatamente os papéis anon e authenticated.
-- `set local` vale só até o fim da transação (o rollback no fim desfaz).
--
-- Resultado esperado na Fase 1: ninguém lê nada e ninguém grava nada.
-- Achado do T0: os grants padrão do Supabase DÃO select/insert/update/delete a esses papéis;
-- quem bloqueia é o RLS. Por isso o select devolve 0 linhas (e não "permission denied").
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

-- sanidade: como postgres (BYPASSRLS) os dados do seed existem
select isnt_empty('select 1 from public.produto', 'como postgres (BYPASSRLS) o seed é visível');

-- ---------------- anon ----------------
set local role anon;
select is_empty('select * from public.confeitaria',         'anon não lê confeitaria');
select is_empty('select * from public.ingrediente',         'anon não lê ingrediente');
select is_empty('select * from public.ingrediente_preco',   'anon não lê ingrediente_preco');
select is_empty('select * from public.categoria',           'anon não lê categoria');
select is_empty('select * from public.receita',             'anon não lê receita');
select is_empty('select * from public.receita_ingrediente', 'anon não lê receita_ingrediente');
select is_empty('select * from public.custo_fixo',          'anon não lê custo_fixo');
select is_empty('select * from public.produto',             'anon não lê produto');
select is_empty('select * from public.v_ingrediente_custo_atual', 'anon não lê pela view v_ingrediente_custo_atual');
select is_empty('select * from public.v_custo_fixo_unitario',     'anon não lê pela view v_custo_fixo_unitario');
select is_empty('select * from public.v_receita_custo',           'anon não lê pela view v_receita_custo');
select is_empty('select * from public.v_produto_preco',           'anon não lê pela view v_produto_preco');
-- 42501 = insufficient_privilege ("new row violates row-level security policy")
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values ('Invasora', 10) $$,
  '42501', null, 'anon não cria confeitaria');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasão', 1, 1) $$,
  '42501', null, 'anon não insere custo fixo na confeitaria A');
-- UPDATE/DELETE sem policy não dão erro: o RLS esconde as linhas, então afetam 0 linhas.
update public.produto set preco_praticado = 0.01;
delete from public.custo_fixo;
reset role;
select is((select count(*)::int from public.produto where preco_praticado = 0.01), 0, 'UPDATE do anon não alterou nenhum produto');
select is((select count(*)::int from public.custo_fixo), 5, 'DELETE do anon não apagou nenhum custo fixo (4 da A + 1 da B)');

-- ---------------- authenticated ----------------
-- Simula um usuário logado qualquer: papel + claims do JWT (como o PostgREST faz).
-- Na Fase 2 o "sub" será o id de uma dona; hoje nenhuma policy existe, então nada aparece.
set local role authenticated;
set local request.jwt.claims = '{"sub": "11111111-1111-1111-1111-111111111111", "role": "authenticated"}';
select is_empty('select * from public.confeitaria',         'authenticated não lê confeitaria');
select is_empty('select * from public.ingrediente',         'authenticated não lê ingrediente');
select is_empty('select * from public.ingrediente_preco',   'authenticated não lê ingrediente_preco');
select is_empty('select * from public.categoria',           'authenticated não lê categoria');
select is_empty('select * from public.receita',             'authenticated não lê receita');
select is_empty('select * from public.receita_ingrediente', 'authenticated não lê receita_ingrediente');
select is_empty('select * from public.custo_fixo',          'authenticated não lê custo_fixo');
select is_empty('select * from public.produto',             'authenticated não lê produto');
select is_empty('select * from public.v_produto_preco',     'authenticated não lê pela view v_produto_preco');
select is_empty('select * from public.v_receita_custo',     'authenticated não lê pela view v_receita_custo');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values ('Invasora', 10) $$,
  '42501', null, 'authenticated não cria confeitaria');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade) values ('00000000-0000-0000-0000-00000000000a', 'Invasor', 'g') $$,
  '42501', null, 'authenticated não insere ingrediente na confeitaria A');
update public.confeitaria set markup_padrao = 0;
delete from public.produto;
reset role;
select is((select count(*)::int from public.confeitaria where markup_padrao = 0), 0, 'UPDATE do authenticated não alterou nenhuma confeitaria');
select is((select count(*)::int from public.produto), 7, 'DELETE do authenticated não apagou nenhum produto (6 da A + 1 da B)');
select isnt_empty('select 1 from public.v_produto_preco', 'de volta como postgres, a view mostra os dados (a view não está vazia por defeito)');

-- ---------------- por que security_invoker importa (caso de abuso 9) ----------------
-- Cria, só dentro desta transação, uma view SEM security_invoker sobre produto. Ela roda com
-- as permissões do dono (postgres, BYPASSRLS) e vaza os dados para o anon, mesmo com RLS ligado.
create view public.v_demo_sem_invoker as select id, nome, preco_praticado from public.produto;
grant select on public.v_demo_sem_invoker to anon;
set local role anon;
select isnt_empty('select * from public.v_demo_sem_invoker', 'DEMONSTRAÇÃO: view SEM security_invoker vaza produtos para o anon');
select is_empty('select * from public.v_produto_preco', 'a view do projeto (com security_invoker) não vaza');
reset role;

select * from finish();
rollback;
