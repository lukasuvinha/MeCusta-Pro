---
last_mapped_commit: b99b66afc75fcb934394e7ed8ff362ef90b47619
last_mapped_at: 2026-12-04
---
<!-- refreshed: 2026-12-04 (incremental, Fase 2.1) -->
---
last_mapped_commit: b99b66a
last_mapped_at: 2026-12-04
---
# Estrutura do Código

**Analysis Date:** 2026-12-04

## Directory Layout

```text
MeCusta-Pro/
├── CLAUDE.md                    # regras do projeto (fonte das REGRAS, prevalece sobre o GSD)
├── README.md, CONTRIBUTING.md, LICENSE   # vitrine e licença (AGPL-3.0-only)
├── package.json                 # scripts (db:*, test, test:js, licencas) e devDependencies
├── package-lock.json            # versões exatas (usar npm ci)
├── vitest.config.ts             # testes de API e unidade TS (include tests/**/*.test.ts)
├── .nvmrc, .gitignore, .gitleaks.toml
├── supabase/
│   ├── config.toml              # serviços locais; [api] schemas = ["public"]
│   ├── migrations/              # 23 migrations, timestamp do CLI (AAAAMMDDhhmmss_assunto.sql)
│   ├── seed.sql                 # planilha v1 (confeitaria do gabarito) + confeitaria de teste B
│   └── tests/database/          # pgTAP: 27 arquivos (000-setup + 26 testes)
├── tests/
│   ├── integracao/              # Vitest contra o Supabase local (HTTP real)
│   └── unidade/                 # Vitest sem banco (verificar-licencas, limpar)
├── scripts/
│   └── verificar-licencas.mjs   # guarda de licenças (npm run licencas)
├── infra/
│   ├── dev/servidor/            # firewall das portas do Supabase local (script, unit systemd, README)
│   ├── git-hooks/               # pre-commit (gitleaks) e README de instalação
│   └── producao/                # conferir-grants-nuvem.sql (roteiro somente leitura)
├── .github/
│   ├── workflows/ci.yml         # jobs: Segurança (gitleaks, audit, licenças) e Testes (pgTAP + Vitest)
│   └── pull_request_template.md
├── .planning/                   # artefatos do GSD (versionados)
│   ├── PROJECT.md, REQUIREMENTS.md, ROADMAP.md, STATE.md, config.json
│   ├── codebase/                # este mapa (ARCHITECTURE, STRUCTURE, STACK, ...)
│   ├── phases/                  # NN-nome/ por fase (planos, resumos, verificação)
│   └── onboarding/SUMMARY.md
├── Claude-Outputs/              # planejamento, decisões e relatórios numerados (público e versionado)
│   ├── CLAUDE.md                # espelho do CLAUDE.md da raiz (sempre idêntico)
│   ├── ESCOPO.md, ROADMAP.md, STATUS.md, DECISOES.md
│   ├── NNN-*.md                 # planos, relatórios e auditorias
│   └── design-system/           # README.md + tokens.json (referência visual única)
└── .claude/                     # instalação local do GSD (não versionada, no .gitignore)
```

Ainda não existem `src/` (Fase 3, Astro) e `src/config/marca.ts`, `src/styles/tokens.css` (também Fase 3).

## Directory Purposes

