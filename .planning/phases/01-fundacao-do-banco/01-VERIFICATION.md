---
phase: "01"
name: "fundacao-do-banco"
created: 2026-12-02
status: human_needed
imported: true
---

# Phase 1: Fundação do banco — Verification

## Goal-Backward Verification

**Phase Goal:** Banco com todas as tabelas de cadastro, regras no próprio banco e os números da planilha v1 conferidos por teste.

**Status:** human_needed — checagens automáticas OK; a fase só fecha depois que o Lukas validar a auditoria `004-auditoria-fase1.md`.

## Checks

Importado da seção 2 de `Claude-Outputs/004-fase1-etapa-b.md` (critérios do plano 001, seção 7).

| # | Requirement | Status | Evidence |
|---|------------|--------|----------|
| 1 | `db reset` do zero sem erro | ✓ | rodado de novo em 2026-12-02 antes do commit `1eed55d` |
| 2 | `test db` 100% verde, nada pulado | ✓ | `Files=10, Tests=193, Result: PASS` (2026-12-02) |
| 3 | RLS em toda tabela, `security_invoker` em toda view | ✓ | meta-testes `01_estrutura` (com checagem de mutação) |
| 4 | Gabarito confere com `round(x, 2)` | ✓ | `60_gabarito` |
| 5 | Nenhum nome de marca em identificador interno | ✓ | `grep` vazio em migrations/seed/testes |
| 6 | ROADMAP, DECISOES, STATUS, auditoria, aprendizado, relatório | ✓ | `Claude-Outputs/` |
| 7 | Nada commitado sem pedido | ✓ | commit `1eed55d` feito a pedido em 2026-12-02 |
| 8 | Auditoria validada pelo Lukas | ⏳ | **pendente** — A1–A13 aguardam validação; correções aprovadas vão para a Phase 1.1 |

## Result

Automated checks: 7 passed, 0 failed. Human verification needed: validação da auditoria (item 8).
