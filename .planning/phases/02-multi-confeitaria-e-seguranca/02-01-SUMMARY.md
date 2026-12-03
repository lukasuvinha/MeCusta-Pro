---
phase: 02-multi-confeitaria-e-seguranca
plan: 01
subsystem: database
tags: [postgres, supabase, rls, pgtap, grants-por-coluna, multi-tenant]

requires:
  - phase: 01-banco-de-dados
    provides: tabelas confeitaria/ingrediente com RLS ligado e sem policy, função impedir_troca_de_confeitaria, seed A e B
provides:
  - tabela public.membro (vínculo usuária-confeitaria; só SELECT do próprio vínculo para authenticated)
  - forma única da policy de isolamento (subconsulta em membro + (select auth.uid())), aplicada em ingrediente
  - grants por coluna em ingrediente (sem id, criado_em, confeitaria_id e unidade em UPDATE; sem DELETE)
  - helpers de teste tests.criar_usuaria / tests.autenticar_como / tests.sair (só no banco de teste)
  - padrão de teste de ataque A x B com controle positivo e validação por mutação
affects: [02-02, 02-03, 02-04, 02-05, 02-06, 02-07, 02-08, 02-09]

actuals:
  tokens: 8300
  tasks: 2
  commits: 2
plan_head_before: d2221af45190f9b429180f30368da5af1e89802e
plan_head_after: 41a43b0c69548e8913b823683e61365988eefa6c

tech-stack:
  added: []
  patterns:
    - "Policy única: confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())), sempre to authenticated"
    - "revoke all antes de grant por coluna (privilégio de coluna é aditivo ao de tabela)"
    - "Helpers de teste com DDL fora de transação em 000-setup.sql (persistem entre arquivos; nunca em migration)"
    - "Ataque pgTAP sempre com controle positivo e prova de 'não mudou' lida como postgres"

key-files:
  created:
    - supabase/tests/database/000-setup.sql
    - supabase/migrations/20261203134702_membro.sql
    - supabase/migrations/20261203134706_policies_ingrediente.sql
    - supabase/tests/database/73_ataque_ingrediente.test.sql
    - supabase/tests/database/15_membro.test.sql
  modified:
    - supabase/tests/database/01_estrutura.test.sql

key-decisions:
  - "Suposição A1 do RESEARCH confirmada no CLI 3.2.0 real: o schema tests criado fora de transação em 000-setup.sql persiste para os arquivos seguintes"
  - "membro nasce com revoke all e só grant select + policy membro_select_proprio (D2); sem INSERT/UPDATE/DELETE para o app"
  - "FKs de membro com ON DELETE RESTRICT (decisão a confirmar 7); o Postgres reporta a violação como 23503, não 23001"
  - "ingrediente: UPDATE só em nome, observacoes e arquivado_em; INSERT só em confeitaria_id, nome, unidade, observacoes; sem DELETE (D4, D7, decisões 4 e 8)"

patterns-established:
  - "Ids fixos de teste: Ana aaaaaaaa-..., Bia bbbbbbbb-..., Caio cccccccc-..., alvos 7a000000-/7b000000-, confeitaria C 00...0c criada no teste"
  - "UPDATE/DELETE escondido pelo RLS não dá erro: conferir com tests.sair() e leitura como postgres"

requirements-completed: [SEC-01, SEC-02, SEC-03, SEC-04, SEC-AUD-01]