**`supabase/migrations/`:**
- Purpose: todo o schema, em ordem de timestamp. Cada arquivo é uma mudança e não se edita depois de aplicada em produção.
- Contains: SQL com comentários em português explicando o porquê e os conceitos.
- Key files (em ordem de aplicação):
  - `20261202013805_dominios_e_funcoes.sql`: domínios e trigger de troca de confeitaria
  - `20261202014003_confeitaria.sql`: tenant
  - `20261202014212_ingrediente.sql`: `ingrediente`, `ingrediente_preco`
  - `20261202014216_receita.sql`: `categoria`, `receita`, `receita_ingrediente`
  - `20261202014219_custo_fixo.sql`, `20261202014223_produto.sql`
  - `20261202014227_views_custo.sql`: as 4 views de cálculo
  - `20261203134702_membro.sql`: vínculo usuária-confeitaria (base do RLS)
  - `20261203134706_policies_ingrediente.sql`: primeira policy (modelo para as demais)
  - `20261203141925_grants_base.sql`: revogação dos grants padrão e default privileges
  - `20261203144801_categoria_arquivamento.sql`: arquivar categoria e índice parcial
  - `20261203145122_policies_confeitaria.sql`, `…150241_policies_ingrediente_preco.sql`, `…150827_policies_receitas.sql`, `…151720_policies_custo_fixo.sql`, `…151724_policies_produto.sql`
  - `20261203153101_vigente_desde_regra.sql`: regra de vigência de preço
  - `20261203153536_ingrediente_preco_correcao.sql`: log imutável, schema `interno`, view de impacto
  - `20261203154407_nome_curto_unicode.sql`: domínio `nome_curto` com NFC e sem invisíveis
  - `20261203232719_nome_curto_permitidos.sql`: lista de permitidos e sem espaço duplo no `nome_curto` (B3, Fase 2.1)
  - `20261203233154_vigente_desde_finito_e_teto.sql`: CHECK `isfinite(vigente_desde)` e teto de 1 ano no trigger (B5)
  - `20261203233647_nome_unico_equivalencia.sql`: os 5 índices de nome único recriados sobre `lower(translate(nome, ...))` (N5)
  - `20261204143559_arquivado_em_finito.sql`: CHECK `isfinite(arquivado_em)` nas 4 tabelas que arquivam (C1 da auditoria 013)

**`supabase/tests/database/`:**
- Purpose: pgTAP, rodado por `supabase test db` em ordem alfabética.
- Contains:
  - `000-setup.sql`: helpers de usuárias fictícias no schema `tests` (só no banco de teste, nunca em migration)
  - `00_dominios`, `01_estrutura`: domínios e meta-testes de estrutura (RLS ligado, view com `security_invoker`, trigger de imutabilidade)
  - `10_confeitaria` a `19_arquivado_em`: uma tabela ou regra por arquivo (`15_membro`, `16_ingrediente_preco_correcao`, `17_categoria_arquivamento`, `18_vigente_desde`, `19_arquivado_em`)
  - `50_views`, `60_gabarito`, `65_integracao`, `66_gabarito_como_ana`: cálculos, planilha v1, integração e gabarito com a usuária
  - `70_acesso`, `71_grants`, `72_policies`: acesso, privilégio e policies (meta-testes)
  - `73` a `79`: ataques por área (`73_ataque_ingrediente`, `74_ataque_confeitaria`, `75_ataque_ingrediente_preco`, `76_ataque_receitas`, `77_ataque_custos_e_produtos`, `78_ataque_isolamento`, `79_ataque_historico`)
- Note: o nome do arquivo segue `NN_assunto.test.sql`. Os de ataque ficam em `73` a `79`.

**`supabase/seed.sql`:**
- Purpose: carregar a planilha v1 (gabarito) e uma segunda confeitaria de teste, para `db reset`.
- Contains: `insert` em `confeitaria`, `ingrediente`, `ingrediente_preco`, `categoria`, `receita`, `receita_ingrediente`, `custo_fixo`, `produto`. A tabela `membro` não é semeada: o vínculo é criado pelos testes ou pelo admin.

**`tests/integracao/`:**
- Purpose: testar a API (PostgREST) com `supabase-js` e o JWT real.
- Contains: `ambiente.ts` (lê as chaves do `supabase status` em tempo de execução, recusa URL que não seja localhost e exporta o helper `limpar()`, que lança se um passo de limpeza falhar), `acesso-logado.test.ts`, `acesso-sem-vinculo.test.ts`, `configuracao.test.ts`.

**`tests/unidade/`:**
- Purpose: testes unitários de TS/JS, sem banco. `verificar-licencas.test.ts` e `limpar.test.ts` (helper `limpar()` com passos falsos).

**`scripts/`:**
- Purpose: utilitários do repositório. `verificar-licencas.mjs` reprova licença fora da allowlist (ver `CLAUDE.md`, "Armadilhas conhecidas").

**`infra/dev/servidor/`:**
- Purpose: firewall v2 do Supabase local (portas 54320–54329), com script, unit systemd e README (instalar, testar, desfazer). O README tem a instrução de túnel SSH.
- Generated: não. Committed: sim.

**`infra/producao/`:**
- Purpose: roteiro SQL somente leitura para conferir a nuvem antes do primeiro deploy (Parte 1 antes do `db push`, Parte 2 depois). Termina sem `rollback` de propósito.

