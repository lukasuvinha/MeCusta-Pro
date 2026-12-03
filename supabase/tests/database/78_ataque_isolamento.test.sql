-- =====================================================================================
-- 78_ataque_isolamento — IDOR e "sem vínculo" em TODAS as relações de public (Fase 2, plano 02-05)
-- =====================================================================================
-- Os arquivos 73 a 77 atacam cada tabela com payloads sob medida. Este faz o corte horizontal:
-- para CADA tabela e CADA view de public, três perguntas, com três usuárias reais.
--   caso 1  (IDOR)      Bia, dona da B, consegue ler alguma linha da confeitaria A?   -> 0 linhas
--   caso 6  (sem vínculo) Caio, logado mas sem confeitaria, lê alguma linha?          -> 0 linhas
--   caso 12 (views)     as mesmas perguntas valem para as 5 views (security_invoker): view que
--                       ignora o RLS devolveria linhas da A para a Bia e para o Caio.
-- E o controle positivo, sem o qual "0 linhas" não prova nada: a Ana, dona da A, vê EXATAMENTE as
-- linhas da A em toda relação (a mesma contagem que o postgres, que ignora o RLS, enxerga) e
-- nenhuma da B. Idem a Bia na B.
--
-- Como é "toda relação": a função auxiliar `tests.contar_relacoes` percorre o CATÁLOGO (pg_class)
-- e conta as linhas de cada tabela/view de public para um dono, com os direitos de quem chama.
-- Tabela ou view nova entra na contagem sozinha. Além disso, a lista de relações abaixo é conferida
-- contra o catálogo (set_eq): quem criar uma tabela nova é obrigado a vir aqui revisar (o 02-06
-- acrescenta as duas novas). A função vive só dentro desta transação (o rollback a apaga), o que
-- evita a armadilha de colocar helper de teste em migration (iria para produção).
--
-- Conceito: função SECURITY INVOKER (o padrão) executa com as permissões de QUEM CHAMA. Chamada
-- como `authenticated`, cada `select count(*)` passa por GRANT e RLS como uma requisição real da API.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

