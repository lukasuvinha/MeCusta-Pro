-- =====================================================================================
-- seed.sql — dados de exemplo = planilha v1 (Planilha_Precificacao_Confeitaria_Venda_v1)
-- =====================================================================================
-- Roda automaticamente no fim de `npx supabase db reset`, depois das migrations.
-- É o GABARITO dos testes (supabase/tests/database/60_gabarito.test.sql): se um número da
-- planilha não bater, a fórmula está errada, não o seed nem o teste.
--
-- Só dados fictícios (decisão: nada de dado real no ambiente de desenvolvimento).
--
-- Técnica: INSERT ... SELECT a partir de uma lista VALUES, ligando pelo NOME com JOIN.
-- Assim o arquivo fica parecido com a planilha (nome, quantidade, preço) em vez de cheio de UUIDs.
-- Só as duas confeitarias têm id fixo, para os testes conseguirem encontrá-las:
--   A = 00000000-0000-0000-0000-00000000000a  ("Minha Confeitaria", a planilha)
--   B = 00000000-0000-0000-0000-00000000000b  ("Confeitaria Teste B", para testes de isolamento)
-- =====================================================================================

-- ---------------------------- confeitarias (aba Início) ----------------------------
insert into public.confeitaria (id, nome, markup_padrao, taxa_cartao, producao_mensal_estimada, meta_lucro_mensal) values
  ('00000000-0000-0000-0000-00000000000a', 'Minha Confeitaria',   1.00, 0.035, 200, 1000.00),
  ('00000000-0000-0000-0000-00000000000b', 'Confeitaria Teste B', 1.20, 0.040, 100,  500.00);

-- ---------------------------- ingredientes (aba Ingredientes) ----------------------------
insert into public.ingrediente (confeitaria_id, nome, unidade)
select '00000000-0000-0000-0000-00000000000a', v.nome, v.unidade
from (values
  ('Chocolate nobre meio amargo', 'g'),
  ('Leite condensado',            'g'),
  ('Creme de leite',              'g'),
  ('Leite em pó',                 'g'),
  ('Leite Ninho',                 'g'),
  ('Chocolate em pó 50%',         'g'),
  ('Granulado',                   'g'),
  ('Coco ralado',                 'g'),
  ('Polpa de maracujá',           'g'),
  ('Cobertura chocolate branco',  'g'),
  ('Farinha de trigo',            'g'),
  ('Açúcar refinado',             'g'),
  ('Ovo',                         'un'),
  ('Óleo',                        'ml')
) as v (nome, unidade);

-- Preço vigente desde 01/12/2026 (data da planilha v1).
insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
select i.confeitaria_id, i.id, v.qtd, v.preco, '2026-12-01 00:00:00-03'
from (values
  ('Chocolate nobre meio amargo', 1000, 120.00),
  ('Leite condensado',             395,   6.79),
  ('Creme de leite',               200,   2.99),
  ('Leite em pó',                  500,  17.90),
  ('Leite Ninho',                  380,  19.90),
  ('Chocolate em pó 50%',         1000,  46.00),
  ('Granulado',                    150,   7.58),
  ('Coco ralado',                  500,  11.90),
  ('Polpa de maracujá',            300,   4.89),
  ('Cobertura chocolate branco',  1000,  38.93),
  ('Farinha de trigo',            1000,   4.99),
  ('Açúcar refinado',             1000,   3.08),
  ('Ovo',                           30,  32.00),
  ('Óleo',                         900,   7.49)
) as v (nome, qtd, preco)
join public.ingrediente i
  on i.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
 and i.nome = v.nome;

-- ---------------------------- categorias e receitas (aba Receitas) ----------------------------
insert into public.categoria (confeitaria_id, nome) values
  ('00000000-0000-0000-0000-00000000000a', 'Brigadeiros'),
  ('00000000-0000-0000-0000-00000000000a', 'Brownies');

