-- =====================================================================================
-- 17_categoria_arquivamento — categoria arquiva em vez de apagar; nome único só entre ativas (D4)
-- =====================================================================================
-- Três níveis, como no resto da suíte:
--   unidade     : a coluna e o índice existem com a forma certa (catálogo do Postgres);
--   regra       : arquivar libera o nome, restaurar com conflito é recusado (23505);
--   integração  : arquivar a categoria de uma receita do seed NÃO muda nenhum custo/preço (gabarito).
-- Tudo roda como postgres numa transação com rollback: nada fica no banco.
--
-- Conceito: índice único PARCIAL = a regra "não repete" só vale para as linhas que satisfazem o
-- WHERE do índice. Aqui, só para categorias ativas (arquivado_em is null). Linhas arquivadas
-- ficam fora do índice, então podem repetir nome entre si.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

-- Confeitaria de teste própria (id que nenhum outro arquivo usa) e uma categoria ativa para brincar.
insert into public.confeitaria (id, nome, producao_mensal_estimada) values
  ('17000000-0000-0000-0000-000000000001', 'Teste 17', 100);
insert into public.categoria (id, confeitaria_id, nome) values
  ('17000000-0000-0000-0000-0000000000c1', '17000000-0000-0000-0000-000000000001', 'Teste Cat');
-- Uma categoria em uso por receita, para provar que apagar continua proibido.
insert into public.categoria (id, confeitaria_id, nome) values
  ('17000000-0000-0000-0000-0000000000c9', '17000000-0000-0000-0000-000000000001', 'Em uso');
insert into public.receita (id, confeitaria_id, categoria_id, nome, rendimento_informado) values
  ('17000000-0000-0000-0000-0000000000e1', '17000000-0000-0000-0000-000000000001',
   '17000000-0000-0000-0000-0000000000c9', 'Receita do teste', 10);

-- ---------------- unidade: catálogo ----------------
select has_column('public', 'categoria', 'arquivado_em', 'categoria tem a coluna arquivado_em');
select col_type_is('public', 'categoria', 'arquivado_em', 'timestamp with time zone', 'arquivado_em é timestamptz');
select col_is_null('public', 'categoria', 'arquivado_em', 'arquivado_em aceita nulo (nulo = ativa)');
select hasnt_index('public', 'categoria', 'categoria_nome_unico', 'o índice único total antigo não existe mais');
select has_index('public', 'categoria', 'categoria_nome_unico_ativo', 'o índice único parcial existe');
select matches((select indexdef from pg_indexes where schemaname = 'public' and indexname = 'categoria_nome_unico_ativo'),
  'CREATE UNIQUE INDEX .*\(confeitaria_id, lower\(translate\(\(nome\)::text, ',
  'o índice é UNIQUE sobre (confeitaria_id, lower(translate(nome, ...))): N5 trata ’ como '' e – como - (troca de expressão, não afrouxamento)');
select matches((select indexdef from pg_indexes where schemaname = 'public' and indexname = 'categoria_nome_unico_ativo'),
  'WHERE \(arquivado_em IS NULL\)',
  'o índice só vale para categorias ativas (WHERE arquivado_em IS NULL)');

-- ---------------- regra: arquivar libera o nome ----------------
select lives_ok($$ update public.categoria set arquivado_em = now() where id = '17000000-0000-0000-0000-0000000000c1' $$,
  'arquivar a categoria "Teste Cat"');
select lives_ok($$ insert into public.categoria (id, confeitaria_id, nome)
                   values ('17000000-0000-0000-0000-0000000000c2', '17000000-0000-0000-0000-000000000001', 'teste cat') $$,
  'com a antiga arquivada, o nome "teste cat" (outra caixa) é liberado para uma nova ativa');
select lives_ok($$ update public.categoria set arquivado_em = now() where id = '17000000-0000-0000-0000-0000000000c2' $$,
  'arquivar também a nova');
select is((select count(*)::int from public.categoria
           where confeitaria_id = '17000000-0000-0000-0000-000000000001' and lower(nome) = 'teste cat' and arquivado_em is not null),
  2, 'duas arquivadas com o mesmo nome coexistem (estão fora do índice parcial)');
