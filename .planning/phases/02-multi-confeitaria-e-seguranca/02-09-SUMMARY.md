---
phase: 02-multi-confeitaria-e-seguranca
plan: 09
subsystem: database
tags: [verificacao, pgtap, vitest, mutacao, auditoria, relatorio, supabase-local]
status: complete

requires:
  - phase: 02-multi-confeitaria-e-seguranca
    provides: planos 02-01 a 02-08 (membro, grants, policies, registro imutável, config, gabarito como Ana, roteiro da nuvem)
provides:
  - verificação bloqueante verde com o banco recriado do zero (pgTAP 688 em 26 arquivos, Vitest 197)
  - tabela consolidada de mutações (A1-A10 e casos 1-15)
  - Claude-Outputs/010-fase2-multi-confeitaria-e-seguranca.md (relatório didático da fase)
  - Claude-Outputs/010-auditoria-fase2.md (auditoria de atacante, só relato)
  - STATUS, DECISOES e 5 armadilhas novas no CLAUDE.md (+ espelho idêntico)
affects: [fase-3-deploy, plano-de-correcao-da-auditoria]

actuals:
  tokens: 85000
  tasks: 3
  commits: 3
plan_head_before: 457b78c55f62bd072648a0c709574bdbaa6df459
plan_head_after: 7309da189f2f65b10475bc487c7db14c68a0fe34

key-files:
  created:
    - Claude-Outputs/010-fase2-multi-confeitaria-e-seguranca.md
    - Claude-Outputs/010-auditoria-fase2.md
  modified:
    - Claude-Outputs/STATUS.md
    - Claude-Outputs/DECISOES.md
    - CLAUDE.md
    - Claude-Outputs/CLAUDE.md

key-decisions:
  - "Auditoria sem achado CRÍTICO ou ALTO: 2 MÉDIOS (pg-meta sem chave na API local; limite de login não observado), 3 BAIXOS, 4 INFO; nada corrigido, decisão do Lukas"
  - "Correção de fato no relatório e no STATUS: a branch já estava no GitHub até e50cb77 com CI verde; só 02-08 e 02-09 são locais"

requirements-completed: [SEC-AUD-01, SEC-01, SEC-02, SEC-03, SEC-04, SEC-05, SEC-06, SEC-07, SEC-08, SEC-09, SEC-10]

duration: ~30min
completed: 2026-12-03
---

# Phase 2 Plan 09: Verificação final, relatório 010 e auditoria de atacante Summary

**A suíte inteira passa com o banco recriado do zero (pgTAP 688/688 em 26 arquivos, Vitest 197/197), toda mutação planejada foi conferida, o relatório didático 010 e a auditoria 010 foram escritos; a auditoria não achou nada CRÍTICO nem ALTO (2 MÉDIOS, 3 BAIXOS, 4 INFO) e não corrigiu nada.**

## Tarefa 1 (BLOQUEANTE): verificação completa, tudo verde

Rodada em 2026-12-03 com `npx supabase db reset` antes. Nenhum commit (nada versionado mudou).

| # | Verificação | Resultado |
|---|---|---|
| 1 | `db reset && supabase test db` | `Files=26, Tests=688, Result: PASS` |
| 2 | `npm test` | pgTAP idem; Vitest `Test Files 4 passed, Tests 197 passed` (3 + 146 + 12 + 36) |
| 3 | `npm run test:cobertura` | verde; cobertura do que o Vitest mede (`verificar-licencas.mjs`): 82,14% instruções, 89,23% ramos, 71,42% funções, 85,71% linhas |
| 4 | `npm audit --audit-level=high` | 0 vulnerabilidades |
| 5 | `npm run licencas` | OK, todas compatíveis com AGPL-3.0-only |
| 6 | D16: `git diff --name-only --diff-filter=DMR d8fb52e -- supabase/migrations/` | sem saída; só 12 arquivos adicionados (`A`) |
| 7 | registro de correção depois do `npm test` | `0` |
| 8 | roteiro da nuvem rodado no local | PARTE 1 `RESULTADO_PARTE1|OK`; PARTE 2 25 linhas `|OK` e `RESULTADO_GERAL|OK` |
| 9 | gitleaks `d8fb52e..HEAD` e busca de IPv4 | `no leaks found` (22 commits); só falsos positivos de versão (`17.12.0.000`) e número (`9.999.999.999`); e-mails só `*@exemplo.test` |
| 10 | conferência de mutações | tabelas abaixo, A1-A10 e casos 1-15 com pelo menos um "sim" |

O CI do GitHub só roda sobre o que foi enviado: a branch está no GitHub até `e50cb77` (CI verde em `d2221af` e `e50cb77`); 02-08 e 02-09 ainda não foram enviados.

**Mutação extra desta tarefa** (lacuna encontrada no caso 3): `drop constraint ingrediente_preco_ingrediente_fk` deixou `75` #28 vermelho ("caso 3: Bia liga preço da B a ingrediente da A") e `drop constraint produto_receita_fk` deixou `77` #57 vermelho; desfeito com `db reset` (suíte voltou a `Files=26, Tests=688, PASS`). Antes só a FK da composição tinha mutação própria.

