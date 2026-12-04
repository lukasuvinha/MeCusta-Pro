-- =====================================================================================
-- Migration — nome único trata ’ como ' e – como - (Fase 2.1, N5, efeito do ajuste da P1)
-- =====================================================================================
-- O PROBLEMA (N5)
-- A lista de permitidos do nome_curto (migration 20261203232719) aceita o apóstrofo curvo ’ (U+2019) e o
-- travessão – (U+2013), porque o teclado do celular os gera sozinho. Mas o apóstrofo reto ' e o hífen -
-- também são permitidos. O índice único de nome é por lower(nome), que só troca maiúscula por minúscula:
--   "Pão d'água"  e  "Pão d’água"   passariam como DOIS nomes, quase iguais na tela;
--   "Bolo - 1kg"  e  "Bolo – 1kg"   idem.
-- É o B3 de volta, só para estes 2 pares. A saída aprovada: o índice passa a COMPARAR os pares como iguais.
--
-- CONCEITOS DE BANCO (para estudo)
--   * Índice sobre EXPRESSÃO: o Postgres indexa o RESULTADO da expressão, não a coluna crua. Num índice
--     único isso significa "o resultado da expressão não se repete". Aqui a expressão é
--     lower(translate(nome, U&'\2019\2013', '''-')).
--   * translate(texto, de, para) troca caractere por caractere: o 1º caractere de `de` vira o 1º de
--     `para`, o 2º vira o 2º. Aqui ’ (U+2019) vira ' e – (U+2013) vira -. É um passo só para os dois
--     pares (com replace() seriam dois aninhados).
--   * Uma função num índice precisa ser IMMUTABLE (mesma entrada, mesmo resultado, sempre): se o resultado
--     pudesse mudar, o índice guardaria um valor que já não bate com a função e ficaria corrompido.
--     translate() e lower() são IMMUTABLE (conferido: provolatile = 'i').
--   * O apóstrofo dentro de um literal SQL é escrito dobrado: '''-' é o texto de 2 caracteres  '-
--     (o primeiro '' é o apóstrofo, o último - é o hífen). Os escapes U&'\2019\2013' deixam o leitor VER os
--     code points em vez de depender de um caractere colado no arquivo.
--
-- O BANCO GUARDA O TEXTO ORIGINAL, SÓ COMPARA NORMALIZADO
--   A coluna `nome` continua exatamente como a dona digitou: "Pão d’água" é gravado com U+2019. Nada é
--   corrigido em silêncio (mesma filosofia da D13 e da B3). Só o índice enxerga o par como igual, e a
--   violação é 23505 (unique_violation) com o NOME do índice na mensagem, como antes.
--
-- COMO O ÍNDICE É TROCADO
--   * `drop index` + `create unique index` com o MESMO nome, dentro da transação desta migration: os
--     testes e a tela citam o nome do índice na mensagem do 23505, então ele não pode mudar.
--   * Os 4 índices parciais (ingrediente, receita, produto, categoria) mantêm `where arquivado_em is null`:
--     o nome só é único entre os ATIVOS (arquivar libera o nome; desarquivar volta a colidir, 23505).
--   * custo_fixo_nome_unico continua TOTAL (sem where): custo fixo não arquiva.
--   * Recriar o índice confere as linhas que já existem. O seed não tem ’ nem –, então passa; se houvesse
--     um par no banco o `db reset` falharia aqui, e o certo seria parar e investigar.
--
-- ATENÇÃO PARA A BUSCA (Fase 4): uma consulta só USA este índice se repetir a MESMA expressão
-- (lower(translate(nome, ...))). Procurar por `lower(nome) = ...` não o aproveita. Para achar "o mesmo nome" a
-- consulta deve normalizar igual.
-- =====================================================================================

-- ---------------------------------- ingrediente ----------------------------------
drop index public.ingrediente_nome_unico_ativo;
create unique index ingrediente_nome_unico_ativo
  on public.ingrediente (confeitaria_id, lower(translate(nome, U&'\2019\2013', '''-')))
  where arquivado_em is null;
comment on index public.ingrediente_nome_unico_ativo is
  'N5: nome único entre os ativos; ’ conta como '' e – conta como - (o texto digitado é guardado como veio).';

-- ----------------------------------- receita -----------------------------------
drop index public.receita_nome_unico_ativo;
create unique index receita_nome_unico_ativo
  on public.receita (confeitaria_id, lower(translate(nome, U&'\2019\2013', '''-')))
  where arquivado_em is null;
comment on index public.receita_nome_unico_ativo is
  'N5: nome único entre as ativas; ’ conta como '' e – conta como - (o texto digitado é guardado como veio).';

-- ----------------------------------- produto -----------------------------------
drop index public.produto_nome_unico_ativo;
create unique index produto_nome_unico_ativo
  on public.produto (confeitaria_id, lower(translate(nome, U&'\2019\2013', '''-')))
  where arquivado_em is null;
comment on index public.produto_nome_unico_ativo is
  'N5: nome único entre os ativos; ’ conta como '' e – conta como - (o texto digitado é guardado como veio).';

-- ---------------------------------- categoria ----------------------------------
drop index public.categoria_nome_unico_ativo;
create unique index categoria_nome_unico_ativo
  on public.categoria (confeitaria_id, lower(translate(nome, U&'\2019\2013', '''-')))
  where arquivado_em is null;
comment on index public.categoria_nome_unico_ativo is
  'N5: nome único entre as ativas; ’ conta como '' e – conta como - (o texto digitado é guardado como veio).';

-- ---------------------------------- custo_fixo ----------------------------------
-- Índice TOTAL: custo fixo não arquiva (a dona apaga), então não há `where`.
drop index public.custo_fixo_nome_unico;
create unique index custo_fixo_nome_unico
  on public.custo_fixo (confeitaria_id, lower(translate(nome, U&'\2019\2013', '''-')));
comment on index public.custo_fixo_nome_unico is
  'N5: nome único em todas as linhas; ’ conta como '' e – conta como - (o texto digitado é guardado como veio).';
