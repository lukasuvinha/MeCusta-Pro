-- Testes dos domínios (migration 1).
-- Padrão de todo arquivo: transação + plan(n) + finish() + rollback.
-- O rollback desfaz tudo que o teste criou: os arquivos não sujam o banco nem dependem um do outro.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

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

select * from finish();
rollback;
