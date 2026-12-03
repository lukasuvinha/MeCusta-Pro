-- =====================================================================================
-- Migration — nome_curto só com caracteres PERMITIDOS e sem espaço duplo (Fase 2.1, B3 da auditoria 010)
-- =====================================================================================
-- O PROBLEMA (B3)
-- A D13 (migration 20261203154407) recusava uma lista de PROIBIDOS: invisíveis conhecidos. A
-- auditoria 010 achou 21 caracteres que ficaram de fora (U+00A0, U+034F, U+061C, U+1680, U+115F,
-- U+1160, U+17B4, U+17B5, U+180E, U+2003, U+2007, U+200A, U+205F, U+3000, U+FFA0, U+FE00, U+FE0F,
-- U+E0001, U+E0020, U+E007F, U+1D159) e mais um homóglifo: o "о" cirílico (U+043E), desenhado igual
-- ao "o" latino. Com qualquer um deles, "Ovo" e "Ovo" + caractere coexistiam como dois
-- ingredientes: o índice único (confeitaria_id, lower(nome)) só compara bytes.
--
-- LISTA DE PROIBIDOS x LISTA DE PERMITIDOS (o conceito principal desta migration)
--   * Lista de proibidos: "recuse estes". Sempre esquece algum, e o Unicode cria caracteres novos
--     a cada versão. É uma corrida que o atacante ganha.
--   * Lista de permitidos (allowlist): "aceite SÓ estes". Tudo que não está na lista é recusado,
--     inclusive o que ainda nem existe. O custo é recusar um nome legítimo que a lista não previu;
--     o remédio é uma migration nova de uma linha (relaxar é barato; apertar com dados reais não).
--
-- A LISTA (P1, aprovada pelo Lukas em 2026-12-03)
--   letras A-Z a-z; dígitos 0-9; Latin-1 acentuado de À (U+00C0) a ÿ (U+00FF) MENOS × (U+00D7) e
--   ÷ (U+00F7), que são símbolos de conta, não letras; º (U+00BA) e ª (U+00AA), de "nº 2" e "1ª";
--   ’ (U+2019) e – (U+2013), que a correção automática do teclado do celular gera; espaço ASCII; e
--   a pontuação  . , ' ( ) / % + & ! ? : -
--   Fora de propósito: ° (grau, U+00B0, quase igual a º), NBSP (U+00A0, P4: espaço que não se
--   distingue do comum; o front da Fase 4 o troca por espaço antes de enviar), aspas, < > = @ ; _
--   (porta de XSS e de fórmula de planilha), emoji e qualquer letra de outro alfabeto.
--
-- EXPRESSÃO REGULAR DO POSTGRES (para estudo)
--   * `value ~ padrão` é verdadeiro se o texto CASA com a expressão; `!~` é o contrário.
--   * `^` e `$` ancoram no começo e no fim: sem eles bastaria UM caractere bom em qualquer lugar.
--   * `[...]` é uma classe: um caractere qualquer dentre os listados. `a-z` é uma faixa.
--   * `+` depois da classe: "um ou mais". Então `^[...]+$` = "o texto INTEIRO só tem caracteres da classe".
--   * O hífen é literal quando é o último da classe (`...:-]`); no meio ele formaria faixa.
--   * O apóstrofo dentro de um literal SQL é escrito dobrado (''), por isso aparece `''` no padrão.
--
-- POR QUE FAIXAS POR CODE POINT (`U&'\00C0-\00D6'`) E NÃO `[[:alpha:]]`
--   * `[[:alpha:]]` é uma classe que depende da COLAÇÃO/locale do banco: mudaria de resultado entre
--     o Postgres local e o da nuvem, e aceitaria letras de outros alfabetos (inclusive o "о" cirílico).
--   * Uma faixa por code point, num banco UTF8, compara o NÚMERO do caractere e dá o mesmo resultado
--     em qualquer colação (provado em 6 colações na pesquisa da fase). O escape `\00C0` deixa o
--     leitor ENXERGAR cada limite e ver que × (00D7) e ÷ (00F7) ficaram de fora: colar "À-Ö" direto
--     esconderia isso. `U&'...'` é a sintaxe do Postgres para escrever um code point por número; a
--     cada escape tem 4 dígitos hexadecimais (`\00C0`).
--
-- O ESPAÇO DUPLO É UMA REGRA À PARTE
--   O navegador junta espaços seguidos ao desenhar: "Ovo  azul" e "Ovo azul" parecem iguais, mas são
--   nomes diferentes para o índice único. Com a lista, o único espaço possível é o ASCII (U+0020),
--   então a regra é só `value !~ '  '` (dois ASCII seguidos; três ou mais contêm dois). É uma
--   constraint separada para ter mensagem com nome próprio e poder ser derrubada sozinha numa
--   mutação de teste. O `btrim` do domínio só cuida das PONTAS, não do meio.
--
-- O BANCO RECUSA, NÃO CORRIGE (mesma filosofia da D13)
--   Nenhum trim, troca de caractere ou normalização automática: corrigir em silêncio esconderia do
--   front o que ele precisa tratar. O front da Fase 4 normaliza ANTES de enviar: NFC, trim, NBSP
--   vira espaço comum, espaços seguidos viram um. ’ e – já são aceitos pelo banco (ajuste da P1) e
--   não precisam ser trocados.
--
-- COMO FUNCIONA `alter domain ... add constraint`
--   * A regra mora no DOMÍNIO, então vale de uma vez para TODA coluna do tipo nome_curto
--     (confeitaria, ingrediente, receita, produto, custo_fixo, categoria). As 4 views só herdam o
--     tipo e não precisam ser recriadas.
--   * O Postgres confere as linhas que JÁ existem. Se algum nome do seed estivesse fora da lista, o
--     `db reset` falharia aqui, e o certo seria parar e investigar, nunca afrouxar a regra.
--   * Violação = SQLSTATE 23514 (check_violation), na ENTRADA do valor: antes dos triggers, do RLS
--     e do índice único (que daria 23505).
--   * As constraints de um domínio são conferidas em ORDEM ALFABÉTICA do nome, e a mensagem cita a
--     PRIMEIRA que falhou: nome_curto_check, nome_curto_nfc, nome_curto_permitidos,
--     nome_curto_sem_espaco_duplo, nome_curto_sem_invisiveis. A mensagem é só
--     `value for domain nome_curto violates check constraint "<nome>"`: sem DETAIL e sem o valor,
--     então nenhum dado da linha vaza.
--
-- O QUE FICA E O QUE MUDA
--   * P5: `nome_curto_nfc` e `nome_curto_sem_invisiveis` (D13) ficam. Agora são redundantes com a
--     lista (que vem antes na ordem alfabética), mas custam nada e contam a história.
--   * P4: o NBSP, que a decisão OQ2 de 2026-12-02 aceitava de propósito, agora é RECUSADO. O texto
--     do `comment on domain` da migration 20261203154407 fica superado pelo comentário abaixo.
--
-- O QUE A LISTA NÃO RESOLVE
--   * Homóglifos DENTRO do próprio latino (0 e O, l e 1): fora do escopo desta fase.
--   * `+` e `-` continuam permitidos, então um nome como `-2+3` ainda chega ao CSV: a neutralização
--     de fórmula na exportação (Fase 8) continua obrigatória. E a proteção na SAÍDA (sem set:html)
--     também: `texto_longo` (observações) não tem lista nenhuma.
-- =====================================================================================

-- 1) Só os caracteres da lista, o nome inteiro (âncoras ^ e $). Literal U&'...': cada limite visível.
alter domain public.nome_curto
  add constraint nome_curto_permitidos
  check (value ~ U&'^[A-Za-z0-9\00AA\00BA\00C0-\00D6\00D8-\00F6\00F8-\00FF\2013\2019 .,''()/%+&!?:-]+$');

-- 2) Nada de dois espaços ASCII seguidos (a tela juntaria os dois e o nome pareceria igual a outro).
alter domain public.nome_curto
  add constraint nome_curto_sem_espaco_duplo
  check (value !~ '  ');

comment on domain public.nome_curto is
  'Nome de 1 a 80 caracteres: sem espaços nas pontas, sem caracteres de controle, em Unicode NFC, sem os invisíveis da D13, só com letras A-Z/a-z e Latin-1 acentuado (sem × e ÷), dígitos, º ª ’ – e a pontuação . , '' ( ) / % + & ! ? : -, e sem dois espaços seguidos (B3, Fase 2.1).';
