-- =====================================================================================
-- 85_mfa_contador — o contador de CÓDIGOS ERRADOS do app autenticador (Fase 3, plano 03-06, AUTH-08)
-- =====================================================================================
-- O contexto: quem acerta a senha de uma conta com TOTP ganha uma sessão aal1 e cai na tela "digite o código de 6 dígitos".
-- Um código tem 1 milhão de combinações, e vários valores valem ao mesmo tempo (a janela de 30 s e os vizinhos), então
-- o atacante com a senha roubada tenta no chute. O app precisa freiar isso do mesmo jeito que freia a senha (B2):
--   * mesma janela deslizante de 1 h e mesma escada: 4 falhas pedem "desafio", 6ª falha = espera de 30 s, dobrando,
--     teto de 600 s; nunca bloqueio permanente; código certo zera;
--   * linhas do tipo 'mfa' na MESMA tabela interno.tentativa_login (a decisão do plano: o contador do 03-03 serve a dois tipos).
--
-- DIFERENÇA DE DESENHO em relação ao contador de senha, e o motivo: o contador de senha recebe um HMAC do e-mail que o
-- SERVIDOR calcula (o banco não conhece o segredo), então o banco não consegue conferir de quem é o hash. Aqui quem erra
-- já tem SESSÃO, e o banco sabe quem é (auth.uid(), do JWT validado pelo PostgREST). Por isso as 3 funções `mfa_*` NÃO
-- recebem parâmetro: a chave do contador é calculada DENTRO do banco a partir de auth.uid(). Não há como somar falha,
-- limpar ou espiar o contador de OUTRA pessoa, nem de propósito: o hash de outra usuária não é algo que se possa informar.
--
-- Cada ataque confere a MENSAGEM do erro: 42501 é o mesmo para "sem EXECUTE", "sem USAGE" e "a função recusou".
-- Como "viajar no tempo": dentro da transação o now() é congelado; o teste RECUA o carimbo das linhas com UPDATE como postgres.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(45);

-- F1 (019, Fase 3.1): as funções login_* chamadas por anon exigem a prova do Worker. Segredo aleatório de teste no Vault,
-- só nesta transação (o rollback devolve o do ambiente de dev, que este teste nunca lê).
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste pgTAP');
grant select on prova to anon, authenticated;

-- Ponto de partida conhecido (vale só dentro desta transação; o rollback devolve tudo).
delete from interno.tentativa_login;

select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test', 'bbbbbbbb-0000-0000-0000-000000000001');

-- ---------------- ESTRUTURA ----------------
select has_function('public', 'mfa_situacao', array[]::name[], 'public.mfa_situacao() existe e não recebe parâmetro');
select has_function('public', 'mfa_registrar_falha', array[]::name[], 'public.mfa_registrar_falha() existe e não recebe parâmetro');
select has_function('public', 'mfa_registrar_sucesso', array[]::name[], 'public.mfa_registrar_sucesso() existe e não recebe parâmetro');
select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.proname like 'mfa\_%'
       and not (p.prosecdef and coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false)
                and p.pronargs = 0
                and not has_function_privilege('anon', p.oid, 'EXECUTE')
                and has_function_privilege('authenticated', p.oid, 'EXECUTE')) $$,
  'as funções mfa_* (as 3 do contador e o mfa_pendente da Fase 3.1) são SECURITY DEFINER, com search_path fixo, sem parâmetro, sem EXECUTE para anon e com EXECUTE para authenticated');
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'mfa\_%'), 4,
  'controle: são exatamente 4 funções mfa_* em public: as 3 do contador + mfa_pendente (F10, Fase 3.1); nenhuma sobrecarga escondida');

-- ---------------- A REGRA (a escada) ----------------
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select is(to_jsonb(public.mfa_situacao()), '{"desafio": false, "espera_segundos": 0}'::jsonb, 'sem falhas: sem desafio e sem espera');

-- Soma n falhas e devolve a situação resultante, como JSON (uma linha de teste por degrau).
create function pg_temp.falhas(p_n integer) returns jsonb language plpgsql as $$
begin
  for i in 1..p_n loop perform public.mfa_registrar_falha(); end loop;
  return to_jsonb(public.mfa_situacao());
end;
$$;
grant execute on function pg_temp.falhas(integer) to authenticated;

