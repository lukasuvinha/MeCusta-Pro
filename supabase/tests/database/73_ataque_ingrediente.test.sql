-- =====================================================================================
-- 73_ataque_ingrediente — ataque A x B em `ingrediente` (tracer da Fase 2)
-- =====================================================================================
-- Prova, com usuárias REAIS (linhas em auth.users + vínculo em `membro`), que uma dona só
-- usa a PRÓPRIA confeitaria. Cobre os casos de abuso do CLAUDE.md:
--   1 IDOR (ler por id de outra confeitaria)      2 mover dado / gravar na confeitaria alheia
--   6 usuária logada sem vínculo                  8 colunas protegidas (A6, A10 da auditoria 004)
--
-- Camadas que o ataque atravessa (de baixo para cima):
--   GRANT por coluna  ->  RLS (policy com subconsulta em `membro`)  ->  trigger  ->  FK/CHECK
-- O teste só vale se o ataque falhar na camada CERTA. Por isso todo ataque tem um CONTROLE
-- POSITIVO: o mesmo comando, feito pela Ana (dona da A), passa. Assim sabemos que a Bia foi
-- barrada pela segurança e não por um índice único ou um CHECK que atrapalhou o payload.
--
-- Armadilha conhecida: UPDATE/DELETE que o RLS esconde NÃO dão erro, só afetam 0 linhas.
-- Para provar "não alterou", voltamos a ser postgres (`tests.sair()`) e lemos o valor.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(44);

-- ---- preparação como postgres (BYPASSRLS): usuárias, vínculos e alvos criados pelo teste ----
-- Alvos criados aqui (nunca linhas do seed) e sem dependentes: um UPDATE de nome em linha do seed
-- bateria no índice único e um DELETE bateria na FK; o ataque "falharia" por constraint.
select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
select tests.criar_usuaria('caio@exemplo.test', 'cccccccc-0000-0000-0000-000000000001');

-- Ana é dona da A; Bia é dona da B; Caio está logado mas NÃO tem vínculo nenhum.
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('7a000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Alvo da A', 'g'),
  ('7b000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Alvo da B', 'g');

-- ---------------- controle positivo: Ana usa a própria confeitaria ----------------
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');

select is((select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  15, 'controle: Ana vê os 15 ingredientes da A (14 do seed + o alvo)');
select is((select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000b'),
  0, 'controle: Ana não vê nenhum ingrediente da B');
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', 'Criado pela Ana', 'ml') $$,
  'controle: Ana cria ingrediente na A');
select lives_ok($$ update public.ingrediente
                   set nome = 'Alvo da A editado', observacoes = 'nota da Ana', arquivado_em = null
                   where id = '7a000000-0000-0000-0000-000000000001' $$,
  'controle: Ana edita nome, observações e arquivamento do alvo da A');

-- ---------------- caso 13: nome igual para o olho, diferente em bytes ----------------
-- "Ovo" já existe na A (seed). O nome único é por lower(nome), que não enxerga o caractere
-- invisível: sem a barreira do domínio, "Ovo" + U+200B entraria como um segundo ingrediente "Ovo".
-- 23514 (check do domínio) e não 23505 (índice único) prova que foi barrado NA ENTRADA.
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', U&'Ovo\200B', 'un') $$,
  '23514', null, 'caso 13: Ana não cria "Ovo" + espaço de largura zero (recusado na entrada, antes do índice único)');
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', 'Ovo caipira', 'un') $$,
  'controle do caso 13: Ana cria "Ovo caipira" (nome novo e visível) normalmente');

-- ---------------- caso 13 / B3 (auditoria 010): a lista de permitidos fecha o que a de proibidos esquecia ----------------
-- Payload EXATO da auditoria: "Ovo" + U+2003 (espaço largo, desenhado como espaço). A lista antiga de
-- proibidos não o conhecia, então entrava como um SEGUNDO "Ovo" na A. Agora a lista de permitidos o recusa.
-- A mensagem (3º argumento) prova QUEM barrou: o domínio (23514, nome_curto_permitidos) e não o índice único
-- (23505) nem um sucesso. "Ovo" já existe na A (seed), então um aceite criaria o duplicado.
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', 'Ovo' || chr(x'2003'::int), 'un') $$,
  '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: Ana não cria "Ovo" + U+2003 (payload da auditoria 010): barrado na entrada, não é 23505 nem sucesso');
-- Homóglifo: o "о" cirílico (U+043E) no lugar do "o" latino de "Ovo". Desenhado igual, bytes diferentes.
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', U&'Ov\043E', 'un') $$,
  '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: Ana não cria "Ovo" com "о" cirílico no lugar do "o" (homóglifo barrado pela lista de permitidos)');
-- Dois espaços: o navegador junta espaços seguidos e mostraria "Ovo caipira" igual ao nome que a Ana já criou
-- acima. O alvo é "Ovo caipira" (criado pelo controle do caso 13), então só a regra do espaço duplo o impede.
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', 'Ovo  caipira', 'un') $$,
  '23514', 'value for domain nome_curto violates check constraint "nome_curto_sem_espaco_duplo"',
  'B3: Ana não cria "Ovo  caipira" com dois espaços (a tela mostraria igual ao "Ovo caipira" que já existe)');
