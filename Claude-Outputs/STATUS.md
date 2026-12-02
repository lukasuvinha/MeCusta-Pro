# STATUS

> Resumo humano (para o Lukas e o Claude do chat). **Posição exata: `.planning/STATE.md`** (mantido pelo GSD desde 2026-12-02);
> fases e progresso: `.planning/ROADMAP.md`. Ver `006-gsd-instalacao-e-uso.md` §4 (fontes da verdade).

**Atualizado:** 2026-12-02 (noite, depois do PR #1)

- **Fase atual:** 2 — Multi-confeitaria e segurança · **planejamento** na branch `fase-2/multi-confeitaria` (sem push).
  Pesquisa → plano → verificação do plano pelo GSD; **a execução só começa depois que você aprovar o plano.**
- **Fase 1:** verificada. Auditoria `004` validada por você em 2026-12-02: A1–A10 corrigidos dentro da Fase 2; A11 → checklist
  de deploy da Fase 3; A12 só observar (`.planning/codebase/CONCERNS.md`); A13 → saída (Fase 3+ e CSV na Fase 8).
- **Fase 1.1:** absorvida pela Fase 2 (mesmas tabelas; evita retrabalho). Registro em ROADMAP, STATE e DECISOES.
- **Fase 1.2:** **mesclada na `main` pelo PR #1** (`2ca31d1`). CI verde no GitHub nos 3 últimos runs (PR, push da branch e merge na `main`).
  AGPL-3.0-only, `CONTRIBUTING.md` (PR externo só com CLA), integração pgTAP + Vitest, `npm test`, CI (`009`).
- **Fim da Fase 2 (agendado):** auditoria-atacante e depois `/gsd-map-codebase` (mapa do código defasado desde a 1.2).
- **Hoje (2026-12-02), em ordem:** GSD instalado e integrado (`006`); repositório preparado e publicado por force push (`007`, `008`);
  Fase 1.2 executada (`009`) e mesclada; auditoria 004 validada; Fase 2 iniciada (commit `d2ef41a` na `fase-2/multi-confeitaria`).
- **Aprovado em 2026-12-02:** `.claude/` fora do git; D4 (`categoria` só arquiva); D5 (FK `RESTRICT`); Node 24 no projeto;
  "servidor" no lugar do hostname. Detalhes: DECISOES.
- **Com você:** aprovar o plano da Fase 2; atualizar o Node do sistema para 24 (hoje 22); apagar a branch local
  `backup/test-integracao-antes-fixup` e a remota `test/integracao` quando quiser (ainda existem); decidir "Collaborators only" para PRs;
  conferir se Secret scanning e Push protection estão ligados no GitHub (não verifiquei).
- **Pendentes do T0 (firewall):** restart do Docker **não testado**; Studio pelo túnel SSH **não testado**.
- **Bloqueios:** nenhum. O Supabase local continua rodando.
- **Repositório:** `lukasuvinha/MeCusta-Pro`; histórico limpo **enviado** por force push; só a `main` existe no GitHub (`008`); visibilidade pública ligada pelo Lukas à mão; `Claude-Outputs/` e `.planning/` públicos por decisão; `.claude/` ignorada.
- **Documentos:** `CLAUDE.md` (raiz, regras; espelho em `Claude-Outputs/CLAUDE.md`); `ESCOPO.md`, `DECISOES.md`, `STATUS.md`,
  `ROADMAP.md` (apontador) e `design-system/` em `Claude-Outputs/`; `.planning/` (GSD); firewall em `infra/dev/servidor/`.
