---
phase: 03-esqueleto-do-app-e-1o-deploy
plan: 01
subsystem: front
tags: [astro, cloudflare, svelte, tokens, contraste, fontes, licencas, playwright, ci, compilador]

requires:
  - phase: 02.1-correcoes-da-auditoria-010
    provides: banco com RLS e grants mínimos; suíte pgTAP + Vitest; CI com gitleaks, audit e licenças
provides:
  - esqueleto Astro 7.4.14 SSR + adaptador Cloudflare 14.4.10 + Svelte 5, rodando no workerd
  - src/config/marca.ts (fonte única da marca) e layout Base
  - src/styles/tokens.css gerado de tokens.json (npm run tokens), contraste AA testado, fontes hospedadas
  - allowlist de licenças com OFL-1.1 e sem GPL/AGPL (Q7, Q11)
  - compilador do Astro fixado em 0.5.2 e check no predev/prebuild (tarefa inserida)
  - Playwright com 6 projetos e job "App (build + e2e)" no CI
affects: [03-02, 03-03, 03-04, 03-05, 03-06, 03-07, 03-08]

actuals:
  tasks: 4
  commits: 10
plan_head_before: e8b5be8
plan_head_after: (o commit de docs deste plano)

tech-stack:
  added:
    - astro 7.4.14
    - "@astrojs/cloudflare 14.4.10"
    - "@astrojs/svelte 9.1.6"
    - svelte 5.60.2
    - "@fontsource/outfit 5.3.0"
    - "@fontsource/roboto 5.3.0"
    - wrangler 4.171.0
    - "@playwright/test 1.65.2"
  patterns:
    - "Tokens gerados (nunca editados à mão): um teste compara tokens.css com a saída do gerador"
    - "Processo filho para carregar binário nativo que pode morrer por sinal (SIGILL não é exceção)"
    - "webServer do Playwright compila e serve no workerd (astro preview --ignore-lock), o runtime da nuvem"

key-files:
  created:
    - astro.config.mjs
    - wrangler.jsonc
    - tsconfig.json
    - src/config/marca.ts
    - src/layouts/Base.astro
    - src/pages/index.astro
    - src/styles/tokens.css
    - src/styles/base.css
    - scripts/gerar-tokens.mjs
    - scripts/contraste.mjs
    - scripts/verificar-compilador.mjs
    - infra/dev/compilador-astro-wasm.sh
    - playwright.config.ts
    - tests/e2e/amostra.spec.ts
    - tests/integracao/app-no-ar.test.ts
    - tests/integracao/verificar-compilador.test.ts
    - tests/unidade/gerar-tokens.test.ts
    - tests/unidade/contraste.test.ts
    - tests/unidade/sem-valor-solto.test.ts
    - tests/unidade/verificar-compilador.test.ts
    - Claude-Outputs/achado-2026-12-04-cpu-sem-avx2-astro.md
    - Claude-Outputs/capturas/03-01/ (6 PNG)
  modified:
    - package.json
    - package-lock.json
    - .gitignore
    - .env.example
    - .github/workflows/ci.yml
    - scripts/verificar-licencas.mjs
    - tests/unidade/verificar-licencas.test.ts
    - CLAUDE.md
    - Claude-Outputs/CLAUDE.md
    - Claude-Outputs/DECISOES.md

key-decisions:
  - "Q7/Q11: OFL-1.1 entra na allowlist; GPL (todas) e AGPL saem, para proteger a dupla licença"
  - "Compilador do Astro fixado em 0.5.2 por overrides, Astro em 7.4.14 (decisão do Lukas, 2026-12-04); WASM só como plano B"
  - "Comparação visual: a referência é o job do CI (build no workerd); diferença só de pixel no servidor não é falha"
  - "Capturas da amostra versionadas em Claude-Outputs/capturas/03-01 (material do relatório 018)"

requirements-completed: [APP-01]
---

# 03-01: esqueleto do app, tokens, licenças e Playwright

Executado por executor do GSD (Tarefas 1 e 2) e retomado inline pelo orquestrador (Tarefa 2b inserida e Tarefa 3), sequencial,
sem worktree.

## O que foi feito

