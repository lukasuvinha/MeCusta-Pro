-- =====================================================================================
-- 74_ataque_confeitaria — ataque A x B em `confeitaria` (o próprio inquilino) — Fase 2
-- =====================================================================================
-- `confeitaria` é a tabela do inquilino: a regra do RLS aqui compara o `id` dela (e não um
-- `confeitaria_id`) com os vínculos da usuária em `membro`.
-- Decisões que este arquivo prova:
--   D3  ninguém do app cria nem apaga confeitaria (ela nasce com o convite, feito pelo admin);
--   D7  a dona só edita 5 colunas: nome, markup_padrao, taxa_cartao, producao_mensal_estimada,
--       meta_lucro_mensal. `id` e `criado_em` nunca;
--   D11 uma usuária com vínculo em duas confeitarias vê exatamente essas duas;
--   A4 / caso 5 (criação em massa): INSERT em confeitaria recusado no GRANT, antes de qualquer policy.
--
-- Os throws_ok de 42501 conferem também a MENSAGEM "permission denied for table confeitaria". Isso distingue a barreira do
-- GRANT (que queremos provar) da barreira da policy ("new row violates row-level security policy"), que também usa 42501
-- e deixaria o teste verde mesmo com o grant aberto.
--
-- Todo ataque tem controle positivo (o mesmo comando feito por quem pode passa); sem isso, o ataque
-- poderia "falhar" por um CHECK ou índice e não pela segurança.
-- Armadilha: UPDATE/DELETE que o RLS esconde NÃO dão erro, afetam 0 linhas. Para provar "não
-- alterou", voltamos a ser postgres (`tests.sair()`) e lemos o valor.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

-- Conta as linhas que um comando de escrita REALMENTE alterou. Um UPDATE que o RLS esconde "dá certo" com
-- 0 linhas, e só esta contagem diferencia "funcionou" de "foi barrado em silêncio". `get diagnostics ... row_count`
-- devolve as linhas afetadas pelo último comando. Fica no schema temporário (some no fim da sessão, nunca vira migration).
create function pg_temp.afetadas(p_comando text) returns int
language plpgsql as $$
declare n int;
begin
  execute p_comando;
  get diagnostics n = row_count;
  return n;
end;
$$;
grant execute on function pg_temp.afetadas(text) to authenticated;

-- ---- preparação como postgres: usuárias e vínculos (a C só nasce mais adiante, no teste D11) ----
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
select tests.criar_usuaria('caio@exemplo.test', 'cccccccc-0000-0000-0000-000000000001');

-- Ana é dona da A; Bia é dona da B; Caio está logado mas NÃO tem vínculo nenhum.
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

-- ---------------- controle positivo: Ana lê e ajusta a própria confeitaria ----------------
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');

select is((select count(*)::int from public.confeitaria), 1, 'controle: Ana lê exatamente 1 confeitaria');
-- array_agg (e não uma subconsulta escalar): se o RLS vazasse outras linhas, a asserção ficaria vermelha em vez de
-- abortar o arquivo com "more than one row returned" e deixar os ataques seguintes sem rodar.
select is((select array_agg(id::text) from public.confeitaria), array['00000000-0000-0000-0000-00000000000a'],
  'controle: e é a A');
select is(pg_temp.afetadas($$ update public.confeitaria set markup_padrao = 1.5 where id = '00000000-0000-0000-0000-00000000000a' $$),
  1, 'controle: Ana altera markup_padrao da A (1 linha afetada)');

