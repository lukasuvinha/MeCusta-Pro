---
phase: 02-multi-confeitaria-e-seguranca
plan: 02
subsystem: database
tags: [postgres, supabase, grants, default-privileges, pgtap, vitest, security-hardening]

requires:
  - phase: 02-multi-confeitaria-e-seguranca
    provides: tabela membro, policies/grants por coluna de ingrediente, helpers tests.* (plano 02-01)
provides:
  - migration grants_base (anon sem nada, authenticated sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN, views só leitura, funções e sequências fechadas, default privileges)
  - 71_grants.test.sql (meta-testes de catálogo A1/A2/A7/A8, ataques TRUNCATE/LOCK/anon, default privileges comportamental)
  - 70_acesso com a seção anon em 42501 (cenário antigo mantido)
  - acesso-sem-vinculo.test.ts reforçado (visitante 42501, membro na lista de tabelas)
affects: [02-03, 02-04, 02-05, 02-06, 02-07, 02-08, 02-09]

actuals:
  tokens: 9500
  tasks: 2
  commits: 2
plan_head_before: 41a43b0c69548e8913b823683e61365988eefa6c
plan_head_after: 646f56c82e2bc99452acc873a5a169b8400b6510

tech-stack:
  added: []
  patterns:
    - "Objetos futuros de public nascem sem nenhum privilégio para anon/authenticated e sem EXECUTE de PUBLIC; cada migration de assunto concede só o que precisa"
    - "Meta-teste de privilégio por catálogo (has_table_privilege / has_any_column_privilege / has_function_privilege), uma linha por (relação, privilégio), nunca information_schema"
    - "Teste de default privileges comportamental: o teste cria tabela, sequência e função como postgres e confere que nascem fechadas (rollback desfaz)"
    - "Persona com semPrivilegio no Vitest: erro 42501 exigido (visitante) x 200 vazio sem erro (autenticada sem vínculo)"

key-files:
  created:
    - supabase/migrations/20261203141925_grants_base.sql
    - supabase/tests/database/71_grants.test.sql
  modified:
    - supabase/tests/database/70_acesso.test.sql
    - tests/integracao/acesso-sem-vinculo.test.ts

key-decisions:
  - "service_role fica intocado (OQ10): grants_base não mexe nele e o teste comportamental o usa como controle positivo"
  - "Não se revoga INSERT/UPDATE/DELETE de tabela do authenticated aqui: um revoke de tabela apagaria os grants por coluna de ingrediente; cada tabela recebe a matriz exata na migration do assunto (02-03 a 02-06)"
  - "Meta A8 (SECURITY DEFINER com search_path fixo e sem EXECUTE da API) escopado às funções DONAS de postgres em qualquer schema, porque o supabase_functions (dono próprio) tem uma SECURITY DEFINER legitimamente executável pela API"
  - "Resíduo anotado para a auditoria 02-09: custo_fixo e receita_ingrediente mantêm DELETE de tabela (D4) e seguem 'trancáveis' por LOCK TABLE para quem tiver conexão SQL direta como authenticated; o PostgREST não expõe LOCK"

patterns-established:
  - "Ataque de TRUNCATE/LOCK aponta para tabela que ainda tem DELETE/UPDATE de tabela (custo_fixo) ou já está só com grants por coluna (ingrediente), com controle positivo (ACCESS SHARE e postgres passam)"
  - "O ataque 'anon chama função de trigger como RPC' discrimina sozinho: sem o revoke o erro é 0A000, com o revoke é 42501"

requirements-completed: [SEC-02, SEC-03, SEC-04, SEC-AUD-01]

