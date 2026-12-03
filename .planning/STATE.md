---
gsd_state_version: "1.0"
current_phase: 02
current_phase_name: Multi-confeitaria e segurança
status: executing
stopped_at: "Ondas 1-2 concluídas (02-01, 02-02); parado por contexto. Retomar: /gsd-execute-phase 2 em sessão nova (próximo: 02-03, onda 3)"
last_updated: "2026-12-03T14:27:06.703Z"
last_activity: 2026-12-03
last_activity_desc: 02-01 e 02-02 executados e verificados (npm test verde: pgTAP 291, Vitest 138); docs commitados
state_head: 646f56c82e2bc99452acc873a5a169b8400b6510
progress:
  total_phases: 10
  completed_phases: 2
  total_plans: 11
  completed_plans: 4
  percent: 20
---

<!-- STATE-MD-SCHEMA:END:frontmatter -->

# Project State

> **Fonte da verdade da POSIÇÃO ATUAL** (atualizada pelos comandos do GSD). `Claude-Outputs/STATUS.md` é o resumo humano e aponta para cá.

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-02)

**Core value:** Preço sugerido e lucro iguais aos da planilha v1, calculados no banco, com isolamento total entre confeitarias.
**Current focus:** Phase 02 — Multi-confeitaria e segurança

## Current Position

Phase: 02 (Multi-confeitaria e segurança) — EXECUTING
Plan: 3 of 9
Status: Ready to execute
Phase 1.2 mesclada na `main` (PR #1)
Last activity: 2026-12-03 — Phase 02 execution started

Progress: [██░░░░░░░░] 20% (Fases 0 e 1 concluídas; 1.2 de infraestrutura concluída; 1.1 absorvida)

## Performance Metrics

**Velocity:**
- Total plans completed: 1 (importado, executado antes do GSD)
- Average duration: -
- Total execution time: -

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 1 | 1 | - | - |

*Updated after each plan completion*
**Per-Plan Metrics:**

| Plan | Duration | Tasks | Files |
|------|----------|-------|-------|
| Phase 02 P01 | 9 min | 2 tasks | 6 files |
| Phase 02 P02 | 9 min | 2 tasks | 4 files |

## Accumulated Context

### Decisions

Fonte da verdade: `Claude-Outputs/DECISOES.md`. Recentes que afetam o próximo trabalho:

- [Phase 2]: D1–D16 aprovadas em 2026-12-02; D4, D5, D9, D14 ajustadas (ver `005-fase2-plano.md` §0)
- [Phase 2]: planos 02-01 a 02-09 aprovados em 2026-12-02: OQ1 (função do registro no schema `interno`, fora de public), OQ2 (U+00AD e U+3164 recusados, NBSP aceito; em 2026-12-03 U+2800 também passou a ser recusado), OQ6 (smoke HTTP "Ana logada lê a A")
- [Phase 1.1]: absorvida pela Phase 2 em 2026-12-02 (A1–A10 corrigidos lá; evita retrabalho nas mesmas tabelas)
- [Auditoria 004]: A11 → checklist de deploy da Fase 3; A12 observar (CONCERNS); A13 → saída na Fase 3+ e CSV na Fase 8
- [Processo]: GSD é o motor das fases; `CLAUDE.md` da raiz prevalece; `commit_docs: false`
- [Phase 02]: 02-01: schema tests (helpers criar_usuaria/autenticar_como/sair) criado fora de transação em 000-setup.sql persiste entre arquivos no CLI 3.2.0 (Suposição A1 confirmada)
- [Phase 02]: 02-01: FK com RESTRICT é reportada pelo Postgres como 23503 (não 23001); testes de RESTRICT esperam 23503
- [Phase 02]: 02-02: grants_base: anon sem nenhum privilégio, authenticated sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN, views só SELECT, default privileges fechados; service_role intocado — A1/A2/A7/A8 da auditoria 004; o RLS não cobre TRUNCATE nem LOCK, só o privilégio
- [Phase 02]: 02-02: meta A8 escopado às SECURITY DEFINER donas de postgres (qualquer schema), pois supabase_functions tem uma legítima executável pela API — o escopo literal 'qualquer schema' falharia por função gerenciada pelo Supabase
- [Phase 02]: 02-02: resíduo para a auditoria 02-09: custo_fixo e receita_ingrediente mantêm DELETE de tabela (D4) e seguem trancáveis por LOCK TABLE via conexão SQL direta como authenticated — PostgREST não expõe LOCK; LOCK ACCESS EXCLUSIVE no PG17 exige UPDATE/DELETE/TRUNCATE/MAINTAIN de tabela

### Pending Todos

- Próximo: `/gsd-execute-phase 2` em sessão nova (aberta pelo Lukas)
- Fim da Phase 2: `/gsd-map-codebase` (mapa defasado desde a 1.2; agendado pelo Lukas em 2026-12-02)
- Lukas: atualizar o Node do sistema para 24 (projeto já declara `.nvmrc` = 24 e `engines`)

### Blockers/Concerns

- Firewall do servidor: restart do Docker e Studio pelo túnel SSH ainda não testados
- Publicação: histórico limpo enviado por force push, só a `main` no GitHub (`Claude-Outputs/008`); falta o Lukas ligar visibilidade pública, Secret scanning e Push protection
- Projeto e GSD pedem Node ≥ 24; o servidor ainda tem Node 22 / npm 9.2 (funciona hoje, `npm install` vai avisar EBADENGINE)

## Deferred Items

None yet.

## Session Continuity

Last session: 2026-12-03T14:27:06.559Z
Stopped at: ondas 1 e 2 concluídas (02-01, 02-02); parado por limite de contexto, não por erro
Resume: `/gsd-execute-phase 2` em sessão nova; o GSD pula 02-01/02-02 (têm SUMMARY) e começa no 02-03
Resume notes: execução sequencial sem worktrees (um banco só); portão schema-drift pulado com `GSD_SKIP_SCHEMA_CHECK=true` (DECISOES 2026-12-03); um commit por tarefa com `npm test` verde, sem commit RED separado (CLAUDE.md prevalece sobre tdd.md)
Resume file: .planning/phases/02-multi-confeitaria-e-seguranca/02-02-SUMMARY.md
