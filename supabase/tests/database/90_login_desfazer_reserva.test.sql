-- =====================================================================================
-- 90_login_desfazer_reserva — A1/A2 da auditoria 022 (Fase 3.1, plano 07)
-- =====================================================================================
-- O ataque (022, A1): a reserva da tentativa (F2) acontece ANTES de o Auth conferir o CAPTCHA. Um token falso, que a
-- Cloudflare recusa, já gravava 2 linhas. 10 200 POSTs com token falso levaram o teto global a 20 000 linhas em 241 s, e
-- a dona, com a senha certa, recebeu 503. O mesmo efeito, numa conta só, travava a dona sem resolver CAPTCHA (A2).
--
-- A correção (D1, 023): quando o Auth responde `captcha_failed`, o Worker chama `login_desfazer_reserva`, que apaga SÓ as
-- 2 linhas daquela reserva. Assim só conta quem passou pelo CAPTCHA de verdade, e a trava contra corrida (F2) continua.
--
-- O que este arquivo prova:
--   1. a função exige a prova do Worker (F1) e o formato do hash;
--   2. desfaz a própria reserva (as 2 linhas) e devolve 2;
--   3. NÃO apaga nada de ninguém: hash de e-mail ou de IP de outra pessoa, ids de outra reserva, reserva com mais de 5 min
--      (o "desfazer" não vira borracha de falhas reais);
--   4. reserva sem linha de IP (o modo "teto" do plano 08) desfaz só a de e-mail, sem erro.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(16);

delete from interno.tentativa_login;
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste 90');

create temp table h as
select encode(sha256('a1-email'::bytea), 'hex') as e, encode(sha256('a1-ip'::bytea), 'hex') as i,
       encode(sha256('a1-email-2'::bytea), 'hex') as e2, encode(sha256('a1-ip-2'::bytea), 'hex') as i2;
grant select on h, prova to anon, authenticated;

create temp table r (n int, res jsonb);
grant select, insert on r to anon, authenticated;

-- ---------------------------------------------------------------------------------
-- 1. Existe, exige a prova e o formato
-- ---------------------------------------------------------------------------------
select has_function('public', 'login_desfazer_reserva', array['text', 'text', 'bigint', 'bigint', 'text'],
  'login_desfazer_reserva(email_hash, ip_hash, reserva, reserva_email, prova) existe');
select is(has_function_privilege('anon', 'public.login_desfazer_reserva(text,text,bigint,bigint,text)', 'EXECUTE'), true,
  'anon executa (o Worker chama antes de existir sessão)');

set local role anon;
insert into r select 1, public.login_reservar_tentativa((select e from h), (select i from h), (select p from prova));
select throws_ok($$ select public.login_desfazer_reserva((select e from h), (select i from h),
                      (select (res->>'reserva')::bigint from r where n = 1), (select (res->>'reserva_email')::bigint from r where n = 1), 'chute') $$,
  '42501', 'origem não comprovada', 'sem a prova certa: 42501 (ninguém de fora apaga a própria contagem)');
select throws_ok($$ select public.login_desfazer_reserva('x', (select i from h), 1, 1, (select p from prova)) $$,
  '22023', 'hash em formato inválido', 'hash fora do formato: 22023');
reset role;
select is((select count(*)::int from interno.tentativa_login), 2, 'as chamadas recusadas não apagaram nada');

-- ---------------------------------------------------------------------------------
-- 3. Cada linha exige o próprio hash; ids de outra reserva ou reserva velha não apagam nada (antes do caso certo, para a reserva 1 ainda existir)
-- ---------------------------------------------------------------------------------
set local role anon;
select is(public.login_desfazer_reserva((select e2 from h), (select i from h),
            (select (res->>'reserva')::bigint from r where n = 1), (select (res->>'reserva_email')::bigint from r where n = 1), (select p from prova)),
  1, 'hash de e-mail de outra pessoa: só a linha de IP (cada linha exige o PRÓPRIO hash; a de e-mail fica)');
