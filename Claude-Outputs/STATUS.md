# STATUS

> Resumo humano (para o Lukas e o Claude do chat). **Posição exata: `.planning/STATE.md`** (mantido pelo GSD desde 2026-12-02);
> fases e progresso: `.planning/ROADMAP.md`. Ver `006-gsd-instalacao-e-uso.md` §4 (fontes da verdade).

**Atualizado:** 2026-12-11. **Fase 3.1 executada (planos 01 a 06) e AGUARDANDO A SUA VALIDAÇÃO da auditoria `022`.**

- **Correções:** os 8 achados da 019 aprovados para a 3.1 (F1, F2, F3, F4, F8, F10, F12, F13) foram corrigidos com teste do
  ataque e mutação; os comandos da 019 refeitos dão o resultado certo.
- **Suíte do zero, duas vezes:** pgTAP 1121, Vitest 1008, Playwright 378 (antes: 1042, 890, 372). Relatório: `021`.
- **Auditoria `022`: 1 ALTA, 2 MÉDIAS, 4 BAIXAS, 1 INFO. Nada corrigido.**
  - A1: com token de CAPTCHA falso, o teto global derruba o login de todo mundo em ~4 min.
  - A3: força bruta na senha atual com sessão roubada.
  - A fase não fecha sem a sua decisão sobre o A1 (perguntas na seção 7 da 022).
- **GitHub:** a branch está em `12e0692` (correção do CI do `020`, CI verde). **Os commits da 3.1 (`fa307ca` a este) estão só
  locais:** o push espera o seu pedido.
- **Não começou:** 03-09 (nuvem) e Fase 4 (Q1 a Q12).

Antes, em 2026-12-10. **CI consertado localmente (relatório `020`):** o job de testes falhava desde o `3565c68` por falta do Mailpit e do Chromium no runner, sem bug no app; `ci.yml` corrigido e 2 testes vigiam o descompasso. Suíte local verde (pgTAP 1066, Vitest 902). **Aguarda o seu ok no diff para commit e push.** Antes, em 2026-12-05, noite: **Fase 3.1 (correções da 019) em execução: 03.1-01 (F1) concluído em `cd12102`, pausado para você conferir o uso; retomar pelo 03.1-02.** Antes, no mesmo dia: (Fase 3 em execução: planos 03-01 a 03-07 concluídos; **03-08 entregue e aguardando a sua validação**: `018` (relatório da fase), `019` (auditoria de atacante: 1 ALTA, 6 MÉDIAS, 7 BAIXAS, 1 INFO, nada corrigido) e `.planning/phases/03-esqueleto-do-app-e-1o-deploy/03-VERIFICATION.md`. Medido do zero: pgTAP 1042, Vitest 890, Playwright 372, tudo verde. **03-09 (nuvem) não começou**: depende de Q5, Q6 e de pedido seu. Nada enviado ao GitHub.)

> Histórico abaixo (atualizado em 2026-12-04, antes da Fase 3):

