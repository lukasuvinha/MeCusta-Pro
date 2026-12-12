-- =====================================================================================
-- 88_alerta_admin_por_hora — F8 da auditoria 019 + acréscimo do Lukas ao P2 (Fase 3.1, plano 03)
-- =====================================================================================
-- O ataque (019, F8): o alerta ao administrador saía uma vez por CONTA e por 24 h, mas sem teto no total. Um robô que
-- levasse 6 e-mails diferentes ao teto de tentativas gerava 6 e-mails; com 1 000 e-mails inventados, 1 000 alertas. A
-- caixa do administrador vira ruído e o alerta que importa se perde (em inglês, "alert fatigue").
--
-- A correção (P7): `login_alerta_admin_agrupar(tipo, prova)` decide SE pode sair e-mail agora, no máximo 1 por hora:
--   - o 1º evento da hora: {enviar: true, contas: 1, teto_global: 0} e o e-mail sai na hora;
--   - os seguintes na mesma hora: {enviar: false}; ficam anotados;
--   - o 1º evento depois que a hora fecha: {enviar: true, contas: N, ...} com tudo o que se acumulou ("e mais N-1 contas").
-- Teto global (acréscimo do Lukas ao P2): o tipo `teto_global` entra no MESMO registro de eventos, e no máximo 1 evento de teto
-- por hora é anotado (no teto, toda tentativa de login dispararia o alerta: sem isso a tabela de eventos cresceria do
-- mesmo jeito que o F1 mostrou).
-- A4 da 022 (D5, plano 08): o 1º evento de teto global da hora sai SEMPRE, mesmo que já tenha saído um e-mail de conta
-- na hora (no máximo 2 e-mails por hora: 1 de conta + 1 de teto).
-- A decisão "esta CONTA merece alerta?" continua em login_alerta_admin_devido (1 por conta e por 24 h, pgTAP 82/83).
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(20);

delete from interno.alerta_admin_evento;
delete from interno.alerta_admin_envio;
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste 88');
grant select on prova to anon;

create temp table r (n int, res jsonb);
grant select, insert on r to anon;

-- ---------------------------------------------------------------------------------
-- 1. Porta: prova, tipo, quem executa
-- ---------------------------------------------------------------------------------
select has_function('public', 'login_alerta_admin_agrupar', array['text', 'text'], 'login_alerta_admin_agrupar(tipo, prova) existe');
select has_table('interno', 'alerta_admin_evento', 'tabela de eventos do alerta existe (em interno, fora da API)');
select has_table('interno', 'alerta_admin_envio', 'tabela de envios do alerta existe (em interno, fora da API)');
select ok((select relrowsecurity from pg_class where oid = 'interno.alerta_admin_evento'::regclass)
      and (select relrowsecurity from pg_class where oid = 'interno.alerta_admin_envio'::regclass),
  'RLS ligado nas duas tabelas (sem policy: ninguém pela API)');

set local role anon;
select throws_ok($$ select public.login_alerta_admin_agrupar('conta', 'chute') $$,
  '42501', 'origem não comprovada', 'sem a prova do Worker: 42501, nada anotado');
select throws_ok($$ select public.login_alerta_admin_agrupar('qualquer', (select p from prova)) $$,
  '22023', 'tipo de alerta inválido', 'tipo fora da lista (conta, teto_global): 22023');
reset role;
select is((select count(*)::int from interno.alerta_admin_evento), 0, 'chamadas recusadas não anotam evento');

-- ---------------------------------------------------------------------------------
-- 2. F8: 6 contas no teto na mesma hora = 1 e-mail
-- ---------------------------------------------------------------------------------
set local role anon;
insert into r select g, public.login_alerta_admin_agrupar('conta', (select p from prova)) from generate_series(1, 6) g;
reset role;
select is((select res from r where n = 1), '{"enviar": true, "contas": 1, "teto_global": 0}'::jsonb,
  'F8: a 1ª conta no teto da hora manda e-mail NA HORA');
select is((select count(*)::int from r where n between 2 and 6 and res = '{"enviar": false}'::jsonb), 5,
  'F8: as 5 seguintes na mesma hora NÃO mandam e-mail (ficam anotadas)');
select is((select count(*)::int from interno.alerta_admin_envio), 1, 'um envio registrado na hora');

