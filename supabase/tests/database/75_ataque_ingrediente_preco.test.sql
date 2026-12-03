-- =====================================================================================
-- 75_ataque_ingrediente_preco — ataque A x B no histórico de preço (Fase 2, plano 02-04)
-- =====================================================================================
-- O preço de embalagem manda no custo de TUDO que usa o ingrediente (view v_ingrediente_custo_atual
-- -> v_receita_custo -> v_produto_preco). Quem mexe no preço mexe no preço sugerido da confeitaria
-- inteira, por isso este arquivo ataca por vários lados. Casos de abuso do CLAUDE.md cobertos:
--   1 IDOR (ler preço de outra confeitaria)     2 gravar/corrigir na confeitaria alheia
--   3 ligação cruzada (preço da B -> ingrediente da A, com usuária LOGADA)
--   5 valores absurdos (negativo, zero, NaN)    6 usuária logada sem vínculo
--   7 reescrever o histórico (mudar a data, apagar)   8 colunas protegidas (id, criado_em, dono)
--
-- Duas decisões de banco que este teste prova (ver a migration policies_ingrediente_preco):
--   D5  preço é EDITÁVEL (corrigir erro de digitação) mas NÃO se apaga e NÃO muda de data:
--       `vigente_desde` e `ingrediente_id` são colunas ESTRUTURAIS (decisão 9). Mudar a data muda
--       qual preço vale hoje; mudar o ingrediente move o preço para outro produto.
--   D7  o GRANT é por coluna; sem o privilégio na coluna o erro é 42501 ANTES de qualquer policy.
--
-- Por que os `throws_ok` conferem a MENSAGEM e não só o código: 42501 tem duas origens com
-- mensagens diferentes. "permission denied for table X" = barreira do GRANT; "new row violates
-- row-level security policy" = barreira da policy. Sem conferir, uma policy poderia mascarar um
-- grant aberto (e o teste ficaria verde com o furo aberto). Cada ataque mira UMA camada.
--
-- Armadilha: UPDATE/DELETE que o RLS esconde NÃO dão erro, só afetam 0 linhas. Para provar
-- "não alterou", voltamos a ser postgres (`tests.sair()`) e lemos o valor.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(38);

-- ---- preparação como postgres (BYPASSRLS): usuárias, vínculos e alvos criados pelo teste ----
-- Alvos próprios e sem dependentes: um ataque contra linha do seed poderia "falhar" por índice
-- único ou FK e esconder um furo de segurança.
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
select tests.criar_usuaria('caio@exemplo.test', 'cccccccc-0000-0000-0000-000000000001');