-- ---------------- integração: o ajuste da Ana chega nos preços ----------------
-- Lida COMO ANA (plano 02-05): com as policies de produto, receita, ingrediente e custo fixo abertas, a
-- view (security_invoker) enxerga a cadeia inteira para ela. Antes (02-03) isto era lido como postgres
-- porque a Ana ainda leria 0 linhas. O que interessa: a alteração feita COMO ANA mexe no cálculo que ela vê.
select cmp_ok((select round(preco_sugerido, 2) from public.v_produto_preco
               where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  '>', 4.15::numeric, 'integração: com markup 150% o preço sugerido do Brigadeiro Tradicional passa de 4,15');
select is((select round(preco_sugerido, 2) from public.v_produto_preco
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  5.19, 'integração: custo 2,07595... x (1 + 1,5) = 5,19 (o produto não tem markup próprio e usa o da confeitaria)');

-- ---------------- Ana: as outras colunas permitidas e os valores absurdos ----------------
-- sair() antes: a Ana (authenticated) não tem EXECUTE no helper autenticar_como, que só o postgres chama.
select tests.sair();
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');

select is(pg_temp.afetadas($$ update public.confeitaria
                              set nome = 'Confeitaria A renomeada', taxa_cartao = 0.02,
                                  producao_mensal_estimada = 300, meta_lucro_mensal = 1000
                              where id = '00000000-0000-0000-0000-00000000000a' $$),
  1, 'controle: Ana altera nome, taxa_cartao, producao_mensal_estimada e meta_lucro_mensal');
-- Atravessam o GRANT e a policy; quem barra é o CHECK da tabela (23514 = check_violation).
select throws_ok($$ update public.confeitaria set producao_mensal_estimada = 0
                    where id = '00000000-0000-0000-0000-00000000000a' $$,
  '23514', null, 'caso 6: Ana não zera a produção mensal estimada (divisão por zero)');
select throws_ok($$ update public.confeitaria set taxa_cartao = 1
                    where id = '00000000-0000-0000-0000-00000000000a' $$,
  '23514', null, 'caso 5/A16: Ana não define taxa de cartão de 100% (o preço no cartão dividiria por zero)');

-- ---------------- A4 / caso 5 e D3: ninguém cria nem apaga confeitaria ----------------
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values ('Clone da Ana', 100) $$,
  '42501', 'permission denied for table confeitaria', 'A4/D3: Ana, dona legítima, não cria confeitaria (sem INSERT no grant)');
select throws_ok($$ delete from public.confeitaria where id = '00000000-0000-0000-0000-00000000000a' $$,
  '42501', 'permission denied for table confeitaria', 'D3: Ana não apaga a própria confeitaria (sem DELETE no grant)');

-- ---------------- colunas protegidas (A6, D7): nem a dona legítima ----------------
select throws_ok($$ update public.confeitaria set id = '00000000-0000-0000-0000-0000000000ff'
                    where id = '00000000-0000-0000-0000-00000000000a' $$,
  '42501', 'permission denied for table confeitaria', 'A6: Ana não altera o id da confeitaria');
select throws_ok($$ update public.confeitaria set criado_em = '2000-01-01'
                    where id = '00000000-0000-0000-0000-00000000000a' $$,
  '42501', 'permission denied for table confeitaria', 'A6: Ana não altera criado_em');

select tests.sair();
select results_eq($$ select id::text, nome::text, markup_padrao::numeric, producao_mensal_estimada
                     from public.confeitaria where id = '00000000-0000-0000-0000-00000000000a' $$,
  $$ values ('00000000-0000-0000-0000-00000000000a', 'Confeitaria A renomeada', 1.5::numeric, 300) $$,
  'conferido como postgres: a A mudou só pelo que a Ana pode (id intacto, nome e markup novos) e nenhuma tentativa proibida passou');

-- ---------------- caso 1 e 2: Bia (dona da B) mira a confeitaria A ----------------
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');

select is((select count(*)::int from public.confeitaria), 1, 'controle: Bia lê exatamente 1 confeitaria (a dela)');
select is_empty($$ select 1 from public.confeitaria where id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 1 (IDOR): Bia não lê a confeitaria A por id');
select lives_ok($$ update public.confeitaria set markup_padrao = 0.1
                   where id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 2: o UPDATE da Bia na A não dá erro (o RLS esconde a linha: 0 linhas afetadas)');
select is(pg_temp.afetadas($$ update public.confeitaria set markup_padrao = 2 where id = '00000000-0000-0000-0000-00000000000b' $$),
  1, 'controle: o mesmo UPDATE na confeitaria da própria Bia afeta 1 linha');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values ('Clone da Bia', 100) $$,
  '42501', 'permission denied for table confeitaria', 'A4/caso 5: Bia não cria confeitaria');
select throws_ok($$ delete from public.confeitaria where id = '00000000-0000-0000-0000-00000000000a' $$,
  '42501', 'permission denied for table confeitaria', 'D3: Bia não apaga a confeitaria A');

select tests.sair();
select is((select markup_padrao::numeric from public.confeitaria where id = '00000000-0000-0000-0000-00000000000a'),
  1.5::numeric, 'conferido como postgres: o markup da A continua 1,5 (o UPDATE da Bia afetou 0 linhas)');

-- ---------------- caso 6: Caio está logado, mas sem vínculo ----------------
select tests.autenticar_como('cccccccc-0000-0000-0000-000000000001');

select is_empty($$ select 1 from public.confeitaria $$, 'caso 6: Caio (sem vínculo) não vê nenhuma confeitaria');
select lives_ok($$ update public.confeitaria set markup_padrao = 0.1
                   where id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 6: o UPDATE do Caio na A não dá erro (0 linhas afetadas)');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values ('Clone do Caio', 100) $$,
  '42501', 'permission denied for table confeitaria', 'A4/caso 5: Caio não cria confeitaria');

select tests.sair();
select is((select markup_padrao::numeric from public.confeitaria where id = '00000000-0000-0000-0000-00000000000a'),
  1.5::numeric, 'conferido como postgres: o markup da A continua 1,5 (o UPDATE do Caio afetou 0 linhas)');

-- ---------------- D11: Ana com vínculo em duas confeitarias ----------------
-- A C é criada aqui (como postgres, pois ninguém do app cria confeitaria) e a Ana vira dona dela também.
insert into public.confeitaria (id, nome, producao_mensal_estimada) values
  ('00000000-0000-0000-0000-00000000000c', 'Confeitaria C', 100);
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000c', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona');

select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select is((select count(*)::int from public.confeitaria), 2, 'D11: Ana, com vínculo em A e em C, vê exatamente 2 confeitarias');
select is((select array_agg(id::text order by id) from public.confeitaria),
  array['00000000-0000-0000-0000-00000000000a', '00000000-0000-0000-0000-00000000000c'],
  'D11: as duas são a A e a C (a B não aparece)');
select is(pg_temp.afetadas($$ update public.confeitaria set meta_lucro_mensal = 500 where id = '00000000-0000-0000-0000-00000000000c' $$),
  1, 'D11: Ana também ajusta a C');
select is(pg_temp.afetadas($$ update public.confeitaria set meta_lucro_mensal = 500 where id = '00000000-0000-0000-0000-00000000000b' $$),
  0, 'D11: o mesmo UPDATE na B (sem vínculo) afeta 0 linhas');

select tests.sair();

select * from finish();
rollback;
