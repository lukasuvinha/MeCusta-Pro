-- =====================================================================================
-- 87_login_reserva — F2 da auditoria 019 (Fase 3.1, plano 02)
-- =====================================================================================
-- O ataque (019, F2): 40 POST /entrar ao mesmo tempo, mesmo e-mail, senha errada. Todos passaram (40 x 401, nenhum 429),
-- porque o servidor fazia "consultar a situação" e só DEPOIS do Auth "gravar a falha". Entre as duas coisas, as outras 39
-- requisições também consultavam e viam "pode tentar". É a corrida clássica "conferir e depois agir" (TOCTOU).
--
-- A correção: UMA função, `login_reservar_tentativa`, que sob uma trava por e-mail (`pg_advisory_xact_lock`) confere a
-- situação E JÁ GRAVA a tentativa, antes do Auth. A próxima requisição só confere depois que a anterior gravou.
--
-- O que este arquivo prova (a LÓGICA; a concorrência de verdade está em tests/integracao/corrida-login.test.ts, porque
-- uma transação só do pgTAP nunca tem duas sessões ao mesmo tempo):
--   1. a função exige a prova do Worker (F1) e o formato do hash;
--   2. 6 reservas seguidas são permitidas e a 7ª volta com espera, SEM gravar;
--   3. login certo (login_registrar_sucesso com a reserva) apaga as falhas do e-mail e a linha de IP DAQUELA reserva, e
--      não a de outro IP; reserva velha (mais de 5 min) ou de outro IP não apaga nada;
--   4. o teto global vale também aqui (desde o plano 08, como modo 'teto', nunca recusa: pgTAP 91).
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(28);

delete from interno.tentativa_login;
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste 87');

create temp table h as
select encode(sha256('f2-email'::bytea), 'hex') as e, encode(sha256('f2-ip'::bytea), 'hex') as i,
       encode(sha256('f2-ip-2'::bytea), 'hex') as i2, encode(sha256('f2-email-2'::bytea), 'hex') as e2;
grant select on h, prova to anon, authenticated;

-- Guarda o resultado de cada reserva, para conferir os campos depois.
create temp table r (n int, res jsonb);
grant select, insert on r to anon, authenticated;

-- ---------------------------------------------------------------------------------
-- 1. Prova e formato
-- ---------------------------------------------------------------------------------
select has_function('public', 'login_reservar_tentativa', array['text', 'text', 'text'],
  'login_reservar_tentativa(email_hash, ip_hash, prova) existe');

set local role anon;
select throws_ok($$ select public.login_reservar_tentativa((select e from h), (select i from h), 'chute') $$,
  '42501', 'origem não comprovada', 'F1 vale na reserva: sem a prova certa, 42501 e nada gravado');
select throws_ok($$ select public.login_reservar_tentativa('x', (select i from h), (select p from prova)) $$,
  '22023', 'hash em formato inválido', 'hash de e-mail fora do formato: 22023');
reset role;
select is((select count(*)::int from interno.tentativa_login), 0, 'nenhuma chamada recusada gravou linha');

-- ---------------------------------------------------------------------------------
-- 2. A escada: 6 permitidas, a 7ª espera (sem gravar)
-- ---------------------------------------------------------------------------------
set local role anon;
insert into r select g, public.login_reservar_tentativa((select e from h), (select i from h), (select p from prova))
  from generate_series(1, 7) g;
reset role;

select is((select count(*)::int from r where (res->>'permitido')::boolean), 6, 'F2: 6 reservas seguidas são permitidas');
select is((select res->>'permitido' from r where n = 7), 'false', 'F2: a 7ª reserva volta NÃO permitida');
select cmp_ok((select (res->>'espera_segundos')::int from r where n = 7), '>', 0, 'a 7ª diz quanto esperar (> 0)');
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'email'), 6,
  'a reserva NEGADA não grava: 6 linhas de e-mail, não 7 (a conta não sobe sozinha enquanto espera)');
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'ip'), 6, 'e 6 de IP');
select ok((select bool_and(res ? 'reserva' and jsonb_typeof(res->'reserva') = 'number') from r where n <= 6),
  'cada reserva permitida devolve o id da linha de IP (a "reserva")');
select ok((select not (res ? 'reserva') from r where n = 7), 'a negada não devolve reserva');
select ok((select bool_and((res->>'reserva_email')::bigint in (select id from interno.tentativa_login where chave_tipo = 'email'))
             from r where n <= 6),
  'cada reserva permitida devolve também o id da linha de e-mail (reserva_email)');
select is((select res->>'desafio' from r where n = 1), 'false', '1ª reserva: sem desafio (nenhuma falha antes)');
select is((select res->>'desafio' from r where n = 5), 'true', '5ª reserva: desafio (4 falhas antes, mesma regra do login_situacao)');
select is((select res->>'espera_segundos' from r where n = 1), '0', 'permitida: espera_segundos = 0');

-- login_situacao continua dizendo a mesma coisa (a regra mora num lugar só: interno.login_situacao_de)
set local role anon;
select is(to_jsonb(public.login_situacao((select e from h), (select i from h), (select p from prova)))->>'desafio', 'true',
  'login_situacao (GET da tela) enxerga as reservas como falhas');
