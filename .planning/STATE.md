---
gsd_state_version: "1.0"
current_phase: 02
current_phase_name: Multi-confeitaria e segurança
status: verifying
stopped_at: "02-09 concluído (verificação, relatório 010 e auditoria 010); a fase aguarda a verificação do orquestrador e a validação da auditoria pelo Lukas"
last_updated: "2026-12-03T18:22:50.811Z"
last_activity: 2026-12-03
last_activity_desc: "02-09 executado: suíte verde com banco recriado (pgTAP 688, Vitest 197), relatório 010 e auditoria 010 (sem CRÍTICO/ALTO); commits c54486c, c182720, 7309da1"
state_head: 7309da189f2f65b10475bc487c7db14c68a0fe34
progress:
  total_phases: 10
  completed_phases: 2
  total_plans: 11
  completed_plans: 11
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
Plan: 9 of 9
Status: Phase complete — ready for verification
Phase 1.2 mesclada na `main` (PR #1)
Last activity: 2026-12-03 — 02-09 concluído (relatório 010 e auditoria 010)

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
| Phase 02 P03 | 20 min | 2 tasks | 6 files |
| Phase 02 P04 | 25min | 2 tasks | 5 files |
| Phase 2 P05 | 30min | 2 tasks | 8 files |
| Phase 02 P06 | 70min | 3 tasks | 9 files |
| Phase 2 P07 | 45min | 2 tasks | 6 files |
| Phase 02 P08 | 40min | 2 tasks | 3 files |
| Phase 2 P09 | 30min | 3 tasks | 6 files |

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
- [Phase 02]: 02-03: confeitaria sem INSERT/DELETE para authenticated (D3) e UPDATE só em 5 colunas (D7); policy compara o próprio id com membro; categoria arquiva com índice único parcial (D4)
- [Phase 02]: 02-03: teste de 42501 de GRANT confere a mensagem 'permission denied for table ...', pois a policy também dá 42501; UPDATE permissivo sozinho não vaza (precisa do SELECT)
- [Phase 02]: 02-04: preço de ingrediente editável só em qtd_embalagem e preco_embalagem; vigente_desde e ingrediente_id estruturais; sem DELETE (D5, decisão 9)
- [Phase 02]: 02-04: categoria e receita só arquivam (sem DELETE); composição (receita_ingrediente) é a única com DELETE e só edita quantidade (D4)
- [Phase 2]: 02-05: custo_fixo apaga (nada aponta para ele) e produto so arquiva; produto.receita_id so no INSERT (decisao 9); meta-testes 72 e 78 vigiam policies, grants e isolamento de toda tabela futura
- [Phase 02]: 02-06: funcao SECURITY DEFINER do registro de correcao em schema interno (OQ1); imutabilidade por trigger; limite aceito: o dono postgres pode desligar o trigger (T-02-33)
- [Phase 2]: 02-07: nome_curto recusa NFD e invisíveis (U+00AD, 200B-200F, 2028-202F, 2060-206F, 2800, 3164, FEFF) no domínio; NBSP aceito e caracterizado
- [Phase 2]: 02-07: config.toml fecha cadastro (enable_signup=false), senha mínima 12 com teto de 72 bytes, reautenticação, GraphQL fora de [api] schemas, smtp/s3/vector desligados; cada serviço ligado com Ligado (D14)
- [Phase 02]: 02-08: RESULTADO_GERAL do roteiro da nuvem cobre só a parte 2 (a parte 1 tem RESULTADO_PARTE1); a parte 2 termina sem rollback explícito para a última linha impressa ser o resultado
- [Phase 02]: 02-08: mutação do plano em v_produto_preco não fica vermelha (as views de baixo são security_invoker e filtram pelo JOIN); substituída por mutações em v_custo_fixo_unitario e na cadeia de 3 views
- [Phase 2]: 02-09: auditoria de atacante sem achado CRITICO/ALTO (2 MEDIOS: pg-meta sem chave na API local e limite de login nao observado; 3 BAIXOS); nada corrigido, decisao do Lukas

### Pending Todos

- Próximo: Lukas valida a auditoria `Claude-Outputs/010-auditoria-fase2.md` (B1–B5) e pede o push dos commits do 02-08/02-09
- Fim da Phase 2: `/gsd-map-codebase` (mapa defasado desde a 1.2; agendado pelo Lukas em 2026-12-02)
- Lukas: atualizar o Node do sistema para 24 (projeto já declara `.nvmrc` = 24 e `engines`)

### Blockers/Concerns

- Firewall do servidor: restart do Docker e Studio pelo túnel SSH ainda não testados
- Publicação: resolvido. Repo público desde 2026-12-02 (`Claude-Outputs/008`); Secret scanning, Push protection e "Collaborators only" ligados (conferido em 2026-12-03). Em aberto (decisão do Lukas): proteção da `main` e Dependabot security updates, hoje desligados
- Projeto e GSD pedem Node ≥ 24; o servidor ainda tem Node 22 / npm 9.2 (funciona hoje, `npm install` vai avisar EBADENGINE)

## Deferred Items

None yet.

## Session Continuity

Last session: 2026-12-03T18:22:50.647Z
Stopped at: 02-09 concluído (9 de 9 planos); falta a verificação da fase pelo orquestrador e a validação da auditoria 010 pelo Lukas
Resume: verificar e fechar a Fase 2 (orquestrador); depois `/gsd-map-codebase` em sessão nova (critério 8 do ROADMAP)
Resume notes: execução sequencial sem worktrees (um banco só); portão schema-drift pulado com `GSD_SKIP_SCHEMA_CHECK=true` (DECISOES 2026-12-03); um commit por tarefa com `npm test` verde
Resume file: None
