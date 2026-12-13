---
gsd_state_version: "1.0"
current_phase: 03
current_phase_name: Esqueleto do app + 1º deploy
status: executing
stopped_at: Completed 03-07-PLAN.md
last_updated: "2026-12-05T15:36:51.889Z"
last_activity: 2026-12-04
last_activity_desc: Phase 03 execution started
state_head: 0a1c75e6d0654af33a249bea45c3d6bdd301c6ed
progress:
  total_phases: 11
  completed_phases: 4
  total_plans: 24
  completed_plans: 22
  percent: 36
---

<!-- STATE-MD-SCHEMA:END:frontmatter -->

# Project State

> **Fonte da verdade da POSIÇÃO ATUAL** (atualizada pelos comandos do GSD). `Claude-Outputs/STATUS.md` é o resumo humano e aponta para cá.

## Project Reference

See: .planning/PROJECT.md (updated 2026-12-04)

**Core value:** Preço sugerido e lucro iguais aos da planilha v1, calculados no banco, com isolamento total entre confeitarias.
**Current focus:** Phase 03.1 — Correções da auditoria 019 (inserida antes do 03-09)

## Current Position

Phase: 03.1 (Correções da auditoria 019) — EXECUTING. A Phase 03 fica em 8/9 (03-09 depois da 3.1)
Plan: 10 of 11 (07 a 11 = correções da 022, plano 023 aprovado pelo Lukas em 2026-12-11; 03.1-01 em `cd12102`; 03.1-02 a 03.1-06 em 2026-12-11; plano aprovado pelo Lukas em 2026-12-05, P1 a P10 + acréscimo no P2)
Status: Em execução. CI verde de novo em 2026-12-11 (relatório 020: Mailpit e Chromium no runner). O Lukas autorizou seguir do 03.1-02 ao 03.1-06 sem parar entre planos, fechando na auditoria 022. Auditoria 022 validada em 2026-12-11: correções nos planos 07 a 11 (023). 03.1-07 concluído (A1/A2: CAPTCHA recusado não conta). 03.1-08 concluído (A1/A4: teto em dois níveis, teto duro 300 000; alerta de teto sempre). Push até o 08 em 2026-12-12 a pedido do Lukas; o CI desse push caiu num helper de teste (JSON do CLI sob agente), corrigido em e677c2d. 03.1-09 concluído (A1/A3: limite por IP em níveis nas 3 rotas). Push até o 09 em 2026-12-13 a pedido do Lukas, CI verde (run 49121270841). 03.1-10 concluído (A3/A5/D8: contador da senha atual, código de reautenticação, signOut global na recuperação). Próximo: 03.1-11
Escopo desta execução: 03.1-02 a 03.1-06, sequencial, commits locais (push só com pedido do Lukas), parando na auditoria 022. Parar também antes de merge na main, deploy, nuvem ou passo irreversível, e antes da Fase 4 (Q1 a Q12)
Phase 1.2 mesclada na `main` (PR #1); Fases 2 e 2.1 mescladas pela PR #2 em 2026-12-04
Last activity: 2026-12-05 — auditoria 019 validada; Phase 3.1 planejada e aprovada

Progress: [████░░░░░░] 36% (Fases 0, 1, 2 e 2.1 concluídas; 1.2 de infraestrutura concluída; 1.1 absorvida)

## Performance Metrics

**Velocity:**
- Total plans completed: 14 (importado, executado antes do GSD)
- Average duration: -
- Total execution time: -

**By Phase:**

| Phase | Plans | Total | Avg/Plan |
|-------|-------|-------|----------|
| 1 | 1 | - | - |
| 2 | 9 | - | - |
| 02.1 | 4 | - | - |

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
| Phase 02.1 P01 | 30min | 3 tasks | 10 files |
| Phase 02.1 P02 | 8min | 2 tasks | 4 files |
| Phase 02.1 P03 | n/c | 2 tasks | 3 files |
| Phase 02.1 P04 | n/c | 3 tasks | 16 files |
| Phase 03 P04 | 40min | 2 tasks | 35 files |
| Phase 03 P05 | 10h | 2 tasks | 40 files |
| Phase 03 P06 | sessão longa (várias horas, com compactação de contexto) | 2 tasks | 40 files |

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
- [Phase 02.1]: P1 aprovada com ajuste: º ª ’ – ! ? : entram na lista de permitidos do nome_curto; ° x e ÷ ficam fora; NBSP recusado (P4)
- [Phase 02.1]: N5: índice único de nome nas 5 tabelas sobre lower(translate(nome, U+2019 e U+2013 para apóstrofo e hífen)); o texto digitado é guardado sem troca
- [Phase 02.1]: B5: infinito barrado por CHECK para todos os papeis; teto de 1 ano so para authenticated no trigger INVOKER (now() nao cabe em CHECK)
- [Phase 02.1]: C1 (auditoria 013): arquivado_em com CHECK isfinite nas 4 tabelas que arquivam, para todos os papéis; sem teto de data (decisão de 2026-12-04)
- [Phase 03]: 03-04: widget do Turnstile implícito (div data-*), sem ilha Svelte nem hash na CSP; CSP com Turnstile só em /entrar
- [Phase 03]: 03-04: rate limit do Worker 20 POSTs/min por IP; login falha fechada (503) se segredo, binding ou RPC do contador faltarem; token ausente e captcha_failed não contam como falha de senha
- [Phase 03]: 03-05: aviso de login opção B (aviso à dona só após login certo; alerta ao administrador no teto, sem consultar existência da conta)
- [Phase 03]: 03-06: aal2 exigido no banco por policy restritiva em toda tabela de dados; contador de códigos TOTP por auth.uid() sem parâmetro; sem Turnstile na tela do código; até 2 aparelhos; QR do Auth refeito como SVG próprio em <img>

### Pending Todos

- 2026-12-05: auditoria 019 validada (DECISOES). Fase 3.1 corrige F1, F2, F3, F4, F8, F10, F12, F13; F5, F6, F14 vão ao 03-09; F9, F11, F15 aceitos; F7 o Lukas confere de outro PC; passkey vira a 3.2
- 03-09 (deploy) pendente de Q5 (provedor de e-mail), Q6 (domínio) e de pedido explícito para `db push` e `wrangler deploy`
- Pino do compilador do Astro em 0.5.2 (`overrides`). Condição de saída: quando sair o `@astrojs/compiler-binding` 0.5.4, remover o pino, `npm install`, confirmar `scripts/verificar-compilador.mjs` com saída 0 no servidor, `npm run build`, comparar o `dist/` com `ASTRO_KEY` fixa e aposentar o script WASM (DECISOES, 2026-12-04)
- Depois do 1º push (só com pedido): CI verde (fecha o AUTH-02) e baseline visual gerada no CI
- 2026-12-04: auditoria 013 e revisão de código validadas pelo Lukas; plano 02.1-04 executado (C1: CHECK isfinite em arquivado_em nas 4 tabelas; WR-01, IN-01 a IN-03 corrigidos; C2 no checklist de deploy da Fase 3); verificação passed 12/12; Fase 2.1 fechada com `phase.complete`. validate/secure pulados por decisão (a 013 cobre)
- Feito em 2026-12-03: auditoria 010 validada (DECISOES); `/gsd-map-codebase` (carimbo 46a13da); Phase 2 fechada no GSD
- Phase 2 fechou com 2 avisos do GSD (sem `/gsd-validate-phase` e sem `/gsd-secure-phase`): pulados por decisão do Lukas em 2026-12-03 (a auditoria 010 cobriu)
- Push dos commits do 02-08/02-09 e desta etapa: só com pedido do Lukas
- Lukas: atualizar o Node do sistema para 24 (projeto já declara `.nvmrc` = 24 e `engines`)

### Blockers/Concerns

- Firewall do servidor: restart do Docker e Studio pelo túnel SSH ainda não testados
- Publicação: resolvido. Repo público desde 2026-12-02 (`Claude-Outputs/008`); Secret scanning, Push protection e "Collaborators only" ligados (conferido em 2026-12-03). Em aberto (decisão do Lukas): proteção da `main` e Dependabot security updates, hoje desligados
- Projeto e GSD pedem Node ≥ 24; o servidor ainda tem Node 22 / npm 9.2 (funciona hoje, `npm install` vai avisar EBADENGINE)

## Deferred Items

None yet.

## Session Continuity

Last session: 2026-12-05T15:36:51.631Z
Stopped at: Completed 03-07-PLAN.md
Resume: Fase 3.1, 03.1-10 concluído; executar 03.1-11 (verificação do zero duas vezes, reproduções A1 a A5 da 022, relatório 024 e auditoria de atacante 025; PARAR na 025 para o Lukas validar) (plano em Claude-Outputs/023-fase3.1-plano-correcoes-022.md). Commits locais; push só com pedido. Suíte de conferência sem as variáveis de agente (`env -u CLAUDECODE -u AI_AGENT -u CLAUDE_CODE_ENTRYPOINT npm test`). Não começar 03-09 nem Fase 4. Rodar com o Node 24 (`export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"`).
Resume notes: execução sequencial sem worktrees (um banco só); portão schema-drift pulado com `GSD_SKIP_SCHEMA_CHECK=true` (DECISOES 2026-12-03); um commit por tarefa com `npm test` verde
Resume file: None
