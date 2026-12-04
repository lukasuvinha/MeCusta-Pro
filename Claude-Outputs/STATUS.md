# STATUS

> Resumo humano (para o Lukas e o Claude do chat). **Posição exata: `.planning/STATE.md`** (mantido pelo GSD desde 2026-12-02);
> fases e progresso: `.planning/ROADMAP.md`. Ver `006-gsd-instalacao-e-uso.md` §4 (fontes da verdade).

**Atualizado:** 2026-12-03 (Fase 2.1 concluída localmente; relatório 012 e auditoria 013 escritos; aguardam a sua validação)

- **Fase atual:** 2.1 — Correções da auditoria 010 (B3, B5 e N5), **concluída localmente** em 2026-12-03 (nada enviado ao GitHub, nada na nuvem).
  3 migrations novas (22 no total): `nome_curto_permitidos` (lista de permitidos + sem espaço duplo), `vigente_desde_finito_e_teto`
  (sem infinito; teto de 1 ano para a dona) e `nome_unico_equivalencia` (`’`/`'` e `–`/`-` contam como o mesmo nome). Suíte: pgTAP
  `Files=26, Tests=782, PASS`; Vitest 206 passed; registro de correção = 0; 9 mutações (M1 a M9) todas vistas vermelhas.
  Relatório: `012-fase2.1-correcoes-auditoria-010.md`. **Auditoria `013-auditoria-fase2.1.md`: feita, nada corrigido, aguarda a sua validação:** nenhum achado CRÍTICO, ALTO ou MÉDIO; 2 BAIXOS (C1: `arquivado_em` aceita infinito; C2: `lower()` do banco da nuvem não verificado) e 7 INFO.
  A verificação do GSD da fase (`/gsd-verify-work` ou o verificador) ainda não rodou.
- **Fase 2:** **concluída no GSD** em 2026-12-03 (`02-VERIFICATION.md`: passed 8/8; o verificador rodou `db reset` + `npm test`:
  pgTAP 688/688, Vitest 197/197, registro de correção = 0; 17 furos reabertos ficaram vermelhos). Os 2 avisos do GSD
  (sem `/gsd-validate-phase` e sem `/gsd-secure-phase`) ficam aceitos: você decidiu pular, a auditoria 010 cobriu. Auditoria `010` validada: B3/B5 → 2.1; B1, B2, B4 →
  Fase 3 (requisitos APP-05/06 e AUTH-01…07); I1, I2, I4 aceitos; I3 = você protege a `main`.
- **Mapa do código** (`.planning/codebase/`) atualizado com `/gsd-map-codebase` (carimbo `46a13da`).
- **Próximos passos (em ordem):** (1) você valida a **auditoria 013** (achados esperam a sua decisão; cada achado aprovado ganha primeiro
  um teste que reproduz o ataque, depois a correção); (2) a verificação do GSD da Fase 2.1; (3) push **só com seu pedido** (os commits da
  Fase 2.1 e do 02-08/02-09 continuam só locais); (4) **Fase 3**, com os itens novos do checklist de deploy: `server_encoding` = UTF8, `lower()`
  da nuvem convertendo maiúsculas acentuadas, nenhuma linha existente fora da lista de nomes nem com `vigente_desde` infinito (as
  migrations validam as linhas existentes e falhariam no 1º `db push`).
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