coverage:
  - id: D1
    description: "Visitante (anon) sem nenhum privilégio em nenhuma tabela ou view de public: SELECT/INSERT/UPDATE/DELETE recebem 42501 no banco e 42501 (HTTP 401) na API"
    requirement: "SEC-03"
    verification:
      - kind: integration
        ref: "supabase/tests/database/71_grants.test.sql#A2 (meta anon vazio + anon não lê produto)"
        status: pass
      - kind: integration
        ref: "supabase/tests/database/70_acesso.test.sql (seção anon em throws_ok 42501)"
        status: pass
      - kind: integration
        ref: "tests/integracao/acesso-sem-vinculo.test.ts#visitante (anon) SELECT/UPDATE/DELETE em cada tabela e view"
        status: pass
    human_judgment: false
  - id: D2
    description: "authenticated sem TRUNCATE, REFERENCES, TRIGGER nem MAINTAIN em nenhuma relação de public; TRUNCATE e LOCK ACCESS EXCLUSIVE recusados com 42501"
    requirement: "SEC-04"
    verification:
      - kind: integration
        ref: "supabase/tests/database/71_grants.test.sql#A1/A7 (meta + truncate + lock table)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Tabela, sequência e função criadas no futuro por postgres em public nascem sem privilégio para anon e authenticated; service_role intocado"
    requirement: "SEC-04"
    verification:
      - kind: integration
        ref: "supabase/tests/database/71_grants.test.sql#default privileges (5 asserções comportamentais)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Nenhuma função de public é executável pela API, nenhuma SECURITY DEFINER em public, e toda SECURITY DEFINER do projeto tem search_path fixo e nenhum EXECUTE da API (A8); views só aceitam SELECT"
    requirement: "SEC-04"
    verification:
      - kind: integration
        ref: "supabase/tests/database/71_grants.test.sql#A8 e views (metas de catálogo)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Pela API real, a autenticada sem vínculo não se insere em membro da confeitaria A (42501) e não altera/apaga o vínculo-alvo"
    requirement: "SEC-02"
    verification:
      - kind: integration
        ref: "tests/integracao/acesso-sem-vinculo.test.ts#autenticada sem vínculo INSERT/UPDATE/DELETE em membro + nenhuma tabela mudou"
        status: pass
    human_judgment: false

duration: 9min
completed: 2026-12-03
status: complete
---

# Phase 2 Plan 02: Grants mínimos Summary

**Camada de baixo da defesa em profundidade: visitante sem nenhum privilégio, authenticated sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN, funções e sequências fechadas e objetos futuros nascendo fechados via default privileges, com 7 furos de mutação vistos vermelhos (5 pgTAP + 2 HTTP).**

## Performance

- **Duração:** 9 min
- **Início:** 2026-12-03T14:16:48Z
- **Fim:** 2026-12-03T14:25:47Z
- **Tarefas:** 2
- **Arquivos:** 2 criados, 2 alterados

## Accomplishments

- Migration `grants_base` (sem tabela nova): `revoke all ... from anon` em todas as tabelas/views; `revoke truncate, references, trigger, maintain ... from authenticated`; as 4 views só com SELECT; sequências e funções de `public` sem acesso da API; 4 `alter default privileges` (tabelas, sequências, funções por schema e o EXECUTE de PUBLIC no default global). Cabeçalho em PT-BR explicando GRANT x RLS, por que o RLS não cobre TRUNCATE, o que é MAINTAIN no PG17 e por que o EXECUTE de PUBLIC só some no default global.
- `71_grants.test.sql` (24 asserções): metas de catálogo com controle de universo não vazio, ataques de TRUNCATE (authenticated e anon), LOCK ACCESS EXCLUSIVE, anon lendo produto e chamando a função de trigger como RPC, e o teste comportamental de default privileges.
- `70_acesso.test.sql` (34 para 36 asserções): toda leitura/escrita do anon virou `throws_ok 42501`; cenário antigo ("anon não vê nem altera nada") mantido, causa agora é o grant; a demonstração da view sem `security_invoker` continua vazando (grant explícito no teste).
- `acesso-sem-vinculo.test.ts`: visitante exige 42501 em SELECT/UPDATE/DELETE de toda relação; `membro` entra na lista (9 tabelas) com vínculo-alvo e usuária descartável criados pela service_role; autoinscrição na A por HTTP recusada.
- Suíte: de `Files=14, Tests=265` (fim do 02-01) para `Files=15, Tests=291`; Vitest de 129 para 138 testes.

## Task Commits

1. **Tarefa 1: grants_base + 71 + 70_acesso** - `8ac4731` (feat)
2. **Tarefa 2: teste HTTP reforçado** - `646f56c` (test)