-- A hora fecha (recua o último envio em 61 min) e chega o 7º evento. O que entra no resumo é contado pelo id do último
-- evento já enviado, não pelo relógio: dentro desta transação now() é sempre o mesmo instante.
update interno.alerta_admin_envio set enviado_em = enviado_em - interval '61 minutes';
set local role anon;
insert into r select 7, public.login_alerta_admin_agrupar('conta', (select p from prova));
reset role;
select is((select res from r where n = 7), '{"enviar": true, "contas": 6, "teto_global": 0}'::jsonb,
  'F8: o 1º evento depois da hora manda o resumo: esta conta + as 5 acumuladas ("e mais 5 contas")');

-- ---------------------------------------------------------------------------------
-- 3. Teto global (acréscimo ao P2): mesmo canal, mesmo agrupamento, 1 evento por hora
-- ---------------------------------------------------------------------------------
delete from interno.alerta_admin_evento;
delete from interno.alerta_admin_envio;
set local role anon;
insert into r select 101, public.login_alerta_admin_agrupar('teto_global', (select p from prova));
reset role;
select is((select res from r where n = 101), '{"enviar": true, "contas": 0, "teto_global": 1}'::jsonb,
  'teto global numa hora sem e-mail: alerta IMEDIATO');

set local role anon;
insert into r select 102, public.login_alerta_admin_agrupar('teto_global', (select p from prova)) from generate_series(1, 50);
insert into r select 103, public.login_alerta_admin_agrupar('conta', (select p from prova));
reset role;
select is((select count(*)::int from interno.alerta_admin_evento where tipo = 'teto_global'), 1,
  'no teto, 50 tentativas a mais NÃO anotam 50 eventos: no máximo 1 de teto global por hora (a tabela não cresce)');
select is((select count(*)::int from r where n in (102, 103) and res <> '{"enviar": false}'::jsonb), 0,
  'na mesma hora, nem o teto repetido nem uma conta nova mandam outro e-mail');

-- A4 da 022 (D5, plano 08): o atacante "gastava" o e-mail da hora levando uma conta inventada ao teto e, logo depois,
-- enchia o teto global; o alerta do teto ficava para o próximo resumo. Agora o 1º teto global da hora sai SEMPRE.
delete from interno.alerta_admin_evento;
delete from interno.alerta_admin_envio;
set local role anon;
insert into r select 201, public.login_alerta_admin_agrupar('conta', (select p from prova));
insert into r select 202, public.login_alerta_admin_agrupar('teto_global', (select p from prova));
insert into r select 204, public.login_alerta_admin_agrupar('teto_global', (select p from prova));
insert into r select 205, public.login_alerta_admin_agrupar('conta', (select p from prova));
reset role;
select is((select res from r where n = 202), '{"enviar": true, "contas": 0, "teto_global": 1}'::jsonb,
  'A4: teto global depois de um e-mail de conta na mesma hora: sai NA HORA (fora do agrupamento)');
select is((select count(*)::int from interno.alerta_admin_envio), 2,
  'A4: conta e depois teto na mesma hora = 2 e-mails (o pior caso por hora)');
select ok((select res = '{"enviar": false}'::jsonb from r where n = 204) and (select res = '{"enviar": false}'::jsonb from r where n = 205),
  'depois disso, nem outro teto (1 por hora) nem outra conta (agrupamento) mandam e-mail na mesma hora');
update interno.alerta_admin_envio set enviado_em = enviado_em - interval '61 minutes';
set local role anon;
insert into r select 203, public.login_alerta_admin_agrupar('conta', (select p from prova));
reset role;
select is((select res from r where n = 203), '{"enviar": true, "contas": 2, "teto_global": 0}'::jsonb,
  'o próximo resumo soma a conta que esperou e a nova (o teto já tinha saído no próprio e-mail)');

-- ---------------------------------------------------------------------------------
-- 4. Limpeza: nada cresce sem limite
-- ---------------------------------------------------------------------------------
insert into interno.alerta_admin_evento (tipo, ocorrido_em) values ('conta', now() - interval '8 days');
insert into interno.alerta_admin_envio (enviado_em) values (now() - interval '8 days');
set local role anon;
select lives_ok($$ select public.login_alerta_admin_agrupar('conta', (select p from prova)) $$, 'uma chamada qualquer');
reset role;
select is((select count(*)::int from interno.alerta_admin_evento where ocorrido_em < now() - interval '7 days')
        + (select count(*)::int from interno.alerta_admin_envio where enviado_em < now() - interval '7 days'), 0,
  'eventos e envios com mais de 7 dias são apagados na chamada seguinte');

select * from finish();
rollback;
