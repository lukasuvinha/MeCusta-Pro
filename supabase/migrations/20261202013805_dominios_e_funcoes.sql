-- =====================================================================================
-- Migration 1 — Domínios e funções de apoio
-- =====================================================================================
-- Conceito: DOMÍNIO = um tipo novo feito de um tipo base + uma regra (CHECK).
-- Em vez de repetir "check (preco >= 0)" em 20 colunas, a regra mora num lugar só.
-- Uma coluna declarada como `dinheiro` herda a regra automaticamente, em todo INSERT e UPDATE.
--
-- Atenção ao NULL: o CHECK de um domínio aceita NULL (NULL não é "falso", é "desconhecido").
-- Quem obriga a ter valor é o NOT NULL na coluna, não o domínio. Assim o mesmo domínio serve
-- para colunas obrigatórias e opcionais.
--
-- Atenção ao NaN: o numeric do Postgres aceita o valor especial 'NaN' ("não é um número") e o
-- ordena como MAIOR que qualquer número. Logo `check (value >= 0)` ACEITARIA 'NaN'.
-- Por isso todo domínio numérico tem `value <> 'NaN'` (caso de abuso 5 / A14 do plano).
-- 'Infinity' não precisa de regra: numeric com precisão declarada, ex. numeric(12,2), já o recusa.
-- =====================================================================================

-- Dinheiro: até R$ 9.999.999.999,99. numeric guarda decimal EXATO (float erraria centavos).
-- Valor digitado com 3 casas é arredondado na entrada para o centavo (4,999 -> 5,00).
create domain public.dinheiro as numeric(12, 2)
  check (value >= 0 and value <> 'NaN');
comment on domain public.dinheiro is 'Valor em reais, >= 0, 2 casas. Ex.: preço de embalagem, custo de mão de obra.';

-- Quantidade física (g, ml ou un), sempre > 0: zero aqui viraria divisão por zero nas contas.
-- 3 casas permitem 0,5 un ou 12,345 g.
create domain public.quantidade as numeric(12, 3)
  check (value > 0 and value <> 'NaN');
comment on domain public.quantidade is 'Quantidade positiva em g, ml ou un. Zero não é permitido (seria divisor).';

-- Fração: percentuais guardados como fração (0,035 = 3,5%). 4 casas = precisão de 0,01%.
create domain public.fracao as numeric(5, 4)
  check (value between 0 and 1 and value <> 'NaN');
comment on domain public.fracao is 'Percentual como fração: 0 a 1 (0,035 = 3,5%).';

-- Markup: NÃO é limitado a 1, porque markup de 150% (1,5) é normal. Teto de 10 (1000%) só
-- para barrar valores absurdos. Decisão D2 do plano 001.
create domain public.markup as numeric(6, 4)
  check (value between 0 and 10 and value <> 'NaN');
comment on domain public.markup is 'Markup como fração: 1 = 100%. Entre 0 e 10 (1000%).';

-- Nome curto: 1 a 80 caracteres, sem espaço nas pontas e sem caracteres de controle
-- (quebra de linha, tab...). Sem espaço nas pontas, "Ovo" e "Ovo " não podem coexistir
-- driblando o nome único (A20). O front deve fazer trim antes de enviar; o banco só garante.
create domain public.nome_curto as text
  check (
    value = btrim(value)
    and char_length(value) between 1 and 80
    and value !~ '[[:cntrl:]]'
  );
comment on domain public.nome_curto is 'Nome de 1 a 80 caracteres, sem espaços nas pontas nem caracteres de controle.';

-- Texto longo (observações): até 500 caracteres; aqui quebra de linha é permitida.
create domain public.texto_longo as text
  check (char_length(value) <= 500);
comment on domain public.texto_longo is 'Texto livre de até 500 caracteres.';

-- =====================================================================================
-- Trigger genérico: confeitaria_id é imutável (decisão D7 / caso de abuso 2 e A19)
-- =====================================================================================
-- Por quê: as FKs compostas já impedem "mudar de dono" uma linha que tem pai ou filhos,
-- mas uma linha solta (ex.: custo fixo, ingrediente sem uso) poderia ser movida para outra
-- confeitaria sem quebrar FK nenhuma. Este trigger fecha esse buraco para qualquer tabela.
--
-- Conceito: TRIGGER = função que o banco executa sozinho antes/depois de um INSERT/UPDATE/DELETE.
-- `before update ... for each row`: roda para cada linha alterada, antes de gravar.
-- OLD = a linha como estava; NEW = como vai ficar. `is distinct from` compara tratando NULL
-- como valor (com `<>`, NULL <> X daria NULL e o if não dispararia).
--
-- `set search_path = ''`: a função não depende do search_path de quem chama (boa prática de
-- segurança recomendada pelo Supabase: impede que um objeto homônimo em outro schema seja usado).
create function public.impedir_troca_de_confeitaria()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.confeitaria_id is distinct from old.confeitaria_id then
    raise exception 'confeitaria_id não pode ser alterado (tabela %)', tg_table_name
      using errcode = 'check_violation',
            hint = 'Para "mover" um dado entre confeitarias, crie um novo registro na confeitaria de destino.';
  end if;
  return new;
end;
$$;
comment on function public.impedir_troca_de_confeitaria() is
  'Trigger BEFORE UPDATE: impede mudar o dono (confeitaria_id) de uma linha.';
