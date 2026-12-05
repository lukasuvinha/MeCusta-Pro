-- =====================================================================================
-- 77_ataque_custos_e_produtos — ataque A x B em custo_fixo e produto (Fase 2, plano 02-05)
-- =====================================================================================
-- As duas últimas tabelas de negócio. O custo fixo entra no custo de TODO produto (rateio por
-- unidade) e o produto carrega o preço praticado, então um vazamento aqui expõe a margem da
-- confeitaria inteira. Casos de abuso do CLAUDE.md cobertos:
--   1 IDOR            2 gravar/alterar/apagar na alheia     3 ligação cruzada (receita da A no produto da B)
--   5 valores absurdos  6 usuária logada sem vínculo        9 apagar em uso -> arquivar
--
-- Decisão D4 (o que apaga e o que arquiva), provada aqui:
--   * custo_fixo PODE ser apagado: nada aponta para ele (as vendas da Fase 6 guardam o custo
--     em snapshot), então apagar não quebra histórico.
--   * produto NÃO se apaga: arquiva (`arquivado_em`). Vendas futuras apontam para ele.
-- Decisão 9: `produto.receita_id` não é editável. Trocar a receita muda o que o produto É (e
-- o custo de todo o histórico de preço dele); quem errou cria outro produto e arquiva este.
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
select plan(84);

-- ---- preparação como postgres (BYPASSRLS): usuárias, vínculos e alvos criados pelo teste ----
-- Alvos próprios (nunca linhas do seed) e sem dependentes: um ataque contra linha do seed
-- poderia "falhar" por índice único ou FK e esconder um furo de segurança.
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
select tests.criar_usuaria('caio@exemplo.test', 'cccccccc-0000-0000-0000-000000000001');

insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

-- Receitas-alvo sem composição (custo 0): o custo do produto fica só com embalagem, mão de obra
-- e custo fixo, o que torna as contas do teste exatas. e1/e3 da A, e1 da B.
insert into public.receita (id, confeitaria_id, nome, rendimento_informado) values
  ('7a000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000a', 'Receita alvo A',  10),
  ('7a000000-0000-0000-0000-0000000000e3', '00000000-0000-0000-0000-00000000000a', 'Receita outra A', 10),
  ('7b000000-0000-0000-0000-0000000000e1', '00000000-0000-0000-0000-00000000000b', 'Receita alvo B',  10);
