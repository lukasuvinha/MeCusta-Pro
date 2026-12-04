-- =====================================================================================
-- Migration — nome_curto em NFC e sem caracteres invisíveis (D13, A9, caso de abuso 13)
-- =====================================================================================
-- O PROBLEMA
-- O índice único de nome é por (confeitaria_id, lower(nome)). `lower()` só troca maiúscula por
-- minúscula; não sabe que dois textos diferentes em bytes podem parecer idênticos na tela.
-- Dois jeitos de burlar o nome único:
--   1. Acento decomposto. O "ç" pode ser 1 code point (U+00E7) ou 2 (um "c" + a cedilha solta
--      U+0327). A tela desenha igual; os bytes são diferentes; o índice trata como nomes diferentes.
--   2. Caractere invisível. "Ovo" e "Ovo" + U+200B (espaço de largura zero) parecem o mesmo
--      ingrediente, mas o banco os vê como dois.
--
-- CONCEITOS (para estudo)
--   * Unicode dá um número (code point) a cada símbolo: "A" = U+0041, "ç" = U+00E7, emoji = U+1F600.
--   * UTF-8 é a forma de gravar esses números em bytes. O banco local e o do Supabase Cloud são UTF8
--     (conferido: `show server_encoding`). A função `is nfc normalized` só funciona assim.
--   * NFC ("composta") e NFD ("decomposta") são duas formas de escrever o mesmo texto. Exigir NFC
--     deixa UMA forma só de escrever cada nome; o que vier decomposto é recusado, não corrigido
--     (corrigir em silêncio esconderia do front o que ele precisa tratar; o front normaliza com
--     `String.prototype.normalize('NFC')` antes de enviar).
--   * Os invisíveis da lista (faixa da D13 mais três de ajustes aprovados):
--       U+00AD            hífen suave (só aparece se a palavra quebrar de linha)   [ajuste 2026-12-02]
--       U+200B a U+200F   espaço de largura zero, junções e marcas de direção do texto
--       U+2028 a U+202F   separadores de linha/parágrafo, controles de direção, espaço estreito
--       U+2060 a U+206F   junção de palavras e controles invisíveis de formatação
--       U+2800            Braille em branco: um "caractere" desenhado vazio       [ajuste 2026-12-03]
--       U+3164            letra Hangul de preenchimento: desenhada vazia          [ajuste 2026-12-02]
--       U+FEFF            marca de ordem de bytes (o "espaço de largura zero" antigo)
--     Os três ajustes (00AD, 2800, 3164) entram pelo mesmo motivo: são desenhados em branco, mas o
--     `btrim` do domínio só tira espaços de verdade, então "Ovo" + eles burlaria o nome único.
--   * Fica de FORA de propósito o espaço sem quebra (NBSP, U+00A0): é visível como espaço e vem de
--     texto colado de planilha; recusar só atrapalharia a usuária. O teste 00 caracteriza esse
--     comportamento (aceito) para ninguém achar que foi esquecimento.
--
-- COMO FUNCIONA `alter domain ... add constraint`
--   * A regra mora no DOMÍNIO, então vale de uma vez para TODA coluna do tipo nome_curto
--     (confeitaria, ingrediente, receita, produto, custo_fixo...), sem mexer em tabela nenhuma.
--   * O Postgres confere os dados que JÁ existem ao adicionar a constraint. Se algum nome do seed
--     estivesse em NFD ou tivesse invisível, o `db reset` falharia aqui, e o certo seria corrigir o
--     dado, não afrouxar a regra.
--   * Violação = SQLSTATE 23514 (check_violation), o mesmo das outras regras do domínio, e acontece
--     na ENTRADA (antes do índice único, que daria 23505 e já seria tarde para o oráculo de nomes).
--
-- O LITERAL U&'...'
-- `U&'\00AD'` é a sintaxe do Postgres para escrever um code point por número. Usamos nela para o
-- leitor ENXERGAR a lista; colar os invisíveis direto no arquivo esconderia justamente o que ele faz.
-- Dentro dos colchetes do regex, `\200B-\200F` vira o intervalo U+200B até U+200F.
-- =====================================================================================

-- 1) Só a forma composta (NFC). `is nfc normalized` é um predicado do SQL padrão (Postgres 13+).
alter domain public.nome_curto
  add constraint nome_curto_nfc
  check (value is nfc normalized);

-- 2) Nenhum caractere invisível da lista, em qualquer posição do nome.
alter domain public.nome_curto
  add constraint nome_curto_sem_invisiveis
  check (value !~ U&'[\00AD\200B-\200F\2028-\202F\2060-\206F\2800\3164\FEFF]');

comment on domain public.nome_curto is
  'Nome de 1 a 80 caracteres: sem espaços nas pontas, sem caracteres de controle, em Unicode NFC e sem caracteres invisíveis (U+00AD, U+200B-200F, U+2028-202F, U+2060-206F, U+2800, U+3164, U+FEFF).';