coverage:
  - id: D1
    description: "Helpers tests.criar_usuaria/autenticar_como/sair existem, sem senha nem hash, e persistem para os arquivos seguintes do supabase test db"
    requirement: "SEC-AUD-01"
    verification:
      - kind: integration
        ref: "supabase/tests/database/000-setup.sql (has_function x3) + 73_ataque_ingrediente.test.sql (usa os helpers)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Ana lê, cria e edita ingrediente da A; Bia (dona da B) não lê por id, não cria, não altera e não move ingrediente para a A"
    requirement: "SEC-01"
    verification:
      - kind: integration
        ref: "supabase/tests/database/73_ataque_ingrediente.test.sql (23 asserções, 4 furos de mutação)"
        status: pass
    human_judgment: false
  - id: D3
    description: "Caio (logado, sem vínculo) não vê nenhum ingrediente e não grava na A"
    requirement: "SEC-03"
    verification:
      - kind: integration
        ref: "supabase/tests/database/73_ataque_ingrediente.test.sql (caso 6)"
        status: pass
    human_judgment: false
  - id: D4
    description: "Colunas protegidas de ingrediente (id, criado_em, confeitaria_id, unidade) dão 42501 e o INSERT com id não vira oráculo de UUID (A6, A10)"
    requirement: "SEC-04"
    verification:
      - kind: integration
        ref: "supabase/tests/database/73_ataque_ingrediente.test.sql (A10, A6, decisão 8, D4)"
        status: pass
    human_judgment: false
  - id: D5
    description: "Ninguém do app cria, altera ou apaga vínculo em membro (A3); papel só 'dona'; usuária em A e C vê A e C, nunca B"
    requirement: "SEC-02"
    verification:
      - kind: integration
        ref: "supabase/tests/database/15_membro.test.sql (30 asserções, 3 furos de mutação)"
        status: pass
    human_judgment: false
  - id: D6
    description: "Nenhuma migration da Fase 1 editada e nenhum dado sensível em arquivo versionado (D16, SEC-AUD-01 privacidade)"
    requirement: "SEC-AUD-01"
    verification:
      - kind: other
        ref: "git diff --name-only d8fb52e -- supabase/migrations/2026120201* (vazio); gitleaks do pre-commit sem achados"
        status: pass
    human_judgment: true
    rationale: "A ausência de dado pessoal/segredo é julgamento sobre o conteúdo dos arquivos; o gitleaks cobre só padrões de segredo"

duration: 9min
completed: 2026-12-03
status: complete
---

# Phase 2 Plan 01: Tracer de isolamento por membro Summary

**Isolamento entre confeitarias provado de ponta a ponta em `ingrediente`: helpers de teste com usuárias reais, tabela `membro` blindada contra tomada de vínculo (A3), policies por subconsulta direta e grants por coluna, com 7 furos de mutação vistos vermelhos.**

## Performance

- **Duração:** 9 min
- **Início:** 2026-12-03T13:44:48Z
- **Fim:** 2026-12-03T13:54Z
- **Tarefas:** 2
- **Arquivos:** 5 criados, 1 alterado (472 linhas inseridas, 2 removidas)

## Accomplishments

- `000-setup.sql` cria o schema `tests` e os 3 helpers fora de transação. Confirmado no CLI 3.2.0 real que persistem entre arquivos (Suposição A1 do RESEARCH): o 73 chamou `tests.criar_usuaria` depois de o setup rodar em outra conexão.
- Migration `membro`: PK `(confeitaria_id, user_id)`, FKs RESTRICT, `papel in ('dona')`, índice `membro_user_idx`, RLS, `revoke all` + `grant select` + policy `membro_select_proprio`, trigger `membro_confeitaria_imutavel`.
- Migration `policies_ingrediente`: `revoke all` de authenticated, grants por coluna e as policies `ingrediente_select/insert/update` na forma única da D1.
- `73_ataque_ingrediente` (23 asserções) e `15_membro` (30 asserções) com controle positivo em cada ataque.
- Suíte: de `Files=11, Tests=209` para `Files=14, Tests=265`; Vitest 129 testes, sem mudança.

## Task Commits

1. **Tarefa 1 (tracer): helpers + membro + policies de ingrediente + 73** - `ce86045` (feat)
2. **Tarefa 2: 15_membro, tomada de confeitaria recusada** - `41a43b0` (test)

**Plan metadata:** não commitado (`commit_docs: false`).

## RED (saída vermelha sanitizada)

Passo (c) da Tarefa 1, com `000-setup.sql` e `73` criados e sem as migrations. O setup passou (`Files=13, Tests=212`, 3 testes do setup) e o 73 falhou pelo motivo certo, depois de `tests.criar_usuaria` ter funcionado três vezes:

