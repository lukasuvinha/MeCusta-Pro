---
last_mapped_commit: 30a8ae7599ebda5b9aa5726c5a26521006e17e6e
last_mapped_at: 2026-12-02
---
# External Integrations

**Analysis Date:** 2026-12-02

> **Nota de 2026-12-03:** este mapa é de 2026-12-02 (commit `30a8ae7`), anterior às Fases 1.2 e 2, e está defasado.
> O remapeamento completo (`/gsd-map-codebase`) fica para o fechamento da Fase 2. Até lá, só contradições factuais
> foram corrigidas à mão (marcadas com "2026-12-03").

## APIs & External Services

- **PostgREST (API REST do Supabase)** — porta local 54321. Hoje `anon` e `authenticated` não leem nada (RLS ligado sem policies);
  verificado por `curl` (GET → `[]`, POST → 42501). Schemas expostos: `public`, `graphql_public`.
- **GraphQL (`/graphql/v1`)** — ligado por padrão via `graphql_public`; **decidido desligar** na Fase 2 (D14).

## Data Storage

**Databases:**
- PostgreSQL 17 local (`supabase_db_mecusta-pro`, porta 54322)
  - Conexão: credenciais padrão públicas do Supabase CLI (só dados fictícios no servidor)
  - Cliente: nenhum ainda; o front usará `supabase-js` com o token da usuária (não Hyperdrive)

**File Storage:**
- Desligado (`[storage] enabled = false`)

**Caching:**
- Nenhum

## Authentication & Identity

**Auth Provider:**
- Supabase Auth (GoTrue v2.198.0 local)
  - Hoje: `enable_signup = true`, senha mínima 6 (defaults) — **Fase 2 muda** para cadastro fechado, senha 12 sem regra de tipos
  - Teto real de senha: 72 bytes (bcrypt), medido em 2026-12-02
  - `auth.users` vazio (nenhuma usuária no seed ainda)

## Monitoring & Observability

**Error Tracking:** nenhum
**Logs:** logs dos containers Docker (`docker logs supabase_db_mecusta-pro`)

## CI/CD & Deployment

**Hosting:** nenhum ainda (produção prevista: Supabase Cloud + Cloudflare Workers)
**CI Pipeline:** GitHub Actions (`.github/workflows/ci.yml`, desde a Fase 1.2; 2026-12-03) roda a suíte a cada push

## Environment Configuration

**Required env vars:** nenhuma até a Fase 3
**Secrets location:** produção → `.env`/secrets (gitignored); local → chaves padrão do CLI, lidas com `npx supabase status -o env`

## Webhooks & Callbacks

**Incoming:** nenhum
**Outgoing:** nenhum

**Local SMTP (Mailpit, porta 54324):** ligado por padrão (`[local_smtp]`), sem uso até a Fase 3 (e-mails do Auth).

---

*Integration audit: 2026-12-02*
