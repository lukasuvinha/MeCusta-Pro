-- Testes dos domínios (migration 1).
-- Padrão de todo arquivo: transação + plan(n) + finish() + rollback.
-- O rollback desfaz tudo que o teste criou: os arquivos não sujam o banco nem dependem um do outro.
begin;
create extension if not exists pgtap with schema extensions;
select plan(47);

-- ---------- existem ----------
select has_domain('public', 'dinheiro',    'domínio dinheiro existe');
select has_domain('public', 'quantidade',  'domínio quantidade existe');
select has_domain('public', 'fracao',      'domínio fracao existe');
select has_domain('public', 'markup',      'domínio markup existe');
select has_domain('public', 'nome_curto',  'domínio nome_curto existe');
select has_domain('public', 'texto_longo', 'domínio texto_longo existe');

-- ---------- caminho feliz ----------
select lives_ok($$ select 0::public.dinheiro, 120.00::public.dinheiro $$, 'dinheiro aceita 0 e 120,00');
select is(4.999::public.dinheiro, 5.00::public.dinheiro, 'dinheiro arredonda a entrada para o centavo (4,999 -> 5,00)');
select lives_ok($$ select 0.5::public.quantidade $$, 'quantidade aceita 0,5');
select lives_ok($$ select 0::public.fracao, 1::public.fracao, 0.035::public.fracao $$, 'fracao aceita 0, 1 e 0,035');
select lives_ok($$ select 1.5::public.markup, 10::public.markup $$, 'markup aceita 150% e 1000%');
select lives_ok($$ select 'Leite condensado'::public.nome_curto $$, 'nome_curto aceita nome normal');
select lives_ok($$ select repeat('a', 80)::public.nome_curto $$, 'nome_curto aceita 80 caracteres');
select lives_ok($$ select E'linha 1\nlinha 2'::public.texto_longo $$, 'texto_longo aceita quebra de linha');

-- ---------- entradas ruins (23514 = check_violation; 22003 = numeric_value_out_of_range) ----------
select throws_ok($$ select (-0.01)::public.dinheiro $$, '23514', null, 'dinheiro recusa negativo');
select throws_ok($$ select 'NaN'::public.dinheiro $$,   '23514', null, 'dinheiro recusa NaN (NaN >= 0 seria verdadeiro!)');
select throws_ok($$ select 'Infinity'::public.dinheiro $$, '22003', null, 'dinheiro recusa Infinity');
select throws_ok($$ select 10000000000::public.dinheiro $$, '22003', null, 'dinheiro recusa valor gigante (> 9.999.999.999,99)');
select throws_ok($$ select 0::public.quantidade $$,     '23514', null, 'quantidade recusa zero');
select throws_ok($$ select (-1)::public.quantidade $$,  '23514', null, 'quantidade recusa negativo');
select throws_ok($$ select 'NaN'::public.quantidade $$, '23514', null, 'quantidade recusa NaN');
select throws_ok($$ select 1.0001::public.fracao $$,    '23514', null, 'fracao recusa > 1');
select throws_ok($$ select (-0.0001)::public.fracao $$, '23514', null, 'fracao recusa < 0');
select throws_ok($$ select 10.0001::public.markup $$,   '23514', null, 'markup recusa > 1000%');
select throws_ok($$ select (-0.1)::public.markup $$,    '23514', null, 'markup recusa negativo');
select throws_ok($$ select ''::public.nome_curto $$,    '23514', null, 'nome_curto recusa vazio');
select throws_ok($$ select '   '::public.nome_curto $$, '23514', null, 'nome_curto recusa só espaços');
select throws_ok($$ select ' Ovo'::public.nome_curto $$, '23514', null, 'nome_curto recusa espaço nas pontas');
select throws_ok($$ select E'Ovo\ncaipira'::public.nome_curto $$, '23514', null, 'nome_curto recusa quebra de linha');
select throws_ok($$ select repeat('a', 81)::public.nome_curto $$, '23514', null, 'nome_curto recusa 81 caracteres');

-- ---------- Unicode: forma decomposta (NFD) e caracteres invisíveis (D13, A9, caso 13) ----------
-- Conceito: um "caractere" que o olho vê pode ser 1 ou mais code points. "ç" pode ser 1 code point
-- (U+00E7, forma NFC, composta) ou 2 (c + U+0327, forma NFD, decomposta). Visualmente idênticos,
-- bytes diferentes: sem barreira, "Açúcar" e "Açúcar" coexistiriam driblando o nome único.
-- Regra de escrita: todo literal Unicode aqui usa U&'...' (escape por código). Colar o caractere
-- invisível direto no arquivo esconderia do leitor justamente o que o teste prova.
select throws_ok($$ select U&'Ac\0327u\0301car'::public.nome_curto $$, '23514', null,
  'nome_curto recusa "Açúcar" em NFD (c + cedilha solta, u + acento solto)');
