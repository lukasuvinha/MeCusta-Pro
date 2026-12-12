-- =====================================================================================
-- 80_tentativa_login — a REGRA do contador de falhas de login (Fase 3, plano 03-03, decisão B2/Q2-Q4)
-- =====================================================================================
-- O que está sendo provado: o banco sabe contar falhas de login numa janela deslizante de 1 h e traduzir
-- a contagem em "pedir desafio (Turnstile)?" e "esperar quantos segundos?". O servidor (SSR) só pergunta.
--
-- Regras (Q4 do 017):
--   * desafio  = 4 ou mais falhas do MESMO E-MAIL na última hora, OU 10 ou mais do MESMO IP;
--   * espera   = 0 até a 5ª falha do e-mail; 30 s na 6ª; depois dobra (60, 120, 240, 480); teto de 600 s.
--                O número devolvido é o que FALTA esperar (conta desde a última falha), não o atraso inteiro;
--   * nunca bloqueio permanente: passada a janela de 1 h, a contagem volta a zero sozinha;
--   * login certo zera as falhas do e-mail (só dele, nunca as do IP);
--   * linhas com mais de 24 h são apagadas a cada nova falha.
--
-- E-mail e IP nunca chegam em texto: o servidor manda HMAC-SHA-256 (64 caracteres hexadecimais). Aqui os
-- "hashes" são fabricados com sha256() de um rótulo, só para ter 64 hex válidos e distintos.
--
-- Como "viajar no tempo" sem esperar uma hora: dentro de uma transação o now() é CONGELADO (vale o instante
-- em que a transação começou). Então as falhas gravadas no teste têm todas o mesmo ocorrido_em, e o teste
-- RECUA esse carimbo com UPDATE como postgres (o papel que ignora o RLS) para simular o passar das horas.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

-- F1 (019, Fase 3.1): as funções login_* chamadas por anon exigem a prova do Worker. Segredo aleatório de teste no Vault,
-- só nesta transação (o rollback devolve o do ambiente de dev, que este teste nunca lê).
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste pgTAP');
grant select on prova to anon, authenticated;

-- Ponto de partida conhecido: os testes de integração (Vitest) gravam linhas reais pela API, que só somem em 24 h ou no
-- `db reset`. As contagens abaixo partem de uma tabela vazia; este DELETE vale só dentro desta transação (rollback no fim),
-- então nada fora do teste é apagado de verdade.
delete from interno.tentativa_login;

-- Hashes de teste numa tabela temporária de UMA linha (colunas = nomes). As funções chamadas como
-- anon/authenticated mais abaixo precisam ler esta tabela, daí o grant.
create temp table h as
select encode(sha256('email-a'::bytea), 'hex') as ea, encode(sha256('email-b'::bytea), 'hex') as eb,
       encode(sha256('email-c'::bytea), 'hex') as ec, encode(sha256('email-d'::bytea), 'hex') as ed,
       encode(sha256('email-e'::bytea), 'hex') as ee, encode(sha256('email-f'::bytea), 'hex') as ef,
       encode(sha256('email-g'::bytea), 'hex') as eg, encode(sha256('email-h'::bytea), 'hex') as eh,
       encode(sha256('ip-1'::bytea), 'hex') as i1, encode(sha256('ip-2'::bytea), 'hex') as i2,
       encode(sha256('ip-3'::bytea), 'hex') as i3, encode(sha256('ip-4'::bytea), 'hex') as i4,
       encode(sha256('ip-nova'::bytea), 'hex') as inova;
grant select on h to anon, authenticated;

-- ---------------- ESTRUTURA ----------------
select has_table('interno', 'tentativa_login', 'a tabela interno.tentativa_login existe (schema fora da API)');
select ok((select relrowsecurity from pg_class where oid = 'interno.tentativa_login'::regclass),
  'RLS ligado na tabela (sem policy = ninguém da API lê nem escreve)');
select is_empty($$ select policyname from pg_policies where schemaname = 'interno' $$,
  'nenhuma policy no schema interno: o acesso é só pelas funções SECURITY DEFINER');
select columns_are('interno', 'tentativa_login', array['id', 'chave_tipo', 'chave_hash', 'ocorrido_em'],
  'a tabela guarda só tipo, hash e instante (nunca e-mail nem IP em texto)');
