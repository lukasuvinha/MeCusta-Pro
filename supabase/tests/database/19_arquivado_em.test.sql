-- =====================================================================================
-- 19_arquivado_em — C1 da auditoria 013 (Fase 2.1): arquivado_em sem infinito
-- =====================================================================================
-- Por que existe: a dona arquiva preenchendo `arquivado_em` (ela tem UPDATE nessa coluna em ingrediente,
-- categoria, receita e produto). Nenhuma regra olhava o VALOR, então 'infinity' e '-infinity' eram
-- aceitos: é a mesma forma de dado ruim que o B5 fechou em `ingrediente_preco.vigente_desde`.
-- A correção é a mesma do B5 para o infinito: um CHECK `isfinite(arquivado_em)` por tabela, que vale para
-- QUALQUER papel (postgres e service_role inclusive). NULL continua valendo "ativo": isfinite(NULL) dá NULL,
-- e um CHECK só reprova quando a expressão dá FALSE.
--
-- O que NÃO muda (decisão do Lukas, 2026-12-04: só "sem infinity"): data finita estranha, como 1970 ou o
-- ano 294276, continua aceita. Fica caracterizado no fim do arquivo, para ninguém achar que está barrado.
--
-- Os testes conferem a MENSAGEM do erro, não só o SQLSTATE 23514: muitas regras dão 23514, e a mensagem é
-- o que prova QUEM barrou. Alvos criados pelo próprio teste (prefixo 19000000-), nunca linhas do seed.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

-- ---- preparação como postgres: usuárias, vínculos e um alvo por tabela, todos na confeitaria A ----
select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test', 'bbbbbbbb-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('19000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Alvo arquivo ingrediente', 'g');
insert into public.categoria (id, confeitaria_id, nome) values
  ('19000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-00000000000a', 'Alvo arquivo categoria');
insert into public.receita (id, confeitaria_id, nome, rendimento_informado) values
  ('19000000-0000-0000-0000-000000000003', '00000000-0000-0000-0000-00000000000a', 'Alvo arquivo receita', 10);
insert into public.produto (id, confeitaria_id, receita_id, nome, preco_praticado) values
  ('19000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000a',
   '19000000-0000-0000-0000-000000000003', 'Alvo arquivo produto', 5);

-- ---------------- unidade: postgres também não grava infinito (o CHECK vale para todos) ----------------
select throws_ok($$ update public.ingrediente set arquivado_em = 'infinity' where id = '19000000-0000-0000-0000-000000000001' $$,
  '23514', 'new row for relation "ingrediente" violates check constraint "ingrediente_arquivado_em_finito"',
  'C1: postgres não grava ingrediente.arquivado_em = infinity');
select throws_ok($$ update public.categoria set arquivado_em = 'infinity' where id = '19000000-0000-0000-0000-000000000002' $$,
  '23514', 'new row for relation "categoria" violates check constraint "categoria_arquivado_em_finito"',
  'C1: postgres não grava categoria.arquivado_em = infinity');
select throws_ok($$ update public.receita set arquivado_em = 'infinity' where id = '19000000-0000-0000-0000-000000000003' $$,
  '23514', 'new row for relation "receita" violates check constraint "receita_arquivado_em_finito"',
  'C1: postgres não grava receita.arquivado_em = infinity');
select throws_ok($$ update public.produto set arquivado_em = 'infinity' where id = '19000000-0000-0000-0000-000000000004' $$,
  '23514', 'new row for relation "produto" violates check constraint "produto_arquivado_em_finito"',
  'C1: postgres não grava produto.arquivado_em = infinity');
select throws_ok($$ update public.ingrediente set arquivado_em = '-infinity' where id = '19000000-0000-0000-0000-000000000001' $$,
  '23514', 'new row for relation "ingrediente" violates check constraint "ingrediente_arquivado_em_finito"',
  'C1: postgres não grava ingrediente.arquivado_em = -infinity');
select lives_ok($$ update public.ingrediente set arquivado_em = '2000-01-01' where id = '19000000-0000-0000-0000-000000000001' $$,
  'controle: postgres grava data finita antiga (o CHECK barra só o infinito)');
update public.ingrediente set arquivado_em = null where id = '19000000-0000-0000-0000-000000000001';

-- ---------------- ataque: a dona (Ana, authenticated) nas próprias linhas ----------------
-- É o caminho real do ataque: a Ana tem UPDATE em arquivado_em e o RLS deixa (a linha é da A). Quem barra
-- tem de ser o CHECK novo; por isso a mensagem é conferida.
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select throws_ok($$ update public.ingrediente set arquivado_em = 'infinity' where id = '19000000-0000-0000-0000-000000000001' $$,
  '23514', 'new row for relation "ingrediente" violates check constraint "ingrediente_arquivado_em_finito"',
  'C1: Ana não arquiva ingrediente com infinity (reprodução da auditoria 013)');