select lives_ok($$ select U&'A\00E7\00FAcar'::public.nome_curto $$,
  'controle: o mesmo "Açúcar" em NFC (1 code point por letra acentuada) é aceito');

-- Uma asserção por ponto da faixa. Cada um é colocado NO MEIO do nome ("Ovo" + invisível + "caipira"),
-- porque nas pontas o btrim já pegaria alguns e o teste não provaria a regra nova.
select throws_ok($$ select U&'Ovo\00ADcaipira'::public.nome_curto $$, '23514', null, 'recusa U+00AD (hífen suave: invisível fora de quebra de linha)');
select throws_ok($$ select U&'Ovo\200Bcaipira'::public.nome_curto $$, '23514', null, 'recusa U+200B (espaço de largura zero, início da faixa 200B-200F)');
select throws_ok($$ select U&'Ovo\200Fcaipira'::public.nome_curto $$, '23514', null, 'recusa U+200F (marca direita-para-esquerda, fim da faixa 200B-200F)');
select throws_ok($$ select U&'Ovo\2028caipira'::public.nome_curto $$, '23514', null, 'recusa U+2028 (separador de linha, início da faixa 2028-202F)');
select throws_ok($$ select U&'Ovo\202Fcaipira'::public.nome_curto $$, '23514', null, 'recusa U+202F (espaço estreito sem quebra, fim da faixa 2028-202F)');
select throws_ok($$ select U&'Ovo\2060caipira'::public.nome_curto $$, '23514', null, 'recusa U+2060 (junção de palavras, início da faixa 2060-206F)');
select throws_ok($$ select U&'Ovo\206Fcaipira'::public.nome_curto $$, '23514', null, 'recusa U+206F (fim da faixa 2060-206F)');
select throws_ok($$ select U&'Ovo\2800caipira'::public.nome_curto $$, '23514', null, 'recusa U+2800 (Braille em branco: desenhado vazio, ajuste de 2026-12-03)');
select throws_ok($$ select U&'Ovo\3164caipira'::public.nome_curto $$, '23514', null, 'recusa U+3164 (letra Hangul de preenchimento: desenhada vazia, ajuste de 2026-12-02)');
select throws_ok($$ select U&'Ovo\FEFFcaipira'::public.nome_curto $$, '23514', null, 'recusa U+FEFF (marca de ordem de bytes, "espaço de largura zero" antigo)');

-- Aceitos de propósito: provam que a regra não é larga demais.
select lives_ok($$ select U&'Bolo \+01F600'::public.nome_curto $$,
  'emoji fora do plano básico (U+1F600, code point acima de FFFF) é aceito');
select lives_ok($$ select U&'Ovo\2010caipira'::public.nome_curto $$,
  'U+2010 (hífen visível) fica logo antes da faixa 2028 e é aceito');
select lives_ok($$ select U&'Ovo\2801caipira'::public.nome_curto $$,
  'U+2801 (Braille de um ponto, visível) é aceito: só o Braille VAZIO (U+2800) é recusado, não o bloco inteiro');

-- Caracterização (não é desejo, é o comportamento conhecido): o espaço sem quebra (NBSP, U+00A0)
-- no MEIO do nome continua aceito. Decisão D13/OQ2: ele é visível como espaço e o front o troca por
-- espaço normal; barrar no banco rejeitaria texto colado de planilhas sem ganho de segurança.
-- É o único da lista de suspeitos do RESEARCH que segue aceito. Se um dia a decisão mudar, este teste muda junto.
select lives_ok($$ select U&'Ovo\00A0caipira'::public.nome_curto $$,
  'caracterização: NBSP (U+00A0) no meio do nome é aceito (comportamento conhecido da D13)');

-- As duas constraints existem no catálogo, penduradas no DOMÍNIO (contypid) e não numa tabela:
-- por isso valem para todas as colunas nome_curto de uma vez.
select set_eq($$ select conname::text from pg_constraint where contypid = 'public.nome_curto'::regtype
                 and conname in ('nome_curto_nfc', 'nome_curto_sem_invisiveis') $$,
  $$ values ('nome_curto_nfc'), ('nome_curto_sem_invisiveis') $$,
  'as constraints nome_curto_nfc e nome_curto_sem_invisiveis existem no domínio nome_curto');

select * from finish();
rollback;