| Tarefa | Commits | Resultado |
|--------|---------|-----------|
| 1. Licenças (Q7, Q11) e esqueleto | `3f3732c`, `141566e`, `02dd8eb`, `37f780b` | allowlist com OFL-1.1 e sem GPL/AGPL (testes novos); Astro 7 + Cloudflare + Svelte; `marca.ts`; `app-no-ar` (build + `astro preview` no workerd: 200, `<title>` da marca, 404, sem Google Fonts nem Supabase no HTML) |
| 2. Tokens, contraste e fontes | `a7b8f27` | `tokens.css` gerado de `tokens.json`, teste de divergência; **todos os pares AA passaram** nos dois temas (o mais justo: `cta` sobre `card` escuro, 3,11:1, contorno); varredura de valor solto em `src/`; Outfit 600/700 e Roboto 400/500 via `@fontsource` |
| 2b. **Inserida:** compilador do Astro | `1c885ad`, `b927a83`, `d3147b8`, `dfb9d7f` | achado + DECISOES + armadilha; `overrides` de `@astrojs/compiler-rs` em 0.5.2; script WASM vira plano B; `scripts/verificar-compilador.mjs` no `predev`/`prebuild` (34 testes) |
| 3. Playwright e CI | `9cf9a3c` | 6 projetos (390/768/1366 x claro/escuro), 30 testes verdes; capturas; job "App (build + e2e)" no CI com actions por SHA |

### Por que a Tarefa 2b foi inserida

O `@astrojs/compiler-binding` 0.5.3 morre com SIGILL na CPU do servidor de dev, que não tem BMI2. As Tarefas 1 e 2 usaram um
contorno WASM, mas isso deixava local e CI com compiladores diferentes. O Lukas decidiu fixar a 0.5.2, que roda nativa em
qualquer x86-64, e manter o Astro em 7.4.14 por causa das correções de segurança. Isso põe o mesmo compilador em todo lugar. A
condição de saída está no DECISOES: quando sair a 0.5.4, remover o pino.

Provas:
- `npm ls` mostra a 0.5.2 nas duas cópias aninhadas.
- O build é nativo, com o `prebuild` OK.
- O check pegou o SIGILL **real** ao carregar o binário 0.5.3 antigo.
- Duas mutações no script deixaram os testes vermelhos.

## Desvios

- **`--ignore-lock` no `astro preview`:** o Astro 7 detecta que roda sob agente de IA e se desacopla do terminal. Sem o
  `--ignore-lock`, o teste de integração e o `webServer` do Playwright perdiam o servidor. Armadilha registrada no CLAUDE.md.
- **Chromium sem bibliotecas de sistema:** o Lukas rodou `sudo npx playwright install-deps chromium` (39 pacotes, lista no
  `--dry-run`). O Claude não rodou sudo.
- **Modelo da CPU no commit local `02dd8eb`:** ficou no histórico desse commit, mas os arquivos atuais usam marcador. O Lukas
  decidiu deixar como está (2026-12-04).

## Testes

| Suíte | Antes | Depois |
|-------|-------|--------|
| pgTAP | 27 arquivos / 800 | 27 / 800 |
| Vitest | 5 arquivos / 213 | 11 / 360 |
| Playwright | não havia | 1 arquivo / 30 (5 testes x 6 projetos) |

`npm run licencas` OK (inclui 2 pacotes OFL-1.1); `npm audit --audit-level=high` com 0 vulnerabilidades; gitleaks limpo em
todos os commits.

## Conceitos para estudar

- **SSR com adaptador:** o Astro gera um Worker, e o `workerd` é o mesmo runtime da Cloudflare, rodando local.
- **Design tokens como fonte única:** o arquivo gerado é conferido por teste, nunca editado à mão.
- **Contraste WCAG:** luminância relativa e as razões 4,5:1 (texto) e 3:1 (contorno, foco e ícone).
- **Licenças de software:**
  - copyleft forte (GPL/AGPL) contra fraco (LGPL/MPL) contra permissivas;
  - por que uma dependência GPL fecha a porta da dupla licença.
- **Níveis x86-64 (v1 a v4)**, sinais do Linux (SIGILL, `128 + sinal`) e `overrides` do npm.
- **Pirâmide de testes:** o E2E fica no topo e é caro, por isso só confere o que só o navegador vê (fonte carregada, foco,
  rolagem).

## Pendente

- CI verde no push da branch: o push só sai com pedido do Lukas.
- Comparação visual automática (`toHaveScreenshot`) e upload das capturas como artefato do CI: entram com os testes visuais do
  03-07.
