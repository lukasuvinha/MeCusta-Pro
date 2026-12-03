-- =====================================================================================
-- 76_ataque_receitas — ataque A x B em categoria, receita e receita_ingrediente (Fase 2, plano 02-04)
-- =====================================================================================
-- A aba Receitas é uma cadeia: categoria -> receita -> composição (receita_ingrediente) -> ingrediente.
-- O custo da receita nasce dessa cadeia (view v_receita_custo), então o isolamento precisa valer
-- em TODOS os elos, e a ligação entre elos de confeitarias diferentes tem de ser impossível.
-- Casos de abuso do CLAUDE.md cobertos:
--   1 IDOR (ler por id de outra confeitaria)    2 gravar/alterar/apagar na confeitaria alheia
--   3 ligação cruzada com usuária LOGADA        5 valores absurdos (zero, NaN)
--   6 usuária logada sem vínculo, divisão por zero    8/9 apagar em uso -> arquivar
--
-- Decisão D4 (o que apaga e o que arquiva), provada aqui:
--   * categoria e receita NÃO se apagam: arquivam (`arquivado_em`). Apagar perderia o histórico
--     (e há produtos e vendas apontando para receitas). O GRANT não dá DELETE nelas.
--   * a COMPOSIÇÃO (linha de receita_ingrediente) PODE ser apagada: é parte da receita, nada
--     aponta para ela, e tirar um ingrediente da receita é exatamente apagar a linha.
--
-- Por que os `throws_ok` conferem a MENSAGEM: 42501 tem duas origens ("permission denied for
-- table X" = GRANT; "new row violates row-level security policy" = policy). Sem conferir, uma
-- policy poderia mascarar um grant aberto e o teste ficaria verde com o furo aberto.
--
-- Armadilha: UPDATE/DELETE que o RLS esconde NÃO dão erro, só afetam 0 linhas. Para provar
-- "não alterou/não apagou", voltamos a ser postgres (`tests.sair()`) e lemos o valor.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(86);

-- ---- preparação como postgres (BYPASSRLS): usuárias, vínculos e alvos criados pelo teste ----
-- Alvos próprios (nunca linhas do seed) e sem dependentes, exceto a composição-alvo, que é o
-- próprio alvo do DELETE: um ataque contra linha do seed poderia "falhar" por índice único ou FK
-- e esconder um furo de segurança.
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
select tests.criar_usuaria('caio@exemplo.test', 'cccccccc-0000-0000-0000-000000000001');

insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('7a000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000a', 'Ing 76 A1', 'g'),
  ('7a000000-0000-0000-0000-0000000000a2', '00000000-0000-0000-0000-00000000000a', 'Ing 76 A2', 'g'),
  ('7b000000-0000-0000-0000-0000000000a1', '00000000-0000-0000-0000-00000000000b', 'Ing 76 B1', 'g');
insert into public.categoria (id, confeitaria_id, nome) values
  ('7a000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000a', 'Cat alvo A'),
  ('7a000000-0000-0000-0000-0000000000c2', '00000000-0000-0000-0000-00000000000a', 'Cat apagar A'),
  ('7b000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000b', 'Cat alvo B');
insert into public.receita (id, confeitaria_id, nome, rendimento_informado) values
  ('7a000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000a', 'Receita alvo A',   10),
  ('7a000000-0000-0000-0000-0000000000e2', '00000000-0000-0000-0000-00000000000a', 'Receita apagar A', 10),
  ('7a000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-00000000000a', 'Receita outra A',  10),
  ('7b000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000b', 'Receita alvo B',   10);
insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade) values
  ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-0000000000e1', '7a000000-0000-0000-0000-0000000000a1', 5),
  ('00000000-0000-0000-0000-00000000000b', '7b000000-0000-0000-0000-0000000000e1', '7b000000-0000-0000-0000-0000000000a1', 5);

-- ======================= Ana (dona da A): controle positivo =======================
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');