-- A ORDEM das colunas do índice importa: igualdade primeiro (tipo, hash), faixa por último (instante).
select ok((select indexdef from pg_indexes where schemaname = 'interno' and tablename = 'tentativa_login'
             and indexname = 'tentativa_login_chave_idx') like '%(chave_tipo, chave_hash, ocorrido_em DESC)',
  'índice composto (chave_tipo, chave_hash, ocorrido_em desc) serve à janela deslizante');
select has_function('public', 'login_situacao', array['text', 'text', 'text'], 'public.login_situacao(email_hash, ip_hash, prova) existe');
select has_function('public', 'login_registrar_falha', array['text', 'text', 'text'], 'public.login_registrar_falha(email_hash, ip_hash, prova) existe');
select has_function('public', 'login_registrar_sucesso', array['text', 'text', 'bigint'], 'public.login_registrar_sucesso(email_hash, ip_hash, reserva) existe (Fase 3.1: os 2 últimos são opcionais)');

select is_empty(
  $$ select p.oid::regprocedure::text from pg_proc p
     where p.oid in ('public.login_situacao(text,text,text)'::regprocedure,
                     'public.login_registrar_falha(text,text,text)'::regprocedure,
                     'public.login_registrar_sucesso(text,text,bigint)'::regprocedure)
       and (not p.prosecdef or coalesce(array_to_string(p.proconfig, ',') not like '%search_path=""%', true)) $$,
  'as 3 funções são SECURITY DEFINER com search_path vazio');

-- Matriz de EXECUTE: anon só situação e falha; authenticated as 3. PUBLIC (grantee 0) em nenhuma.
select is(
  (select array_agg(f order by f) from (values
     ('public.login_situacao(text,text,text)'), ('public.login_registrar_falha(text,text,text)'), ('public.login_registrar_sucesso(text,text,bigint)')) v(f)
   where has_function_privilege('anon', f, 'EXECUTE')),
  array['public.login_registrar_falha(text,text,text)', 'public.login_situacao(text,text,text)'],
  'anon executa só login_situacao e login_registrar_falha (nunca o sucesso)');
select is(
  (select count(*)::int from unnest(array['public.login_situacao(text,text,text)', 'public.login_registrar_falha(text,text,text)', 'public.login_registrar_sucesso(text,text,bigint)']) f
   where has_function_privilege('authenticated', f, 'EXECUTE')),
  3, 'authenticated executa as 3 funções');
select is_empty(
  $$ select p.proname from pg_proc p left join lateral aclexplode(p.proacl) a on true
     where p.proname like 'login\_%' and p.pronamespace = 'public'::regnamespace
       and (p.proacl is null or a.grantee = 0) $$,
  'revoke execute from public: nenhuma das 3 funções tem EXECUTE para PUBLIC (nem ACL padrão)');

-- ---------------- REGRA: situação inicial e escada de atraso ----------------
select results_eq(
  $$ select * from public.login_situacao((select ea from h), (select inova from h), (select p from prova)) $$,
  $$ values (false, 0) $$,
  'sem nenhuma falha: sem desafio e sem espera');

-- Uma falha por vez no MESMO e-mail, cada uma de um IP diferente (para o IP nunca interferir), e a
-- situação depois de cada uma. O IP consultado (`inova`) nunca falhou. Tudo comparado de uma vez com a escada.
create temp table observado (n int, desafio boolean, espera int);
do $$
declare
  n int;
  r record;
begin
  for n in 1..12 loop
    perform public.login_registrar_falha((select ea from h), encode(sha256(convert_to('ip-seq-' || n, 'UTF8')), 'hex'), (select p from prova));
    select * into r from public.login_situacao((select ea from h), (select inova from h), (select p from prova));
    insert into observado values (n, r.desafio, r.espera_segundos);
  end loop;
end $$;
select results_eq(
  $$ select n, desafio, espera from observado order by n $$,
  $$ values (1, false, 0), (2, false, 0), (3, false, 0),
            (4, true, 0), (5, true, 0),
            (6, true, 30), (7, true, 60), (8, true, 120), (9, true, 240), (10, true, 480),
            (11, true, 600), (12, true, 600) $$,
  'escada do e-mail: desafio na 4ª; espera 0 até a 5ª, 30/60/120/240/480 da 6ª à 10ª, teto 600 s na 11ª em diante');

select is(
  (select count(*)::int from interno.tentativa_login where chave_tipo = 'email' and chave_hash = (select ea from h)), 12,
  'cada falha gravou 1 linha de e-mail');
select is(
  (select count(*)::int from interno.tentativa_login where chave_tipo = 'ip'), 12,
  'e 1 linha de IP: 2 linhas por falha, no total');