```
psql:.../73_ataque_ingrediente.test.sql:32: ERROR:  relation "public.membro" does not exist
LINE 1: insert into public.membro (confeitaria_id, user_id, papel) v...
Failed 23/23 subtests
Parse errors: Bad plan.  You planned 23 tests but ran 0.
Result: FAIL
```

Avaliação semântica: o alvo (`73`) rodou até a primeira referência a `public.membro`, que é exatamente o objeto que a migration cria; não é erro de sintaxe nem de fixture. RED válido.

Tarefa 2: a migration `membro` já existia, então o arquivo `15_membro` nasceu quase todo verde, como o plano previa ("o RED desta tarefa é a MUTAÇÃO"). A única falha de primeira execução foi uma expectativa errada do próprio teste (ver Deviations).

## Mutações (furo aberto no banco local, teste vermelho, `db reset`)

Tarefa 1, arquivo `73_ataque_ingrediente`:

| # | Furo | Teste que ficou `not ok` | Desfeito |
|---|------|--------------------------|----------|
| 1 | `create policy ... for select to authenticated using (true)` em `ingrediente` | 13 "caso 1 (IDOR): Bia não lê ingrediente da A por id", 14, 2, 21, 23 (Ana vê B; Caio vê tudo) | `db reset` |
| 2 | `grant insert (id) on public.ingrediente to authenticated` | 5 "A10: Ana não escolhe o id no INSERT (42501 e não 23505...)" | `db reset` |
| 3 | `grant update (confeitaria_id) on public.ingrediente to authenticated` | 17 "caso 2: Bia não move o próprio ingrediente para a A" e 9 "A6: Ana não altera confeitaria_id" | `db reset` |
| 4 | `drop policy membro_select_proprio on public.membro` | 1 "controle: Ana vê os 15 ingredientes da A", 3, 12, 19 (Ana passa a ver 0) | `db reset` |

Tarefa 2, arquivo `15_membro`:

| # | Furo | Teste que ficou `not ok` | Desfeito |
|---|------|--------------------------|----------|
| 1 | `grant insert on public.membro to authenticated` + policy de INSERT com `user_id = (select auth.uid())` | 19 "A3: Bia não se coloca como dona da A" e 24 "Bia continua com exatamente 1 vínculo" | `db reset` |
| 2 | `grant update (confeitaria_id) on public.membro to authenticated` + policy de UPDATE com `with check (true)` | 20 "A3: Bia não muda o próprio vínculo da B para a A" (recebe 23514 do trigger em vez de 42501) | `db reset` |
| 3 | policy de SELECT com `using (true)` em `membro` | 14 "Ana lê o próprio vínculo (1 linha) e nenhum outro" e 15 "Bia vê só 1 linha" | `db reset` |

Depois de cada furo foi feito `npx supabase db reset` e a suíte voltou ao verde (`Files=14, Tests=265, PASS` no fim).

## Decisions Made

- O 000-setup também tem 3 asserções `has_function`, exigidas pelo pg_prove (plano e ao menos uma asserção por arquivo).
- Os alvos criados pelo teste (`7a000000-...01` e `7b000000-...01`) não têm dependentes, para o ataque nunca falhar por índice único ou FK (armadilha do CLAUDE.md).
- Conceito para estudo: privilégio de coluna é aditivo ao de tabela; por isso o `revoke all` vem antes do `grant insert (...)`/`grant update (...)`.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug no teste] SQLSTATE errado para RESTRICT em `15_membro`**
- **Found during:** Tarefa 2
- **Issue:** o teste esperava `23001` (restrict_violation) ao apagar usuária com vínculo; o Postgres devolve `23503` (foreign_key_violation) para FK com RESTRICT.
- **Fix:** expectativa corrigida para `23503`, com a mensagem exata da constraint (`membro_user_id_fkey`), o que deixa o teste mais específico, não mais frouxo. A migration não mudou.
- **Files modified:** supabase/tests/database/15_membro.test.sql
- **Verification:** arquivo `ok`, 30/30.
- **Committed in:** 41a43b0

