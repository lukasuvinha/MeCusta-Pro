-- Testes dos domínios (migration 1).
-- Padrão de todo arquivo: transação + plan(n) + finish() + rollback.
-- O rollback desfaz tudo que o teste criou: os arquivos não sujam o banco nem dependem um do outro.
begin;
create extension if not exists pgtap with schema extensions;
select plan(92);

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
select throws_ok($$ select U&'Ac\0327u\0301car'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_nfc"',
  'nome_curto recusa "Açúcar" em NFD (c + cedilha solta, u + acento solto)');
select lives_ok($$ select U&'A\00E7\00FAcar'::public.nome_curto $$,
  'controle: o mesmo "Açúcar" em NFC (1 code point por letra acentuada) é aceito');

-- Uma asserção por ponto da faixa. Cada um é colocado NO MEIO do nome ("Ovo" + invisível + "caipira"),
-- porque nas pontas o btrim já pegaria alguns e o teste não provaria a regra nova.
-- Desde a Fase 2.1 (B3), quem barra estes invisíveis é a `nome_curto_permitidos`: as constraints de um
-- domínio são conferidas em ordem alfabética e "permitidos" vem antes de "sem_invisiveis". Por isso a
-- mensagem esperada abaixo cita a lista de permitidos (IN-01 da revisão: antes o 3º argumento era null e
-- aceitava qualquer 23514). A `nome_curto_sem_invisiveis` fica redundante por decisão (P5); a existência
-- dela é conferida no set_eq da D13. O NFD acima continua barrado pela `nome_curto_nfc` ("nfc" < "permitidos").
select throws_ok($$ select U&'Ovo\00ADcaipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+00AD (hífen suave: invisível fora de quebra de linha)');
select throws_ok($$ select U&'Ovo\200Bcaipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+200B (espaço de largura zero, início da faixa 200B-200F)');
select throws_ok($$ select U&'Ovo\200Fcaipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+200F (marca direita-para-esquerda, fim da faixa 200B-200F)');
select throws_ok($$ select U&'Ovo\2028caipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+2028 (separador de linha, início da faixa 2028-202F)');
select throws_ok($$ select U&'Ovo\202Fcaipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+202F (espaço estreito sem quebra, fim da faixa 2028-202F)');
select throws_ok($$ select U&'Ovo\2060caipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+2060 (junção de palavras, início da faixa 2060-206F)');
select throws_ok($$ select U&'Ovo\206Fcaipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+206F (fim da faixa 2060-206F)');
select throws_ok($$ select U&'Ovo\2800caipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+2800 (Braille em branco: desenhado vazio, ajuste de 2026-12-03)');
select throws_ok($$ select U&'Ovo\3164caipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+3164 (letra Hangul de preenchimento: desenhada vazia, ajuste de 2026-12-02)');
select throws_ok($$ select U&'Ovo\FEFFcaipira'::public.nome_curto $$, '23514', 'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'recusa U+FEFF (marca de ordem de bytes, "espaço de largura zero" antigo)');


-- ---------- Fase 2.1 (B3 da auditoria 010): lista de PERMITIDOS no lugar da lista de proibidos ----------
-- Por que mudou: a lista de proibidos (D13) sempre esquece algum caractere. A auditoria 010 achou mais 20 code
-- points que passavam (e um homóglifo cirílico). A regra nova inverte: só entra o que está numa lista curta
-- (A-Z a-z, Latin-1 acentuado sem × e ÷, dígitos, º ª ’ – e a pontuação . , ' ( ) / % + & ! ? : -); tudo o
-- mais é recusado, inclusive caracteres que o Unicode ainda vai criar.
--
-- Estes testes assertam a MENSAGEM exata (3º argumento do throws_ok), não só o 23514. O Postgres confere as
-- constraints de um domínio em ORDEM ALFABÉTICA do nome e cita a primeira que falha; só pela mensagem a
-- mutação "derrubar nome_curto_permitidos" distingue a constraint nova da antiga (nome_curto_sem_invisiveis).
-- Cada code point vai NO MEIO do nome ("Ovo" + caractere + "caipira"): nas pontas o btrim já pegaria alguns.
-- Acima de FFFF o escape U&'' tem 6 dígitos (\+0E0001).

-- Os 20 code points que a auditoria 010 (B3) viu passar com a lista antiga.
select throws_ok($$ select U&'Ovo\034Fcaipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+034F (combining grapheme joiner (invisível))');
select throws_ok($$ select U&'Ovo\061Ccaipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+061C (marca de letra árabe (invisível))');
select throws_ok($$ select U&'Ovo\1680caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+1680 (espaço Ogham)');
select throws_ok($$ select U&'Ovo\115Fcaipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+115F (Hangul Choseong de preenchimento (desenhado vazio))');
select throws_ok($$ select U&'Ovo\1160caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+1160 (Hangul Jungseong de preenchimento (desenhado vazio))');
select throws_ok($$ select U&'Ovo\17B4caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+17B4 (vogal inerente Khmer (invisível))');
select throws_ok($$ select U&'Ovo\17B5caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+17B5 (vogal inerente Khmer (invisível))');
select throws_ok($$ select U&'Ovo\180Ecaipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+180E (separador de vogal mongol (invisível))');
select throws_ok($$ select U&'Ovo\2003caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+2003 (espaço largo (em quad))');
select throws_ok($$ select U&'Ovo\2007caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+2007 (espaço de figura)');
select throws_ok($$ select U&'Ovo\200Acaipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+200A (espaço de cabelo)');
select throws_ok($$ select U&'Ovo\205Fcaipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+205F (espaço matemático médio)');
select throws_ok($$ select U&'Ovo\3000caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+3000 (espaço ideográfico)');
select throws_ok($$ select U&'Ovo\FFA0caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+FFA0 (Hangul de meia largura, preenchimento (desenhado vazio))');
select throws_ok($$ select U&'Ovo\FE00caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+FE00 (seletor de variação 1 (invisível))');
select throws_ok($$ select U&'Ovo\FE0Fcaipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+FE0F (seletor de variação 16, emoji (invisível))');
select throws_ok($$ select U&'Ovo\+0E0001caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+E0001 (marca de linguagem das tags (invisível))');
select throws_ok($$ select U&'Ovo\+0E0020caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+E0020 (tag espaço (invisível))');
select throws_ok($$ select U&'Ovo\+0E007Fcaipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+E007F (cancelar tag (invisível))');
select throws_ok($$ select U&'Ovo\+01D159caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa U+1D159 (nota musical vazia (invisível))');

-- Homóglifo: o "о" cirílico (U+043E) é desenhado igual ao "o" latino. Com a lista de proibidos "Оvo" e "Ovo"
-- coexistiriam como dois ingredientes; a lista de permitidos recusa a letra de outro alfabeto.
select throws_ok($$ select U&'Ov\043E'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'B3: recusa homóglifo "о" cirílico (U+043E) no lugar do "o" latino');

-- Dois ou mais espaços seguidos: a tela (HTML) junta e mostra igual a um só, mas os bytes diferem.
-- Regra separada da lista para ter mensagem e mutação próprias.
select throws_ok($$ select 'Ovo  azul'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_sem_espaco_duplo"',
  'B3: recusa dois espaços seguidos no meio do nome');
select throws_ok($$ select 'Ovo   azul'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_sem_espaco_duplo"',
  'B3: recusa três espaços seguidos (contêm dois)');

-- Fronteiras da faixa Latin-1: À-Ö, Ø-ö e ø-ÿ são aceitas; × (U+00D7) e ÷ (U+00F7) ficam no meio e são
-- recusados; ā (U+0100) está logo depois do fim da faixa. Uma asserção por ponta prova que a lista não é nem
-- curta nem larga demais (a mutação M3 alarga para À-ÿ e só × e ÷ ficam vermelhos).
select lives_ok($$ select U&'Ovo\00C0'::public.nome_curto $$, 'fronteira: À (U+00C0, início da faixa) é aceito');
select lives_ok($$ select U&'Ovo\00D6'::public.nome_curto $$, 'fronteira: Ö (U+00D6, fim da primeira faixa) é aceito');
select lives_ok($$ select U&'Ovo\00D8'::public.nome_curto $$, 'fronteira: Ø (U+00D8, logo depois do ×) é aceito');
select lives_ok($$ select U&'Ovo\00F6'::public.nome_curto $$, 'fronteira: ö (U+00F6, fim da segunda faixa) é aceito');
select lives_ok($$ select U&'Ovo\00F8'::public.nome_curto $$, 'fronteira: ø (U+00F8, logo depois do ÷) é aceito');
select lives_ok($$ select U&'Ovo\00FF'::public.nome_curto $$, 'fronteira: ÿ (U+00FF, fim do Latin-1) é aceito');
select throws_ok($$ select U&'Ovo\00D7'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'fronteira: × (sinal de multiplicar, U+00D7) é recusado');
select throws_ok($$ select U&'Ovo\00F7'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'fronteira: ÷ (sinal de dividir, U+00F7) é recusado');
select throws_ok($$ select U&'Ovo\0100'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'fronteira: ā (U+0100, logo depois do Latin-1) é recusado');

-- Caracterização da P1 (aprovada com ajuste em 2026-12-03): º ª ’ – ! ? : são ACEITOS (visíveis e comuns em
-- nome de produto; ’ e – vêm da correção automática do teclado do celular). ° (grau, U+00B0) continua
-- recusado por ser quase igual a º. Se um dia a lista mudar, estes testes mudam junto, de propósito.
select lives_ok($$ select U&'Forma n\00BA 2'::public.nome_curto $$,     'P1: º (U+00BA) é aceito: "Forma nº 2"');
select lives_ok($$ select U&'1\00AA linha'::public.nome_curto $$,       'P1: ª (U+00AA) é aceito: "1ª linha"');
select lives_ok($$ select U&'P\00E3o d\2019\00E1gua'::public.nome_curto $$, 'P1: ’ (U+2019) é aceito: "Pão d’água"');
select lives_ok($$ select U&'Bolo \2013 1kg'::public.nome_curto $$,     'P1: – (U+2013) é aceito: "Bolo – 1kg"');
select lives_ok($$ select 'Oba! Bolo'::public.nome_curto $$,             'P1: ! é aceito');
select lives_ok($$ select 'Qual bolo?'::public.nome_curto $$,            'P1: ? é aceito');
select lives_ok($$ select 'Kit: 3'::public.nome_curto $$,                'P1: : é aceito');
select throws_ok($$ select U&'Forma n\00B0 2'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'P1: ° (grau, U+00B0) continua recusado (quase igual ao º)');

-- Os dois payloads de XSS e de fórmula de planilha que o DECISOES (A13) usava nos testes de front. Agora nenhum
-- deles entra em nome_curto, nem como admin (a regra é do domínio). ATENÇÃO: a proteção na SAÍDA continua
-- obrigatória (sem set:html, CSV neutralizado na Fase 8): texto_longo (observações) não tem lista, e + e -
-- ainda passam em nome_curto. A lista é uma camada a mais, não a única.
select throws_ok($$ select '<script>alert(1)</script>'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'A13: payload de XSS (< > ( ) /) é recusado pela lista');
select throws_ok($$ select '=HYPERLINK("http://x")'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"', 'A13: payload de fórmula de planilha (= " :) é recusado pela lista');

-- Controles positivos: o nome do dia a dia continua passando.
select lives_ok($$ select 'Pão d''água'::public.nome_curto $$,
  'controle: acento, apóstrofo ASCII e espaço simples são aceitos');
select lives_ok($$ select 'Bolo-pudim 50% (1/2) + R&D, 2,5 kg.'::public.nome_curto $$,
  'controle: toda a pontuação permitida junta é aceita');

-- Caracterização endurecida por decisão do Lukas (L1/P4, 2026-12-03). Antes (D13/OQ2) estes quatro eram
-- ACEITOS de propósito; a lista de permitidos os recusa, e isto é endurecimento, não afrouxamento:
--   emoji U+1F600 e Braille U+2801 são símbolos de fora da lista; U+2010 é um hífen quase igual ao "-" da lista
--   (lookalike); NBSP (U+00A0) é espaço que não aparece diferente do comum (o front da Fase 4 o troca por espaço).
select throws_ok($$ select U&'Bolo \+01F600'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'endurecido (L1): emoji fora do plano básico (U+1F600) agora é recusado');
select throws_ok($$ select U&'Ovo\2010caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'endurecido (L1): U+2010 (hífen quase igual ao "-") agora é recusado');
select throws_ok($$ select U&'Ovo\2801caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'endurecido (L1): Braille U+2801 (de outro sistema de escrita) agora é recusado');
select throws_ok($$ select U&'Ovo\00A0caipira'::public.nome_curto $$, '23514',
  'value for domain nome_curto violates check constraint "nome_curto_permitidos"',
  'endurecido (L1/P4): NBSP (U+00A0) agora é recusado (substitui a OQ2: o front troca por espaço comum)');

-- As cinco constraints existem no catálogo, penduradas no DOMÍNIO (contypid) e não numa tabela:
-- por isso valem para todas as colunas nome_curto de uma vez. As duas da Fase 2.1 vão num set_eq próprio
-- (e o das duas da D13 acima segue como estava, P5).
select set_eq($$ select conname::text from pg_constraint where contypid = 'public.nome_curto'::regtype
                 and conname in ('nome_curto_nfc', 'nome_curto_sem_invisiveis') $$,
  $$ values ('nome_curto_nfc'), ('nome_curto_sem_invisiveis') $$,
  'as constraints nome_curto_nfc e nome_curto_sem_invisiveis existem no domínio nome_curto');
select set_eq($$ select conname::text from pg_constraint where contypid = 'public.nome_curto'::regtype
                 and conname in ('nome_curto_permitidos', 'nome_curto_sem_espaco_duplo') $$,
  $$ values ('nome_curto_permitidos'), ('nome_curto_sem_espaco_duplo') $$,
  'as constraints nome_curto_permitidos e nome_curto_sem_espaco_duplo existem no domínio nome_curto (B3)');

select * from finish();
rollback;