-- Teto: nem 5000 falhas dão número maior que 600 nem estouram a conta (30 * 2^n sem limite estouraria).
insert into interno.tentativa_login (chave_tipo, chave_hash)
  select 'email', (select eb from h) from generate_series(1, 5000);
select results_eq(
  $$ select * from public.login_situacao((select eb from h), (select inova from h), (select p from prova)) $$,
  $$ values (true, 600) $$,
  'teto de 600 s mesmo com 5000 falhas (sem estouro de conta)');

-- ---------------- REGRA: janela deslizante ----------------
-- ec: 11 falhas (espera 600). Recuo para 61 min atrás = fora da janela: tudo zera, sem bloqueio permanente.
select public.login_registrar_falha((select ec from h), (select i1 from h), (select p from prova)) from generate_series(1, 11);
update interno.tentativa_login set ocorrido_em = now() - interval '61 minutes'
  where chave_hash in ((select ec from h), (select i1 from h));
select results_eq(
  $$ select * from public.login_situacao((select ec from h), (select inova from h), (select p from prova)) $$,
  $$ values (false, 0) $$,
  'janela: falhas de 61 min atrás já não contam (nunca bloqueio permanente)');
-- Mesmo e-mail com falhas de 59 min atrás: ainda dentro da janela. O desafio continua, mas a espera já
-- passou (o atraso é contado desde a ÚLTIMA falha): desafio sim, espera 0.
update interno.tentativa_login set ocorrido_em = now() - interval '59 minutes'
  where chave_hash in ((select ec from h), (select i1 from h));
select results_eq(
  $$ select * from public.login_situacao((select ec from h), (select inova from h), (select p from prova)) $$,
  $$ values (true, 0) $$,
  'janela: falhas de 59 min atrás ainda contam (desafio), mas a espera já acabou');

-- Janela DESLIZANTE de verdade: 6 falhas, 3 delas antigas saem da janela e sobram 3 (< 4): sem desafio, sem espera.
-- Um contador "por hora cheia" não faria isso: ele só zeraria todas juntas na virada.
select public.login_registrar_falha((select ed from h), (select i2 from h), (select p from prova)) from generate_series(1, 6);
update interno.tentativa_login set ocorrido_em = now() - interval '2 hours'
  where id in (select id from interno.tentativa_login where chave_tipo = 'email' and chave_hash = (select ed from h)
               order by id limit 3);
select results_eq(
  $$ select * from public.login_situacao((select ed from h), (select inova from h), (select p from prova)) $$,
  $$ values (false, 0) $$,
  'janela deslizante: das 6 falhas, as 3 mais velhas saem e sobram 3 (sem desafio)');

-- A espera é o que FALTA: 6 falhas, a última há 10 s, atraso de 30 s: faltam 20 s.
-- clock_timestamp() e não now(): desde a Fase 3.1 (plano 03) a login_situacao mede com clock_timestamp() (a hora real), e
-- now() é a hora do INÍCIO desta transação. Com now(), o tempo que o arquivo leva até aqui somava à "última falha", e o teste
-- dava 19 quando o arquivo passava de 1 s (aconteceu em 2026-12-12). Com o mesmo relógio da função, sobra só o intervalo
-- entre este update e o select (milissegundos), e o ceil devolve 20.
select public.login_registrar_falha((select ee from h), (select i2 from h), (select p from prova)) from generate_series(1, 6);
update interno.tentativa_login set ocorrido_em = clock_timestamp() - interval '10 seconds' where chave_hash = (select ee from h);
select results_eq(
  $$ select * from public.login_situacao((select ee from h), (select inova from h), (select p from prova)) $$,
  $$ values (true, 20) $$,
  'a espera diminui com o tempo: atraso 30 s, última falha há 10 s, faltam 20 s');

-- ---------------- REGRA: contador por IP ----------------
-- 9 falhas do IP i3, cada uma com um e-mail DIFERENTE (robô testando uma lista de contas): nenhum e-mail chega
-- a 4, mas o IP sim. 9 ainda não é desafio; a 10ª é.
select public.login_registrar_falha(encode(sha256(convert_to('mail-' || n, 'UTF8')), 'hex'), (select i3 from h), (select p from prova))
  from generate_series(1, 9) n;
select results_eq(
  $$ select * from public.login_situacao((select ef from h), (select i3 from h), (select p from prova)) $$,
  $$ values (false, 0) $$,
  'IP: 9 falhas ainda não pedem desafio');
