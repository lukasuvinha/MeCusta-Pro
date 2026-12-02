# STATUS

> Resumo humano (para o Lukas e o Claude do chat). **Posição exata: `.planning/STATE.md`** (mantido pelo GSD desde 2026-12-02);
> fases e progresso: `.planning/ROADMAP.md`. Ver `006-gsd-instalacao-e-uso.md` §4 (fontes da verdade).

**Atualizado:** 2026-12-02 (dia)

- **Fase atual:** 1 — Fundação do banco · **executada e verde** (193 testes); no GSD aparece como **"Needs Review"**: falta você
  validar a auditoria `004-auditoria-fase1.md` (A1–A13, nenhum corrigido).
- **Hoje (2026-12-02):**
  - commit da noite na `main` (`1eed55d`);
  - decisões da Fase 2 registradas (D4, D5, D9, D14 ajustadas; plano 005 atualizado com T4b e T5b) — commit `4858c3b` na `chore/gsd`;
  - GSD 1.24.0 instalado local e integrado (onboard, mapa do código, `.planning/`), na branch `chore/gsd`, **sem merge e sem push**.
    Guia: `006-gsd-instalacao-e-uso.md`.
- **Próximo passo:** você e o Claude do chat revisam a branch `chore/gsd` → validar a auditoria → **Fase 1.1** (Etapa C, correções da
  auditoria; `/gsd-discuss-phase 1.1`) → **Fase 2** (entrada: plano 005 aprovado, já em `.planning/phases/02-.../02-CONTEXT.md`).
- **Decidir:** `.claude/` fora do git (proposta); `categoria` sem DELETE (D4); FK RESTRICT do registro de correções (D5);
  Node 24 pedido pelo GSD; hostname "servidor" nos documentos. Detalhes: DECISOES (Pendências) e `006` §8.
- **Pendentes do T0 (firewall):** restart do Docker **não testado**; Studio pelo túnel SSH **não testado**.
- **Bloqueios:** nenhum. O Supabase local continua rodando.
- **Repositório:** privado por enquanto; `Claude-Outputs/` e `.planning/` versionados; `.claude/` (instalação do GSD) ignorada.
- **Documentos:** `CLAUDE.md` (raiz, regras; espelho em `Claude-Outputs/CLAUDE.md`); `ESCOPO.md`, `DECISOES.md`, `STATUS.md`,
  `ROADMAP.md` (apontador) e `design-system/` em `Claude-Outputs/`; `.planning/` (GSD); firewall em `infra/dev/servidor/`.