**2. [Rule 1 - Critério de aceite] Comentário citava o nome da coluna de senha**
- **Found during:** Tarefa 1, conferência dos critérios
- **Issue:** `grep -ci "encrypted_password" 000-setup.sql` deu 1 por causa de um comentário; o critério exige 0.
- **Fix:** comentário reescrito sem o termo ("a coluna da senha fica no valor padrão").
- **Committed in:** ce86045

### Desvios de processo (regras do projeto sobrepostas ao GSD)

- **RED sem commit próprio.** O `tdd.md` pede um commit `test(...)` separado com a suíte vermelha. O CLAUDE.md do projeto proíbe commit com `npm test` vermelho, então cada tarefa tem um só commit, feito com a suíte verde. O RED foi executado e registrado acima (saída sanitizada), mas não commitado. Consequência: o "TDD Gate Compliance" do GSD acusaria RED/GREEN ausentes por commit; aqui isso é intencional.
- **Tarefa 2 com tipo `test`:** o commit é só de teste (a migration já estava na Tarefa 1).
- **Mensagem de commit:** assunto `<tipo>(02-01): ...` em PT-BR; a Tarefa 1 usa `feat` apesar de a mensagem sugerida pelo plano não ter prefixo.

**Total de desvios:** 2 correções (1 de teste, 1 de critério) + 3 desvios de processo documentados.
**Impacto no plano:** nenhum teste foi afrouxado; nenhuma decisão aprovada (D1-D16, OQ*) foi alterada.

## Issues Encountered

- Nas mutações 1 e 3 de `15_membro`, depois do furo o harness mostrou `Failed 8/30` e `Failed 17/30` mas listou só 2 testes `not ok`: a subconsulta escalar de uma asserção seguinte devolveu mais de uma linha e abortou o arquivo. O que importa (o teste esperado ficar vermelho) aconteceu; não é um problema do teste, que em estado normal roda 30/30.
- `npx supabase db reset` apaga o schema `tests`; para rodar um arquivo isolado é preciso uma `npx supabase test db` completa antes (Armadilha 11 do RESEARCH). Os comandos de mutação já fazem isso.

## Stubs

Nenhum stub, TODO ou dado placeholder introduzido.

## Threat Flags

Nenhuma superfície nova além das listadas no `<threat_model>` do plano (T-02-01 a T-02-06 mitigadas e provadas por teste). T-02-05: o schema `tests` só existe em `supabase/tests/database/000-setup.sql`, nenhuma migration o cria.

## User Setup Required

None - nenhuma configuração de serviço externo.

## Next Phase Readiness

- Pronto para `02-02` (grants_base: fecha o visitante em todas as tabelas e revoga TRUNCATE/MAINTAIN): a forma da policy, os helpers e o padrão de ataque estão provados.
- Pontos a lembrar nos planos seguintes: `anon` ainda tem os grants da Fase 1 nas outras tabelas (propositalmente, até o 02-02); `70_acesso` e o Vitest `acesso-sem-vinculo` continuam verdes sem mudança.
- Comandos para o Lukas conferir sozinho: `npx supabase db reset && npx supabase test db` (espera `Files=14, Tests=265, Result: PASS`) e `npm test`.

## Self-Check: PASSED

- Arquivos: 000-setup.sql, 73_ataque_ingrediente.test.sql, 15_membro.test.sql, as 2 migrations e 01_estrutura.test.sql existem.
- Commits `ce86045` e `41a43b0` presentes no histórico da branch `fase-2/multi-confeitaria`.
- Critérios de aceite: Files=13 após a Tarefa 1 e Files=14 após a Tarefa 2, ambos PASS; grep dos critérios conferidos (0 `encrypted_password`, `membro_select_proprio` e `(select auth.uid())` presentes, `'membro'` em 01_estrutura, 5 ocorrências de `42501` e de `tests.autenticar_como` em 15_membro); `git diff --name-only d8fb52e -- supabase/migrations/2026120201*` vazio (D16).

---
*Phase: 02-multi-confeitaria-e-seguranca*
*Completed: 2026-12-03*