### Mutações consolidadas — achados da auditoria 004

| Achado | Teste | Furo visto vermelho | Visto vermelho? | Plano |
|---|---|---|---|---|
| A1 | `71` | `grant truncate on custo_fixo to authenticated` | sim | 02-02 #1 |
| A2 | `71`, `72`, Vitest | `grant select on produto to anon`; policy de SELECT em `produto` sem `to` | sim | 02-02 #2, HTTP 1; 02-05 T2 #1 |
| A3 | `15` | `grant insert` + policy em `membro`; `grant update (confeitaria_id)` + policy permissiva | sim | 02-01 T2 #1, #2; 02-02 HTTP 2 |
| A4 | `74` | `grant insert` + policy de INSERT em `confeitaria` | sim | 02-03 #2 |
| A5 | `16`, `79` | `disable trigger correcao_imutavel_linha`; `grant insert` + policy no registro | sim | 02-06 T2-1, T2-2 |
| A6 | `73`, `72`, `18`, Vitest | `grant update (confeitaria_id)` em ingrediente; `(id, criado_em)` em confeitaria; `(vigente_desde)`; `(id)` em custo_fixo (HTTP) | sim | 02-01 #3; 02-03 #4; 02-04 T1 #2; 02-05 T2 #4 |
| A7 | `71` | `grant maintain on ingrediente to authenticated` | sim | 02-02 #3 |
| A8 | `71` | função SECURITY DEFINER em `public`; função do registro movida para `public` | sim | 02-02 #4; 02-06 T2-5 |
| A9 | `00`, `73` | `drop constraint nome_curto_nfc` e `nome_curto_sem_invisiveis` | sim | 02-07 T1-1, T1-2 |
| A10 | `73`, `72`, Vitest | `grant insert (id) on ingrediente to authenticated` | sim | 02-01 #2 |

### Mutações consolidadas — casos de abuso 1 a 15 (005 §4)