select lives_ok($$ insert into public.categoria (id, confeitaria_id, nome)
                   values ('17000000-0000-0000-0000-0000000000c3', '17000000-0000-0000-0000-000000000001', 'TESTE CAT') $$,
  'uma terceira, ativa, com o mesmo nome entra (as duas anteriores estão arquivadas)');

-- ---------------- regra: restaurar com conflito e duplicata por caixa ----------------
select throws_ok($$ update public.categoria set arquivado_em = null where id = '17000000-0000-0000-0000-0000000000c1' $$,
  '23505', null, 'restaurar uma arquivada quando já há ativa com o mesmo nome é recusado (23505)');
select throws_ok($$ insert into public.categoria (confeitaria_id, nome)
                    values ('17000000-0000-0000-0000-000000000001', 'Teste cat') $$,
  '23505', null, 'duas ativas cujo nome só difere em maiúsculas: a segunda é recusada (23505)');

-- ---------------- abuso de regra: driblar o nome único arquivando e restaurando ----------------
-- A ativa "TESTE CAT" (c3) sai de cena e a primeira antiga (c1) volta; agora a segunda antiga (c2)
-- tenta voltar e esbarra em c1. Não há sequência de arquivar/restaurar que dê duas ativas.
select lives_ok($$ update public.categoria set arquivado_em = now() where id = '17000000-0000-0000-0000-0000000000c3' $$,
  'arquivar a ativa atual');
select lives_ok($$ update public.categoria set arquivado_em = null where id = '17000000-0000-0000-0000-0000000000c1' $$,
  'restaurar a primeira antiga (agora não há ativa com o nome)');
select throws_ok($$ update public.categoria set arquivado_em = null where id = '17000000-0000-0000-0000-0000000000c2' $$,
  '23505', null, 'restaurar a segunda antiga logo em seguida é recusado: arquivar e restaurar não dribla o nome único');

-- ---------------- apagar continua recusado quando há uso ----------------
select throws_ok($$ delete from public.categoria where id = '17000000-0000-0000-0000-0000000000c9' $$,
  '23503', null, 'apagar categoria usada por receita continua recusado (FK RESTRICT)');
-- Controle: o mesmo DELETE numa categoria sem receita funciona; logo o 23503 acima vem da FK, não de outra coisa.
select lives_ok($$ delete from public.categoria where id = '17000000-0000-0000-0000-0000000000c3' $$,
  'controle: categoria sem receita pode ser apagada pelo administrador');

-- ---------------- integração: arquivar categoria do seed não mexe no gabarito ----------------
-- Foto das views ANTES (como postgres, só a confeitaria A do seed); depois conferimos linha a linha.
create temporary table antes as
  select * from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a';

select lives_ok($$ update public.categoria set arquivado_em = now()
                   where id = (select categoria_id from public.receita
                               where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional') $$,
  'arquivar a categoria da receita "Brigadeiro Tradicional" (seed A)');
select ok(exists (select 1 from public.receita r
                  join public.categoria c on c.confeitaria_id = r.confeitaria_id and c.id = r.categoria_id
                  where r.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
                    and r.nome = 'Brigadeiro Tradicional' and c.arquivado_em is not null),
  'a receita continua ligada à categoria (FK composta intacta), agora arquivada');
select is((select rendimento_usado from public.v_receita_custo
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  28::numeric, 'rendimento usado continua 28');
select is((select round(custo_total, 4) from public.v_produto_preco
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  2.0760, 'custo total continua 2,0760');
select is((select round(preco_sugerido, 2) from public.v_produto_preco
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Brigadeiro Tradicional'),
  4.15, 'preço sugerido continua 4,15');
-- Nenhum produto de A mudou em nenhuma coluna calculada (diferença nos dois sentidos é vazia).
select is_empty($$ (select * from antes except select * from public.v_produto_preco
                    where confeitaria_id = '00000000-0000-0000-0000-00000000000a')
                   union all
                   (select * from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a'
                    except select * from antes) $$,
  'v_produto_preco da A idêntica antes e depois de arquivar a categoria (gabarito intacto)');

select * from finish();
rollback;