-- Ana é dona da A; Bia é dona da B; Caio está logado mas NÃO tem vínculo nenhum.
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('7a000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'Alvo de preço A', 'g'),
  ('7b000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000b', 'Alvo de preço B', 'g');

-- Datas FIXAS nos alvos: depois comparamos com o literal para provar que a data não mudou.
insert into public.ingrediente_preco (id, confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde) values
  ('7a000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a',
   '7a000000-0000-0000-0000-000000000002', 100, 10.00, '2026-11-20 12:00:00+00'),
  ('7b000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000b',
   '7b000000-0000-0000-0000-000000000002', 100, 10.00, '2026-11-20 12:00:00+00');

-- ---------------- controle positivo: Ana usa os preços da própria confeitaria ----------------
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');

select is((select count(*)::int from public.ingrediente_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  15, 'controle: Ana vê os 15 preços da A (14 do seed + o alvo)');
select is((select count(*)::int from public.ingrediente_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000b'),
  0, 'controle: Ana não vê nenhum preço da B');
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                   values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000002',
                           200, 20.00, now() + interval '1 minutes') $$,
  'controle: Ana lança preço novo para o alvo da A');
select lives_ok($$ update public.ingrediente_preco set qtd_embalagem = 100, preco_embalagem = 12.00
                   where id = '7a000000-0000-0000-0000-000000000003' $$,
  'controle: Ana corrige quantidade e preço de um preço da A (D5)');
select is((select preco_embalagem::numeric from public.ingrediente_preco where id = '7a000000-0000-0000-0000-000000000003'),
  12.00, 'controle: a correção da Ana valeu (lida como Ana)');

-- ---------------- integração: o preço lançado pela Ana move o custo na view ----------------
-- Leite condensado do seed A: 6,79 / 395 = 0,017190 por grama. A Ana lança 7,90 vigente desde 1 hora
-- atrás (já vale; o do seed é de 01/12/2026). A view roda com as permissões da Ana (security_invoker),
-- então só enxerga o que o RLS das DUAS tabelas deixa: ingrediente e ingrediente_preco.
select is((select round(custo_por_unidade, 6) from public.v_ingrediente_custo_atual
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Leite condensado'),
  0.017190, 'integração: custo do Leite condensado antes do novo preço (6,79 / 395), lido como Ana');
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                   select '00000000-0000-0000-0000-00000000000a', i.id, 395, 7.90, now() - interval '1 hour'
                   from public.ingrediente i
                   where i.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and i.nome = 'Leite condensado' $$,
  'integração: Ana lança novo preço vigente do Leite condensado');
select is((select round(custo_por_unidade, 6) from public.v_ingrediente_custo_atual
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Leite condensado'),
  0.020000, 'integração: a view mostra o custo novo (7,90 / 395 = 0,02), lido como Ana');

-- ---------------- valores absurdos (caso 5) atravessando grant e policy ----------------
-- Payload válido em tudo, menos o valor: o único motivo de falhar é o CHECK do domínio (23514).
select throws_ok($$ update public.ingrediente_preco set preco_embalagem = -1
                    where id = '7a000000-0000-0000-0000-000000000003' $$,
  '23514', null, 'caso 5: preço negativo é recusado (23514)');
select throws_ok($$ update public.ingrediente_preco set qtd_embalagem = 0
                    where id = '7a000000-0000-0000-0000-000000000003' $$,
  '23514', null, 'caso 5/6: quantidade de embalagem zero é recusada (23514; seria divisor zero)');
select throws_ok($$ update public.ingrediente_preco set qtd_embalagem = 'NaN'
                    where id = '7a000000-0000-0000-0000-000000000003' $$,
  '23514', null, 'caso 5: quantidade NaN é recusada (23514)');

-- ---------------- colunas protegidas (D5, D7, A6, A10): a dona legítima também não pode ----------------
-- Cada ataque tem payload válido nas outras camadas; só o GRANT por coluna pode barrar.
select throws_ok($$ update public.ingrediente_preco set vigente_desde = '2026-11-21 12:00:00+00'
                    where id = '7a000000-0000-0000-0000-000000000003' $$,
  '42501', 'permission denied for table ingrediente_preco', 'D5/caso 7: Ana não muda vigente_desde (reescrever o histórico)');
select throws_ok($$ update public.ingrediente_preco
                    set ingrediente_id = (select id from public.ingrediente
                                          where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Ovo')
                    where id = '7a000000-0000-0000-0000-000000000003' $$,
  '42501', 'permission denied for table ingrediente_preco', 'decisão 9: Ana não move o preço para outro ingrediente');
select throws_ok($$ update public.ingrediente_preco set confeitaria_id = '00000000-0000-0000-0000-00000000000b'
                    where id = '7a000000-0000-0000-0000-000000000003' $$,
  '42501', 'permission denied for table ingrediente_preco', 'A6: Ana não "doa" preço para a B (confeitaria_id)');
select throws_ok($$ update public.ingrediente_preco set id = '7a000000-0000-0000-0000-0000000000ff'
                    where id = '7a000000-0000-0000-0000-000000000003' $$,
  '42501', 'permission denied for table ingrediente_preco', 'A6: Ana não altera o id');
select throws_ok($$ update public.ingrediente_preco set criado_em = '2000-01-01'
                    where id = '7a000000-0000-0000-0000-000000000003' $$,
  '42501', 'permission denied for table ingrediente_preco', 'A6: Ana não altera criado_em');
select throws_ok($$ insert into public.ingrediente_preco (id, confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('7b000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a',
                            '7a000000-0000-0000-0000-000000000002', 100, 10.00, now() + interval '2 minutes') $$,
  '42501', 'permission denied for table ingrediente_preco', 'A10: Ana não escolhe o id no INSERT (42501, e não 23505: não vira oráculo de UUID alheio)');
select throws_ok($$ insert into public.ingrediente_preco (criado_em, confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('2000-01-01', '00000000-0000-0000-0000-00000000000a',
                            '7a000000-0000-0000-0000-000000000002', 100, 10.00, now() + interval '2 minutes') $$,
  '42501', 'permission denied for table ingrediente_preco', 'A6: Ana não escolhe criado_em no INSERT');
select throws_ok($$ delete from public.ingrediente_preco where id = '7a000000-0000-0000-0000-000000000003' $$,
  '42501', 'permission denied for table ingrediente_preco', 'D5/caso 7: Ana não apaga preço (o histórico não some)');
-- Caso 2 pelo lado da Ana: gravar preço na B, com ingrediente da B (payload coerente). Quem barra é a policy.
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000b', '7b000000-0000-0000-0000-000000000002',
                            100, 10.00, now() + interval '2 minutes') $$,
  '42501', 'new row violates row-level security policy for table "ingrediente_preco"',
  'caso 2: Ana não lança preço na B (WITH CHECK da policy)');

select tests.sair();
select is((select vigente_desde from public.ingrediente_preco where id = '7a000000-0000-0000-0000-000000000003'),
  '2026-11-20 12:00:00+00'::timestamptz, 'conferido como postgres: a data do preço do alvo da A continua a original');
select is((select ingrediente_id::text from public.ingrediente_preco where id = '7a000000-0000-0000-0000-000000000003'),
  '7a000000-0000-0000-0000-000000000002', 'conferido como postgres: o preço do alvo continua ligado ao mesmo ingrediente');
select is((select count(*)::int from public.ingrediente_preco where id = '7a000000-0000-0000-0000-000000000003'),
  1, 'conferido como postgres: o preço do alvo da A continua existindo (DELETE da Ana não apagou)');

-- ---------------- caso 1, 2 e 3: Bia (dona da B) mira os preços da A ----------------
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');

select is_empty($$ select 1 from public.ingrediente_preco where id = '7a000000-0000-0000-0000-000000000003' $$,
  'caso 1 (IDOR): Bia não lê o preço do alvo da A por id');
select is((select count(*)::int from public.ingrediente_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  0, 'caso 1: Bia não lista nenhum preço da A');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000002',
                            100, 0.01, now() + interval '3 minutes') $$,
  '42501', 'new row violates row-level security policy for table "ingrediente_preco"',
  'caso 2: Bia não lança preço na A (WITH CHECK da policy; payload válido, data inédita)');
select lives_ok($$ update public.ingrediente_preco set preco_embalagem = 0.01
                   where id = '7a000000-0000-0000-0000-000000000003' $$,
  'caso 2: o UPDATE da Bia no preço da A não dá erro (RLS esconde a linha: 0 linhas afetadas)');
-- Caso 3: ligação cruzada com usuária LOGADA. confeitaria_id = B passa na policy da Bia, mas o par
-- (B, ingrediente da A) não existe em `ingrediente`: a FK composta recusa com 23503. A data (+6 min) é
-- inédita de propósito: com data repetida o índice único (23505) responderia antes da FK e mascararia o teste.
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000b', '7a000000-0000-0000-0000-000000000002',
                            100, 0.01, now() + interval '6 minutes') $$,
  '23503', null, 'caso 3: Bia liga preço da B a ingrediente da A (FK composta recusa: 23503)');