-- ---- preparação como postgres: usuárias, vínculos e a função de contagem ----
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
select tests.criar_usuaria('caio@exemplo.test', 'cccccccc-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

-- O registro de correção de preço (02-06) nasce vazio no seed: sem linha nele, o controle "a A tem linhas em
-- TODA relação" falharia e, pior, "Bia vê 0 linhas da A" não provaria nada naquela tabela. Então o teste faz
-- UMA correção de verdade em cada confeitaria (como postgres, o trigger grava a linha; corrigido_por fica nulo).
update public.ingrediente_preco set preco_embalagem = preco_embalagem + 1
  where id = (select ip.id from public.ingrediente_preco ip
              where ip.confeitaria_id = '00000000-0000-0000-0000-00000000000a' order by ip.id limit 1);
update public.ingrediente_preco set preco_embalagem = preco_embalagem + 1
  where id = (select ip.id from public.ingrediente_preco ip
              where ip.confeitaria_id = '00000000-0000-0000-0000-00000000000b' order by ip.id limit 1);

-- Conta as linhas de TODA tabela e view de public. Com p_confeitaria preenchido, só as daquela
-- confeitaria (a chave é `id` na própria confeitaria e `confeitaria_id` nas demais, views incluídas);
-- com NULL, todas as linhas visíveis. Se uma relação nova não tiver a coluna de dono, o `format`
-- estoura e o teste cai: é de propósito, para forçar a revisão.
create function tests.contar_relacoes(p_confeitaria uuid default null)
returns table (rel text, n bigint)
language plpgsql
as $$
declare
  r record;
  v bigint;
begin
  for r in
    select c.relname::text as nome from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
    order by c.relname
  loop
    if p_confeitaria is null then
      execute format('select count(*) from public.%I', r.nome) into v;
    else
      execute format('select count(*) from public.%I where %I = $1', r.nome,
                     case when r.nome = 'confeitaria' then 'id' else 'confeitaria_id' end)
        using p_confeitaria into v;
    end if;
    rel := r.nome;
    n := v;
    return next;
  end loop;
end;
$$;
grant execute on function tests.contar_relacoes(uuid) to authenticated;

-- "Foto" do que existe de verdade na A e na B, lida como postgres (ignora o RLS). É o gabarito:
-- o que a dona vê tem de ser IGUAL a isto, e o que a outra vê tem de ser vazio.
create temp table foto_a as select * from tests.contar_relacoes('00000000-0000-0000-0000-00000000000a');
create temp table foto_b as select * from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b');
grant select on foto_a, foto_b to authenticated;

-- ---------------- cobertura: a lista explícita bate com o catálogo ----------------
select set_eq(
  $$ select c.relname::text from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v') $$,
  $$ values ('confeitaria'), ('membro'), ('categoria'), ('ingrediente'), ('ingrediente_preco'),
            ('receita'), ('receita_ingrediente'), ('custo_fixo'), ('produto'), ('ingrediente_preco_correcao'),
            ('v_ingrediente_custo_atual'), ('v_custo_fixo_unitario'), ('v_receita_custo'), ('v_produto_preco'),
            ('v_ingrediente_impacto') $$,
  'cobertura: as 10 tabelas e 5 views listadas aqui são TODAS as relações de public (tabela nova derruba este teste)');

-- Controles de que o gabarito não é vácuo: a A tem linhas em toda relação; a B também, em ao menos
-- as relações que o seed lhe dá. Sem isso, "a Bia vê 0 linhas da A" poderia ser só a A vazia.
select is_empty($$ select rel from foto_a where n = 0 $$,
  'controle: a confeitaria A tem linhas em TODAS as 15 relações (senão "0 linhas" não provaria o RLS)');
select cmp_ok((select count(*)::int from foto_b where n > 0), '>=', 4,
  'controle: a confeitaria B tem linhas em ao menos 4 relações (confeitaria, membro, custo_fixo, produto)');

-- ======================= Ana (dona da A) =======================
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
-- Linhas visíveis para a Ana na A = exatamente o gabarito (nem a menos, nem a mais).
select is_empty(
  $$ select coalesce(x.rel, f.rel) from tests.contar_relacoes('00000000-0000-0000-0000-00000000000a') x
     full join foto_a f on f.rel = x.rel where x.n is distinct from f.n $$,
  'controle: Ana lê EXATAMENTE as linhas da A em todas as 15 relações (mesma contagem do postgres)');
select is_empty($$ select rel from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b') where n > 0 $$,
  'caso 1: Ana não lê nenhuma linha da B em nenhuma das 15 relações');
select tests.sair();

-- ======================= Bia (dona da B) =======================
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');
select is_empty($$ select rel from tests.contar_relacoes('00000000-0000-0000-0000-00000000000a') where n > 0 $$,
  'caso 1 (IDOR): Bia não lê nenhuma linha da A em nenhuma das 15 relações (tabelas e views)');
select is_empty(
  $$ select coalesce(x.rel, f.rel) from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b') x
     full join foto_b f on f.rel = x.rel where x.n is distinct from f.n $$,
  'controle: Bia lê EXATAMENTE as linhas da B em todas as 15 relações (mesma contagem do postgres)');
-- Sem filtro de dono: tudo o que a Bia enxerga no banco inteiro é só dela (nenhuma relação soma linhas da A).
select is_empty(
  $$ select x.rel from tests.contar_relacoes() x join foto_b f on f.rel = x.rel where x.n <> f.n $$,
  'caso 1: sem filtro algum, a Bia enxerga em cada relação só as linhas da B (nenhuma da A vaza por "select *")');
select tests.sair();

-- ======================= Caio (logado, SEM vínculo) =======================
select tests.autenticar_como('cccccccc-0000-0000-0000-000000000001');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 $$,
  'caso 6: Caio, sem vínculo, não lê nenhuma linha em nenhuma das 15 relações');
select is_empty($$ select rel from tests.contar_relacoes('00000000-0000-0000-0000-00000000000a') where n > 0 $$,
  'caso 6: Caio não lê nada da A, nem filtrando pelo id dela');
select is_empty($$ select rel from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b') where n > 0 $$,
  'caso 6: Caio não lê nada da B, nem filtrando pelo id dela');
select tests.sair();

-- As 4 views em particular (caso 12), uma a uma, para o diagnóstico apontar qual vazou.
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');
select is((select count(*)::int from public.v_ingrediente_custo_atual where confeitaria_id = '00000000-0000-0000-0000-00000000000a')
        + (select count(*)::int from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a')
        + (select count(*)::int from public.v_receita_custo where confeitaria_id = '00000000-0000-0000-0000-00000000000a')
        + (select count(*)::int from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  0, 'caso 12: Bia não lê nenhuma linha da A pelas 4 views (security_invoker respeita o RLS das tabelas de baixo)');
select tests.sair();

select * from finish();
rollback;