select is(public.login_desfazer_reserva((select e from h), (select i2 from h),
            (select (res->>'reserva')::bigint from r where n = 1), (select (res->>'reserva_email')::bigint from r where n = 1), (select p from prova)),
  1, 'hash de IP de outra pessoa: a linha de e-mail (que sobrou) sai; a de IP já tinha saído acima');
reset role;
-- refaz a reserva 1 do zero para os próximos casos
delete from interno.tentativa_login;
delete from r;
set local role anon;
insert into r select 1, public.login_reservar_tentativa((select e from h), (select i from h), (select p from prova));
insert into r select 2, public.login_reservar_tentativa((select e2 from h), (select i2 from h), (select p from prova));
select is(public.login_desfazer_reserva((select e from h), (select i from h),
            (select (res->>'reserva')::bigint from r where n = 2), (select (res->>'reserva_email')::bigint from r where n = 2), (select p from prova)),
  0, 'ids da reserva de OUTRA conta com os meus hashes: apaga 0');
reset role;
select is((select count(*)::int from interno.tentativa_login), 4, 'as 2 reservas seguem intactas');

-- reserva com mais de 5 min: não é deste pedido; falha real não se apaga
update interno.tentativa_login set ocorrido_em = now() - interval '6 minutes'
 where id in ((select (res->>'reserva')::bigint from r where n = 2), (select (res->>'reserva_email')::bigint from r where n = 2));
set local role anon;
select is(public.login_desfazer_reserva((select e2 from h), (select i2 from h),
            (select (res->>'reserva')::bigint from r where n = 2), (select (res->>'reserva_email')::bigint from r where n = 2), (select p from prova)),
  0, 'reserva com mais de 5 min: apaga 0');
reset role;

-- ---------------------------------------------------------------------------------
-- 2. O caso certo: desfaz as 2 linhas da própria reserva
-- ---------------------------------------------------------------------------------
set local role anon;
select is(public.login_desfazer_reserva((select e from h), (select i from h),
            (select (res->>'reserva')::bigint from r where n = 1), (select (res->>'reserva_email')::bigint from r where n = 1), (select p from prova)),
  2, 'A1: CAPTCHA recusado desfaz as 2 linhas da reserva');
select is(public.login_desfazer_reserva((select e from h), (select i from h),
            (select (res->>'reserva')::bigint from r where n = 1), (select (res->>'reserva_email')::bigint from r where n = 1), (select p from prova)),
  0, 'desfazer de novo a mesma reserva: 0 (idempotente, sem erro)');
reset role;
select is((select count(*)::int from interno.tentativa_login where chave_hash in ((select e from h), (select i from h))), 0,
  'nenhuma linha da reserva desfeita sobrou');

-- A2: 8 tentativas com CAPTCHA recusado, cada uma desfeita, não põem a conta em espera
set local role anon;
do $$
declare v jsonb;
begin
  for k in 1..8 loop
    v := public.login_reservar_tentativa((select e from h), (select i from h), (select p from prova));
    perform public.login_desfazer_reserva((select e from h), (select i from h), (v->>'reserva')::bigint, (v->>'reserva_email')::bigint,
                                          (select p from prova));
  end loop;
end $$;
insert into r select 3, public.login_reservar_tentativa((select e from h), (select i from h), (select p from prova));
reset role;
select is((select res->>'permitido' from r where n = 3), 'true', 'A2: depois de 8 CAPTCHAs recusados (desfeitos), a conta NÃO está em espera');

-- ---------------------------------------------------------------------------------
-- 4. Reserva sem linha de IP (modo "teto" do plano 08): só a de e-mail, sem erro
-- ---------------------------------------------------------------------------------
set local role anon;
select is(public.login_desfazer_reserva((select e from h), (select i from h), null,
            (select (res->>'reserva_email')::bigint from r where n = 3), (select p from prova)),
  1, 'reserva sem id de IP: desfaz só a linha de e-mail');
select is(public.login_desfazer_reserva((select e from h), (select i from h), null, null, (select p from prova)),
  0, 'sem nenhum id: 0, sem erro');
reset role;

select * from finish();
rollback;
