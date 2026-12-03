-- =====================================================================================
-- 79_ataque_historico — ataques ao histórico de preço (Fase 2, plano 02-06; A5, casos 7 e 15)
-- =====================================================================================
-- O registro de correção (ingrediente_preco_correcao) só vale como prova se NINGUÉM do app conseguir
-- forjar, editar, apagar ou esvaziar. Aqui a Ana, dona LEGÍTIMA da A, tenta tudo isso no próprio
-- registro, e a Bia e o Caio tentam ler ou mexer no que é da A.
--
-- Cada ataque confere a MENSAGEM do erro e não só o código 42501: o código é o mesmo para "falta GRANT",
-- "falta policy" e "trigger de imutabilidade". Sem a mensagem, um ataque poderia "falhar" por um motivo
-- que não é o que estamos provando. Aqui a causa esperada é sempre o GRANT ("permission denied for table"
-- ou "for schema"): a camada de baixo. As camadas de cima (policy e trigger) estão provadas no 16.
--
-- Controle positivo: a Ana corrige um preço dela e a linha aparece; é o que mostra que o registro
-- funciona e que o "0 linhas" da Bia não é um registro vazio.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

select tests.criar_usuaria('ana@exemplo.test',  'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test',  'bbbbbbbb-0000-0000-0000-000000000001');
select tests.criar_usuaria('caio@exemplo.test', 'cccccccc-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');

-- Alvos criados pelo teste: um preço na A e um na B, ambos com vigência no passado (lançados como postgres).
insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('7a000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000a', 'Alvo da A', 'g'),
  ('7b000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-00000000000b', 'Alvo da B', 'g');
insert into public.ingrediente_preco (id, confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde) values
  ('7a000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000001', 100, 5.00, now() - interval '10 days'),
  ('7b000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-00000000000b', '7b000000-0000-0000-0000-000000000001', 100, 8.00, now() - interval '10 days');

-- Gabaritos como postgres: quantos ingredientes tem a B (para a view de impacto).
create temp table gabarito as
  select (select count(*)::int from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000b') as ingredientes_da_b;
grant select on gabarito to authenticated;

-- ---------------- controle positivo: a Ana e a Bia corrigem o preço delas ----------------
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
update public.ingrediente_preco set preco_embalagem = 5.50 where id = '7a000000-0000-0000-0000-000000000011';
select is((select count(*)::int from public.ingrediente_preco_correcao), 1,
  'controle: Ana corrige o preço da A e lê exatamente 1 linha no registro');

-- ---------------- Ana (dona legítima) ataca o registro da própria confeitaria ----------------
select throws_ok($$ insert into public.ingrediente_preco_correcao
    (confeitaria_id, ingrediente_preco_id, qtd_antiga, preco_antigo, qtd_nova, preco_novo, corrigido_por)
    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000011', 100, 5.00, 100, 1.00,
            'aaaaaaaa-0000-0000-0000-000000000001') $$,
  '42501', 'permission denied for table ingrediente_preco_correcao', 'caso 15: Ana não insere linha direto no registro (sem GRANT de INSERT)');
select throws_ok($$ insert into public.ingrediente_preco_correcao
    (confeitaria_id, ingrediente_preco_id, qtd_antiga, preco_antigo, qtd_nova, preco_novo, corrigido_por)
    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000011', 100, 5.00, 100, 1.00,
            'bbbbbbbb-0000-0000-0000-000000000001') $$,
  '42501', 'permission denied for table ingrediente_preco_correcao', 'caso 15: Ana não forja corrigido_por = Bia');
select throws_ok($$ select interno.registrar_correcao_de_preco() $$,
  '42501', 'permission denied for schema interno', 'T-02-31: Ana não chama a função SECURITY DEFINER (o schema interno não tem USAGE para ela)');
select throws_ok($$ update public.ingrediente_preco_correcao set preco_novo = 1 $$,
  '42501', 'permission denied for table ingrediente_preco_correcao', 'caso 15: Ana não edita linha do registro (sem GRANT de UPDATE)');
select throws_ok($$ delete from public.ingrediente_preco_correcao $$,
  '42501', 'permission denied for table ingrediente_preco_correcao', 'caso 15: Ana não apaga linha do registro (sem GRANT de DELETE)');
select throws_ok($$ truncate table public.ingrediente_preco_correcao $$,
  '42501', 'permission denied for table ingrediente_preco_correcao', 'caso 15: Ana não esvazia o registro (sem GRANT de TRUNCATE)');

