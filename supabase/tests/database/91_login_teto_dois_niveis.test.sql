-- =====================================================================================
-- 91_login_teto_dois_niveis — A1 da auditoria 022 (Fase 3.1, plano 08, decisão D2)
-- =====================================================================================
-- O ataque (022, A1): o teto global (20 000 linhas na última hora) fazia a reserva recusar com 54000, e o Worker
-- respondia 503 para TODO MUNDO. Quem enchesse o teto (com e-mails inventados) tirava o login do ar por 1 hora, inclusive
-- para a dona com a senha certa. O teto protegia o disco, mas virava a arma.
--
-- A correção (D2), em dois níveis, e o login nunca mais cai por causa do teto:
--   1. TETO (20 000 linhas na última hora): a reserva grava SÓ a linha de e-mail e devolve modo 'teto'. Para a contagem
--      por IP (é ela que a enxurrada de IPs enche), mas a escada de espera POR CONTA continua: um robô que mire uma conta
--      ainda leva espera na 7ª tentativa.
--   2. TETO DURO (300 000 linhas de e-mail guardadas, as 24 h inteiras): não grava nada e devolve modo 'duro'. A escada
--      que já existe continua valendo (só leitura): quem já estava em espera continua em espera.
--   O número 300 000 saiu da medida da tarefa 08-1: 300 mil linhas = 88 MB (tabela + 3 índices); 500 mil = 147 MB, acima
--   do limite de 100 MB do plano (o plano grátis do Supabase tem 500 MB de banco). Mudou o número? Mude este teste.
--
-- Os hashes da enxurrada são sequenciais (lpad(to_hex(n), 64, '0')): o índice cresce "no fim", e inserir 300 mil linhas
-- leva poucos segundos, em vez de dezenas com hashes aleatórios. Para a contagem, tanto faz.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(21);

delete from interno.tentativa_login;
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste 91');

create temp table h as
select encode(sha256('a1-email'::bytea), 'hex') as e, encode(sha256('a1-ip'::bytea), 'hex') as i,
       encode(sha256('a1-email-2'::bytea), 'hex') as e2, encode(sha256('a1-email-3'::bytea), 'hex') as e3,
       encode(sha256('a1-ip-2'::bytea), 'hex') as i2;
grant select on h, prova to anon, authenticated;

create temp table r (n int, res jsonb);
grant select, insert on r to anon, authenticated;

-- Quantas linhas um hash tem (atalho de leitura, como postgres).
create function pg_temp.linhas(p_tipo text, p_hash text) returns integer language sql as $$
  select count(*)::int from interno.tentativa_login where chave_tipo = p_tipo and chave_hash = p_hash
$$;

-- ---------------------------------------------------------------------------------
-- 1. Abaixo dos dois tetos: como sempre (2 linhas, modo 'normal')
-- ---------------------------------------------------------------------------------
set local role anon;
insert into r select 1, public.login_reservar_tentativa((select e2 from h), (select i2 from h), (select p from prova));
reset role;
select is((select res->>'modo' from r where n = 1), 'normal', 'abaixo do teto: modo normal');
select ok((select (res->>'reserva') is not null and (res->>'reserva_email') is not null from r where n = 1),
  'abaixo do teto: devolve as duas reservas (IP e e-mail)');
delete from interno.tentativa_login;

-- ---------------------------------------------------------------------------------
-- 2. TETO (20 000 linhas na última hora): só a linha de e-mail, e a escada por conta continua
-- ---------------------------------------------------------------------------------
insert into interno.tentativa_login (chave_tipo, chave_hash)
select 'ip', lpad(to_hex(n), 64, '0') from generate_series(1, 20000) n;

set local role anon;
insert into r select 10 + g, public.login_reservar_tentativa((select e from h), (select i from h), (select p from prova))
  from generate_series(1, 7) g;
reset role;
select is((select res->>'modo' from r where n = 11), 'teto', 'A1: no teto a reserva NÃO é recusada: modo teto');
select is((select (res->>'permitido')::boolean from r where n = 11), true, 'A1: no teto o login segue (permitido)');
select ok((select res->'reserva' = 'null'::jsonb and (res->>'reserva_email') is not null from r where n = 11),
  'no teto: sem reserva de IP (null), com reserva de e-mail');