select throws_ok($$ update public.categoria set arquivado_em = 'infinity' where id = '19000000-0000-0000-0000-000000000002' $$,
  '23514', 'new row for relation "categoria" violates check constraint "categoria_arquivado_em_finito"',
  'C1: Ana não arquiva categoria com infinity (reprodução da auditoria 013)');
select throws_ok($$ update public.receita set arquivado_em = 'infinity' where id = '19000000-0000-0000-0000-000000000003' $$,
  '23514', 'new row for relation "receita" violates check constraint "receita_arquivado_em_finito"',
  'C1: Ana não arquiva receita com infinity (a auditoria não testou receita diretamente)');
select throws_ok($$ update public.produto set arquivado_em = 'infinity' where id = '19000000-0000-0000-0000-000000000004' $$,
  '23514', 'new row for relation "produto" violates check constraint "produto_arquivado_em_finito"',
  'C1: Ana não arquiva produto com infinity (a auditoria não testou produto diretamente)');
select throws_ok($$ update public.categoria set arquivado_em = '-infinity' where id = '19000000-0000-0000-0000-000000000002' $$,
  '23514', 'new row for relation "categoria" violates check constraint "categoria_arquivado_em_finito"',
  'C1: Ana não arquiva categoria com -infinity');

-- Controles: o caminho normal de arquivar e desarquivar continua aberto para a dona.
select lives_ok($$ update public.ingrediente set arquivado_em = now() where id = '19000000-0000-0000-0000-000000000001' $$,
  'controle: Ana arquiva o ingrediente com now()');
-- Integração tabela -> view: o arquivamento aparece na view que a tela vai ler, lida como Ana.
select ok((select arquivado_em is not null from public.v_ingrediente_custo_atual
           where ingrediente_id = '19000000-0000-0000-0000-000000000001'),
  'integração: v_ingrediente_custo_atual mostra o ingrediente arquivado para a Ana');
select lives_ok($$ update public.ingrediente set arquivado_em = null where id = '19000000-0000-0000-0000-000000000001' $$,
  'controle: Ana desarquiva (null continua valendo "ativo")');

-- Caracterização (decisão de 2026-12-04): data FINITA estranha continua aceita. Se um dia a regra endurecer
-- (teto ou trigger que fixa now()), este teste muda de aceite para recusa, por decisão, não por afrouxamento.
select lives_ok($$ update public.categoria set arquivado_em = '1970-01-01' where id = '19000000-0000-0000-0000-000000000002' $$,
  'caracterização: Ana ainda grava arquivado_em finito antigo (1970); só o infinito foi fechado');
select tests.sair();

-- ---------------- ordem dos guardas: a Bia (dona da B) tentando na A ----------------
-- O UPDATE da Bia nem enxerga a linha da A (o USING da policy filtra antes), então nada é alterado e
-- nenhum erro revela que a linha existe. O payload é VÁLIDO (now()) de propósito: se fosse 'infinity' e o RLS
-- abrisse, o CHECK barraria e o teste passaria pelo motivo errado (Armadilha do CLAUDE.md). Assim só o RLS
-- protege a linha, e a asserção seguinte fica vermelha se ele falhar.
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');
select lives_ok($$ update public.ingrediente set arquivado_em = now() where id = '19000000-0000-0000-0000-000000000001' $$,
  'Bia: o UPDATE na linha da A não falha, mas também não acha linha (RLS filtra antes)');
select tests.sair();
select is((select arquivado_em from public.ingrediente where id = '19000000-0000-0000-0000-000000000001'), null::timestamptz,
  'Bia: o ingrediente da A continua ativo (arquivado_em null) depois da tentativa');

-- ---------------- catálogo: as 4 constraints existem e foram validadas ----------------
-- convalidated = true prova que o Postgres conferiu as linhas que já existiam (uma constraint criada com
-- NOT VALID só valeria para linhas novas).
select set_eq(
  $$ select conrelid::regclass::text || '.' || conname from pg_constraint
     where conname like '%\_arquivado\_em\_finito' and contype = 'c' and convalidated $$,
  array['ingrediente.ingrediente_arquivado_em_finito', 'categoria.categoria_arquivado_em_finito',
        'receita.receita_arquivado_em_finito', 'produto.produto_arquivado_em_finito'],
  'catálogo: CHECK <tabela>_arquivado_em_finito validado nas 4 tabelas que arquivam');

select * from finish();
rollback;