**Plan metadata:** não commitado (`commit_docs: false`).

## RED (saída vermelha sanitizada)

Passo (b) da Tarefa 1: `71_grants.test.sql` criado, sem a migration. Reset + `npx supabase test db`; os 14 arquivos anteriores passaram e o 71 falhou pelo motivo certo (privilégios presentes, default privileges abertos):

```
Failed test 2: "A2: anon não tem nenhum privilégio (tabela ou coluna) em nenhuma relação de public"
Failed test 3: "A1/A7: authenticated não tem TRUNCATE, REFERENCES, TRIGGER nem MAINTAIN em nenhuma relação de public"
    Unexpected records: ("v_ingrediente_custo_atual tem TRUNCATE") ("... tem MAINTAIN") ... (todas as relações)
Failed test 4: "views: authenticated não tem INSERT, UPDATE nem DELETE em nenhuma view de public"
Failed test 8: "A8: nenhuma função de public é executável por anon nem por authenticated"
    Unexpected records: (impedir_troca_de_confeitaria)
Failed test 11: "A1: authenticated não consegue TRUNCATE em custo_fixo"   caught: no exception   wanted: 42501
Failed test 12: "A1: anon não consegue TRUNCATE em custo_fixo"            caught: no exception   wanted: 42501
Failed test 17: "A2: anon não lê produto"                                 caught: no exception   wanted: 42501
Failed test 18: "A2/A8: anon não chama public.impedir_troca_de_confeitaria() como se fosse RPC"
    caught: 0A000: trigger functions can only be called as triggers   wanted: 42501
Failed tests 19, 20, 21, 23, 24 (função de trigger como authenticated; default privileges de tabela para anon e authenticated, sequência e função)
Failed 13/24 subtests   Files=15, Tests=289   Result: FAIL
```

Avaliação semântica: o alvo (`71`) rodou até o fim e cada falha é uma asserção do comportamento planejado (privilégio que deveria estar ausente está presente). Não é erro de sintaxe, fixture ou carga. Os testes 1, 5-7, 9-10, 13-16, 22 passaram de propósito: são controles (universo não vazio, SELECT das views, `postgres` com TRUNCATE, ACCESS SHARE, `service_role`) e metas que já eram verdadeiras (nenhuma SECURITY DEFINER existia). RED válido.

Depois da migration: `71` verde e `70_acesso` caiu como previsto (`permission denied for table confeitaria` no primeiro `is_empty` do anon, 33/34 não executados), o que levou à reescrita da seção anon.

## Mutações (furo aberto no banco local, teste vermelho, `db reset`)

| # | Furo | Teste que ficou `not ok` | Desfeito |
|---|------|--------------------------|----------|
| 1 | `grant truncate on public.custo_fixo to authenticated` | 71 #3 "A1/A7: authenticated não tem TRUNCATE, REFERENCES, TRIGGER nem MAINTAIN em nenhuma relação" e #11 "A1: authenticated não consegue TRUNCATE em custo_fixo" | `db reset` |
| 2 | `grant select on public.produto to anon` | 71 #2 "A2: anon não tem nenhum privilégio...", #17 "A2: anon não lê produto" e 70_acesso #9 "anon não lê produto" | `db reset` |
| 3 | `grant maintain on public.ingrediente to authenticated` | 71 #3 (meta) e #14 "A7: authenticated não consegue LOCK TABLE ... ACCESS EXCLUSIVE em ingrediente" | `db reset` |
| 4 | função `SECURITY DEFINER` com `search_path` fixo criada em `public` | 71 #9 "A8: nenhuma função SECURITY DEFINER existe em public" (só este: a função nova já nasce sem EXECUTE da API, graças ao default global, e o furo mostra que o meta de "nenhuma SECURITY DEFINER em public" é o que a pega) | `db reset` |
| 5 | `alter default privileges for role postgres in schema public grant select on tables to anon` | 71 #20 "default privileges: tabela futura nasce sem nenhum privilégio para anon" | `db reset` |
| HTTP 1 | `grant select on public.produto to anon` | Vitest `visitante (anon) > SELECT em produto não devolve nenhuma linha` (resposta 200 sem erro em vez de 42501) | `db reset` |
| HTTP 2 | `grant insert on public.membro to authenticated` + policy de INSERT `to authenticated` com `user_id = (select auth.uid())` | Vitest `autenticada sem vínculo > INSERT em membro é recusado pelo RLS (42501)`; em cascata também `UPDATE em ingrediente` (a persona virou dona da A) e `nenhuma tabela mudou (foto antes = foto depois)` | `db reset` |

