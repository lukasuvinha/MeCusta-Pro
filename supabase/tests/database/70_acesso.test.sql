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
--
-- Fase 2 (plano 02-02): o anon (visitante) fica SEM NENHUM privilégio (migration grants_base).
-- O cenário antigo é mantido ("anon não vê nada e não grava nada"), mas a causa agora é a mais
-- forte: o GRANT recusa antes de o RLS ser consultado, então a resposta é erro 42501 e não
-- "lista vazia". A seção authenticated (sem vínculo) segue como era: o RLS esconde as linhas.
--
-- Fase 2 (plano 02-08): acrescentado, no fim, o cenário "com vínculo". Ele é o controle positivo do
-- cenário antigo: "sem vínculo não vê nada" só prova alguma coisa se quem TEM vínculo vê. A Ana (dona da
-- A) lê os 14 ingredientes e os 6 produtos da A e nenhuma linha da B (a B tem ingredientes e produtos no
-- seed, então o 0 não é vácuo). Nada do cenário antigo foi removido.
begin;
create extension if not exists pgtap with schema extensions;
select plan(41);

-- sanidade: como postgres (BYPASSRLS) os dados do seed existem
select isnt_empty('select 1 from public.produto', 'como postgres (BYPASSRLS) o seed é visível');

-- ---------------- anon ----------------
set local role anon;
select throws_ok($$ select * from public.confeitaria $$, '42501', null, 'anon não lê confeitaria');
select throws_ok($$ select * from public.ingrediente $$, '42501', null, 'anon não lê ingrediente');
select throws_ok($$ select * from public.ingrediente_preco $$, '42501', null, 'anon não lê ingrediente_preco');
select throws_ok($$ select * from public.categoria $$, '42501', null, 'anon não lê categoria');
select throws_ok($$ select * from public.receita $$, '42501', null, 'anon não lê receita');
select throws_ok($$ select * from public.receita_ingrediente $$, '42501', null, 'anon não lê receita_ingrediente');
select throws_ok($$ select * from public.custo_fixo $$, '42501', null, 'anon não lê custo_fixo');
select throws_ok($$ select * from public.produto $$, '42501', null, 'anon não lê produto');
select throws_ok($$ select * from public.v_ingrediente_custo_atual $$, '42501', null, 'anon não lê pela view v_ingrediente_custo_atual');
select throws_ok($$ select * from public.v_custo_fixo_unitario $$, '42501', null, 'anon não lê pela view v_custo_fixo_unitario');
select throws_ok($$ select * from public.v_receita_custo $$, '42501', null, 'anon não lê pela view v_receita_custo');
select throws_ok($$ select * from public.v_produto_preco $$, '42501', null, 'anon não lê pela view v_produto_preco');
-- 42501 = insufficient_privilege. Nos SELECT/UPDATE/DELETE vem do GRANT ("permission denied for table");
-- nos INSERT, também do GRANT (o anon não tem INSERT nem em coluna alguma).
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values ('Invasora', 10) $$,
  '42501', null, 'anon não cria confeitaria');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasão', 1, 1) $$,
  '42501', null, 'anon não insere custo fixo na confeitaria A');
-- Antes (Fase 1) UPDATE/DELETE sem policy não davam erro: o RLS escondia as linhas e afetavam 0.
-- Agora o anon nem tem o privilégio, então o comando solto abortaria o arquivo: vira throws_ok.
select throws_ok($$ update public.produto set preco_praticado = 0.01 $$, '42501', null, 'anon não altera produto');
select throws_ok($$ delete from public.custo_fixo $$, '42501', null, 'anon não apaga custo fixo');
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
-- Mudança POR DESENHO (plano 02-05): antes este DELETE solto passava e o RLS escondia as linhas (0
-- afetadas). Agora `produto` não tem grant de DELETE (D4: produto só arquiva), então o comando solto
-- abortaria o arquivo; vira throws_ok. O cenário é o mesmo (sem vínculo não apaga nada) e a contagem
-- de 7 produtos logo abaixo continua provando isso.
select throws_ok($$ delete from public.produto $$, '42501', null, 'authenticated sem vínculo não apaga produto (sem grant de DELETE, D4)');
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
-- A view do projeto continua sem vazar, agora pela causa mais forte: o anon nem tem SELECT nela.
select throws_ok($$ select * from public.v_produto_preco $$, '42501', null, 'a view do projeto não vaza para o anon (42501: sem privilégio)');
reset role;

-- ---------------- cenário COM vínculo (plano 02-08): a dona lê o que é dela e só isso ----------------
-- Como postgres: cria a Ana e o vínculo dela com a A. Depois `tests.autenticar_como` faz o que o PostgREST
-- faz (claims do JWT + papel authenticated). Aqui o "sub" é o id de uma dona de verdade, e as policies
-- passam a deixar as linhas da A aparecerem (a subconsulta em `membro` acha o vínculo).
select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel)
  values ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona');
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select is((select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  14, 'com vínculo: Ana lê os 14 ingredientes da A');
select is((select count(*)::int from public.produto where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  6, 'com vínculo: Ana lê os 6 produtos da A');
select is((select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000b'),
  0, 'com vínculo: Ana não lê nenhum ingrediente da B');
select is((select count(*)::int from public.produto where confeitaria_id = '00000000-0000-0000-0000-00000000000b'),
  0, 'com vínculo: Ana não lê nenhum produto da B');
select tests.sair();

select * from finish();
rollback;