select is(pg_temp.linhas('ip', (select i from h)), 0, 'no teto a linha de IP NÃO é gravada (a enxurrada de IPs para de crescer)');
select is(pg_temp.linhas('email', (select e from h)), 6, 'no teto a linha de e-mail continua sendo gravada (6 reservas permitidas)');
select is((select count(*)::int from r where n between 11 and 16 and (res->>'permitido')::boolean), 6,
  'no teto, as 6 primeiras tentativas da conta passam');
select ok((select not (res->>'permitido')::boolean and (res->>'espera_segundos')::int > 0 from r where n = 17),
  'A1: no teto a ESCADA POR CONTA continua: a 7ª tentativa da mesma conta leva espera');

-- O desfazer (CAPTCHA recusado, plano 07) aceita a reserva sem linha de IP.
set local role anon;
select is(public.login_desfazer_reserva((select e from h), (select i from h), null,
          (select (res->>'reserva_email')::bigint from r where n = 16), (select p from prova)), 1,
  'no teto, desfazer uma reserva sem IP apaga só a linha de e-mail');
-- login_registrar_falha (só dos testes) segue a mesma regra: só e-mail no teto, sem 54000.
select lives_ok($$ select public.login_registrar_falha((select e2 from h), (select i2 from h), (select p from prova)) $$,
  'no teto, login_registrar_falha não dá mais 54000');
reset role;
select ok(pg_temp.linhas('email', (select e2 from h)) = 1 and pg_temp.linhas('ip', (select i2 from h)) = 0,
  'no teto, login_registrar_falha grava só a linha de e-mail');

-- ---------------------------------------------------------------------------------
-- 3. TETO DURO (300 000 linhas de e-mail guardadas): nada gravado, a escada que existe vale
-- ---------------------------------------------------------------------------------
-- Fora da última hora (2 h atrás) e dentro das 24 h: conta para o teto duro, não para o teto de 1 h. Assim o teste prova
-- que o teto duro vale sozinho, mesmo com o ritmo da última hora baixo (enxurrada lenta ao longo do dia).
delete from interno.tentativa_login;
insert into interno.tentativa_login (chave_tipo, chave_hash, ocorrido_em)
select 'email', lpad(to_hex(n), 64, '0'), now() - interval '2 hours' from generate_series(1, 299999) n;
-- A conta e3 já estava em espera (6 falhas na última hora) quando o teto duro chegou.
insert into interno.tentativa_login (chave_tipo, chave_hash) select 'email', (select e3 from h) from generate_series(1, 6);
-- Agora são 300 005 linhas de e-mail: passou do teto duro. Para provar a FRONTEIRA, tiro 6 e fico em 299 999.
delete from interno.tentativa_login where chave_hash in (select lpad(to_hex(n), 64, '0') from generate_series(1, 6) n);
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'email'), 299999,
  'preparação: 299 999 linhas de e-mail guardadas (1 abaixo do teto duro)');

set local role anon;
insert into r select 31, public.login_reservar_tentativa((select e from h), (select i from h), (select p from prova));
insert into r select 32, public.login_reservar_tentativa((select e2 from h), (select i2 from h), (select p from prova));
reset role;
select is((select res->>'modo' from r where n = 31), 'normal', '299 999 linhas de e-mail: ainda grava (modo normal, 2 linhas)');
select is((select res->>'modo' from r where n = 32), 'duro', '300 000 linhas de e-mail: teto duro (modo duro)');
select is((select (res->>'permitido')::boolean from r where n = 32), true, 'A1: no teto duro o login segue (permitido)');
select ok((select res->'reserva' = 'null'::jsonb and res->'reserva_email' = 'null'::jsonb from r where n = 32),
  'no teto duro: nenhuma reserva (nada foi gravado)');
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'email'), 300000,
  'no teto duro a tabela não cresce');

set local role anon;
insert into r select 33, public.login_reservar_tentativa((select e3 from h), (select i from h), (select p from prova));
select lives_ok($$ select public.login_registrar_falha((select e from h), (select i2 from h), (select p from prova)) $$,
  'no teto duro, login_registrar_falha não dá erro');
reset role;
select ok((select not (res->>'permitido')::boolean and (res->>'espera_segundos')::int > 0 from r where n = 33),
  'no teto duro, a conta que já estava em espera CONTINUA em espera (a escada vale, só leitura)');
select is((select count(*)::int from interno.tentativa_login), 300001,
  'no teto duro, nem a reserva da conta em espera nem login_registrar_falha gravam (300 000 de e-mail + 1 de IP)');

select * from finish();
rollback;