-- O mesmo, olhando o catálogo: a matriz de privilégios do registro para quem vem da API.
select tests.sair();
select ok(
  not has_table_privilege('authenticated', 'public.ingrediente_preco_correcao', 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
  and not has_any_column_privilege('authenticated', 'public.ingrediente_preco_correcao', 'INSERT, UPDATE, REFERENCES')
  and has_table_privilege('authenticated', 'public.ingrediente_preco_correcao', 'SELECT'),
  'catálogo: authenticated só tem SELECT no registro (nenhuma escrita, nem por coluna)');
select ok(
  not has_table_privilege('anon', 'public.ingrediente_preco_correcao', 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE')
  and not has_table_privilege('anon', 'public.v_ingrediente_impacto', 'SELECT'),
  'catálogo: anon não tem nenhum privilégio no registro nem na view de impacto');
select ok(
  not has_schema_privilege('anon', 'interno', 'USAGE') and not has_schema_privilege('authenticated', 'interno', 'USAGE')
  and not has_function_privilege('anon', 'interno.registrar_correcao_de_preco()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'interno.registrar_correcao_de_preco()', 'EXECUTE')
  and not has_function_privilege('authenticated', 'interno.recusar_alteracao_do_registro()', 'EXECUTE'),
  'catálogo: o schema interno e as duas funções dele estão fechados para anon e authenticated');

-- ---------------- Bia (dona da B) mira o histórico da A ----------------
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');
update public.ingrediente_preco set preco_embalagem = 8.50 where id = '7b000000-0000-0000-0000-000000000011';
select is((select count(*)::int from public.ingrediente_preco_correcao), 1,
  'controle: Bia corrige o preço da B e lê 1 linha no registro (a dela)');
select is_empty($$ select 1 from public.ingrediente_preco_correcao where confeitaria_id = '00000000-0000-0000-0000-00000000000a' $$,
  'caso 1 (IDOR): Bia não lê nenhuma correção da A');
select is_empty($$ select 1 from public.ingrediente_preco_correcao where ingrediente_preco_id = '7a000000-0000-0000-0000-000000000011' $$,
  'caso 1: Bia não lê a correção do preço-alvo da A nem por id');
select is((select count(*)::int from public.v_ingrediente_impacto), (select ingredientes_da_b from gabarito),
  'impacto: Bia lê exatamente os ingredientes da B na view de impacto');
select is_empty($$ select 1 from public.v_ingrediente_impacto where confeitaria_id <> '00000000-0000-0000-0000-00000000000b' $$,
  'caso 9/IDOR: Bia não lê nenhuma linha da A na view de impacto (security_invoker)');
-- Corrigir o preço da A: o RLS esconde a linha, o UPDATE afeta 0 linhas e o gatilho do registro nem dispara.
update public.ingrediente_preco set preco_embalagem = 0.01 where id = '7a000000-0000-0000-0000-000000000011';

select tests.sair();
select is((select preco_embalagem::numeric from public.ingrediente_preco where id = '7a000000-0000-0000-0000-000000000011'), 5.50::numeric,
  'conferido como postgres: o preço-alvo da A continua 5,50 (a tentativa da Bia afetou 0 linhas)');
select is((select count(*)::int from public.ingrediente_preco_correcao), 2,
  'conferido como postgres: o registro tem só as 2 correções legítimas (nenhuma linha nova da Bia na A)');

-- ---------------- Caio (logado, sem vínculo) ----------------
select tests.autenticar_como('cccccccc-0000-0000-0000-000000000001');
select is_empty($$ select 1 from public.ingrediente_preco_correcao $$, 'caso 6: Caio não lê nada do registro');
select is_empty($$ select 1 from public.v_ingrediente_impacto $$, 'caso 6: Caio não lê nada da view de impacto');
select throws_ok($$ insert into public.ingrediente_preco_correcao
    (confeitaria_id, ingrediente_preco_id, qtd_antiga, preco_antigo, qtd_nova, preco_novo)
    values ('00000000-0000-0000-0000-00000000000a', '7a000000-0000-0000-0000-000000000011', 100, 5.00, 100, 1.00) $$,
  '42501', 'permission denied for table ingrediente_preco_correcao', 'caso 6: Caio não insere no registro da A');
select tests.sair();

-- ---------------- visitante (anon) ----------------
set local role anon;
select throws_ok($$ select * from public.ingrediente_preco_correcao $$,
  '42501', 'permission denied for table ingrediente_preco_correcao', 'A2: o visitante não lê o registro (42501 de privilégio, não lista vazia)');
select throws_ok($$ select * from public.v_ingrediente_impacto $$,
  '42501', 'permission denied for view v_ingrediente_impacto', 'A2: o visitante não lê a view de impacto');
reset role;

select * from finish();
rollback;
