-- =====================================================================================
-- 000-setup.sql — helpers de teste para usuárias reais (Fase 2, decisão D12)
-- =====================================================================================
-- Este arquivo NÃO é um teste de regra de negócio: ele cria 3 funções auxiliares que os
-- arquivos de ataque (73_..., 15_membro, ...) usam para "ser" a Ana, a Bia ou o Caio.
--
-- ATENÇÃO: o schema `tests` existe SÓ no banco de teste. Ele NUNCA entra em migration
-- (migration vai para produção; helper de teste em produção seria uma superfície de ataque).
--
-- Por que o DDL fica FORA de transação (antes do `begin`):
--   * `supabase test db` roda cada arquivo numa conexão psql própria, em ORDEM ALFABÉTICA.
--     "000-setup.sql" vem antes de "00_dominios.test.sql" porque '0' < '_' na ordenação.
--   * Um CREATE dentro de `begin ... rollback` some no rollback. Fora da transação, o
--     schema e as funções PERSISTEM para os arquivos seguintes. Conceito: DDL no Postgres
--     é transacional (dá para dar rollback), e é isso que estamos evitando de propósito.
--   * Os arquivos seguintes continuam isolados: cada um cria suas usuárias dentro do seu
--     próprio `begin ... rollback`, então nada vaza de um arquivo para outro.
--   * `npx supabase db reset` apaga o schema `tests`; ele volta na próxima `test db`.
--
-- Por que SEM senha e SEM hash: o repositório é público. Estas usuárias só servem para
-- ter um id em auth.users (o RLS compara com auth.uid()); ninguém faz login com elas.
-- =====================================================================================

create schema if not exists tests;

-- Cria uma linha em auth.users. Só `id` é NOT NULL de verdade; os outros campos deixam a
-- linha parecida com uma usuária confirmada. Não grava senha: a coluna da senha fica no valor padrão (vazia).
create or replace function tests.criar_usuaria(p_email text, p_id uuid default gen_random_uuid())
returns uuid
language plpgsql
as $$
begin
  insert into auth.users (id, email, aud, role, email_confirmed_at,
                          raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, p_email, 'authenticated', 'authenticated', now(),
          '{}'::jsonb, '{}'::jsonb, now(), now());
  return p_id;
end;
$$;

-- "Vira" a usuária: faz o mesmo que o PostgREST faz a cada requisição autenticada.
--   1) grava o JWT (claims) numa variável de sessão; auth.uid() lê o campo "sub" dela;
--   2) troca o papel do banco para `authenticated` (aí o GRANT e o RLS passam a valer).
-- O terceiro argumento `true` de set_config e o `set local` fazem tudo valer só até o fim
-- da transação do arquivo. Sem `set search_path` na função: ele atrapalharia o SET LOCAL ROLE.
create or replace function tests.autenticar_como(p_id uuid)
returns void
language plpgsql
as $$
begin
  perform set_config('request.jwt.claims',
                     json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
end;
$$;

-- Volta a ser o administrador (postgres) para conferir o resultado "por fora" do RLS.
create or replace function tests.sair()
returns void
language plpgsql
as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end;
$$;

-- `sair()` é chamada DEPOIS de `set role authenticated/anon`. Sem estes dois grants o papel
-- atual não enxerga o schema `tests` e a chamada falha com "permission denied for schema tests".
grant usage on schema tests to anon, authenticated;
grant execute on function tests.sair() to anon, authenticated;

-- O pg_prove exige um plano e ao menos uma asserção em todo arquivo; sem isso marca falha
-- ("No plan found in TAP output"). Por isso o setup também confere que os helpers existem.
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);

select has_function('tests', 'criar_usuaria',   'helper tests.criar_usuaria existe');
select has_function('tests', 'autenticar_como', 'helper tests.autenticar_como existe');
select has_function('tests', 'sair',            'helper tests.sair existe');

select * from finish();
rollback;
