-- =====================================================================================
-- 89_mfa_pendente — F10 da auditoria 019 (Fase 3.1, plano 04, decisão P8)
-- =====================================================================================
-- O ataque (019, F10): o portão do 2º fator no servidor perguntava "esta conta tem TOTP?" ao COOKIE (o usuário que o
-- @supabase/ssr guarda lá, só codificado em base64, não assinado). Com `user.factors` trocado por [], a dona com a senha
-- vazada (aal1) passava pelo portão e via a casca do app (os dados, não: o banco barra por aal2).
--
-- A correção: `public.mfa_pendente()` responde no BANCO, com o que não dá para forjar:
--   - o claim `aal` do JWT (assinado pelo Auth e conferido pelo PostgREST);
--   - os fatores VERIFICADOS da própria usuária em auth.mfa_factors (interno.aal_exigido()).
-- true = "falta o código": tem fator verificado e a sessão ainda é aal1.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(9);

select has_function('public', 'mfa_pendente', array[]::text[], 'public.mfa_pendente() existe, sem parâmetro (responde sobre a PRÓPRIA usuária)');
select ok((select p.prosecdef and array_to_string(p.proconfig, ',') like '%search_path=""%' and p.provolatile = 's'
             from pg_proc p where p.oid = 'public.mfa_pendente()'::regprocedure),
  'SECURITY DEFINER, search_path vazio e stable');
select ok(has_function_privilege('authenticated', 'public.mfa_pendente()', 'EXECUTE')
      and not has_function_privilege('anon', 'public.mfa_pendente()', 'EXECUTE'),
  'só authenticated executa; o visitante não');

-- Ana e Bia criadas dentro da transação (somem no rollback), como no 84. Bia começa sem fator.
select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test', 'bbbbbbbb-0000-0000-0000-000000000001');

select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal1');
select is(public.mfa_pendente(), false, 'sem fator, aal1: nada pendente (quem não ativou o TOTP entra só com a senha)');
select tests.sair();

select tests.criar_fator_totp('bbbbbbbb-0000-0000-0000-000000000001', 'unverified');
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal1');
select is(public.mfa_pendente(), false, 'fator NÃO verificado (leu o QR e desistiu): nada pendente');
select tests.sair();

update auth.mfa_factors set status = 'verified' where user_id = 'bbbbbbbb-0000-0000-0000-000000000001';
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal1');
select is(public.mfa_pendente(), true, 'F10: fator verificado e JWT aal1: FALTA o código (não importa o que o cookie diga)');
select tests.sair();

select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal2');
select is(public.mfa_pendente(), false, 'fator verificado e JWT aal2: nada pendente');
select tests.sair();

-- Outra usuária com aal1 e sem fator não "herda" o fator da Bia.
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select is(public.mfa_pendente(), false, 'a resposta é só sobre a usuária da sessão (Ana sem fator: false)');
select tests.sair();

set local role anon;
select throws_ok($$ select public.mfa_pendente() $$, '42501', null, 'visitante (anon): 42501, sem EXECUTE');
reset role;

select * from finish();
rollback;
