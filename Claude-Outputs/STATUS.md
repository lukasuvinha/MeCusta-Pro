# STATUS

> Resumo humano (para o Lukas e o Claude do chat). **Posição exata: `.planning/STATE.md`** (mantido pelo GSD desde 2026-12-02);
> fases e progresso: `.planning/ROADMAP.md`. Ver `006-gsd-instalacao-e-uso.md` §4 (fontes da verdade).

**Atualizado:** 2026-12-03 (auditoria 010 validada; Fase 2 concluída no GSD; plano da Fase 2.1 aprovado com ajuste no P1; N5 pendente)

- **Fase atual:** 2.1 — Correções da auditoria 010 (B3 + B5), **planejada e aprovada (P1 com ajuste: `º ª ’ – ! ? :` permitidos), NÃO executada**. 3 planos em
  `.planning/phases/02.1-correcoes-da-auditoria-010/`; a tabela "Decisões a confirmar" (P1–P5, N1–N4) fica no topo do
  `02.1-01-PLAN.md`. Relatório desta etapa: `011-validacao-auditoria-010-e-plano-fase2.1.md`.
- **Fase 2:** **concluída no GSD** em 2026-12-03 (`02-VERIFICATION.md`: passed 8/8; o verificador rodou `db reset` + `npm test`:
  pgTAP 688/688, Vitest 197/197, registro de correção = 0; 17 furos reabertos ficaram vermelhos). Os 2 avisos do GSD
  (sem `/gsd-validate-phase` e sem `/gsd-secure-phase`) ficam aceitos: você decidiu pular, a auditoria 010 cobriu. Auditoria `010` validada: B3/B5 → 2.1; B1, B2, B4 →
  Fase 3 (requisitos APP-05/06 e AUTH-01…07); I1, I2, I4 aceitos; I3 = você protege a `main`.
- **Mapa do código** (`.planning/codebase/`) atualizado com `/gsd-map-codebase` (carimbo `46a13da`).
- **Próximos passos (em ordem):** (1) você decide a **N5** (pares quase iguais `'`/`’` e `-`/`–` no nome único; DECISOES,
  Pendências); (2) `/gsd-execute-phase 02.1` com `GSD_SKIP_SCHEMA_CHECK=true`; (3) push **só com seu pedido** (esta etapa foi
  commitada em commits pequenos; nada enviado; os commits do 02-08/02-09 também continuam só locais); (4) **Fase 3**.
- **Túnel SSH:** agora só com a 54323 (Studio); a 54321 só durante teste de front (`infra/dev/servidor/README.md`, B1).
- **Pendências herdadas da Fase 2:** desfazer correção e aviso de impacto na tela (Fase 4); religar o `local_smtp` quando houver
  e-mail de convite; decisão a confirmar 10 (o dono `postgres` pode desligar os triggers do registro de correção).
- **Fase 1:** verificada. Auditoria `004` validada por você em 2026-12-02: A1–A10 corrigidos dentro da Fase 2; A11 → checklist
  de deploy da Fase 3; A12 só observar (`.planning/codebase/CONCERNS.md`); A13 → saída (Fase 3+ e CSV na Fase 8).
- **Fase 1.1:** absorvida pela Fase 2 (mesmas tabelas; evita retrabalho). Registro em ROADMAP, STATE e DECISOES.
- **Fase 1.2:** **mesclada na `main` pelo PR #1** (`2ca31d1`). CI verde no GitHub nos 3 últimos runs (PR, push da branch e merge na `main`).
  AGPL-3.0-only, `CONTRIBUTING.md` (PR externo só com CLA), integração pgTAP + Vitest, `npm test`, CI (`009`).
- **Hoje (2026-12-02), em ordem:** GSD instalado e integrado (`006`); repositório preparado e publicado por force push (`007`, `008`);
  Fase 1.2 executada (`009`) e mesclada; auditoria 004 validada; Fase 2 iniciada (commit `d2ef41a`); planos 02-01 a 02-09 aprovados e commitados.
- **Aprovado em 2026-12-02:** planos da Fase 2 com ajustes (OQ1: função do registro no schema `interno`, fora de `public`; OQ2: U+00AD e U+3164 recusados, e U+2800 também a partir de 2026-12-03; OQ6: smoke HTTP da Ana); `.claude/` fora do git; D4 (`categoria` só arquiva); D5 (FK `RESTRICT`); Node 24 no projeto;
  "servidor" no lugar do hostname. Detalhes: DECISOES.
- **Com você:** atualizar o Node do sistema para 24 (hoje 22); proteger a `main` (PR + CI verde; decidido por você em 2026-12-03, a fazer pelo GitHub) e decidir o Dependabot security updates (hoje desligado) — pendência no DECISOES; a branch local
  `backup/test-integracao-antes-fixup` já não existe e a remota `test/integracao` não aparece nas referências locais
  (em 2026-12-03; não conferido direto no GitHub).
- **Pendentes do T0 (firewall):** restart do Docker **não testado**; Studio pelo túnel SSH **não testado**.
- **Bloqueios:** nenhum. O Supabase local continua rodando.
- **Repositório:** `lukasuvinha/MeCusta-Pro`, **público desde 2026-12-02**, AGPL-3.0-only; histórico limpo **enviado** por force push
  (logo depois só a `main` existia, `008`; hoje também há `fase-2/multi-confeitaria`, até `e50cb77`). Ligados no GitHub (conferido
  em 2026-12-03): Secret scanning, Push protection e PR só de colaboradores ("Collaborators only"). PR externo só com CLA
  assinado (o CLA ainda não existe). `Claude-Outputs/` e `.planning/` públicos por decisão; `Claude-Outputs/` **de forma
  permanente** (DECISOES, 2026-12-03); `.claude/` ignorada.
- **Documentos:** `CLAUDE.md` (raiz, regras; espelho em `Claude-Outputs/CLAUDE.md`); `ESCOPO.md`, `DECISOES.md`, `STATUS.md`,
  `ROADMAP.md` (apontador) e `design-system/` em `Claude-Outputs/`; `.planning/` (GSD); firewall em `infra/dev/servidor/`.
