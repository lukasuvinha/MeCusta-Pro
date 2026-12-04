---
last_mapped_commit: b99b66afc75fcb934394e7ed8ff362ef90b47619
last_mapped_at: 2026-12-04
---
# Technology Stack

**Analysis Date:** 2026-12-04

> Mapa refeito em 2026-12-03, depois da Fase 2, e atualizado de forma incremental em 2026-12-04, depois da Fase 2.1 (migrations até `20261204143559`; `config.toml`, `package.json` e CI sem mudança na 2.1). Descreve só o que existe no repositório. Itens planejados para a Fase 3 estão marcados como **PLANEJADO (não implementado)**.

## Languages

**Primary:**
- SQL (PostgreSQL 17) - todo o domínio: `supabase/migrations/*.sql` (23 migrations), `supabase/seed.sql` (gabarito da planilha v1), `supabase/tests/database/*.test.sql` (pgTAP), `infra/producao/conferir-grants-nuvem.sql`.
- TypeScript - testes Vitest e helpers de integração: `tests/integracao/*.test.ts`, `tests/integracao/ambiente.ts` (inclui o helper `limpar()`), `tests/unidade/verificar-licencas.test.ts`, `tests/unidade/limpar.test.ts`, `vitest.config.ts`.

**Secondary:**
- JavaScript (ES modules, `.mjs`) - `scripts/verificar-licencas.mjs` (checagem de licenças, sem dependências).
- Bash/sh - `infra/dev/servidor/supabase-local-firewall.sh` (firewall do servidor de dev), `infra/git-hooks/pre-commit`.
- TOML - `supabase/config.toml` (serviços, auth, API).
- YAML - `.github/workflows/ci.yml`.

**Ainda não existe:** código de front-end (Astro, Svelte, Svelte components). Começa na Fase 3. Não há `src/` no repositório hoje; `vitest.config.ts` já prevê `src/**/*.ts` na cobertura.

## Runtime

**Environment:**
- Node.js 24 - exigido por `package.json` (`"engines": { "node": ">=24" }`) e fixado em `.nvmrc` (conteúdo `24`). O CI usa `actions/setup-node` com `node-version-file: .nvmrc`.
- PostgreSQL 17 - `supabase/config.toml` → `[db] major_version = 17`. Precisa ser igual ao da nuvem.
- Docker - obrigatório para o Supabase local (containers de Postgres, Auth, PostgREST, Kong).

**Package Manager:**
- npm (versão não fixada em `package.json`; o CI usa `npm ci`).
- Lockfile: `package-lock.json` presente (lockfileVersion do npm 9, 99 pacotes instalados no lock). O CI instala "exatamente as do lock".

## Frameworks

**Core (banco e autenticação):**
- Supabase - Postgres + PostgREST (API REST) + GoTrue (Auth) + Kong (gateway). Mesma stack no servidor de desenvolvimento (Supabase CLI em Docker) e no Supabase Cloud. A configuração vive em `supabase/config.toml`.
- Regras de negócio no próprio banco: constraints, triggers, funções SQL, views com `security_invoker = true`, RLS em todas as tabelas (`supabase/migrations/`).
- Recursos do Postgres usados nas regras desde a Fase 2.1: expressão regular com faixas por code point (`U&'\00C0-\00D6'`) no domínio `nome_curto` (não depende de colação), índice único sobre expressão `lower(translate(nome, ...))` e `CHECK (isfinite(...))` em colunas `timestamptz`. O `lower()` do índice depende do locale do banco: conferir o da nuvem antes do 1º deploy (C2, Fase 3).

**Testes:**
- pgTAP - testes do banco, rodados por `npx supabase test db` (script `db:test`). Arquivos em `supabase/tests/database/` (numeração `00` a `79`; `000-setup.sql` é o setup comum).
- Vitest 5.1.2 - testes TypeScript de unidade e integração pela API. Configuração em `vitest.config.ts` (`fileParallelism: false`, porque todos os testes de integração falam com o mesmo banco local).
- @vitest/coverage-v8 5.1.2 - cobertura (`npm run test:cobertura`), provider `v8`.
- Playwright - **PLANEJADO (não implementado)**, a partir da Fase 6 (e2e).

**Build/Dev:**
- Supabase CLI 3.2.0 (devDependency, fixada com versão exata; a própria CLI avisou em 2026-12-04 que existe a 3.5.0). Sobe a stack local (`npx supabase start`), recria o banco (`db reset`), cria migrations (`migration new`) e roda os testes pgTAP.
- Astro SSR + ilhas Svelte + adaptador Cloudflare - **PLANEJADO (não implementado)**, Fase 3. Decisão já tomada em `Claude-Outputs/DECISOES.md` (2026-12-01).

## Key Dependencies

Dependências diretas (todas em `devDependencies`, `package.json`):

**Críticas:**
- `@supabase/supabase-js` 2.120.0 - cliente do Supabase. Hoje usado só nos testes de integração (`tests/integracao/`), que chamam a API HTTP local com as chaves lidas do `supabase status` em tempo de execução. Na Fase 3 será usado pelo servidor (Astro SSR) com o token da usuária.
- `supabase` 3.2.0 - CLI. Sobe, reseta e testa o banco local. Versão nova disponível deve ser avaliada antes de trocar (fixada de propósito).
- `vitest` 5.1.2 - runner de testes TypeScript.

**Infraestrutura de teste:**
- `@vitest/coverage-v8` 5.1.2 - cobertura de `scripts/**/*.mjs` e, depois, `src/**/*.ts`.

**Planejadas (ainda não instaladas):**
- `@supabase/ssr` - cookies de sessão no Astro SSR (Fase 3).
- Astro, Svelte, adaptador Cloudflare, Playwright (Fases 3 e 6).