reset role;

-- ---------------------------------------------------------------------------------
-- 3. Login certo apaga o e-mail e a linha de IP DESTA reserva, e só ela
-- ---------------------------------------------------------------------------------
delete from interno.tentativa_login;
insert into interno.tentativa_login (chave_tipo, chave_hash) values ('ip', (select i2 from h));   -- falha de outro IP
set local role anon;
insert into r select 101, public.login_reservar_tentativa((select e from h), (select i from h), (select p from prova));
insert into r select 102, public.login_reservar_tentativa((select e2 from h), (select i from h), (select p from prova));
reset role;

-- Login certo = sessão de uma dona (authenticated com sub).
set local role authenticated;
set local request.jwt.claims = '{"sub": "00000000-0000-4000-8000-000000000087", "role": "authenticated"}';
select lives_ok($$ select public.login_registrar_sucesso((select e from h), (select i from h), (select (res->>'reserva')::bigint from r where n = 101)) $$,
  'login certo com a reserva');
reset role;
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'email' and chave_hash = (select e from h)), 0,
  'login certo apaga as falhas do e-mail (como antes)');
select is((select count(*)::int from interno.tentativa_login where id = (select (res->>'reserva')::bigint from r where n = 101)), 0,
  'F2/P4: login certo apaga a linha de IP DA PRÓPRIA reserva (um login legítimo não alimenta o contador do IP)');
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'ip' and chave_hash = (select i from h)), 1,
  'a outra linha do mesmo IP (reserva de outro e-mail) fica');
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'ip' and chave_hash = (select i2 from h)), 1,
  'a linha de OUTRO IP fica');

-- Ataque: uma dona logada chama direto com um id de reserva qualquer (ids são sequenciais, fáceis de chutar). Sem o hash
-- do IP certo (HMAC com o segredo do servidor, que ela não tem), nada é apagado.
set local role authenticated;
select lives_ok($$ select public.login_registrar_sucesso((select e2 from h), (select i2 from h), (select (res->>'reserva')::bigint from r where n = 102)) $$,
  'chamada com reserva de outro IP não dá erro (nada a revelar)');
reset role;
select is((select count(*)::int from interno.tentativa_login where id = (select (res->>'reserva')::bigint from r where n = 102)), 1,
  'ataque: reserva com hash de IP que não é o dela NÃO apaga a linha');

-- Reserva velha (mais de 5 min): não apaga (o servidor chama logo depois do Auth; reserva antiga não é deste login).
update interno.tentativa_login set ocorrido_em = now() - interval '6 minutes'
 where id = (select (res->>'reserva')::bigint from r where n = 102);
set local role authenticated;
select lives_ok($$ select public.login_registrar_sucesso((select e2 from h), (select i from h), (select (res->>'reserva')::bigint from r where n = 102)) $$,
  'login certo com reserva de 6 min atrás');
reset role;
select is((select count(*)::int from interno.tentativa_login where id = (select (res->>'reserva')::bigint from r where n = 102)), 1,
  'reserva com mais de 5 min NÃO é apagada');

-- ---------------------------------------------------------------------------------
-- 4. O aviso à dona não conta a reserva do PRÓPRIO login certo
-- ---------------------------------------------------------------------------------
-- Uma dona sem nenhuma falha faz login: a reserva deste login grava 1 linha de e-mail. Sem descontá-la, o aviso diria
-- "houve 1 tentativa falha". Com 2 falhas antes + a reserva do login certo: N = 2.
delete from interno.tentativa_login;
delete from interno.aviso_login;
set local role anon;
insert into r select 201, public.login_reservar_tentativa((select e from h), (select i from h), (select p from prova));
reset role;
set local role authenticated;
select is(public.login_aviso_dona_devido((select e from h), (select (res->>'reserva_email')::bigint from r where n = 201)), 0,
  'F2: login certo SEM falha antes: a reserva dele não vira "1 tentativa falha"');
reset role;
set local role anon;
insert into r select 202, public.login_reservar_tentativa((select e2 from h), (select i from h), (select p from prova)) from generate_series(1, 3);
reset role;
set local role authenticated;
select is(public.login_aviso_dona_devido((select e2 from h), (select max((res->>'reserva_email')::bigint) from r where n = 202)), 2,
  'com 2 falhas antes e a reserva do login certo, N = 2 (só as falhas de verdade)');
reset role;

-- ---------------------------------------------------------------------------------
-- 5. Teto global também na reserva
-- ---------------------------------------------------------------------------------
insert into interno.tentativa_login (chave_tipo, chave_hash)
select 'ip', encode(sha256(('teto-' || g)::bytea), 'hex') from generate_series(1, 20000) g;
set local role anon;
insert into r select 501, public.login_reservar_tentativa((select e2 from h), (select i2 from h), (select p from prova));
reset role;
select is((select res->>'modo' from r where n = 501), 'teto', 'no teto global, a reserva segue em modo teto (sem 54000: A1 da 022)');

select * from finish();
rollback;