**`infra/git-hooks/`:**
- Purpose: hook `pre-commit` com gitleaks no que está staged. Instalar uma vez por clone.

**`Claude-Outputs/`:**
- Purpose: material de estudo e trilha de auditoria. Versionado e público de forma permanente (DECISOES, 2026-12-03).
- Contains: `NNN-*.md` (planos, relatórios, auditorias), `DECISOES.md`, `STATUS.md`, `ESCOPO.md`, espelho do `CLAUDE.md`.

**`.planning/`:**
- Purpose: artefatos do GSD. `phases/` tem uma pasta por fase: `01-fundacao-do-banco`, `01.1-correcoes-da-auditoria-004`, `01.2-licenca-contribuicao-integracao-ci`, `02-multi-confeitaria-e-seguranca`, `02.1-correcoes-da-auditoria-010`.
- Fonte da verdade da posição: `.planning/STATE.md`. Das fases: `.planning/ROADMAP.md`.

## Key File Locations

**Entry Points:**
- `package.json`: scripts `db:start`, `db:reset`, `db:test`, `test`, `test:js`, `test:cobertura`, `licencas`
- `supabase/config.toml`: serviços locais e schema exposto (`[api] schemas`)

**Configuration:**
- `supabase/config.toml`: configuração do Supabase local (auth, api, db, rede). Mudança aqui exige `stop` e `start`.
- `vitest.config.ts`: `fileParallelism: false` (um arquivo de API por vez, no mesmo banco)
- `.gitleaks.toml`: allowlist só das chaves públicas do Supabase local
- `.planning/config.json`: configuração do GSD (`commit_docs: false`, sem branch por fase)
- `.github/workflows/ci.yml`: pipeline (gitleaks, `npm audit --audit-level=high`, licenças, pgTAP + Vitest com cobertura)

**Core Logic (banco):**
- `supabase/migrations/20261203134702_membro.sql`: vínculo e base do RLS
- `supabase/migrations/20261203153536_ingrediente_preco_correcao.sql`: log imutável e `interno`
- `supabase/migrations/20261202014227_views_custo.sql`: cálculos

**Testing:**
- `supabase/tests/database/60_gabarito.test.sql`: números da planilha v1
- `supabase/tests/database/70_acesso.test.sql`, `71_grants.test.sql`, `72_policies.test.sql`: acesso
- `supabase/tests/database/78_ataque_isolamento.test.sql`: isolamento entre confeitarias
- `tests/integracao/ambiente.ts`: trava de segurança dos testes de API e helper `limpar()`
- `supabase/tests/database/00_dominios.test.sql`: domínios, inclusive as 5 constraints do `nome_curto` com a mensagem exata

## Naming Conventions

**Arquivos:**
- Migrations: `AAAAMMDDhhmmss_assunto.sql`, gerado por `npx supabase migration new <assunto>`. Assunto em `snake_case`, sem o nome da marca.
- Testes pgTAP: `NN_assunto.test.sql` (dezena = área: 0 domínio/estrutura, 1 tabela, 5 views, 6 gabarito, 7 acesso e ataque)
- Testes Vitest: `assunto.test.ts`, em `tests/integracao/` ou `tests/unidade/`
- Scripts: `kebab-case` em português (`verificar-licencas.mjs`, `conferir-grants-nuvem.sql`, `supabase-local-firewall.sh`)
- Relatórios: `NNN-assunto.md` em `Claude-Outputs/` (numeração sequencial, sem pular)

**SQL:**
- Tabelas, colunas e funções: `snake_case`, singular (`receita`, `ingrediente_preco`, `membro`)
- Views: prefixo `v_` (`v_produto_preco`, `v_ingrediente_impacto`)
- Índices: `<tabela>_<propósito>` (`membro_user_idx`), únicos com `_nome_unico` ou `_nome_unico_ativo`
- Constraints nomeadas: `<tabela>_<regra>` (`membro_papel_valido`, `nome_curto_nfc`, `ingrediente_preco_vigente_finito`, `produto_arquivado_em_finito`)
- Triggers: `<tabela>_<acao>` (`ingrediente_preco_registra_correcao`, `membro_confeitaria_imutavel`)
- Policies: `<tabela>_<operacao>` (`ingrediente_select`, `membro_select_proprio`)
- Schema interno: `interno` (fora de `public`)