-- Custo fixo-alvo: 10 x 0,5 = 5 de custo mensal (some ao total da A, que no seed é 68).
insert into public.custo_fixo (id, confeitaria_id, nome, valor_mensal, percentual_confeitaria) values
  ('7a000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'CF alvo A', 10, 0.5),
  ('7b000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000b', 'CF alvo B', 10, 0.5);
insert into public.produto (id, confeitaria_id, receita_id, nome, preco_praticado) values
  ('7a000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-0000000000e1', 'Produto alvo A', 10),
  ('7b000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000b', '7b000000-0000-0000-0000-0000000000e1', 'Produto alvo B', 10);

-- ======================= Ana (dona da A): controle positivo =======================
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');

-- Contagens exatas: 4 custos fixos do seed + 1 alvo; 6 produtos do seed + 1 alvo.
select is((select count(*)::int from public.custo_fixo where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  5, 'controle: Ana vê os 5 custos fixos da A (4 do seed + o alvo)');
select is((select count(*)::int from public.produto where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  7, 'controle: Ana vê os 7 produtos da A (6 do seed + o alvo)');
select is((select count(*)::int from public.custo_fixo where confeitaria_id = '00000000-0000-0000-0000-00000000000b')
        + (select count(*)::int from public.produto where confeitaria_id = '00000000-0000-0000-0000-00000000000b'),
  0, 'controle: Ana não vê nenhum custo fixo nem produto da B');
select is((select count(*)::int from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  1, 'controle: Ana lê a linha da A em v_custo_fixo_unitario (a view enxerga a cadeia confeitaria + custo_fixo)');
select is((select count(*)::int from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  7, 'controle: Ana lê os 7 produtos da A em v_produto_preco (a view enxerga produto, receita, ingrediente e custo fixo)');

-- ---------------- custo fixo: criar, alterar, integrar com a view, APAGAR (D4) ----------------
select lives_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                   values ('00000000-0000-0000-0000-00000000000a', 'CF da Ana', 100, 0.5) $$,
  'controle: Ana cria custo fixo na A');
-- Total da A: 68 (seed) + 5 (alvo) + 100 x 0,5 = 123.
select is((select custo_fixo_mensal from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  123::numeric, 'integração: o custo fixo novo entra no custo fixo mensal da view (68 + 5 + 50), lida como Ana');
select lives_ok($$ update public.custo_fixo set valor_mensal = 200
                   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'CF da Ana' $$,
  'controle: Ana altera o valor mensal do custo fixo dela');
select is((select custo_fixo_mensal from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  173::numeric, 'integração: depois de dobrar o valor a view soma 68 + 5 + 100');
select lives_ok($$ update public.custo_fixo set nome = 'CF da Ana renomeado', percentual_confeitaria = 0.25
                   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'CF da Ana' $$,
  'controle: Ana renomeia o custo fixo e muda o percentual');
select lives_ok($$ delete from public.custo_fixo
                   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'CF da Ana renomeado' $$,
  'D4: Ana APAGA o próprio custo fixo (nada aponta para ele)');
select is((select count(*)::int from public.custo_fixo
           where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome like 'CF da Ana%'),
  0, 'D4: o custo fixo realmente sumiu (lido como Ana)');
select is((select custo_fixo_mensal from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  73::numeric, 'integração: apagado o custo fixo, a view volta a 68 + 5');

-- N5: ’ conta como ' e – conta como - no nome único do custo fixo. Efeito do ajuste da P1 (’ e – são aceitos).
-- custo_fixo_nome_unico é um índice TOTAL (custo fixo não arquiva), sobre lower(translate(nome, '’–', '''-')).
-- Valor 0 e percentual 0 para não mexer na soma da view; os dois são apagados no fim do bloco (D4: a dona apaga).
select lives_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                   values ('00000000-0000-0000-0000-00000000000a', 'CF - N5', 0, 0) $$,
  'N5 controle: Ana cria o custo fixo "CF - N5" (hífen)');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('00000000-0000-0000-0000-00000000000a', U&'CF \2013 N5', 0, 0) $$,
  '23505', 'duplicate key value violates unique constraint "custo_fixo_nome_unico"',
  'N5: Ana não cria o custo fixo com travessão quando o com hífen existe');
select matches((select indexdef from pg_indexes where schemaname = 'public' and indexname = 'custo_fixo_nome_unico'),
  'translate\(', 'N5 catálogo: o índice custo_fixo_nome_unico usa translate()');
select lives_ok($$ delete from public.custo_fixo where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'CF - N5' $$,
  'N5 limpeza: Ana apaga o custo fixo de teste (a soma da view volta ao que era)');

-- ---------------- produto: criar, alterar preço, integrar com a view, ARQUIVAR (D4) ----------------
select lives_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado)
                   values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-0000000000e1', 'Produto da Ana', 10) $$,
  'controle: Ana cria produto na A (com receita da A)');
-- Receita sem composição custa 0; custo fixo por unidade = 73 / 200 = 0,365; lucro = 10 - 0,365.
select is((select lucro_por_unidade from public.v_produto_preco where nome = 'Produto da Ana'),
  9.635::numeric, 'integração: lucro por unidade do produto novo = 10 - 0,365 de custo fixo, lido como Ana');
select lives_ok($$ update public.produto set preco_praticado = 20
                   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Produto da Ana' $$,
  'controle: Ana altera o preço praticado do produto dela');
select is((select lucro_por_unidade from public.v_produto_preco where nome = 'Produto da Ana'),
  19.635::numeric, 'integração: depois de subir o preço para 20 o lucro da view sobe para 19,635');
select lives_ok($$ update public.produto set nome = 'Produto da Ana v2', custo_embalagem = 1, custo_mao_de_obra = 2,
                                              markup_desejado = 1.5, unidades_por_caixa = 4, desconto_caixa = 3
                   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Produto da Ana' $$,
  'controle: Ana edita nome, embalagem, mão de obra, markup e caixa do produto dela');
select lives_ok($$ update public.produto set arquivado_em = now()
                   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Produto da Ana v2' $$,
  'controle: Ana arquiva o produto dela');
select isnt((select arquivado_em from public.produto
             where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Produto da Ana v2'),
  null, 'D4: o produto arquivado continua existindo, com arquivado_em preenchido');
select throws_ok($$ delete from public.produto where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '42501', 'permission denied for table produto', 'D4/caso 9: Ana não apaga produto (só arquiva)');
select throws_ok($$ update public.produto set receita_id = '7a000000-0000-0000-0000-0000000000e3'
                    where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '42501', 'permission denied for table produto', 'decisão 9: Ana não troca a receita do produto (receita_id sem UPDATE)');

-- ---------------- valores absurdos (casos 5 e 6) atravessando grant e policy ----------------
-- Payload válido em tudo, menos o valor: o único motivo de falhar é a constraint (23514).
select throws_ok($$ update public.produto set preco_praticado = -1
                    where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '23514', null, 'caso 5: preço praticado negativo é recusado (23514)');
select throws_ok($$ update public.produto set preco_praticado = 'NaN'
                    where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '23514', null, 'caso 5: preço praticado NaN é recusado (23514)');
select throws_ok($$ update public.produto set unidades_por_caixa = 2, desconto_caixa = 100
                    where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '23514', null, 'caso 5: desconto maior que o valor da caixa é recusado (23514; preço de caixa negativo)');
select throws_ok($$ update public.produto set unidades_por_caixa = 0, desconto_caixa = 0
                    where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '23514', null, 'caso 6: caixa com zero unidades é recusada (23514)');
select throws_ok($$ update public.produto set unidades_por_caixa = 2
                    where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '23514', null, 'caso 5: caixa pela metade (unidades sem desconto) é recusada (23514)');
select throws_ok($$ update public.custo_fixo set percentual_confeitaria = 1.5
                    where id = '7a000000-0000-0000-0000-0000000000f1' $$,
  '23514', null, 'caso 5: percentual da confeitaria 150% é recusado (23514)');
select throws_ok($$ update public.custo_fixo set valor_mensal = -1
                    where id = '7a000000-0000-0000-0000-0000000000f1' $$,
  '23514', null, 'caso 5: valor mensal negativo é recusado (23514)');
select throws_ok($$ update public.custo_fixo set valor_mensal = 'NaN'
                    where id = '7a000000-0000-0000-0000-0000000000f1' $$,
  '23514', null, 'caso 5: valor mensal NaN é recusado (23514)');

-- ---------------- colunas protegidas (D7, A6, A10): a dona legítima também não pode ----------------
select throws_ok($$ update public.custo_fixo set confeitaria_id = '00000000-0000-0000-0000-00000000000b'
                    where id = '7a000000-0000-0000-0000-0000000000f1' $$,
  '42501', 'permission denied for table custo_fixo', 'A6: Ana não "doa" custo fixo para a B (confeitaria_id)');
select throws_ok($$ update public.custo_fixo set id = '7a000000-0000-0000-0000-0000000000fe'
                    where id = '7a000000-0000-0000-0000-0000000000f1' $$,
  '42501', 'permission denied for table custo_fixo', 'A6: Ana não altera o id do custo fixo');
select throws_ok($$ update public.custo_fixo set criado_em = '2000-01-01'
                    where id = '7a000000-0000-0000-0000-0000000000f1' $$,
  '42501', 'permission denied for table custo_fixo', 'A6: Ana não altera criado_em do custo fixo');
select throws_ok($$ insert into public.custo_fixo (id, confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('7b000000-0000-0000-0000-0000000000f1', '00000000-0000-0000-0000-00000000000a', 'Sonda de id', 1, 0.1) $$,
  '42501', 'permission denied for table custo_fixo', 'A10: Ana não escolhe o id do custo fixo no INSERT (não vira oráculo de UUID alheio)');
select throws_ok($$ update public.produto set confeitaria_id = '00000000-0000-0000-0000-00000000000b'
                    where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '42501', 'permission denied for table produto', 'A6: Ana não "doa" produto para a B (confeitaria_id)');
select throws_ok($$ update public.produto set id = '7a000000-0000-0000-0000-0000000000fd'
                    where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '42501', 'permission denied for table produto', 'A6: Ana não altera o id do produto');
select throws_ok($$ update public.produto set criado_em = '2000-01-01'
                    where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  '42501', 'permission denied for table produto', 'A6: Ana não altera criado_em do produto');
select throws_ok($$ insert into public.produto (id, confeitaria_id, receita_id, nome, preco_praticado)
                    values ('7b000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-00000000000a',
                            '7a000000-0000-0000-0000-0000000000e1', 'Sonda de id', 1) $$,
  '42501', 'permission denied for table produto', 'A10: Ana não escolhe o id do produto no INSERT');
select throws_ok($$ insert into public.produto (arquivado_em, confeitaria_id, receita_id, nome, preco_praticado)
                    values (now(), '00000000-0000-0000-0000-00000000000a',
                            '7a000000-0000-0000-0000-0000000000e1', 'Nasce arquivado', 1) $$,
  '42501', 'permission denied for table produto', 'produto nasce ativo: Ana não define arquivado_em no INSERT');

-- Caso 2 pelo lado da Ana: gravar na B. Quem barra é a policy.
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('00000000-0000-0000-0000-00000000000b', 'Invasor da Ana', 1, 0.1) $$,
  '42501', 'new row violates row-level security policy for table "custo_fixo"', 'caso 2: Ana não cria custo fixo na B');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado)
                    values ('00000000-0000-0000-0000-00000000000b', '7b000000-0000-0000-0000-0000000000e1', 'Invasor da Ana', 1) $$,
  '42501', 'new row violates row-level security policy for table "produto"', 'caso 2: Ana não cria produto na B');

-- N5: ’ conta como ' no nome único do produto (ativo). Os dois produtos de teste ficam (a dona não apaga produto,
-- D4); o rollback do arquivo os desfaz.
select lives_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado)
                   values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-0000000000e1', 'Produto d''água N5', 10) $$,
  'N5 controle: Ana cria o produto "Produto d''água N5" (apóstrofo reto)');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-0000000000e1', U&'Produto d\2019água N5', 10) $$,
  '23505', 'duplicate key value violates unique constraint "produto_nome_unico_ativo"',
  'N5: Ana não cria o produto com apóstrofo curvo quando o com apóstrofo reto está ativo');
select matches((select indexdef from pg_indexes where schemaname = 'public' and indexname = 'produto_nome_unico_ativo'),
  'translate\(', 'N5 catálogo: o índice produto_nome_unico_ativo usa translate()');

select tests.sair();
select is((select count(*)::int from public.custo_fixo where id = '7a000000-0000-0000-0000-0000000000f1'
             and valor_mensal = 10 and percentual_confeitaria = 0.5),
  1, 'conferido como postgres: o custo fixo-alvo da A segue intacto (os valores absurdos e proibidos não gravaram)');
select is((select preco_praticado::numeric from public.produto where id = '7a000000-0000-0000-0000-0000000000d1'),
  10::numeric, 'conferido como postgres: o produto-alvo da A segue com preço 10');

-- ======================= Bia (dona da B) mira a confeitaria A =======================
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');

-- Caso 1: IDOR
select is_empty($$ select 1 from public.custo_fixo where id = '7a000000-0000-0000-0000-0000000000f1' $$,
  'caso 1 (IDOR): Bia não lê o custo fixo da A por id');
select is_empty($$ select 1 from public.produto where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  'caso 1 (IDOR): Bia não lê o produto da A por id');
select is((select count(*)::int from public.custo_fixo where confeitaria_id = '00000000-0000-0000-0000-00000000000a')
        + (select count(*)::int from public.produto where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  0, 'caso 1: Bia não lista nenhum custo fixo nem produto da A');
select is((select count(*)::int from public.v_custo_fixo_unitario where confeitaria_id = '00000000-0000-0000-0000-00000000000a')
        + (select count(*)::int from public.v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  0, 'caso 1: Bia não enxerga a A nem pelas views v_custo_fixo_unitario e v_produto_preco');

-- Caso 2: gravar/alterar/apagar na A
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasor da Bia', 1, 0.1) $$,
  '42501', 'new row violates row-level security policy for table "custo_fixo"', 'caso 2: Bia não cria custo fixo na A');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-0000000000e1', 'Invasor da Bia', 1) $$,
  '42501', 'new row violates row-level security policy for table "produto"', 'caso 2: Bia não cria produto na A');
select lives_ok($$ update public.custo_fixo set valor_mensal = 9999 where id = '7a000000-0000-0000-0000-0000000000f1' $$,
  'caso 2: o UPDATE da Bia no custo fixo da A não dá erro (RLS esconde a linha: 0 linhas)');
select lives_ok($$ delete from public.custo_fixo where id = '7a000000-0000-0000-0000-0000000000f1' $$,
  'caso 2: o DELETE da Bia no custo fixo da A não dá erro (RLS esconde a linha: 0 linhas)');
-- DELETE sem WHERE: nenhuma coluna é lida, então o filtro de SELECT não se aplica e quem decide é só a
-- policy de DELETE. É o ataque que uma policy de DELETE "permissiva demais" deixaria passar. Aqui só
-- apaga os custos fixos da própria Bia (B); os da A continuam (conferido como postgres adiante).
select lives_ok($$ delete from public.custo_fixo $$,
  'caso 2: o DELETE da Bia sem WHERE só alcança os custos fixos da B (a policy de DELETE confere o dono)');
select lives_ok($$ update public.produto set preco_praticado = 0.01 where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  'caso 2: o UPDATE da Bia no preço do produto da A não dá erro (0 linhas)');
select lives_ok($$ update public.produto set arquivado_em = now() where id = '7a000000-0000-0000-0000-0000000000d1' $$,
  'caso 2: o "arquivar" da Bia no produto da A não dá erro (0 linhas)');
select throws_ok($$ update public.produto set confeitaria_id = '00000000-0000-0000-0000-00000000000a'
                    where id = '7b000000-0000-0000-0000-0000000000d1' $$,
  '42501', 'permission denied for table produto', 'caso 2: Bia não move o próprio produto para a A (confeitaria_id sem UPDATE)');
select throws_ok($$ update public.custo_fixo set confeitaria_id = '00000000-0000-0000-0000-00000000000a'
                    where id = '7b000000-0000-0000-0000-0000000000f1' $$,
  '42501', 'permission denied for table custo_fixo', 'caso 2: Bia não move o próprio custo fixo para a A (confeitaria_id sem UPDATE)');

-- Caso 3: ligação cruzada com usuária LOGADA. confeitaria_id = B passa na policy da Bia, mas o par
-- (B, receita da A) não existe: a FK composta recusa com 23503.
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado)
                    values ('00000000-0000-0000-0000-00000000000b', '7a000000-0000-0000-0000-0000000000e1', 'Produto cruzado', 1) $$,
  '23503', null, 'caso 3: Bia cria produto da B com receita da A (FK composta recusa: 23503)');
-- Controle positivo do caso 3: o mesmo INSERT com a receita da PRÓPRIA B passa; assim o 23503 acima
-- vem da FK composta e não de nome repetido, preço ou policy.
select lives_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado)
                   values ('00000000-0000-0000-0000-00000000000b', '7b000000-0000-0000-0000-0000000000e1', 'Produto cruzado', 1) $$,
  'controle do caso 3: Bia cria produto da B com receita da B');

select tests.sair();
select is((select count(*)::int from public.custo_fixo where id = '7a000000-0000-0000-0000-0000000000f1'
             and valor_mensal = 10),
  1, 'conferido como postgres: o custo fixo-alvo da A existe e não foi alterado nem apagado pela Bia');
select is((select count(*)::int from public.produto where id = '7a000000-0000-0000-0000-0000000000d1'
             and preco_praticado = 10 and arquivado_em is null),
  1, 'conferido como postgres: o produto-alvo da A não foi alterado nem arquivado pela Bia');
select is((select count(*)::int from public.custo_fixo where nome like 'Invasor%')
        + (select count(*)::int from public.produto where nome like 'Invasor%'),
  0, 'conferido como postgres: nenhum registro invasor foi gravado');

-- ======================= Caio (logado, SEM vínculo) =======================
select tests.autenticar_como('cccccccc-0000-0000-0000-000000000001');
select is_empty($$ select 1 from public.custo_fixo $$, 'caso 6: Caio não lê nenhum custo fixo');
select is_empty($$ select 1 from public.produto $$, 'caso 6: Caio não lê nenhum produto');
select is_empty($$ select 1 from public.v_custo_fixo_unitario $$, 'caso 6: Caio não lê nada em v_custo_fixo_unitario');
select is_empty($$ select 1 from public.v_produto_preco $$, 'caso 6: Caio não lê nada em v_produto_preco');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasor do Caio', 1, 0.1) $$,
  '42501', 'new row violates row-level security policy for table "custo_fixo"', 'caso 6: Caio não cria custo fixo');
select throws_ok($$ insert into public.produto (confeitaria_id, receita_id, nome, preco_praticado)
                    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-0000000000e1', 'Invasor do Caio', 1) $$,
  '42501', 'new row violates row-level security policy for table "produto"', 'caso 6: Caio não cria produto');
select lives_ok($$ delete from public.custo_fixo $$, 'caso 6: o DELETE do Caio em custo_fixo não dá erro (RLS esconde tudo: 0 linhas)');
select throws_ok($$ delete from public.produto $$, '42501', 'permission denied for table produto',
  'caso 6/D4: o DELETE do Caio em produto é recusado pelo GRANT');

select tests.sair();
-- 4 do seed + 1 alvo da A. Os 2 da B (1 do seed + 1 alvo) sumiram de propósito: foram o DELETE sem WHERE da Bia.
select is((select count(*)::int from public.custo_fixo), 5,
  'conferido como postgres: depois de Bia e Caio só restam os 5 custos fixos da A (os 2 da B foram apagados pela própria dona)');
select is((select count(*)::int from public.custo_fixo where confeitaria_id = '00000000-0000-0000-0000-00000000000b'), 0,
  'conferido como postgres: o DELETE sem WHERE da Bia alcançou a B (controle: a policy deixa a dona apagar o que é dela)');

-- ======================= prova de catálogo (a matriz exata de privilégios) =======================
select ok(has_table_privilege('authenticated', 'public.custo_fixo', 'DELETE'),
  'D4 (catálogo): authenticated tem DELETE em custo_fixo');
select ok(not has_table_privilege('authenticated', 'public.produto', 'DELETE'),
  'D4 (catálogo): authenticated NÃO tem DELETE em produto');
select ok(not has_column_privilege('authenticated', 'public.produto', 'receita_id', 'UPDATE'),
  'decisão 9 (catálogo): authenticated NÃO tem UPDATE em produto.receita_id');
select ok(not has_table_privilege('authenticated', 'public.produto', 'UPDATE')
      and not has_table_privilege('authenticated', 'public.custo_fixo', 'UPDATE')
      and not has_table_privilege('authenticated', 'public.produto', 'INSERT')
      and not has_table_privilege('authenticated', 'public.custo_fixo', 'INSERT'),
  'A6 (catálogo): authenticated não tem INSERT nem UPDATE de tabela inteira em custo_fixo e produto');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'custo_fixo' and permissive = 'PERMISSIVE'), 4,
  'catálogo: custo_fixo tem 4 policies permissivas (select, insert, update, delete; a restritiva de aal2 é conferida no 72)');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'produto' and permissive = 'PERMISSIVE'), 3,
  'catálogo: produto tem 3 policies permissivas (select, insert, update; sem delete)');

select * from finish();
rollback;