| # | Caso | Teste | Furo visto vermelho (plano) | Sim? |
|---|---|---|---|---|
| 1 | IDOR | `73`-`78` | policy `using (true)` em ingrediente, confeitaria, receita, preço (02-01 #1; 02-03 #3; 02-04) | sim |
| 2 | Mover dado | `73`-`77` | `grant update (confeitaria_id)` (02-01 #3); INSERT permissivo (02-04 T1 #1; 02-05 #3) | sim |
| 3 | Ligação cruzada | `75`, `76`, `77` | `drop constraint` das FKs de composição (02-04 T2 #7), preço e produto (**hoje**) | sim |
| 4 | Tomada de confeitaria | `15` | 02-01 T2 #1, #2 | sim |
| 5 | Criar confeitaria | `74` | 02-03 #2 | sim |
| 6 | Sem vínculo | `73`, `78`, `70`, Vitest | `drop policy membro_select_proprio` (02-01 #4; 02-08 T1-2) | sim |
| 7 | Histórico | `79`, `75`, `18` | `disable trigger ..._limita_vigente_desde` (02-06 T1-1); `grant delete` em preço (02-04 T1 #3) | sim |
| 8 | Colunas protegidas | `73`-`77`, `72` | 02-01 #2, #3; 02-03 #4; 02-04 T2 #8; 02-05 T2 #3 | sim |
| 9 | Apagar × arquivar | `17`, `76`, `77`, `72` | índice sem `WHERE` (02-03 #1); `grant delete` em categoria, receita, produto | sim |
| 10 | Grants | `71` | 02-02 #1 a #5 | sim |
| 11 | Policies completas | `72` | policy sem `to` (02-05 T2 #1); `grant update` de tabela (02-05 T2 #3) | sim |
| 12 | Views | `78`, `66` | `security_invoker = false` nas views de baixo e em `v_ingrediente_impacto` | sim |
| 13 | Unicode | `00`, `73` | 02-07 T1-1, T1-2 | sim |
| 14 | Cadastro fechado | `configuracao.test.ts` | `enable_signup = true` + restart (02-07 T2-1) | sim |
| 15 | Registro imutável | `16`, `79` | 02-06 T2-1 a T2-5 | sim |

Furos que **não** ficaram vermelhos (com motivo, registrados nas SUMMARY): policy de UPDATE/DELETE permissiva sozinha não vaza (UPDATE/DELETE com `WHERE` precisam ver a linha pela policy de SELECT; 02-03 #6, 02-04 T2 #1); `v_produto_preco` sem `security_invoker` não vaza porque seus JOINs usam views invoker (02-05 T2 #2a, 02-08 T1-1).

## Tarefa 2: relatório 010, STATUS, DECISOES e CLAUDE.md

- **Commit `c54486c`** — `Claude-Outputs/010-fase2-multi-confeitaria-e-seguranca.md` (resumo, o que foi feito por plano com D1-D16, RED, testes por nível, mutações, pendências, riscos, comandos, aprendizado, `## Revisão de consistência da documentação` para a tarefa seguinte), STATUS, DECISOES (decisões confirmadas e técnicas), 5 armadilhas novas no CLAUDE.md com `cmp` silencioso no espelho. `npm test` verde antes.
- **Commit `c182720`** — correção do relatório e do STATUS (ver Desvios).
- Rodei também `explain analyze` de um SELECT como Ana: com tabelas pequenas o Postgres escolhe `Seq Scan` em `membro`; o `Index Only Scan using membro_user_idx` só aparece com `enable_seqscan = off`. O relatório diz isso, em vez de mostrar o plano de índice que o plano esperava.

## Tarefa 3: auditoria de atacante (somente relato)

- **Commit `7309da1`** — `Claude-Outputs/010-auditoria-fase2.md`. `npm test` verde antes (banco recriado depois dos testes que gravaram dados). Nenhum outro arquivo mudou.
- Achados: **B1 MÉDIA** (API local expõe `/pg/*` sem chave, SQL como `postgres`, CORS `*`, chaves padrão públicas; só dev), **B2 MÉDIA** (300 logins errados sem 429; confirmar na nuvem), **B3 BAIXA** (invisíveis e espaços fora da lista da D13), **B4 BAIXA** (access token vale por até 1 h depois do logout), **B5 BAIXA** (`vigente_desde = 'infinity'` aceito), **I1-I4 INFO**.
- Sem CRÍTICO ou ALTO, então a frase "A Fase 2 não fecha até o Lukas decidir" não foi escrita.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug de documentação] "sem push" e "CI não rodou" estavam errados**
- **Found during:** Tarefa 3 (auditoria, secção repositório)
- **Issue:** o relatório 010 e o STATUS diziam que a branch não estava no GitHub e que o CI não tinha rodado. `gh api` (somente leitura) mostrou a branch no GitHub até `e50cb77` e CI verde em `d2221af` e `e50cb77`.
- **Fix:** textos corrigidos em commit separado, para não reescrever o histórico.
- **Files modified:** `Claude-Outputs/010-fase2-multi-confeitaria-e-seguranca.md`, `Claude-Outputs/STATUS.md`
- **Commit:** `c182720`

**2. [Rule 1 - Bug] gitleaks bloqueou o commit da auditoria**
- **Found during:** Tarefa 3
- **Issue:** o exemplo `curl` de B2 tinha uma senha errada literal; a regra `generic-api-key` do hook acusou.
- **Fix:** o exemplo passou a usar `$SENHA_ERRADA`; `.gitleaks.toml` não foi tocado.
- **Commit:** `7309da1`

### Outros desvios

- O plano previa **2 commits** (relatório e auditoria); saíram **3** (o terceiro é a correção de fato acima).
- A mutação extra do caso 3 (FK de preço e de produto) foi feita na Tarefa 1 para fechar uma lacuna da tabela, sem alterar nenhum arquivo.
- As SUMMARY 02-01 a 02-08 não foram alteradas; o SUMMARY do 02-06 fala em 10 furos e a tabela dele lista 9 (anotado no relatório).

## Authentication gates

Nenhum. As usuárias de teste da auditoria foram criadas no Auth local por API de admin, com senha aleatória não impressa, e removidas pelo `db reset`.

## Known Stubs

Nenhum arquivo de código ou interface foi criado neste plano; não há stubs.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: dev-api-exposure | supabase/config.toml (stack local) | `/pg/*` sem chave + CORS `*` + chaves padrão públicas na porta 54321 do servidor de dev (achado B1 da auditoria; o plano não tinha esta superfície no threat model) |
| threat_flag: auth-rate-limit | supabase/config.toml | limite de login não observado no local (achado B2); conferir na nuvem |

## Estado final do ambiente

Depois da auditoria: `npx supabase db reset` e `npm test` verdes (`Files=26, Tests=688, PASS`; Vitest 197), registro de correção `0`, `auth.users` `0`, `ingrediente` `16` (seed). Nenhum push, nenhuma ação na nuvem.

## Issues Encountered

- `db reset` apaga o schema `tests`; depois dele os testes SQL de ataque precisaram de um `supabase test db` antes (Armadilha 11 do RESEARCH).
- A primeira versão do script de HTTP falhou no 11º passo (erro do meu script, não do sistema) depois de já ter criado as 3 usuárias; recriei o ambiente com `db reset`.

## Next Phase Readiness

- Validar a auditoria 010 e decidir B1 a B5 (perguntas no fim dela).
- Pós-fase (critério 8 do ROADMAP): `/gsd-map-codebase` numa sessão nova.
- Pedir o push dos commits do 02-08/02-09 e ver o CI.
- Fase 3: roteiro `conferir-grants-nuvem.sql` (PARTE 1 antes do primeiro `db push`; PARTE 2 antes do primeiro deploy), conferir limites de Auth na nuvem (B2).

## Self-Check: PASSED

- `010-fase2-multi-confeitaria-e-seguranca.md`, `010-auditoria-fase2.md`: existem.
- Commits `c54486c`, `c182720`, `7309da1`: presentes (`git merge-base --is-ancestor`).
- `cmp CLAUDE.md Claude-Outputs/CLAUDE.md`: sem diferença.
