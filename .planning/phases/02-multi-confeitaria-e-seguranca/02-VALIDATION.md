---
phase: "2"
slug: "multi-confeitaria-e-seguranca"
# status lifecycle: draft (seeded by plan-phase) → validated (set by validate-phase §6)
status: draft
nyquist_compliant: false
wave_0_complete: false
created: "2026-12-02"
---

# Phase 2 — Validation Strategy

> Contrato de validação da fase: como cada tarefa prova que está pronta durante a execução.
> Fonte: `02-RESEARCH.md` § Validation Architecture. A tabela por tarefa é preenchida depois que o plano existir.

---

## Test Infrastructure

| Property | Value |
|----------|-------|
| **Framework** | pgTAP (`npx supabase test db`, pg_prove 3.36) + Vitest 5.1.2 com `@supabase/supabase-js` 2.120.0 |
| **Config file** | `supabase/config.toml`, `vitest.config.ts` |
| **Quick run command** | `npx supabase db reset && npx supabase test db` (~5 s; 11 arquivos / 209 testes na entrada da fase) |
| **Full suite command** | `npm test` (= `npm run db:test && npm run test:js`) |
| **Estimated runtime** | ~15 segundos (banco ~5 s + Vitest ~6 s + reset) |

---

## Sampling Rate

- **After every task commit:** `npx supabase db reset && npx supabase test db`; e `npx vitest run tests/integracao/<arquivo tocado>.test.ts` se a tarefa mexeu em grants, policies ou config
- **After every plan wave:** `npm test`
- **Before `/gsd-verify-work`:** `npm test` verde + `npm run test:cobertura` + `npm audit` + `npm run licencas` + checklist de mutação (cada linha da tabela "achado → teste → furo" do RESEARCH vista vermelha e desfeita com `db reset`)
- **Max feedback latency:** 30 seconds (mudança de `config.toml` exige `npx supabase stop` + `start`, sem `--no-backup`, fora dessa conta)

---

## Per-Task Verification Map

| Task ID | Plan | Wave | Requirement | Threat Ref | Secure Behavior | Test Type | Automated Command | File Exists | Status |
|---------|------|------|-------------|------------|-----------------|-----------|-------------------|-------------|--------|
| (preencher após o plano) | | | | | | | | | ⬜ pending |

*Status: ⬜ pending · ✅ green · ❌ red · ⚠️ flaky*

---

## Wave 0 Requirements

- [ ] `supabase/tests/database/000-setup.sql` — helpers `tests.criar_usuaria`, `tests.autenticar_como`, `tests.sair` (D12); primeiro teste vermelho da fase
- [ ] Arquivos pgTAP novos (nomes sugeridos no RESEARCH): `15_membro`, `16_ingrediente_preco_correcao`, `71_grants`, `72_policies`, `73_ataque_isolamento`, `74_ataque_historico`, `76_gabarito_como_ana`
- [ ] `tests/integracao/configuracao.test.ts` (novo) e ajustes em `tests/integracao/acesso-sem-vinculo.test.ts`
- [ ] Nenhuma instalação de framework (pgTAP e Vitest já existem)

---

## Manual-Only Verifications

| Behavior | Requirement | Why Manual | Test Instructions |
|----------|-------------|------------|-------------------|
| Grants no Supabase Cloud iguais aos do local (A1/A2/A7) | SEC-AUD-01 | Nesta fase nada roda na nuvem (sem `db push`) | Roteiro SQL só de leitura escrito nesta fase; executar na Fase 3 antes do 1º `db push` |
| Cada teste de ataque fica vermelho com o furo aberto | SEC-AUD-01 | Mutação é aplicada à mão no banco local e desfeita com `db reset` | Seguir a tabela "achado → teste → furo de mutação" do RESEARCH; registrar no relatório |
| CI verde no GitHub | todos | Exige `git push`, que só o Lukas pede | Depois do push autorizado: `gh run list --limit 3` |

---

## Validation Sign-Off

- [ ] All tasks have `<automated>` verify or Wave 0 dependencies
- [ ] Sampling continuity: no 3 consecutive tasks without automated verify
- [ ] Wave 0 covers all MISSING references
- [ ] No watch-mode flags
- [ ] Feedback latency < 30s
- [ ] `nyquist_compliant: true` set in frontmatter

**Approval:** pending