-- Integração tabela -> view: pontuação permitida atravessa a tabela e chega intacta na view que a tela lê.
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', 'Pão d''água 50% (1/2)', 'un') $$,
  'B3 controle: Ana cria "Pão d''água 50% (1/2)" (acento, apóstrofo, %, parênteses e barra são permitidos)');
select is((select nome::text from public.v_ingrediente_custo_atual where nome = 'Pão d''água 50% (1/2)'),
  'Pão d''água 50% (1/2)',
  'B3 integração: a view v_ingrediente_custo_atual devolve exatamente o texto gravado (lida como Ana)');

-- ---------------- N5 (efeito do ajuste da P1): ’ conta como ' e – conta como - no nome único ----------------
-- Depois da P1 aprovada, o apóstrofo curvo ’ (U+2019) e o travessão – (U+2013) são aceitos. Sem tratamento,
-- "Pão d'água" e "Pão d’água" passariam no índice único como DOIS nomes quase iguais na tela. O índice agora é
-- sobre lower(translate(nome, '’–', '''-')): compara com os pares trocados, mas o banco GUARDA o texto digitado.
-- Os alvos têm o sufixo " N5" e são criados aqui (nunca nome do seed). A mensagem 23505 cita o ÍNDICE: prova que
-- foi o índice único que barrou (e não uma regra de domínio, que daria 23514).
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', 'Pão d''água N5', 'g') $$,
  'N5 controle: Ana cria "Pão d''água N5" (apóstrofo reto)');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', U&'Pão d\2019água N5', 'g') $$,
  '23505', 'duplicate key value violates unique constraint "ingrediente_nome_unico_ativo"',
  'N5: Ana não cria "Pão d’água N5" (apóstrofo curvo) quando a versão com apóstrofo reto está ativa');
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', 'Bolo - 1kg N5', 'g') $$,
  'N5 controle: Ana cria "Bolo - 1kg N5" (hífen)');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', U&'Bolo \2013 1kg N5', 'g') $$,
  '23505', 'duplicate key value violates unique constraint "ingrediente_nome_unico_ativo"',
  'N5: Ana não cria "Bolo – 1kg N5" (travessão) quando a versão com hífen está ativa');
-- O inverso: primeiro o curvo, depois o reto.
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', U&'Doce d\2019leite N5', 'g') $$,
  'N5 controle: Ana cria "Doce d’leite N5" (apóstrofo curvo primeiro)');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', 'Doce d''leite N5', 'g') $$,
  '23505', 'duplicate key value violates unique constraint "ingrediente_nome_unico_ativo"',
  'N5 inverso: Ana não cria "Doce d''leite N5" (apóstrofo reto) quando o curvo está ativo');
-- O lower() continua valendo junto com o translate.
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', U&'PÃO D\2019ÁGUA N5', 'g') $$,
  '23505', 'duplicate key value violates unique constraint "ingrediente_nome_unico_ativo"',
  'N5: maiúsculas + apóstrofo curvo também colidem (lower e translate valem juntos)');
-- Integração tabela -> view: o banco não troca o caractere, só compara normalizado.
select is((select nome::text from public.v_ingrediente_custo_atual where nome = U&'Doce d\2019leite N5'),
  U&'Doce d\2019leite N5',
  'N5 integração: a view devolve o texto com U+2019 exatamente como foi digitado (o banco não troca o caractere)');
-- Arquivado não bloqueia o nome (índice parcial), e desarquivar volta a colidir (armadilha conhecida do CLAUDE.md).
select lives_ok($$ update public.ingrediente set arquivado_em = now()
                   where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Pão d''água N5' $$,
  'N5: Ana arquiva "Pão d''água N5"');
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', U&'Pão d\2019água N5', 'g') $$,
  'N5: com o reto arquivado, o nome com apóstrofo curvo é liberado (índice parcial: só vale para ativos)');
select throws_ok($$ update public.ingrediente set arquivado_em = null
                    where confeitaria_id = '00000000-0000-0000-0000-00000000000a' and nome = 'Pão d''água N5' $$,
  '23505', 'duplicate key value violates unique constraint "ingrediente_nome_unico_ativo"',
  'N5: desarquivar o reto volta a colidir com o curvo ativo (23505: a tela da Fase 4 precisa tratar)');
-- Catálogo: o índice usa translate.
select matches((select indexdef from pg_indexes where schemaname = 'public' and indexname = 'ingrediente_nome_unico_ativo'),
  'translate\(', 'N5 catálogo: o índice ingrediente_nome_unico_ativo usa translate()');

-- ---------------- colunas protegidas (A6, A10, D7): a Ana, dona legítima, também não pode ----------------
-- Estes ataques usam payload válido em todas as outras camadas (nome inédito, unidade permitida),
-- então o único motivo de falhar é o GRANT por coluna: 42501 = insufficient_privilege.
select throws_ok($$ insert into public.ingrediente (id, confeitaria_id, nome, unidade)
                    values ('7b000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Sonda de id', 'g') $$,
  '42501', null, 'A10: Ana não escolhe o id no INSERT (42501 e não 23505: não vira oráculo de UUID alheio)');
select throws_ok($$ insert into public.ingrediente (criado_em, confeitaria_id, nome, unidade)
                    values ('2000-01-01', '00000000-0000-0000-0000-00000000000a', 'Sonda de data', 'g') $$,
  '42501', null, 'A6: Ana não escolhe criado_em no INSERT');
select throws_ok($$ update public.ingrediente set id = '7a000000-0000-0000-0000-0000000000ff'
                    where id = '7a000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'A6: Ana não altera o id');
select throws_ok($$ update public.ingrediente set criado_em = '2000-01-01'
                    where id = '7a000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'A6: Ana não altera criado_em');
select throws_ok($$ update public.ingrediente set confeitaria_id = '00000000-0000-0000-0000-00000000000b'
                    where id = '7a000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'A6: Ana não altera confeitaria_id (não "doa" ingrediente para a B)');
select throws_ok($$ update public.ingrediente set unidade = 'un'
                    where id = '7a000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'decisão 8: Ana não troca a unidade (arquiva e recria; trocar g por un reprecificaria receitas)');
select throws_ok($$ delete from public.ingrediente where id = '7a000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'D4: Ana não apaga ingrediente (só arquiva)');

select tests.sair();
select is((select nome::text from public.ingrediente where id = '7a000000-0000-0000-0000-000000000001'),
  'Alvo da A editado', 'conferido como postgres: as tentativas proibidas não mexeram no alvo da A');

-- ---------------- caso 1 e 2: Bia (dona da B) mira a confeitaria A ----------------
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');

select is_empty($$ select 1 from public.ingrediente where id = '7a000000-0000-0000-0000-000000000001' $$,
  'caso 1 (IDOR): Bia não lê ingrediente da A por id');
select is((select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a'),
  0, 'caso 1: Bia não lista nenhum ingrediente da A');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasor da Bia', 'g') $$,
  '42501', null, 'caso 2: Bia não insere ingrediente na A (WITH CHECK da policy)');
-- Ordem dos guardas: o domínio é conferido ANTES do trigger e do RLS (como a Armadilha do trigger BEFORE do
-- CLAUDE.md). A Bia mandando o homóglifo para a A recebe 23514 do domínio; a mensagem só cita a constraint,
-- nada da A vaza. Com nome válido ela recebe 42501 (o caso 2 logo acima).
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', U&'Ov\043E', 'g') $$,
  '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3 ordem dos guardas: Bia com homóglifo na A recebe 23514 do domínio (antes do RLS; a mensagem só cita a constraint)');
select lives_ok($$ update public.ingrediente set nome = 'Invadido pela Bia'
                   where id = '7a000000-0000-0000-0000-000000000001' $$,
  'caso 2: o UPDATE da Bia no alvo da A não dá erro (RLS esconde a linha: 0 linhas afetadas)');
select throws_ok($$ update public.ingrediente set confeitaria_id = '00000000-0000-0000-0000-00000000000a'
                    where id = '7b000000-0000-0000-0000-000000000001' $$,
  '42501', null, 'caso 2: Bia não move o próprio ingrediente para a A (confeitaria_id sem UPDATE)');
select lives_ok($$ update public.ingrediente set nome = 'Alvo da B editado'
                   where id = '7b000000-0000-0000-0000-000000000001' $$,
  'controle: Bia edita o alvo da B normalmente');
-- N5 isolamento: a regra do nome único é POR confeitaria. O nome que a Ana já usa na A é livre na B.
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000b', U&'Pão d\2019água N5', 'g') $$,
  'N5 isolamento: Bia cria "Pão d’água N5" na B (a mesma grafia que a Ana usa na A é livre: a regra é por confeitaria)');

select tests.sair();
select is((select nome::text from public.ingrediente where id = '7a000000-0000-0000-0000-000000000001'),
  'Alvo da A editado', 'conferido como postgres: o alvo da A continua com o nome da Ana (UPDATE da Bia afetou 0 linhas)');
select is((select confeitaria_id::text from public.ingrediente where id = '7b000000-0000-0000-0000-000000000001'),
  '00000000-0000-0000-0000-00000000000b', 'conferido como postgres: o alvo da B continua na B');

-- ---------------- caso 6: Caio está logado, mas sem vínculo ----------------
select tests.autenticar_como('cccccccc-0000-0000-0000-000000000001');

select is_empty($$ select 1 from public.ingrediente $$,
  'caso 6: Caio (sem vínculo) não vê nenhum ingrediente');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasor do Caio', 'g') $$,
  '42501', null, 'caso 6: Caio não grava na A');
select is_empty($$ select 1 from public.ingrediente where id = '7a000000-0000-0000-0000-000000000001' $$,
  'caso 6: Caio não lê o alvo da A por id');

select tests.sair();

select * from finish();
rollback;