insert into public.receita (confeitaria_id, categoria_id, nome, massa_pronta_g, peso_por_doce_g, rendimento_informado)
select c.confeitaria_id, c.id, v.nome, v.massa, v.peso, v.rendimento
from (values
  -- Brigadeiro Tradicional: rendimento por peso, floor(510/18) = 28
  ('Brigadeiro Tradicional', 'Brigadeiros', 510::numeric, 18::numeric, null::integer),
  ('Beijinho',               'Brigadeiros', null,         null,        30),
  ('Brigadeiro de Ninho',    'Brigadeiros', null,         null,        30),
  ('Brigadeiro de Maracujá', 'Brigadeiros', null,         null,        25),
  ('Brownie Tradicional',    'Brownies',    null,         null,        12),
  ('Brownie Recheado',       'Brownies',    null,         null,        12)
) as v (nome, categoria, massa, peso, rendimento)
join public.categoria c
  on c.confeitaria_id = '00000000-0000-0000-0000-00000000000a'
 and c.nome = v.categoria;

-- ---------------------------- composição (aba Composição) ----------------------------
-- Quantidade na unidade do ingrediente (g, ml ou un).
insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
select r.confeitaria_id, r.id, i.id, v.qtd
from (values
  ('Brigadeiro Tradicional', 'Chocolate nobre meio amargo',  50),
  ('Brigadeiro Tradicional', 'Leite condensado',            395),
  ('Brigadeiro Tradicional', 'Creme de leite',              200),
  ('Brigadeiro Tradicional', 'Granulado',                    50),
  ('Brigadeiro Tradicional', 'Chocolate em pó 50%',          50),

  ('Beijinho',               'Leite condensado',            395),
  ('Beijinho',               'Creme de leite',              200),
  ('Beijinho',               'Coco ralado',                  25),
  ('Beijinho',               'Leite em pó',                  15),

  ('Brigadeiro de Ninho',    'Leite condensado',            395),
  ('Brigadeiro de Ninho',    'Creme de leite',              200),
  ('Brigadeiro de Ninho',    'Leite Ninho',                  40),

  ('Brigadeiro de Maracujá', 'Polpa de maracujá',            60),
  ('Brigadeiro de Maracujá', 'Leite condensado',            395),
  ('Brigadeiro de Maracujá', 'Creme de leite',              200),
  ('Brigadeiro de Maracujá', 'Leite em pó',                  20),

  ('Brownie Tradicional',    'Farinha de trigo',            185),
  ('Brownie Tradicional',    'Açúcar refinado',             500),
  ('Brownie Tradicional',    'Ovo',                           4),
  ('Brownie Tradicional',    'Óleo',                        210),
  ('Brownie Tradicional',    'Chocolate em pó 50%',         140),

  ('Brownie Recheado',       'Farinha de trigo',            185),
  ('Brownie Recheado',       'Açúcar refinado',             500),
  ('Brownie Recheado',       'Ovo',                           4),
  ('Brownie Recheado',       'Óleo',                        210),
  ('Brownie Recheado',       'Chocolate em pó 50%',         140),
  ('Brownie Recheado',       'Leite em pó',                  20),
  ('Brownie Recheado',       'Leite condensado',            395),
  ('Brownie Recheado',       'Creme de leite',              600),
  ('Brownie Recheado',       'Cobertura chocolate branco',  100)
) as v (receita, ingrediente, qtd)
join public.receita r
  on r.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and r.nome = v.receita
join public.ingrediente i
  on i.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and i.nome = v.ingrediente;

-- ---------------------------- custos fixos (aba Custos Fixos) ----------------------------
-- 220×10% + 120×30% + 100×10% + 0×0% = 68,00/mês; ÷ 200 un = 0,34/un
insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria) values
  ('00000000-0000-0000-0000-00000000000a', 'Energia',  220.00, 0.10),
  ('00000000-0000-0000-0000-00000000000a', 'Gás',      120.00, 0.30),
  ('00000000-0000-0000-0000-00000000000a', 'Internet', 100.00, 0.10),
  ('00000000-0000-0000-0000-00000000000a', 'Aluguel',    0.00, 0.00);

