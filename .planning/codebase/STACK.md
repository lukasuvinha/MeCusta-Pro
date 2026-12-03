---
last_mapped_commit: 30a8ae7599ebda5b9aa5726c5a26521006e17e6e
last_mapped_at: 2026-12-02
---
# Technology Stack

**Analysis Date:** 2026-12-02

> **Nota de 2026-12-03:** este mapa é de 2026-12-02 (commit `30a8ae7`), anterior às Fases 1.2 e 2, e está defasado.
> O remapeamento completo (`/gsd-map-codebase`) fica para o fechamento da Fase 2. Até lá, só contradições factuais
> foram corrigidas à mão (marcadas com "2026-12-03").

> Mapa gerado pelo fluxo `/gsd-map-codebase` (modo sequencial). Fonte das regras do projeto: `CLAUDE.md` da raiz.
> Fonte das decisões: `Claude-Outputs/DECISOES.md`. Este arquivo descreve o que EXISTE hoje no repositório.

## Languages

**Primary:**
- SQL (PostgreSQL 17) — `supabase/migrations/*.sql`, `supabase/seed.sql`, `supabase/tests/database/*.test.sql`

**Secondary:**
- Bash — `infra/dev/servidor/supabase-local-firewall.sh`
- TOML — `supabase/config.toml`
- Ainda não existe código TypeScript/Astro/Svelte (front começa na Fase 3).

## Runtime

**Environment:**
- PostgreSQL 17 (Supabase local em Docker, `supabase/config.toml` → `[db] major_version = 17`)
- Node.js v22.22.1 no servidor (só para rodar o Supabase CLI via `npx`)

**Package Manager:**
- npm 9.2.0 — lockfile `package-lock.json` presente

## Frameworks

**Core:**
- Supabase (Postgres + PostgREST + GoTrue/Auth + Studio) — banco e Auth, mesma stack local e na nuvem

**Testing:**
- pgTAP — rodado por `npx supabase test db` (pg_prove num container)

**Build/Dev:**
- Supabase CLI `3.2.0` (fixado com `--save-exact` em `package.json`; há 3.5.0, reavaliar na Fase 3)

**Planejado (não instalado):** Astro SSR + ilhas Svelte, `@supabase/ssr`, adaptador Cloudflare, Playwright.
(2026-12-03: `@supabase/supabase-js` e Vitest já estão instalados como devDependencies desde a Fase 1.2.)

## Key Dependencies

**Critical:**
- `supabase` 3.2.0 (devDependency) — CLI que sobe a stack local, aplica migrations e roda os testes

## Configuration

**Environment:**
- Sem `.env` ainda; `.gitignore` já ignora `.env*` (exceto `.env.example`)
- Chaves locais do Supabase são as padrão públicas (`npx supabase status -o env`); nunca vão para arquivo versionado

**Build:**
- `supabase/config.toml` — serviços ligados/desligados (realtime, storage, edge_runtime e analytics desligados, cada um com comentário)
- `package.json` scripts: `db:start`, `db:stop`, `db:reset`, `db:test`

## Platform Requirements

**Development:**
- Servidor de desenvolvimento (Linux) com Docker; portas 54320–54329 fechadas para a rede pelo firewall de `infra/dev/servidor/`; acesso de outro PC só por túnel SSH

**Production:**
- Supabase Cloud + Cloudflare Workers (Fase 3+). `db push` e `wrangler deploy` só com pedido explícito.

---

*Stack analysis: 2026-12-02*