**Atualizado:** 2026-12-04 (Fase 2.1 **concluída no GSD** e aprovada; **PR #2 aberta** com as Fases 2 e 2.1, CI verde, aguardando o seu merge; relatório 015)

- **Fase atual:** 3 — Esqueleto do app + 1º deploy, **a planejar**.
- **Fase 2.1:** **concluída no GSD** em 2026-12-04 (`02.1-VERIFICATION.md`: passed 12/12). 4 planos; 4 migrations novas (23 no total):
  `nome_curto_permitidos` (B3), `vigente_desde_finito_e_teto` (B5), `nome_unico_equivalencia` (N5) e `arquivado_em_finito` (C1 da 013:
  CHECK `isfinite` em `arquivado_em` de ingrediente, categoria, receita e produto). Suíte: pgTAP `Files=27, Tests=800, PASS`; Vitest
  213 passed; registro de correção = 0; mutações M1 a M17 vistas vermelhas. Revisão de código: WR-01, IN-01, IN-02 (helper `limpar()`
  que falha alto) e IN-03 corrigidos. C2 (locale/encoding da nuvem) está no checklist de deploy da Fase 3. `/gsd-validate-phase` e
  `/gsd-secure-phase` pulados por sua decisão (a 013 cobre). Relatórios: `012`, `013` (auditoria) e `014` (validação e fechamento).
- **Fase 2:** **concluída no GSD** em 2026-12-03 (`02-VERIFICATION.md`: passed 8/8; o verificador rodou `db reset` + `npm test`:
  pgTAP 688/688, Vitest 197/197, registro de correção = 0; 17 furos reabertos ficaram vermelhos). Os 2 avisos do GSD
  (sem `/gsd-validate-phase` e sem `/gsd-secure-phase`) ficam aceitos: você decidiu pular, a auditoria 010 cobriu. Auditoria `010` validada: B3/B5 → 2.1; B1, B2, B4 →
  Fase 3 (requisitos APP-05/06 e AUTH-01…07); I1, I2, I4 aceitos; I3 = você protege a `main`.
- **Mapa do código** (`.planning/codebase/`) atualizado com `/gsd-map-codebase` (carimbo `46a13da`).
- **PR #2** (`fase-2/multi-confeitaria` → `main`): aberta em 2026-12-04, 53 commits, checks verdes, `MERGEABLE`; **não mesclada** (o merge é seu). Relatórios `015` (abertura) e `016` (revisão de toda a documentação: mapa do código, PROJECT, README, STATE, CLAUDE.md; regra nova "PR sobe com a documentação atualizada").
- **Próximos passos (em ordem):** (1) você revisa e mescla a **PR #2**;
  (2) **Fase 3** (`/gsd-discuss-phase 3`), com o checklist de deploy do ROADMAP: grants da nuvem, `/pg/query` sem chave dando 401/404,
  nunca `--include-seed`, e o **C2**: `server_encoding` = UTF8 e `lower('PÃO D’ÁGUA')` = `pão d’água` na nuvem; nenhuma linha existente
  fora das regras novas (nomes, `vigente_desde`/`arquivado_em` infinitos), porque as migrations validam as linhas existentes no 1º `db push`.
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
- **Pendências da Fase 3:**
  - validar a auditoria `019`;
  - 03-09 depende de Q5 (provedor de e-mail), Q6 (domínio) e de pedido seu para `db push` e `wrangler deploy`;
  - 1º CI verde, que fecha o AUTH-02, e baseline visual do CI: as duas dependem do push;
  - **pino do compilador do Astro em 0.5.2**, que sai quando o `@astrojs/compiler-binding` 0.5.4 for publicado e o build nativo for conferido no servidor. Os passos estão no DECISOES e no achado de 2026-12-04, e para acompanhar: `npm view @astrojs/compiler-binding version`.
- **Bloqueios:** nenhum. O Supabase local continua rodando.
- **Repositório:** `lukasuvinha/MeCusta-Pro`, **público desde 2026-12-02**, AGPL-3.0-only; histórico limpo **enviado** por force push
  (logo depois só a `main` existia, `008`; hoje também há `fase-2/multi-confeitaria`, enviada até `6825ad3` e aberta na PR #2). Ligados no GitHub (conferido
  em 2026-12-03): Secret scanning, Push protection e PR só de colaboradores ("Collaborators only"). PR externo só com CLA
  assinado (o CLA ainda não existe). `Claude-Outputs/` e `.planning/` públicos por decisão; `Claude-Outputs/` **de forma
  permanente** (DECISOES, 2026-12-03); `.claude/` ignorada.
- **Documentos:** `CLAUDE.md` (raiz, regras; espelho em `Claude-Outputs/CLAUDE.md`); `ESCOPO.md`, `DECISOES.md`, `STATUS.md`,
  `ROADMAP.md` (apontador) e `design-system/` em `Claude-Outputs/`; `.planning/` (GSD); firewall em `infra/dev/servidor/`.