**Segurança de dependências:**
- `npm audit --audit-level=high` roda no CI (job `seguranca`, `.github/workflows/ci.yml`).
- `npm run licencas` (`scripts/verificar-licencas.mjs`) reprova licenças fora da allowlist compatível com AGPL-3.0-only (GPL-2.0-only fica de fora). Ampliar a allowlist só com pedido do Lukas.

**Ferramentas externas ao npm (usadas no CI):**
- gitleaks 8.30.1 - baixado do release oficial no CI e conferido por SHA-256 (`GITLEAKS_SHA256` em `ci.yml`); mesma versão no hook de pre-commit.
- GitHub Actions fixadas por SHA de commit (`actions/checkout`, `actions/setup-node`).

## Configuration

**Environment:**
- Nenhum `.env` versionado. `.gitignore` ignora `.env*` e libera só `.env.example` (que ainda não existe).
- Chaves do Supabase local são as chaves padrão públicas da CLI. Os testes as leem em tempo de execução com `npx supabase status`; nunca ficam em arquivo.
- `supabase/config.toml` usa `env(NOME)` para segredos (ex.: `[studio] openai_api_key`, `[experimental]` com chaves S3, `auth.sms.twilio`). Esses valores não estão no repositório; só os nomes das variáveis.
- **PLANEJADO (Fase 3):** variáveis de ambiente do front (URL e chave `anon` do Supabase, chaves do Turnstile, `PUBLIC_APP_URL`), sempre sem `service_role` no navegador.

**Supabase (`supabase/config.toml`, estado atual):**
- `project_id = "mecusta-pro"` - só nomeia os containers locais.
- `[api]` - ligado; `schemas = ["public"]` (GraphQL fora, decisão D14); `max_rows = 1000`; `auto_expose_new_tables` não definido (comentado; o padrão de projeto novo é `true`, por isso a migration precisa dar grant explícito).
- `[db]` - porta 54322; `shadow_port` 54320; `major_version = 17`; pooler desligado; migrations ligadas; seed ligado (`./seed.sql`).
- `[auth]` - ligado; `enable_signup = false` (cadastro fechado, D8); `enable_anonymous_sign_ins = false`; `enable_manual_linking = false`; `minimum_password_length = 12` e `password_requirements = ""` (D9; teto real de 72 bytes do bcrypt); `jwt_expiry = 3600` (**PLANEJADO: 900 na Fase 3**, B4); `enable_refresh_token_rotation = true`; `refresh_token_reuse_interval = 10`; `site_url` local apontando para a porta 3000 do front.
- `[auth.email]` - `enabled = true` (login por e-mail e senha), `enable_confirmations = false`, `secure_password_change = true` (D9).
- `[auth.rate_limit]` - limites por IP (ex.: `sign_in_sign_ups = 30` a cada 5 min, `token_refresh = 150`).
- `[auth.captcha]` - comentado (**PLANEJADO: Turnstile na Fase 3**, a partir de 4 falhas de login, B2).
- `[auth.sms]` e `[auth.sms.twilio]` - desligados.
- `[auth.mfa]` - máximo de 10 fatores; TOTP e telefone desligados.
- Provedores OAuth (`[auth.external.*]`, Apple, Google, etc.) - todos desligados. Login é só e-mail e senha.
- `[realtime]`, `[storage]`, `[storage.s3_protocol]`, `[storage.vector]`, `[storage.analytics]`, `[edge_runtime]`, `[analytics]` - desligados (cada um com comentário de motivo).
- `[local_smtp]` (Mailpit) - desligado (D14). Ligar na Fase 3 quando houver recuperação de senha.
- `[studio]` - ligado, único painel de administração (acesso só por túnel SSH, ver INTEGRATIONS.md).
- `[experimental.pgdelta]` - ligado no arquivo (uso da CLI, sem efeito no app).

**Build e ferramentas:**
- `package.json` scripts: `db:start`, `db:stop`, `db:reset`, `db:test`, `test` (= `db:test` + `test:js`), `test:js` (`vitest run`), `test:cobertura`, `licencas`.
- `vitest.config.ts` - inclui `tests/**/*.test.ts`; `testTimeout` 20 s; `hookTimeout` 60 s.
- `.gitleaks.toml` - allowlist só das chaves públicas do Supabase local.
- `.gitignore` - ignora `node_modules/`, `dist/`, `.astro/`, `.wrangler/`, `coverage/`, `.claude/` (instalação do GSD), `supabase/.temp/`.

## Platform Requirements

**Desenvolvimento:**
- Linux (servidor de casa) com Docker e Node 24 (`.nvmrc`).
- Portas do Supabase local: 54320 a 54329 (shadow, API 54321, Postgres 54322, Studio 54323, Mailpit 54324, inspector 8083 do edge runtime quando ligado). Fechadas para a rede pelo firewall de `infra/dev/servidor/`; acesso de outro PC só por túnel SSH.
- Máquina de desenvolvimento do Lukas: também roda `npm run dev -- --host` na fase do front (Fase 3) para testar pela LAN.

**Produção (planejada):**
- Supabase Cloud (Postgres 17 + Auth + PostgREST), mesma configuração de `config.toml` refletida no painel da nuvem.
- Cloudflare Workers (front Astro SSR com adaptador Cloudflare) - **PLANEJADO (Fase 3)**.
- Deploy e `supabase db push` só com pedido explícito do Lukas.
- Antes do primeiro deploy: rodar `infra/producao/conferir-grants-nuvem.sql` na nuvem (os default privileges da nuvem liberam tudo, diferente do local).

---

*Stack analysis: 2026-12-03; atualização incremental: 2026-12-04*