-- ---------------------------- produtos (aba Precificação) ----------------------------
-- Um por receita, mesmo nome. markup_desejado vazio = usa o padrão (100%).
insert into public.produto (confeitaria_id, receita_id, nome, custo_embalagem, custo_mao_de_obra,
                            markup_desejado, preco_praticado, unidades_por_caixa, desconto_caixa)
select r.confeitaria_id, r.id, r.nome, v.embalagem, v.mao_de_obra, null, v.preco, v.un_caixa, v.desconto
from (values
  ('Brigadeiro Tradicional', 0.40, 0.60,  4.25, 4, 1.00),
  ('Beijinho',               0.40, 0.60,  3.75, 4, 0.50),
  ('Brigadeiro de Ninho',    0.40, 0.60,  4.50, 4, 2.00),
  ('Brigadeiro de Maracujá', 0.40, 0.60,  4.50, 4, 1.00),
  ('Brownie Tradicional',    0.40, 1.00,  8.00, 2, 2.00),
  ('Brownie Recheado',       0.40, 1.00, 12.00, 2, 2.00)
) as v (receita, embalagem, mao_de_obra, preco, un_caixa, desconto)
join public.receita r
  on r.confeitaria_id = '00000000-0000-0000-0000-00000000000a' and r.nome = v.receita;

-- =====================================================================================
-- Confeitaria Teste B — pequena, só para testes de isolamento e de ligação cruzada.
-- Tem um ingrediente com o MESMO NOME de um da A ("Ovo") de propósito: nomes iguais em
-- confeitarias diferentes são permitidos e não podem se misturar.
-- =====================================================================================
insert into public.ingrediente (confeitaria_id, nome, unidade) values
  ('00000000-0000-0000-0000-00000000000b', 'Farinha de trigo', 'g'),
  ('00000000-0000-0000-0000-00000000000b', 'Ovo',              'un');

insert into public.ingrediente_preco (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
select i.confeitaria_id, i.id, v.qtd, v.preco, '2026-12-01 00:00:00-03'
from (values ('Farinha de trigo', 1000, 5.50), ('Ovo', 12, 9.00)) as v (nome, qtd, preco)
join public.ingrediente i on i.confeitaria_id = '00000000-0000-0000-0000-00000000000b' and i.nome = v.nome;

insert into public.categoria (confeitaria_id, nome) values ('00000000-0000-0000-0000-00000000000b', 'Bolos');

insert into public.receita (confeitaria_id, categoria_id, nome, rendimento_informado)
select confeitaria_id, id, 'Bolo simples', 8
from public.categoria where confeitaria_id = '00000000-0000-0000-0000-00000000000b' and nome = 'Bolos';

insert into public.receita_ingrediente (confeitaria_id, receita_id, ingrediente_id, quantidade)
select r.confeitaria_id, r.id, i.id, v.qtd
from (values ('Farinha de trigo', 300), ('Ovo', 3)) as v (ingrediente, qtd)
join public.receita r on r.confeitaria_id = '00000000-0000-0000-0000-00000000000b' and r.nome = 'Bolo simples'
join public.ingrediente i on i.confeitaria_id = '00000000-0000-0000-0000-00000000000b' and i.nome = v.ingrediente;

insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria) values
  ('00000000-0000-0000-0000-00000000000b', 'Energia', 150.00, 0.20);

insert into public.produto (confeitaria_id, receita_id, nome, custo_embalagem, custo_mao_de_obra, preco_praticado)
select confeitaria_id, id, 'Fatia de bolo', 0.30, 1.00, 6.00
from public.receita where confeitaria_id = '00000000-0000-0000-0000-00000000000b' and nome = 'Bolo simples';