select throws_ok($$ update public.ingrediente_preco set confeitaria_id = '00000000-0000-0000-0000-00000000000a'
                    where id = '7b000000-0000-0000-0000-000000000003' $$,
  '42501', 'permission denied for table ingrediente_preco', 'caso 2: Bia não move o próprio preço para a A (confeitaria_id sem UPDATE)');
-- Controles positivos da Bia: o mesmo tipo de comando, na B, passa.
select lives_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                   values ('00000000-0000-0000-0000-00000000000b', '7b000000-0000-0000-0000-000000000002',
                           100, 11.00, now() + interval '5 minutes') $$,
  'controle: Bia lança preço no alvo da B');
select lives_ok($$ update public.ingrediente_preco set preco_embalagem = 13.00
                   where id = '7b000000-0000-0000-0000-000000000003' $$,
  'controle: Bia corrige o preço do alvo da B');

select tests.sair();
select is((select preco_embalagem::numeric from public.ingrediente_preco where id = '7a000000-0000-0000-0000-000000000003'),
  12.00, 'conferido como postgres: o preço da A continua 12,00 (UPDATE da Bia afetou 0 linhas)');
select is((select preco_embalagem::numeric from public.ingrediente_preco where id = '7b000000-0000-0000-0000-000000000003'),
  13.00, 'conferido como postgres: o preço da B mudou para 13,00 (a correção legítima da Bia valeu)');
select is((select count(*)::int from public.ingrediente_preco where ingrediente_id = '7a000000-0000-0000-0000-000000000002'),
  2, 'conferido como postgres: o alvo da A tem só os 2 preços legítimos (o original e o lançado pela Ana; nenhum intruso da Bia)');

-- ---------------- caso 6: Caio está logado, mas sem vínculo ----------------
select tests.autenticar_como('cccccccc-0000-0000-0000-000000000001');

select is_empty($$ select 1 from public.ingrediente_preco $$,
  'caso 6: Caio (sem vínculo) não vê nenhum preço');
select throws_ok($$ insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000002',
                            100, 0.01, now() + interval '4 minutes') $$,
  '42501', 'new row violates row-level security policy for table "ingrediente_preco"', 'caso 6: Caio não grava preço na A');
select is_empty($$ select 1 from public.ingrediente_preco where id = '7a000000-0000-0000-0000-000000000003' $$,
  'caso 6: Caio não lê o preço do alvo da A por id');

select tests.sair();

-- Estado do catálogo (a prova "estrutural" do que os ataques acima exercitam).
select ok(not (has_column_privilege('authenticated', 'public.ingrediente_preco', 'vigente_desde', 'UPDATE')
               or has_table_privilege('authenticated', 'public.ingrediente_preco', 'DELETE')),
  'catálogo: authenticated não tem UPDATE em vigente_desde nem DELETE em ingrediente_preco');

select * from finish();
rollback;
