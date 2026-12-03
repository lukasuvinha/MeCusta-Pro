---
last_mapped_commit: 30a8ae7599ebda5b9aa5726c5a26521006e17e6e
last_mapped_at: 2026-12-02
---
# Codebase Structure

**Analysis Date:** 2026-12-02

> **Nota de 2026-12-03:** este mapa é de 2026-12-02 (commit `30a8ae7`), anterior às Fases 1.2 e 2, e está defasado.
> O remapeamento completo (`/gsd-map-codebase`) fica para o fechamento da Fase 2. Até lá, só contradições factuais
> foram corrigidas à mão (marcadas com "2026-12-03").

## Directory Layout

```text
MeCusta-Pro/
├── CLAUDE.md                 # regras do projeto (fonte das REGRAS)
├── package.json              # Supabase CLI fixo + scripts db:*
├── supabase/
│   ├── config.toml           # serviços locais
│   ├── migrations/           # 7 migrations da Fase 1
│   ├── seed.sql              # planilha v1 + Confeitaria Teste B
│   └── tests/database/       # pgTAP: 26 arquivos, 688 asserções (2026-12-03; eram 10/193)
├── infra/dev/servidor/       # firewall v2 das portas 54320–54329 (cópia oficial)
├── Claude-Outputs/           # planejamento, decisões e relatórios numerados (material de estudo)
│   └── design-system/        # README + tokens.json (referência visual única)
├── .planning/                # artefatos do GSD (motor das fases)
└── .claude/                  # instalação local do GSD (não versionada)
```

## Directory Purposes

- **`supabase/migrations/`:** schema; nome `AAAAMMDDhhmmss_assunto.sql`; comentários em português explicando o porquê
- **`supabase/tests/database/`:** `00–09` estrutura/domínios, `10–19` uma tabela por arquivo, `50` views, `60` gabarito, `70` acesso
- **`infra/dev/servidor/`:** script + unit systemd + README (instalar, testar, desfazer)
- **`Claude-Outputs/`:** `NNN-*.md` (planos, relatórios, auditorias), `DECISOES.md`, `STATUS.md`, `ROADMAP.md`, `ESCOPO.md`, espelho do `CLAUDE.md`

## Key File Locations

**Entry Points:** `package.json` (scripts), `supabase/config.toml`
**Configuration:** `supabase/config.toml`, `.planning/config.json` (GSD)
**Core Logic:** `supabase/migrations/20261202014227_views_custo.sql` (cálculos)
**Testing:** `supabase/tests/database/60_gabarito.test.sql` (gabarito), `70_acesso.test.sql` (RLS)

## Naming Conventions

**Files:** migrations com timestamp do CLI; testes `NN_assunto.test.sql`
**SQL:** `snake_case`, singular (`receita`, `ingrediente_preco`), views `v_*`, índices `<tabela>_<propósito>`, constraints nomeadas
**Neutralidade de marca:** nenhum identificador com o nome do produto

## Where to Add New Code

- **Nova tabela/regra:** `npx supabase migration new <assunto> </dev/null` (sem o `</dev/null` o comando trava esperando stdin)
- **Novo teste:** novo arquivo em `supabase/tests/database/` com `plan(n)` próprio
- **Front (Fase 3):** `src/` (Astro), marca só em `src/config/marca.ts`, tokens em `src/styles/tokens.css`

## Special Directories

- **`Claude-Outputs/`:** versionado e público de forma permanente (DECISOES, 2026-12-03)
- **`.claude/`:** instalação do GSD (reinstalável com o comando do `006`); não versionada
- **`supabase/.temp/`, `supabase/.branches/`:** gerados pelo CLI, ignorados

---

*Structure analysis: 2026-12-02*