Depois de cada furo foi feito `npx supabase db reset` e a suíte voltou ao verde (`Files=15, Tests=291, PASS`; Vitest `138 passed`).

## Contagens

| Momento | pgTAP | Vitest |
|---------|-------|--------|
| Fim do 02-01 | Files=14, Tests=265 | 129 testes |
| Depois da Tarefa 1 | Files=15, Tests=291 | 129 testes |
| Depois da Tarefa 2 | Files=15, Tests=291 | 138 testes |

## Decisions Made

- O meta A8 olha as SECURITY DEFINER donas de `postgres` em qualquer schema, não literalmente "qualquer schema" (ver Deviations). A função do registro de correções (02-06) será dona de `postgres` no schema `interno` e entra no escopo.
- O ataque de LOCK mira `ingrediente` (só grants por coluna desde o 02-01). `custo_fixo` e `receita_ingrediente` mantêm DELETE de tabela (D4): **resíduo para a auditoria 02-09**, por LOCK TABLE ACCESS EXCLUSIVE direto como authenticated (conexão SQL), não alcançável pelo PostgREST.
- Conceito para estudo: privilégio (GRANT, "posso tentar?") e RLS (policy, "em quais linhas?") são duas portas em sequência; TRUNCATE e LOCK só passam pela primeira. E o `EXECUTE` de PUBLIC em função nova só se remove com `alter default privileges ... revoke execute on functions from public` global (um default por schema é somado ao global).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Escopo do meta A8] SECURITY DEFINER de "qualquer schema" colide com o schema gerenciado `supabase_functions`**
- **Found during:** Tarefa 1, antes de escrever o meta
- **Issue:** o plano pede "toda SECURITY DEFINER (qualquer schema) com search_path fixo e sem EXECUTE da API". No banco local há uma SECURITY DEFINER legítima em `supabase_functions` (dono `supabase_functions_admin`) executável por anon e authenticated; o meta literal falharia para sempre por algo que não é do projeto.
- **Fix:** escopo = funções cujo dono é `postgres` (o papel das migrations), em qualquer schema. O comentário no teste explica. Funções do projeto em `interno` entram automaticamente.
- **Files modified:** supabase/tests/database/71_grants.test.sql
- **Verification:** teste #10 verde; mutação 4 mostra o meta de `public` pegando a função criada.
- **Committed in:** 8ac4731

**2. [Rule 1 - Critério de aceite] Comentário citava `role_table_grants`**
- **Found during:** Tarefa 1, conferência dos critérios
- **Issue:** `grep -ci role_table_grants` deu 1 por causa de um comentário; o critério exige 0 (Armadilha 8).
- **Fix:** comentário reescrito ("as views de grants do information_schema").
- **Committed in:** 8ac4731

**3. [Rule 1 - Bug no teste] Asserção extra de 42501 em escrita nas views falhou com 55000**
- **Found during:** Tarefa 2, primeira execução
- **Issue:** acrescentei `error.code === '42501'` para INSERT/UPDATE/DELETE nas views. As 4 views têm join/agregação, então o Postgres recusa a escrita com 55000 ("cannot insert into view") antes de olhar privilégio. A asserção era minha, fora do plano.
- **Fix:** removida, com comentário dizendo que quem prova "views sem escrita por GRANT" é o meta do catálogo em `71`. O teste original (erro ou 0 linhas; INSERT sempre com erro) ficou como estava.
- **Files modified:** tests/integracao/acesso-sem-vinculo.test.ts
- **Committed in:** 646f56c

### Desvios de processo (regras do projeto sobrepostas ao GSD)