select public.login_registrar_falha(encode(sha256('mail-10'::bytea), 'hex'), (select i3 from h), (select p from prova));
select results_eq(
  $$ select * from public.login_situacao((select ef from h), (select i3 from h), (select p from prova)) $$,
  $$ values (true, 0) $$,
  'IP: a 10ª falha pede desafio para qualquer e-mail vindo dele (e-mail novo, sem falhas, sem espera)');
select results_eq(
  $$ select * from public.login_situacao((select ef from h), (select i4 from h), (select p from prova)) $$,
  $$ values (false, 0) $$,
  'o mesmo e-mail vindo de OUTRO IP não herda o desafio do primeiro');

-- ---------------- REGRA: sucesso zera só o e-mail ----------------
-- eg com 5 falhas pelo IP i4 e eh com 5 falhas pelo mesmo IP i4.
select public.login_registrar_falha((select eg from h), (select i4 from h), (select p from prova)) from generate_series(1, 5);
select public.login_registrar_falha((select eh from h), (select i4 from h), (select p from prova)) from generate_series(1, 5);
select tests.criar_usuaria('dona-teste@exemplo.test', 'dddddddd-0000-0000-0000-000000000001');
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000001');
select lives_ok($$ select public.login_registrar_sucesso((select eg from h)) $$,
  'authenticated com sessão chama login_registrar_sucesso');
-- Mesmo que o hash do IP seja passado no lugar do e-mail (bug do servidor ou ataque de quem conhecesse o hash),
-- só linhas do tipo 'email' são apagadas: o filtro por chave_tipo é o que protege o contador de IP.
select lives_ok($$ select public.login_registrar_sucesso((select i4 from h)) $$,
  'sucesso chamado com o hash de um IP não dá erro (mas não deve apagar o contador do IP)');
select tests.sair();
select is(
  (select count(*)::int from interno.tentativa_login where chave_tipo = 'email' and chave_hash = (select eg from h)), 0,
  'sucesso apagou as falhas do e-mail informado');
select is(
  (select count(*)::int from interno.tentativa_login where chave_tipo = 'email' and chave_hash = (select eh from h)), 5,
  'sucesso NÃO mexeu nas falhas de outro e-mail');
select is(
  (select count(*)::int from interno.tentativa_login where chave_tipo = 'ip' and chave_hash = (select i4 from h)), 10,
  'sucesso NÃO zera o contador do IP (um login certo de uma conta não apaga o histórico de um robô)');

-- ---------------- REGRA: limpeza por idade ----------------
insert into interno.tentativa_login (chave_tipo, chave_hash, ocorrido_em) values
  ('email', encode(sha256('velha'::bytea), 'hex'), now() - interval '25 hours'),
  ('ip',    encode(sha256('velha'::bytea), 'hex'), now() - interval '25 hours'),
  ('email', encode(sha256('recente'::bytea), 'hex'), now() - interval '23 hours');
select public.login_registrar_falha(encode(sha256('qualquer'::bytea), 'hex'), (select inova from h), (select p from prova));
select is(
  (select count(*)::int from interno.tentativa_login where chave_hash = encode(sha256('velha'::bytea), 'hex')), 0,
  'limpeza: linhas de mais de 24 h somem na próxima falha registrada');
select is(
  (select count(*)::int from interno.tentativa_login where chave_hash = encode(sha256('recente'::bytea), 'hex')), 1,
  'limpeza: linha de 23 h continua');

-- ---------------- CONTROLE POSITIVO: o caminho do app (anon) funciona ----------------
-- O 81 prova que anon NÃO consegue ler a tabela nem zerar contador; sem este controle, esses "não" poderiam
-- vir de a coisa toda estar quebrada para anon.
set local role anon;
select lives_ok($$ select public.login_registrar_falha((select ef from h), (select inova from h), (select p from prova)) $$,
  'controle: anon registra falha (é o que o servidor faz antes do login)');
select results_eq(
  $$ select * from public.login_situacao((select ef from h), (select inova from h), (select p from prova)) $$,
  $$ values (false, 0) $$,
  'controle: anon lê a situação (1 falha do e-mail, sem desafio)');
reset role;
select is(
  (select count(*)::int from interno.tentativa_login where chave_tipo = 'email' and chave_hash = (select ef from h)), 1,
  'controle: a falha de anon gravou exatamente 1 linha de e-mail');

select * from finish();
rollback;