select is(pg_temp.falhas(1), '{"desafio": false, "espera_segundos": 0}'::jsonb, '1 falha: livre');
select is(pg_temp.falhas(2), '{"desafio": false, "espera_segundos": 0}'::jsonb, '3 falhas: livre');
select is(pg_temp.falhas(1), '{"desafio": true,  "espera_segundos": 0}'::jsonb, '4 falhas: pede o desafio, ainda sem espera');
select is(pg_temp.falhas(1), '{"desafio": true,  "espera_segundos": 0}'::jsonb, '5 falhas: sem espera');
select is(pg_temp.falhas(1), '{"desafio": true,  "espera_segundos": 30}'::jsonb, '6 falhas: espera de 30 s');
select is(pg_temp.falhas(1), '{"desafio": true,  "espera_segundos": 60}'::jsonb, '7 falhas: 60 s');
select is(pg_temp.falhas(1), '{"desafio": true,  "espera_segundos": 120}'::jsonb, '8 falhas: 120 s');
select is(pg_temp.falhas(1), '{"desafio": true,  "espera_segundos": 240}'::jsonb, '9 falhas: 240 s');
select is(pg_temp.falhas(1), '{"desafio": true,  "espera_segundos": 480}'::jsonb, '10 falhas: 480 s');
select is(pg_temp.falhas(1), '{"desafio": true,  "espera_segundos": 600}'::jsonb, '11 falhas: chega ao teto de 600 s');
select is(pg_temp.falhas(30), '{"desafio": true,  "espera_segundos": 600}'::jsonb, '41 falhas: segue no teto (nunca passa de 10 minutos, nada de bloqueio permanente)');
select tests.sair();

-- A espera é o que FALTA: recuar a última falha 100 s deixa 500 s (600 - 100).
update interno.tentativa_login set ocorrido_em = now() - interval '100 seconds' where chave_tipo = 'mfa';
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select is((public.mfa_situacao()).espera_segundos, 500, 'a espera é o que FALTA: 100 s depois da última falha, restam 500 s');
select tests.sair();

-- Janela deslizante de 1 h: passada a hora, a contagem some sozinha (nunca bloqueio permanente).
update interno.tentativa_login set ocorrido_em = now() - interval '61 minutes' where chave_tipo = 'mfa';
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select is(to_jsonb(public.mfa_situacao()), '{"desafio": false, "espera_segundos": 0}'::jsonb,
  'passada a janela de 1 h, as falhas antigas não contam mais (nem desafio nem espera)');
-- Uma falha nova apaga o que tem mais de 24 h.
select tests.sair();
update interno.tentativa_login set ocorrido_em = now() - interval '25 hours' where chave_tipo = 'mfa';
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select public.mfa_registrar_falha();
select tests.sair();
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'mfa'), 1,
  'uma falha nova limpa o que tem mais de 24 h: sobra só a nova');

-- ---------------- O CÓDIGO CERTO ZERA ----------------
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select pg_temp.falhas(8);
select is((public.mfa_situacao()).desafio, true, 'preparo: 9 falhas e o desafio ligado');
select public.mfa_registrar_sucesso();
select is(to_jsonb(public.mfa_situacao()), '{"desafio": false, "espera_segundos": 0}'::jsonb, 'código certo zera o contador de código da própria dona');
select tests.sair();
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'mfa'), 0, 'e as linhas realmente sumiram da tabela');

-- ---------------- ISOLAMENTO: o contador é de QUEM ERRA ----------------
-- Ana erra 11 vezes; a Bia, na mesma hora, não é afetada, e nada que a Bia faça mexe no contador da Ana.
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select pg_temp.falhas(11);
select tests.sair();
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal1');
select is(to_jsonb(public.mfa_situacao()), '{"desafio": false, "espera_segundos": 0}'::jsonb,
  'ISOLAMENTO: Bia não herda a espera da Ana (a chave é auth.uid(), não algo que se escolha)');
select public.mfa_registrar_falha();
select public.mfa_registrar_sucesso();
select tests.sair();
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'mfa'), 11,
  'ISOLAMENTO: a falha e o "sucesso" da Bia não apagaram nem somaram nada nas 11 linhas da Ana');
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select is((public.mfa_situacao()).espera_segundos, 600, 'ISOLAMENTO: a Ana segue no teto depois do que a Bia fez');
select tests.sair();

-- A chave guardada é um hash (64 hexadecimais), e não o id da usuária em texto.
select is((select count(*)::int from interno.tentativa_login
            where chave_tipo = 'mfa' and chave_hash = encode(sha256(convert_to('mfa:aaaaaaaa-0000-0000-0000-000000000001', 'UTF8')), 'hex')), 11,
  'a chave do contador é sha256("mfa:" + id da usuária): o id não fica em texto na tabela');
