# STATUS

> Resumo humano (para o Lukas e o Claude do chat). **Posição exata: `.planning/STATE.md`** (mantido pelo GSD desde 2026-12-02);
> fases e progresso: `.planning/ROADMAP.md`. Ver `006-gsd-instalacao-e-uso.md` §4 (fontes da verdade).

**Atualizado:** 2026-12-03 (Fase 2 concluída localmente: 9 de 9 planos executados; aguardando validação da auditoria e o próximo push)

- **Fase atual:** 2 — Multi-confeitaria e segurança · **concluída localmente** na branch `fase-2/multi-confeitaria` (no GitHub só até `e50cb77`, fim do 02-07; o 02-08 e o 02-09 estão só locais).
  Suíte com o banco recriado do zero: pgTAP 688/688 (26 arquivos) + Vitest 197/197; `npm audit`, licenças e gitleaks verdes;
  nenhuma migration da Fase 1 editada (D16). Relatório: `010-fase2-multi-confeitaria-e-seguranca.md`; auditoria atacante:
  `010-auditoria-fase2.md` (só relata, nada corrigido). **CI do GitHub: verde nos pushes já feitos (`d2221af`, `e50cb77`); os commits do 02-08 e do 02-09 ainda não foram enviados, então o CI não rodou sobre eles.**
  **A fase só fecha de vez depois que você validar a auditoria** (achado CRÍTICO/ALTO, se houver, impede o fechamento).
- **Próximos passos (em ordem):** (1) você valida a auditoria `010` e escolhe o que vira plano de correção; (2) numa sessão nova na
  pasta do projeto, `/gsd-map-codebase` (critério 8 do ROADMAP: o mapa `.planning/codebase/` está defasado); (3) pedir o push
  dos commits novos e ver o CI; (4) **Fase 3** (deploy): rodar o roteiro `infra/producao/conferir-grants-nuvem.sql` na nuvem, PARTE 1 antes do
  primeiro `db push` e PARTE 2 antes do primeiro `wrangler deploy` (só com seu pedido); ataques A×B por HTTP; `config push`
  ainda não feito.
- **Pendências herdadas da Fase 2:** desfazer correção e aviso de impacto na tela (Fase 4); religar o `local_smtp` quando houver
  e-mail de convite; decisão a confirmar 10 (o dono `postgres` pode desligar os triggers do registro de correção).
- **Fase 1:** verificada. Auditoria `004` validada por você em 2026-12-02: A1–A10 corrigidos dentro da Fase 2; A11 → checklist
  de deploy da Fase 3; A12 só observar (`.planning/codebase/CONCERNS.md`); A13 → saída (Fase 3+ e CSV na Fase 8).
- **Fase 1.1:** absorvida pela Fase 2 (mesmas tabelas; evita retrabalho). Registro em ROADMAP, STATE e DECISOES.
- **Fase 1.2:** **mesclada na `main` pelo PR #1** (`2ca31d1`). CI verde no GitHub nos 3 últimos runs (PR, push da branch e merge na `main`).
  AGPL-3.0-only, `CONTRIBUTING.md` (PR externo só com CLA), integração pgTAP + Vitest, `npm test`, CI (`009`).
- **Fim da Fase 2 (agendado):** auditoria-atacante e depois `/gsd-map-codebase` (mapa do código defasado desde a 1.2).
- **Hoje (2026-12-02), em ordem:** GSD instalado e integrado (`006`); repositório preparado e publicado por force push (`007`, `008`);
  Fase 1.2 executada (`009`) e mesclada; auditoria 004 validada; Fase 2 iniciada (commit `d2ef41a`); planos 02-01 a 02-09 aprovados e commitados.
- **Aprovado em 2026-12-02:** planos da Fase 2 com ajustes (OQ1: função do registro no schema `interno`, fora de `public`; OQ2: U+00AD e U+3164 recusados, e U+2800 também a partir de 2026-12-03; OQ6: smoke HTTP da Ana); `.claude/` fora do git; D4 (`categoria` só arquiva); D5 (FK `RESTRICT`); Node 24 no projeto;
  "servidor" no lugar do hostname. Detalhes: DECISOES.
- **Com você:** atualizar o Node do sistema para 24 (hoje 22); apagar a branch local
  `backup/test-integracao-antes-fixup` e a remota `test/integracao` quando quiser (ainda existem); decidir "Collaborators only" para PRs;
  conferir se Secret scanning e Push protection estão ligados no GitHub (não verifiquei).
- **Pendentes do T0 (firewall):** restart do Docker **não testado**; Studio pelo túnel SSH **não testado**.
- **Bloqueios:** nenhum. O Supabase local continua rodando.
- **Repositório:** `lukasuvinha/MeCusta-Pro`; histórico limpo **enviado** por force push; só a `main` existe no GitHub (`008`); visibilidade pública ligada pelo Lukas à mão; `Claude-Outputs/` e `.planning/` públicos por decisão; `.claude/` ignorada.
- **Documentos:** `CLAUDE.md` (raiz, regras; espelho em `Claude-Outputs/CLAUDE.md`); `ESCOPO.md`, `DECISOES.md`, `STATUS.md`,
  `ROADMAP.md` (apontador) e `design-system/` em `Claude-Outputs/`; `.planning/` (GSD); firewall em `infra/dev/servidor/`.