**Diretórios:**
- Código do repositório: minúsculas, sem acento (`supabase`, `tests`, `infra`, `scripts`)
- Pastas de fase: `NN-nome-em-kebab-case`, com decimal para inserções urgentes (`02.1-correcoes-da-auditoria-010`)

**Neutralidade de marca:** nenhum identificador (tabela, função, schema, pasta, variável, chave de ambiente) leva o nome do produto. O nome mora só em `src/config/marca.ts` (Fase 3).

## Where to Add New Code

**Nova tabela de negócio:**
- Migration: `npx supabase migration new <assunto> </dev/null` (o `</dev/null` evita o travamento do comando esperando stdin)
- Na mesma migration: `enable row level security`, `revoke all` na tabela, `grant` por coluna, policies `to authenticated` com `membro`, trigger `*_confeitaria_imutavel`
- Se tiver nome: coluna `nome_curto` e índice único sobre `(confeitaria_id, lower(translate(nome, U&'\2019\2013', '''-')))` (parcial `where arquivado_em is null` se arquivar). Se arquivar: `check (isfinite(arquivado_em))` nomeado `<tabela>_arquivado_em_finito`. Coluna `timestamptz` que a usuária escreve: idem
- Testes: `supabase/tests/database/NN_<tabela>.test.sql` (regra), `NN_ataque_<area>.test.sql` (ataque)
- Entrada nos meta-testes `01_estrutura`, `71_grants` e `72_policies`

**Nova view de cálculo:**
- Migration: `create view public.v_... with (security_invoker = true)`. Pela regra do `CLAUDE.md`, o grant `select` para `authenticated` vai na migration que cria a view; hoje os das 4 views de custo estão em `supabase/migrations/20261203141925_grants_base.sql`, e a regra vale para as próximas.
- Testes: `supabase/tests/database/50_views.test.sql` (números) e `60_gabarito.test.sql` (se for número da planilha)

**Nova regra de negócio no banco:**
- Constraint ou trigger na migration da tabela. Função de trigger em `public` só se for regra geral (como `impedir_troca_de_confeitaria()`); função privilegiada fica em `interno`.
- Sem EXECUTE para `anon`/`authenticated` (`revoke execute`).

**Novo teste de banco:**
- Arquivo novo em `supabase/tests/database/` com `select plan(n)` próprio e `begin ... rollback`
- Ataque: alvo criado pelo próprio teste (nunca linha do seed, que tem dependentes e bate em constraint antes da regra de segurança)

**Novo teste de API ou unidade:**
- `tests/integracao/<assunto>.test.ts` ou `tests/unidade/<assunto>.test.ts`. Usar `ambiente.ts` para as chaves e `limpar()` em todo `afterAll` que apaga dados.

**Front-end (Fase 3):**
- Código: `src/` (Astro SSR com ilhas Svelte, ainda não existe)
- Marca: `src/config/marca.ts` (fonte única do nome)
- Tokens: `src/styles/tokens.css`, a partir de `Claude-Outputs/design-system/tokens.json`
- Componentes: `src/components/` (próprios, sem biblioteca de UI pronta)

**Utilitários:**
- Scripts de repositório: `scripts/`
- SQL de conferência para a nuvem: `infra/producao/`

## Special Directories

**`supabase/.temp/`, `supabase/.branches/`:**
- Purpose: estado local do Supabase CLI (link com a nuvem)
- Generated: sim. Committed: não (no `.gitignore`)

**`.claude/`:**
- Purpose: instalação local do GSD (~880 arquivos de terceiros)
- Generated: sim. Committed: não (no `.gitignore`)

**`node_modules/`:**
- Generated: sim. Committed: não.

**`Claude-Outputs/`:**
- Purpose: relatórios e decisões
- Generated: não (escrito à mão pelo agente e pelo Lukas). Committed: sim, permanentemente.

**`.planning/codebase/`:**
- Purpose: mapas de código para os comandos do GSD (`/gsd-plan-phase`, `/gsd-execute-phase`)
- Generated: sim, por `/gsd-map-codebase`. Committed: sim.

---

*Structure analysis: 2026-12-03; atualização incremental: 2026-12-04*