- **RED sem commit próprio.** O `tdd.md` pede um commit `test(...)` com a suíte vermelha; o CLAUDE.md do projeto proíbe commit com `npm test` vermelho. Cada tarefa tem um só commit com a suíte verde. O RED foi executado e está registrado acima. O "TDD Gate Compliance" do GSD pode acusar RED/GREEN por commit; é intencional.
- **Tarefa 1 com tipo `feat`** (traz a migration) e **Tarefa 2 com tipo `test`** (só teste, a migration já estava na Tarefa 1). Assunto `<tipo>(02-02): ...` em PT-BR.
- **RED da Tarefa 2 coberto pela mutação**, como o próprio plano prevê: o reforço do visitante já passava com os grants da Tarefa 1; a prova de que discrimina são os 2 furos HTTP.

**Total de desvios:** 3 correções (1 de escopo de meta, 1 de critério, 1 de teste) + 3 de processo documentados.
**Impacto no plano:** nenhum teste foi afrouxado; nenhuma decisão aprovada (D1-D16, OQ*) foi alterada. A reescrita da seção anon do `70_acesso` troca `is_empty` por `throws_ok 42501`, mudança de expectativa por desenho prevista no plano (a causa é mais forte); o cenário antigo continua provado (as duas contagens depois do `reset role` ficaram).

## Issues Encountered

- O primeiro `npx supabase test db` depois da migration derrubou o `70_acesso` como previsto (comando solto do anon aborta o arquivo); resolvido na reescrita da seção anon.
- Na mutação HTTP 2 o harness mostrou 3 testes vermelhos, não 1: a persona sem vínculo, uma vez dona da A, passa a editar ingredientes e a foto final muda. É efeito em cascata do furo, não problema do teste.

## Stubs

Nenhum stub, TODO ou dado placeholder introduzido.

## Threat Flags

Nenhuma superfície nova fora do `<threat_model>` do plano. T-02-07 a T-02-12 mitigadas com teste visto vermelho (furos 1 a 5, HTTP 1 e 2). Dados dos testes só com `@exemplo.test` e senha aleatória descartável em memória.

## User Setup Required

None - nenhuma configuração de serviço externo. Nada foi executado contra Supabase Cloud.

## Next Phase Readiness

- Pronto para `02-03`: o banco já nasce fechado; a migration de cada assunto faz `revoke all` na tabela e concede a matriz por coluna.
- Pontos a lembrar nos planos seguintes: `70_acesso` e o Vitest ainda dependem de authenticated manter UPDATE/DELETE de tabela nas tabelas não migradas (a seção authenticated do 70 espera "sem efeito", não erro); quando 02-03 a 02-05 fecharem cada tabela, conferir se essas asserções continuam válidas (UPDATE sem grant vira 42501, e o 70 tem comandos soltos de `update public.confeitaria` e `delete from public.produto` na seção authenticated).
- Comandos para o Lukas conferir sozinho: `npx supabase db reset && npx supabase test db` (espera `Files=15, Tests=291, Result: PASS`), `npm test` (Vitest `138 passed`) e, no banco local, `select count(*) from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v') and has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')` deve imprimir `0`.

## Self-Check: PASSED

- Arquivos: `supabase/migrations/20261203141925_grants_base.sql`, `supabase/tests/database/71_grants.test.sql`, `supabase/tests/database/70_acesso.test.sql` e `tests/integracao/acesso-sem-vinculo.test.ts` existem.
- Commits `8ac4731` e `646f56c` presentes no histórico da branch `fase-2/multi-confeitaria`; `git rev-list --count 41a43b0..HEAD` = 2.
- Critérios: `Files=15` e `Result: PASS`; `alter default privileges` = 5 (>= 4); `has_table_privilege` = 10 (>= 2); `role_table_grants` = 0; `'42501'` em `70_acesso` = 19 (>= 16); consulta de catálogo do anon = 0; `'membro'` = 5, `42501` = 10 e `@exemplo.test` = 2 no Vitest; 7 furos registrados.

---
*Phase: 02-multi-confeitaria-e-seguranca*
*Completed: 2026-12-03*