select is_empty($$ select 1 from interno.tentativa_login where chave_hash like '%aaaaaaaa%' $$, 'o id da usuária nunca aparece em texto na tabela');

-- ---------------- AS DUAS ESCADAS NÃO SE MISTURAM ----------------
-- 11 falhas de código da Ana não pedem desafio nem espera no LOGIN (senha) de nenhum e-mail, e vice-versa.
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select is(to_jsonb(public.login_situacao(encode(sha256('email-x'::bytea), 'hex'), encode(sha256('ip-x'::bytea), 'hex'), (select p from prova))),
  '{"desafio": false, "espera_segundos": 0}'::jsonb, 'as falhas de CÓDIGO não contam como falhas de SENHA');
select tests.sair();
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal1');
select public.login_registrar_falha(encode(sha256('email-y'::bytea), 'hex'), encode(sha256('ip-y'::bytea), 'hex'), (select p from prova));
select public.login_registrar_falha(encode(sha256('email-y'::bytea), 'hex'), encode(sha256('ip-y'::bytea), 'hex'), (select p from prova));
select is(to_jsonb(public.mfa_situacao()), '{"desafio": false, "espera_segundos": 0}'::jsonb, 'e as falhas de SENHA não contam como falhas de CÓDIGO');
select tests.sair();

-- ---------------- ATAQUES ----------------
-- 1) visitante (anon, a chave pública): nenhuma das 3.
set local role anon;
select throws_ok($$ select public.mfa_situacao() $$, '42501', 'permission denied for function mfa_situacao', 'anon não consulta o contador de código');
select throws_ok($$ select public.mfa_registrar_falha() $$, '42501', 'permission denied for function mfa_registrar_falha', 'anon não soma falha de código');
select throws_ok($$ select public.mfa_registrar_sucesso() $$, '42501', 'permission denied for function mfa_registrar_sucesso', 'anon não zera contador de código');
reset role;

-- 2) papel authenticated SEM sessão (JWT sem `sub`): a própria função recusa (segunda trava, além do GRANT).
set local role authenticated;
select throws_ok($$ select public.mfa_situacao() $$, '42501', 'sessão exigida', 'authenticated sem sub no JWT: mfa_situacao recusa');
select throws_ok($$ select public.mfa_registrar_falha() $$, '42501', 'sessão exigida', 'authenticated sem sub no JWT: mfa_registrar_falha recusa');
select throws_ok($$ select public.mfa_registrar_sucesso() $$, '42501', 'sessão exigida', 'authenticated sem sub no JWT: mfa_registrar_sucesso recusa');
reset role;
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'mfa'), 11, 'os ataques acima não mudaram nenhuma linha');

-- 3) a tabela segue fechada: nem a dona lê o contador direto (só pelas funções).
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select throws_ok($$ select * from interno.tentativa_login $$, '42501', 'permission denied for schema interno', 'a dona não lê a tabela do contador direto');
select throws_ok($$ delete from interno.tentativa_login where chave_tipo = 'mfa' $$, '42501', 'permission denied for schema interno',
  'a dona não apaga o próprio contador direto (só o "código certo" o zera)');
select throws_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash) values ('mfa', repeat('a', 64)) $$, '42501',
  'permission denied for schema interno', 'a dona não grava linha direto');
select tests.sair();

-- 4) o CHECK da tabela agora aceita 'mfa' e continua recusando o resto.
select lives_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash) values ('mfa', repeat('b', 64)) $$, 'o CHECK da tabela aceita o tipo mfa');
select throws_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash) values ('cpf', repeat('b', 64)) $$, '23514', null,
  'o CHECK da tabela segue recusando tipo fora de (email, ip, mfa)');
select throws_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash) values ('mfa', 'nao-e-hash') $$, '23514', null,
  'o CHECK do formato do hash vale também para o tipo mfa');

-- 5) o uid de OUTRA pessoa no JWT de um papel sem vínculo com ela: o contador é sempre o de auth.uid() (sub do JWT),
--    e o PostgREST só entrega o JWT que o Auth assinou. Aqui só se prova que o `sub` manda: trocar o sub troca o contador.
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal2');
select is((public.mfa_situacao()).desafio, false, 'o nível aal (aal1/aal2) não muda o contador: quem manda é o sub (Bia, sem falhas)');
select tests.sair();
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal2');
select is((public.mfa_situacao()).espera_segundos, 600, 'e o mesmo sub com outro aal vê o mesmo contador (Ana, teto)');
select tests.sair();

select * from finish();
rollback;