-- Contagens exatas: 2 categorias do seed + 2 alvos; 6 receitas do seed + 3 alvos; 30 composições do seed + 1 alvo.
select is((select count(*)::int from public.categoria where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  4, 'controle: Ana vê as 4 categorias da A (2 do seed + 2 alvos)');
select is((select count(*)::int from public.receita where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  9, 'controle: Ana vê as 9 receitas da A (6 do seed + 3 alvos)');
select is((select count(*)::int from public.receita_ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  31, 'controle: Ana vê as 31 composições da A (30 do seed + o alvo)');
select is((select count(*)::int from public.categoria where confeitaria_id = '00000000-0000-0000-0000-00000000000b')
        + (select count(*)::int from public.receita where confeitaria_id = '00000000-0000-0000-0000-00000000000b')
        + (select count(*)::int from public.receita_ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000b'),
  0, 'controle: Ana não vê nenhuma categoria, receita ou composição da B');

select lives_ok($$ insert into public.categoria (confeitaria_id, nome)
                   values ('00000000-0000-0000-0000-00000000000a', 'Cat da Ana') $$,
  'controle: Ana cria categoria na A');
select lives_ok($$ insert into public.receita (confeitaria_id, categoria_id, nome, rendimento_informado)
                   select c.confeitaria_id, c.id, 'Receita da Ana', 20
                   from public.categoria c
                   where c.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and c.nome = 'Cat da Ana' $$,
  'controle: Ana cria receita (com a categoria dela) na A');
select lives_ok($$ insert into public.receita (confeitaria_id, nome, massa_pronta_g, peso_por_doce_g)
                   values ('00000000-0000-0000-0000-00000000000a', 'Receita por peso da Ana', 510, 18) $$,
  'controle: Ana cria receita com rendimento por peso (massa e peso)');
select lives_ok($$ insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
                   select r.confeitaria_id, r.id, i.id, 100
                   from public.receita r, public.ingrediente i
                   where r.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and r.nome = 'Receita da Ana'
                     and i.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and i.nome = 'Leite condensado' $$,
  'controle: Ana cria composição (100 g de Leite condensado) na receita dela');

-- ---------------- integração: composição -> custo da receita na view, lida como Ana ----------------
-- A view roda com as permissões da Ana (security_invoker): para enxergar o custo, o RLS de
-- receita, receita_ingrediente, ingrediente e ingrediente_preco precisa deixar passar, nas quatro.
-- 100 g x (6,79 / 395) = 1,718987.
select is((select round(custo_receita, 6) from public.v_receita_custo where nome = 'Receita da Ana'),
  1.718987, 'integração: v_receita_custo mostra o custo da receita nova (100 x 6,79 / 395), lida como Ana');
select is((select rendimento_usado from public.v_receita_custo where nome = 'Receita por peso da Ana'),
  28::numeric, 'integração: rendimento por peso (floor(510 / 18) = 28) aparece na view');
select lives_ok($$ update public.receita_ingrediente set quantidade = 200
                   where receita_id = (select id from public.receita where nome = 'Receita da Ana'
                                       and confeitaria_id = '00000000-0000-0000-0000-00000000000a') $$,
  'controle: Ana dobra a quantidade da composição');
select is((select round(custo_receita, 6) from public.v_receita_custo where nome = 'Receita da Ana'),
  3.437975, 'integração: depois de dobrar a quantidade o custo da view dobra (200 x 6,79 / 395)');
select lives_ok($$ delete from public.receita_ingrediente
                   where receita_id = (select id from public.receita where nome = 'Receita da Ana'
                                       and confeitaria_id = '00000000-0000-0000-0000-00000000000a') $$,
  'D4: Ana APAGA a própria composição (parte da receita; nada aponta para ela)');
select is((select count(*)::int from public.receita_ingrediente
           where receita_id = (select id from public.receita where nome = 'Receita da Ana'
                               and confeitaria_id = '00000000-0000-0000-0000-00000000000a')),
  0, 'D4: a composição realmente sumiu (lida como Ana)');
select is((select custo_receita from public.v_receita_custo where nome = 'Receita da Ana'),
  0::numeric, 'integração: sem composição a receita custa 0 na view');

-- ---------------- arquivar em vez de apagar (D4, caso 9) ----------------
select lives_ok($$ update public.categoria set arquivado_em = now()
                   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Cat da Ana' $$,
  'controle: Ana arquiva a própria categoria');
select lives_ok($$ update public.receita set arquivado_em = now()
                   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Receita da Ana' $$,
  'controle: Ana arquiva a própria receita');
select lives_ok($$ insert into public.categoria (confeitaria_id, nome)
                   values ('00000000-0000-0000-0000-00000000000a', 'Cat da Ana') $$,
  'arquivar libera o nome: Ana cria outra categoria "Cat da Ana" ativa');
select throws_ok($$ update public.categoria set arquivado_em = null
                    where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Cat da Ana'
                      and arquivado_em is not null $$,
  '23505', null, 'D4: restaurar a arquivada com o nome já em uso por uma ativa é recusado (23505)');
select throws_ok($$ delete from public.categoria where id = '7a000000-0000-0000-0000-0000000000c2' $$,
  '42501', 'permission denied for table categoria', 'D4/caso 9: Ana não apaga categoria (só arquiva)');
select throws_ok($$ delete from public.receita where id = '7a000000-0000-0000-0000-0000000000e2' $$,
  '42501', 'permission denied for table receita', 'D4/caso 9: Ana não apaga receita (só arquiva)');

-- ---------------- valores absurdos (casos 5 e 6) atravessando grant e policy ----------------
-- Payload válido em tudo, menos o valor: o único motivo de falhar é o CHECK (23514).
select throws_ok($$ update public.receita set rendimento_informado = 0
                    where id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'caso 6: rendimento informado zero é recusado (23514; seria divisão por zero)');
select throws_ok($$ update public.receita set massa_pronta_g = 1, peso_por_doce_g = 18
                    where id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'caso 6: massa menor que o peso do doce é recusada (23514; floor daria rendimento 0)');
select throws_ok($$ update public.receita_ingrediente set quantidade = 'NaN'
                    where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'caso 5: quantidade NaN é recusada (23514)');
select throws_ok($$ update public.receita_ingrediente set quantidade = 0
                    where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '23514', null, 'caso 5: quantidade zero é recusada (23514)');

-- ---------------- N5: ’ conta como ' e – conta como - no nome único (receita e categoria) ----------------
-- Efeito do ajuste da P1 (’ e – são aceitos): o índice único passa a ser sobre lower(translate(nome, '’–', '''-')),
-- então a grafia curva colide com a reta. O banco guarda o texto digitado; só compara normalizado. Alvos com sufixo
-- " N5", criados pelo teste. A mensagem 23505 cita o índice da tabela.
select lives_ok($$ insert into public.receita (confeitaria_id, nome, rendimento_informado)
                   values ('00000000-0000-0000-0000-00000000000a', 'Receita d''água N5', 10) $$,
  'N5 controle: Ana cria a receita "Receita d''água N5" (apóstrofo reto)');
select throws_ok($$ insert into public.receita (confeitaria_id, nome, rendimento_informado)
                    values ('00000000-0000-0000-0000-00000000000a', U&'Receita d\2019água N5', 10) $$,
  '23505', 'duplicate key value violates unique constraint "receita_nome_unico_ativo"',
  'N5: Ana não cria a receita com apóstrofo curvo quando a com apóstrofo reto está ativa');
select lives_ok($$ insert into public.categoria (confeitaria_id, nome)
                   values ('00000000-0000-0000-0000-00000000000a', 'Cat - N5') $$,
  'N5 controle: Ana cria a categoria "Cat - N5" (hífen)');
select throws_ok($$ insert into public.categoria (confeitaria_id, nome)
                    values ('00000000-0000-0000-0000-00000000000a', U&'Cat \2013 N5') $$,
  '23505', 'duplicate key value violates unique constraint "categoria_nome_unico_ativo"',
  'N5: Ana não cria a categoria com travessão quando a com hífen está ativa');
select matches((select indexdef from pg_indexes where schemaname = 'public' and indexname = 'receita_nome_unico_ativo'),
  'translate\(', 'N5 catálogo: o índice receita_nome_unico_ativo usa translate()');

-- ---------------- colunas protegidas (D7, A6, A10): a dona legítima também não pode ----------------
select throws_ok($$ update public.receita set confeitaria_id = '00000000-0000-0000-0000-00000000000b'
                    where id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '42501', 'permission denied for table receita', 'A6: Ana não "doa" receita para a B (confeitaria_id)');
select throws_ok($$ update public.receita set id = '7a000000-0000-0000-0000-0000000000ff'
                    where id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '42501', 'permission denied for table receita', 'A6: Ana não altera o id da receita');
select throws_ok($$ update public.receita set criado_em = '2000-01-01'
                    where id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '42501', 'permission denied for table receita', 'A6: Ana não altera criado_em da receita');
select throws_ok($$ insert into public.receita (id, confeitaria_id, nome, rendimento_informado)
                    values ('7b000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000a', 'Sonda de id', 10) $$,
  '42501', 'permission denied for table receita', 'A10: Ana não escolhe o id da receita no INSERT (não vira oráculo de UUID alheio)');
select throws_ok($$ insert into public.receita (arquivado_em, confeitaria_id, nome, rendimento_informado)
                    values (now(), '00000000-0000-0000-0000-00000000000a', 'Nasce arquivada', 10) $$,
  '42501', 'permission denied for table receita', 'receita nasce ativa: Ana não define arquivado_em no INSERT');
select throws_ok($$ update public.categoria set confeitaria_id = '00000000-0000-0000-0000-00000000000b'
                    where id = '7a000000-0000-0000-0000-0000000000c1' $$,
  '42501', 'permission denied for table categoria', 'A6: Ana não "doa" categoria para a B');
select throws_ok($$ update public.categoria set id = '7a000000-0000-0000-0000-0000000000fe'
                    where id = '7a000000-0000-0000-0000-0000000000c1' $$,
  '42501', 'permission denied for table categoria', 'A6: Ana não altera o id da categoria');
select throws_ok($$ update public.categoria set criado_em = '2000-01-01'
                    where id = '7a000000-0000-0000-0000-0000000000c1' $$,
  '42501', 'permission denied for table categoria', 'A6: Ana não altera criado_em da categoria');
select throws_ok($$ insert into public.categoria (id, confeitaria_id, nome)
                    values ('7b000000-0000-0000-0000-0000000000c1', '00000000-0000-0000-0000-00000000000a', 'Sonda de id') $$,
  '42501', 'permission denied for table categoria', 'A10: Ana não escolhe o id da categoria no INSERT');
-- Composição: só `quantidade` é editável (trocar receita ou ingrediente de uma linha é outra linha: decisão 9).
select throws_ok($$ update public.receita_ingrediente set receita_id = '7a000000-0000-0000-0000-0000000000e3'
                    where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '42501', 'permission denied for table receita_ingrediente', 'decisão 9: Ana não move a linha para outra receita (receita_id)');
select throws_ok($$ update public.receita_ingrediente set ingrediente_id = '7a000000-0000-0000-0000-0000000000a2'
                    where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '42501', 'permission denied for table receita_ingrediente', 'decisão 9: Ana não troca o ingrediente da linha (ingrediente_id)');
select throws_ok($$ update public.receita_ingrediente set confeitaria_id = '00000000-0000-0000-0000-00000000000b'
                    where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '42501', 'permission denied for table receita_ingrediente', 'A6: Ana não "doa" composição para a B (confeitaria_id)');
select throws_ok($$ update public.receita_ingrediente set criado_em = '2000-01-01'
                    where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  '42501', 'permission denied for table receita_ingrediente', 'A6: Ana não altera criado_em da composição');

-- Caso 2 pelo lado da Ana: gravar na B (com ids coerentes da B). Quem barra é a policy.
select throws_ok($$ insert into public.receita (confeitaria_id, nome, rendimento_informado)
                    values ('00000000-0000-0000-0000-00000000000b', 'Invasora da Ana', 10) $$,
  '42501', 'new row violates row-level security policy for table "receita"', 'caso 2: Ana não cria receita na B');
select throws_ok($$ insert into public.categoria (confeitaria_id, nome)
                    values ('00000000-0000-0000-0000-00000000000b', 'Invasora da Ana') $$,
  '42501', 'new row violates row-level security policy for table "categoria"', 'caso 2: Ana não cria categoria na B');

select tests.sair();
select is((select count(*)::int from public.receita_ingrediente
           where receita_id = '7a000000-0000-0000-0000-0000000000e1'
             and ingrediente_id = '7a000000-0000-0000-0000-0000000000a1' and quantidade = 5),
  1, 'conferido como postgres: a composição-alvo da A segue intacta (as tentativas proibidas da Ana não mexeram)');
select is((select count(*)::int from public.categoria where id = '7a000000-0000-0000-0000-0000000000c2')
        + (select count(*)::int from public.receita where id = '7a000000-0000-0000-0000-0000000000e2'),
  2, 'conferido como postgres: a categoria e a receita-alvo "para apagar" continuam existindo');
select is((select rendimento_informado from public.receita where id = '7a000000-0000-0000-0000-0000000000e1'),
  10, 'conferido como postgres: os valores absurdos não gravaram nada (rendimento segue 10)');

-- ======================= Bia (dona da B) mira a confeitaria A =======================
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');

-- Caso 1: IDOR
select is_empty($$ select 1 from public.receita where id = '7a000000-0000-0000-0000-0000000000e1' $$,
  'caso 1 (IDOR): Bia não lê a receita da A por id');
select is_empty($$ select 1 from public.categoria where id = '7a000000-0000-0000-0000-0000000000c1' $$,
  'caso 1 (IDOR): Bia não lê a categoria da A por id');
select is_empty($$ select 1 from public.receita_ingrediente where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  'caso 1 (IDOR): Bia não lê a composição da A por id');
select is((select count(*)::int from public.categoria where confeitaria_id = '00000000-0000-0000-0000-00000000000a')
        + (select count(*)::int from public.receita where confeitaria_id = '00000000-0000-0000-0000-00000000000a')
        + (select count(*)::int from public.receita_ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  0, 'caso 1: Bia não lista nada de categoria, receita ou composição da A');
select is((select count(*)::int from public.v_receita_custo where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  0, 'caso 1: Bia não enxerga receita da A nem pela view v_receita_custo');

-- Caso 2: gravar/alterar na A
select throws_ok($$ insert into public.receita (confeitaria_id, nome, rendimento_informado)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasora da Bia', 10) $$,
  '42501', 'new row violates row-level security policy for table "receita"', 'caso 2: Bia não cria receita na A');
select throws_ok($$ insert into public.categoria (confeitaria_id, nome)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasora da Bia') $$,
  '42501', 'new row violates row-level security policy for table "categoria"', 'caso 2: Bia não cria categoria na A');
select lives_ok($$ update public.receita set nome = 'Invadida pela Bia'
                   where id = '7a000000-0000-0000-0000-0000000000e1' $$,
  'caso 2: o UPDATE da Bia na receita da A não dá erro (RLS esconde a linha: 0 linhas)');
select lives_ok($$ update public.categoria set arquivado_em = now()
                   where id = '7a000000-0000-0000-0000-0000000000c1' $$,
  'caso 2: o "arquivar" da Bia na categoria da A não dá erro (0 linhas)');
select lives_ok($$ update public.receita set arquivado_em = now()
                   where id = '7a000000-0000-0000-0000-0000000000e1' $$,
  'caso 2: o "arquivar" da Bia na receita da A não dá erro (0 linhas)');
select lives_ok($$ update public.receita_ingrediente set quantidade = 999
                   where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  'caso 2: o UPDATE da Bia na composição da A não dá erro (0 linhas)');
select lives_ok($$ delete from public.receita_ingrediente
                   where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  'caso 2: o DELETE da Bia na composição da A não dá erro (RLS esconde a linha: 0 linhas)');
select throws_ok($$ update public.receita set confeitaria_id = '00000000-0000-0000-0000-00000000000a'
                    where id = '7b000000-0000-0000-0000-0000000000e1' $$,
  '42501', 'permission denied for table receita', 'caso 2: Bia não move a própria receita para a A (confeitaria_id sem UPDATE)');

-- Caso 3: ligação cruzada com usuária LOGADA. confeitaria_id = B passa na policy da Bia, mas o par
-- (B, X da A) não existe: a FK composta recusa com 23503.
select throws_ok($$ insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
                    values ('00000000-0000-0000-0000-00000000000b', '7b000000-0000-0000-0000-0000000000e1',
                            '7a000000-0000-0000-0000-0000000000a1', 1) $$,
  '23503', null, 'caso 3: Bia liga receita da B a ingrediente da A (FK composta recusa: 23503)');
select throws_ok($$ insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
                    values ('00000000-0000-0000-0000-00000000000b', '7a000000-0000-0000-0000-0000000000e1',
                            '7b000000-0000-0000-0000-0000000000a1', 1) $$,
  '23503', null, 'caso 3: Bia liga receita da A a ingrediente da B (FK composta recusa: 23503)');
select throws_ok($$ insert into public.receita (confeitaria_id, categoria_id, nome, rendimento_informado)
                    values ('00000000-0000-0000-0000-00000000000b', '7a000000-0000-0000-0000-0000000000c1', 'Ligação cruzada', 10) $$,
  '23503', null, 'caso 3: Bia cria receita da B com categoria da A (FK composta recusa: 23503)');
select throws_ok($$ insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
                    values ('00000000-0000-0000-0000-00000000000a', '7b000000-0000-0000-0000-0000000000e1',
                            '7a000000-0000-0000-0000-0000000000a1', 1) $$,
  '42501', 'new row violates row-level security policy for table "receita_ingrediente"',
  'caso 3: com confeitaria_id = A a policy já barra a Bia antes da FK (42501)');

-- Controles positivos da Bia: o mesmo tipo de comando, na B, passa.
select lives_ok($$ insert into public.categoria (confeitaria_id, nome)
                   values ('00000000-0000-0000-0000-00000000000b', 'Cat da Bia') $$,
  'controle: Bia cria categoria na B');
select lives_ok($$ insert into public.receita (confeitaria_id, categoria_id, nome, rendimento_informado)
                   select c.confeitaria_id, c.id, 'Receita da Bia', 10
                   from public.categoria c
                   where c.confeitaria_id = '00000000-0000-0000-0000-00000000000b' and c.nome = 'Cat da Bia' $$,
  'controle: Bia cria receita (com categoria da B) na B');
select lives_ok($$ update public.categoria set arquivado_em = now() where id = '7b000000-0000-0000-0000-0000000000c1' $$,
  'controle: Bia arquiva categoria da B');
select lives_ok($$ update public.receita set nome = 'Receita alvo B editada' where id = '7b000000-0000-0000-0000-0000000000e1' $$,
  'controle: Bia renomeia receita da B');
select lives_ok($$ delete from public.receita_ingrediente where receita_id = '7b000000-0000-0000-0000-0000000000e1' $$,
  'controle: Bia apaga a composição da B (o DELETE em si funciona para quem é dona)');

select tests.sair();
select is((select nome::text from public.receita where id = '7a000000-0000-0000-0000-0000000000e1'),
  'Receita alvo A', 'conferido como postgres: a receita da A não foi renomeada pela Bia');
select is((select count(*)::int from public.categoria where id = '7a000000-0000-0000-0000-0000000000c1' and arquivado_em is null)
        + (select count(*)::int from public.receita where id = '7a000000-0000-0000-0000-0000000000e1' and arquivado_em is null),
  2, 'conferido como postgres: categoria e receita da A continuam ativas (a Bia não arquivou)');
select is((select quantidade::numeric from public.receita_ingrediente where receita_id = '7a000000-0000-0000-0000-0000000000e1'),
  5::numeric, 'conferido como postgres: a composição da A continua com quantidade 5 e continua existindo (a Bia não alterou nem apagou)');
select is((select count(*)::int from public.receita_ingrediente where receita_id = '7b000000-0000-0000-0000-0000000000e1'),
  0, 'conferido como postgres: a composição da B foi mesmo apagada pela Bia (o controle positivo vale)');
select is((select count(*)::int from public.receita
           where confeitaria_id = '00000000-0000-0000-0000-00000000000b' and nome = 'Ligação cruzada'),
  0, 'conferido como postgres: nenhuma receita de ligação cruzada nasceu');

-- ======================= Caio: logado, sem vínculo =======================
select tests.autenticar_como('cccccccc-0000-0000-0000-000000000001');

select is_empty($$ select 1 from public.categoria $$, 'caso 6: Caio (sem vínculo) não vê nenhuma categoria');
select is_empty($$ select 1 from public.receita $$, 'caso 6: Caio não vê nenhuma receita');
select is_empty($$ select 1 from public.receita_ingrediente $$, 'caso 6: Caio não vê nenhuma composição');
select is_empty($$ select 1 from public.v_receita_custo $$, 'caso 6: Caio não vê nenhuma linha em v_receita_custo');
select throws_ok($$ insert into public.receita (confeitaria_id, nome, rendimento_informado)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasora do Caio', 10) $$,
  '42501', 'new row violates row-level security policy for table "receita"', 'caso 6: Caio não cria receita na A');
select throws_ok($$ insert into public.categoria (confeitaria_id, nome)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasora do Caio') $$,
  '42501', 'new row violates row-level security policy for table "categoria"', 'caso 6: Caio não cria categoria na A');
select throws_ok($$ insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-0000000000e1',
                            '7a000000-0000-0000-0000-0000000000a2', 1) $$,
  '42501', 'new row violates row-level security policy for table "receita_ingrediente"', 'caso 6: Caio não cria composição na A');
select lives_ok($$ delete from public.receita_ingrediente where receita_id = '7a000000-0000-0000-0000-0000000000e1' $$,
  'caso 6: o DELETE do Caio na composição da A não dá erro (0 linhas)');

select tests.sair();
select is((select count(*)::int from public.receita_ingrediente where receita_id = '7a000000-0000-0000-0000-0000000000e1'),
  1, 'conferido como postgres: a composição da A continua lá depois do DELETE do Caio');

-- Estado do catálogo: a prova estrutural do que os ataques acima exercitam (D4).
select ok(has_table_privilege('authenticated', 'public.receita_ingrediente', 'DELETE')
          and not has_table_privilege('authenticated', 'public.categoria', 'DELETE')
          and not has_table_privilege('authenticated', 'public.receita', 'DELETE'),
  'catálogo: DELETE só em receita_ingrediente (categoria e receita só arquivam)');
select ok(not (has_column_privilege('authenticated', 'public.receita_ingrediente', 'receita_id', 'UPDATE')
               or has_column_privilege('authenticated', 'public.receita_ingrediente', 'ingrediente_id', 'UPDATE')),
  'catálogo: receita_id e ingrediente_id da composição não são editáveis');

select * from finish();
rollback;
