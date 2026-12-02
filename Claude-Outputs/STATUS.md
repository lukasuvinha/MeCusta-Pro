# STATUS

> Resumo humano (para o Lukas e o Claude do chat). **Posição exata: `.planning/STATE.md`** (mantido pelo GSD desde 2026-12-02);
> fases e progresso: `.planning/ROADMAP.md`. Ver `006-gsd-instalacao-e-uso.md` §4 (fontes da verdade).

**Atualizado:** 2026-12-02 (noite)

- **Fase atual:** 1 — Fundação do banco · **executada e verde** (193 testes); no GSD aparece como **"Needs Review"**: falta você
  validar a auditoria `004-auditoria-fase1.md` (A1–A13, nenhum corrigido).
- **Hoje (2026-12-02):**
  - commit da noite na `main` (`954238d`);
  - decisões da Fase 2 registradas (D4, D5, D9, D14 ajustadas; plano 005 atualizado com T4b e T5b) — commit `30a8ae7` na `chore/gsd`;
  - GSD 1.24.0 instalado local e integrado (onboard, mapa do código, `.planning/`), na branch `chore/gsd`, **sem merge e sem push**.
    Guia: `006-gsd-instalacao-e-uso.md`.
  - sessão nova: `/gsd-progress` e `/gsd-help` funcionando; hook de segredos bloqueia `cat`/Read de `.env` (testado);
    006 corrigido; decisões aprovadas registradas; Node 24 declarado (`.nvmrc` + `engines`); nome do servidor trocado por
    "servidor" em todos os arquivos versionados (`infra/dev/servidor/`); `README.md` criado. Commit na `chore/gsd`.
- **Repositório pronto para ser público** (`007`): histórico reescrito e varrido (limpo), dados pessoais → marcadores,
  gitleaks + hook de pre-commit. `chore/gsd` mesclada na `main` pelo Lukas e apagada. Publicado pela **opção A**
  (mesmo repositório, force push) em 2026-12-02; repo ainda **privado** (`008`).
- **Fase 1.2 executada** (`009`), branch `test/integracao`, 12 commits, **sem push**, histórico sem `coverage/`: AGPL-3.0-only, `CONTRIBUTING.md` (PR externo
  só com CLA), testes de integração (pgTAP 209, Vitest 129, validados por mutação), `npm test`, CI no GitHub Actions.
  Com você: push, apagar a branch local `backup/test-integracao-antes-fixup` depois de conferir, ver o CI verde, decidir "Collaborators only" para PRs.
- **Próximo passo (antigo, segue valendo depois da 1.2):** você deixa público e liga visibilidade, Secret scanning e Push protection → validar a auditoria → **Fase 1.1** (Etapa C, correções da
  auditoria; `/gsd-discuss-phase 1.1`) → **Fase 2** (entrada: plano 005 aprovado, já em `.planning/phases/02-.../02-CONTEXT.md`).
- **Aprovado em 2026-12-02:** `.claude/` fora do git; D4 (`categoria` só arquiva); D5 (FK `RESTRICT`); Node 24 no projeto;
  "servidor" no lugar do hostname. Detalhes: DECISOES.
- **Com você:** atualizar o Node do sistema para 24 (hoje 22); validar a auditoria 004; escolher A/B e publicar (`007` §9–§10).
- **Pendentes do T0 (firewall):** restart do Docker **não testado**; Studio pelo túnel SSH **não testado**.
- **Bloqueios:** nenhum. O Supabase local continua rodando.
- **Repositório:** `lukasuvinha/MeCusta-Pro`; histórico limpo **enviado** por force push; só a `main` existe no GitHub (`008`); visibilidade pública ligada pelo Lukas à mão; `Claude-Outputs/` e `.planning/` públicos por decisão; `.claude/` ignorada.
- **Documentos:** `CLAUDE.md` (raiz, regras; espelho em `Claude-Outputs/CLAUDE.md`); `ESCOPO.md`, `DECISOES.md`, `STATUS.md`,
  `ROADMAP.md` (apontador) e `design-system/` em `Claude-Outputs/`; `.planning/` (GSD); firewall em `infra/dev/servidor/`.
