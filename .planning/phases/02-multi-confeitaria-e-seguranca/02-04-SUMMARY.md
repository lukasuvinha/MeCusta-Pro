---
phase: 02-multi-confeitaria-e-seguranca
plan: 04
subsystem: database
tags: [postgres, supabase, rls, policies, column-grants, pgtap, security-hardening, price-history, composite-fk]

requires:
  - phase: 02-multi-confeitaria-e-seguranca
    provides: tabela membro e helpers tests.* (02-01); grants_base com anon fechado (02-02); categoria.arquivado_em (02-03)
provides:
  - migration policies_ingrediente_preco (grants por coluna + policies select/insert/update, sem DELETE)
  - migration policies_receitas (grants por coluna + policies de categoria, receita e receita_ingrediente; DELETE só na composição)
  - 75_ataque_ingrediente_preco.test.sql (38 asserções)
  - 76_ataque_receitas.test.sql (81 asserções)
  - Vitest acesso-sem-vinculo: DELETE da autenticada sem vínculo exige 42501 nas tabelas sem grant de DELETE
affects: [02-05, 02-06, 02-07, 02-08, 02-09]

actuals:
  tokens: 21000
  tasks: 2
  commits: 2
plan_head_before: e3e9a62aac20650165f240f25811c24d7c5f4ffe
plan_head_after: 96a7fcd74f0d9d2fb06c8aabb9ae0b33f91d54b0

tech-stack:
  added: []
  patterns:
    - "Toda tabela do inquilino repete a forma única: revoke all + grant select + grant insert/update por coluna + policies to authenticated por vínculo em membro"
    - "throws_ok de 42501 confere a MENSAGEM ('permission denied for table X' = GRANT; 'new row violates row-level security policy' = policy) para cada ataque mirar uma camada só"
    - "Payload do caso 3 usa data inédita: com data repetida o índice único (23505) responderia antes da FK composta (23503, AFTER trigger) e mascararia o teste"

key-files:
  created:
    - supabase/migrations/20261203150241_policies_ingrediente_preco.sql
    - supabase/migrations/20261203150827_policies_receitas.sql
    - supabase/tests/database/75_ataque_ingrediente_preco.test.sql
    - supabase/tests/database/76_ataque_receitas.test.sql
  modified:
    - tests/integracao/acesso-sem-vinculo.test.ts

key-decisions:
  - "Preço de ingrediente é editável só em qtd_embalagem e preco_embalagem; vigente_desde, ingrediente_id, id, confeitaria_id e criado_em são estruturais (decisão 9); sem DELETE (D5)"
  - "categoria e receita só arquivam (sem DELETE); a composição (receita_ingrediente) é a única com DELETE e só edita quantidade (D4, decisão 9)"
  - "Ligação cruzada com usuária logada (caso 3) é fechada pelas FKs compostas da Fase 1; a policy confere o dono da linha nova e a FK confere que os pais têm o mesmo dono"

patterns-established:
  - "Mutação de policy permissiva isolada de UPDATE ou DELETE não vaza (o comando precisa enxergar a linha pela policy de SELECT); o furo real exige SELECT + comando permissivos juntos"
  - "Teste de integração com view lê como a dona (security_invoker): só passa se o RLS das 4 tabelas da cadeia deixar (receita, receita_ingrediente, ingrediente, ingrediente_preco)"

requirements-completed: [SEC-01, SEC-04, SEC-06, SEC-AUD-01]

coverage:
  - id: D5
    description: "Ana lança e corrige preço (qtd_embalagem, preco_embalagem) dos ingredientes da A; não muda vigente_desde, ingrediente_id, confeitaria_id, id nem criado_em e não apaga preço (42501 do GRANT)"
    requirement: "SEC-04"
    verification:
      - kind: integration
        ref: "supabase/tests/database/75_ataque_ingrediente_preco.test.sql#controles e colunas protegidas"
        status: pass
    human_judgment: false
  - id: D5-integracao
    description: "Preço novo lançado pela Ana move o custo do Leite condensado na v_ingrediente_custo_atual lida como Ana (0,017190 para 0,020000)"
    requirement: "SEC-04"
    verification:
      - kind: integration
        ref: "supabase/tests/database/75_ataque_ingrediente_preco.test.sql#integração"
        status: pass
    human_judgment: false
  - id: D4-receitas
    description: "Ana cria, edita e arquiva categoria e receita da A, cria e edita a quantidade e APAGA composição; DELETE de categoria e receita é 42501; restaurar categoria com nome em uso é 23505"
    requirement: "SEC-06"
    verification:
      - kind: integration
        ref: "supabase/tests/database/76_ataque_receitas.test.sql#controle positivo, arquivar em vez de apagar"
        status: pass
    human_judgment: false
  - id: D1-isolamento
    description: "Bia e Caio não leem, não alteram, não arquivam nem apagam preço, categoria, receita nem composição da A; ligação cruzada dá 23503 (casos 1, 2, 3, 6)"
    requirement: "SEC-01"
    verification:
      - kind: integration
        ref: "supabase/tests/database/75_ataque_ingrediente_preco.test.sql e 76_ataque_receitas.test.sql#Bia e Caio"
        status: pass
    human_judgment: false
  - id: D7-colunas
    description: "Colunas estruturais não se editam (receita_ingrediente.receita_id/ingrediente_id, ingrediente_preco.ingrediente_id/vigente_desde) e valores absurdos (rendimento 0, quantidade NaN, massa < peso) barram em 23514 depois de atravessar grant e policy"
    requirement: "SEC-04"
    verification:
      - kind: integration
        ref: "supabase/tests/database/76_ataque_receitas.test.sql#valores absurdos e colunas protegidas"
        status: pass
    human_judgment: false

duration: 25min
completed: 2026-12-03
status: complete
---

# Phase 2 Plan 04: preço e receitas isolados por confeitaria Summary

**A cadeia ingrediente -> preço -> receita -> composição fica fechada por confeitaria: grants por coluna e policies por vínculo em `ingrediente_preco`, `categoria`, `receita` e `receita_ingrediente`, com histórico de preço sem DELETE nem troca de data, categoria e receita que só arquivam, e 15 mutações registradas (todas vistas vermelhas, exceto 1 que provou a regra "policy isolada de DELETE não vaza").**

## Performance

- **Duração:** cerca de 25 min (15:02Z a 15:13Z no relógio do banco, estimada)
- **Tarefas:** 2
- **Arquivos:** 4 criados, 1 alterado

## Accomplishments

- Migration `policies_ingrediente_preco`: `revoke all`, `grant select`, `grant insert (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)`, `grant update (qtd_embalagem, preco_embalagem)`, sem DELETE; policies `ingrediente_preco_select/insert/update` com a forma única. Cabeçalho em PT-BR explica por que preço é editável (D5), por que a data e o ingrediente não são (reescreveriam o histórico ou moveriam o preço), a ligação cruzada pela FK composta e USING x WITH CHECK.
- `75_ataque_ingrediente_preco.test.sql` (38 asserções): controles positivos, integração (Leite condensado de 0,017190 para 0,020000 na `v_ingrediente_custo_atual` lida como Ana), valores absurdos (23514), colunas protegidas com mensagem do GRANT, caso 3 (23503), IDOR da Bia, Caio sem vínculo e prova de catálogo.
- Migration `policies_receitas`: matriz exata das 3 tabelas. `categoria` e `receita` sem DELETE (arquivam); `receita_ingrediente` com `grant delete` + `receita_ingrediente_delete` (USING) e só `quantidade` editável. Cabeçalho explica o que apaga e o que arquiva (D4) e por que a linha da composição não troca de receita nem de ingrediente (outra linha).
- `76_ataque_receitas.test.sql` (81 asserções): controles positivos completos (cria categoria, receita, receita por peso e composição; dobra quantidade; apaga a composição; arquiva), integração com `v_receita_custo` lida como Ana (custo 1,718987 para 3,437975 ao dobrar; 0 sem composição; rendimento por peso 28), 23505 ao restaurar categoria com nome em uso, DELETE de categoria e receita em 42501, 6 ataques de colunas por tabela, valores absurdos, caso 3 em três formas (receita da B com ingrediente da A, receita da A com ingrediente da B, receita da B com categoria da A), IDOR e UPDATE/DELETE escondidos pelo RLS conferidos como postgres, Caio e provas de catálogo.
- Vitest `acesso-sem-vinculo`: nova lista `SEM_DELETE` (confeitaria, categoria, ingrediente, ingrediente_preco, receita, membro); nelas a autenticada sem vínculo precisa receber 42501 do GRANT no DELETE (antes só se conferia "0 linhas"). Aperto, não afrouxamento.
- Suíte final: pgTAP `Files=19, Tests=463, Result: PASS` (de `Files=17, Tests=344`); Vitest 138 testes, 2 arquivos.

## Task Commits

1. **Tarefa 1: ingrediente_preco (D5, D7)** - `e3bbe57` (feat)
2. **Tarefa 2: categoria, receita e composição (D4, D7)** - `96a7fcd` (feat)

**Plan metadata:** não commitado (`commit_docs: false`; skipped (commit_docs disabled)).

## RED (saída vermelha sanitizada)

**Tarefa 1** (`75`, sem a migration; 38 asserções, 24 vermelhas pelo motivo certo; o resto passou de propósito, por serem estados que já eram verdade ou controles):

```
Failed 1:  Ana vê os 15 preços da A                  have 0, want 15            (sem policy de SELECT)
Failed 3:  Ana lança preço novo no alvo da A          died 42501 new row violates row-level security policy
Failed 5-8: custo/preço lidos como Ana                have NULL                  (a view não enxerga nada)
Failed 9-11: preço negativo, qtd 0, qtd NaN           wanted 23514, sem exceção  (UPDATE nem alcança a linha)
Failed 12-16: vigente_desde, ingrediente_id, confeitaria_id, id, criado_em   wanted 42501, sem exceção (grant de tabela inteira)
Failed 17-18: INSERT com id e com criado_em           wanted 42501 'permission denied', veio a mensagem da policy
Failed 19: DELETE de preço                            wanted 42501, sem exceção
Failed 28-30, 32-34, 38: caso 3 (23503), Bia move preço, controles da Bia, conferências como postgres, catálogo
```

Primeira execução também apontou um erro do meu teste (`is(dinheiro, numeric)` sem cast), corrigido com `::numeric` antes de considerar o RED. Avaliação semântica: o alvo rodou até o fim; nenhuma falha é de fixture.

**Tarefa 2** (`76`, sem a migration; 81 asserções, 36 vermelhas):

```
Failed 1-3:  Ana vê 4 categorias / 9 receitas / 31 composições   have 0                (sem policy de SELECT)
Failed 5, 7, 18: INSERT da Ana em categoria e receita            died 42501 (policy ausente)
Failed 9-12, 15: v_receita_custo / rendimento lidos como Ana     have NULL
Failed 19-21: restaurar com nome em uso; DELETE de categoria e de receita   sem exceção (grant de DELETE ainda existe)
Failed 22-25: rendimento 0, massa < peso, quantidade NaN e 0    wanted 23514, sem exceção
Failed 26-28, 31-33, 35-38, 56: colunas protegidas               wanted 42501, sem exceção (grant de tabela inteira)
Failed 29-30, 34: INSERT com id / arquivado_em                   wanted 'permission denied', veio a mensagem da policy
Failed 57-59, 61, 69, 80-81: caso 3, controles da Bia, catálogo
```

## Mutações (furo aberto no banco local, teste vermelho, `db reset`)

**Tarefa 1 (arquivo 75):**

| # | Furo | Testes que ficaram `not ok` | Desfeito |
|---|------|------------------------------|----------|
| 1 | policy extra de INSERT em `ingrediente_preco` com `with check (true)` | #20 (Ana lança na B), #26 (Bia lança na A), #34 (intruso no alvo: have 3, want 2), #36 (Caio grava na A) | `db reset` |
| 2 | `grant update (vigente_desde)` | #12 (Ana muda a data, pela mensagem do GRANT), #21 (data virou 21/11 como postgres), #38 (catálogo) | `db reset` |
| 3 | `grant delete` + policy de DELETE por membro | #19 (Ana apaga preço), #21, #22, #23 (a linha sumiu), #32, #34, #38 | `db reset` |
| 4 | policy extra de SELECT `using (true)` | #2 (Ana vê 3 da B), #24, #25 (Bia vê 17 da A), #35, #37 (Caio) | `db reset` |
| 5 | `grant update (ingrediente_id)` | #13 (Ana move o preço para outro ingrediente), #22, #34 | `db reset` |

Na primeira passada da mutação 1 o teste do caso 3 também ficou vermelho, e foi um efeito colateral: com o furo a inserção da Bia na A entrava e o INSERT do caso 3 (mesma data) batia no índice único (23505) antes da FK composta. Corrigido: o payload do caso 3 usa data inédita (+6 min). Repetida a mutação 1, só os 4 testes acima ficam vermelhos e o caso 3 passa pela FK.

**Tarefa 2 (arquivo 76):**

| # | Furo | Testes que ficaram `not ok` | Desfeito |
|---|------|------------------------------|----------|
| 1 | só policy de DELETE `using (true)` em `receita_ingrediente` | nenhum (PASS): sozinha não vaza, porque o DELETE precisa enxergar a linha pela policy de SELECT; é o comportamento do Postgres, não falha do teste (mesma conclusão da mutação 6 do 02-03) | `db reset` |
| 1b | policy de SELECT e de DELETE permissivas juntas em `receita_ingrediente` | #4, #46, #47 (IDOR da composição), #68 (a composição da A sumiu ou mudou depois da Bia), #73, #79 (Caio apagou) | `db reset` |
| 2 | `grant delete on categoria` + policy de DELETE por membro | #20 (Ana apaga categoria), #42 (a categoria-alvo sumiu), #80 (catálogo) | `db reset` |
| 3 | policy extra de SELECT `using (true)` em `receita` | #4, #44 (IDOR da Bia em receita), #47, #48 (nem pela view), #72, #74 | `db reset` |
| 4 | `grant delete on receita` + policy de DELETE por membro | #21 (Ana apaga receita), #42, #80 | `db reset` |
| 5 | `grant update (receita_id, ingrediente_id)` na composição | #35, #36, #41 (linha-alvo mudou), #68, #79, #81 | `db reset` |
| 6 | policy extra de INSERT `with check (true)` em `receita_ingrediente` | #60 (caso 3: Bia com confeitaria A), #77 (Caio cria composição), #79 | `db reset` |
| 7 | `drop constraint receita_ingrediente_ingrediente_fk` | #57 (caso 3: receita da B com ingrediente da A passa sem 23503) | `db reset` |
| 8 | `grant update (id, confeitaria_id)` em `receita` | #26, #27 (Ana muda id e dono, pela mensagem do GRANT), #56 (Bia move a própria receita para a A) | `db reset` |
| 9 | SELECT e UPDATE permissivas juntas em `receita` | #4, #44, #47, #48, #66 (receita da A renomeada pela Bia), #67 (arquivada), #72, #74 | `db reset` |

O plano pedia 3 furos por tarefa; foram feitos 5 na Tarefa 1 e 10 (incluindo a 1b) na Tarefa 2. Depois de cada furo foi feito `npx supabase db reset` e a suíte voltou ao verde.

## Contagens

| Momento | pgTAP | Vitest |
|---------|-------|--------|
| Fim do 02-03 | Files=17, Tests=344 | 138 testes |
| Depois da Tarefa 1 | Files=18, Tests=382 | 138 testes |
| Depois da Tarefa 2 (final) | Files=19, Tests=463, Result: PASS | 138 testes, 2 arquivos |

Catálogo no banco local depois do final: `has_column_privilege('authenticated','public.ingrediente_preco','vigente_desde','UPDATE') or has_table_privilege(...,'DELETE')` = `f`; `has_table_privilege(... receita_ingrediente DELETE) and not ... categoria DELETE and not ... receita DELETE` = `t`.

## Decisions Made

- O `grant insert` de `ingrediente_preco` inclui `vigente_desde` (lançar reajuste agendado, D6, é uso normal), mas o `grant update` não: a data só é escolhida na hora de lançar. Quem errou a data lança outro preço.
- Conceito para estudo: duas portas em sequência (GRANT por coluna, depois RLS por linha) e a regra de que UPDATE e DELETE só alcançam linhas que a policy de SELECT deixa ver. Por isso uma policy permissiva isolada de UPDATE/DELETE não vaza e o furo real precisa de duas (mutações 1/1b, 9).
- Conceito para estudo: ordem dos erros. Um índice único (23505) responde antes de uma FK (23503), porque a FK é checada por um trigger AFTER; um teste do caso 3 com data repetida passaria pelo motivo errado.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Teste que passaria pelo motivo errado] 42501 do GRANT x 42501 da policy**
- **Found during:** desenho dos dois arquivos de teste (lição do 02-03)
- **Issue:** com um grant aberto, a policy ainda recusa com o mesmo 42501, deixando o teste verde com o furo aberto.
- **Fix:** todos os `throws_ok` de coluna e de DELETE conferem a mensagem `permission denied for table X`; os de policy conferem `new row violates row-level security policy for table "X"`. Com isso as mutações de grant (2 e 5 do 75; 2, 4, 5 e 8 do 76) ficaram vermelhas.
- **Committed in:** e3bbe57, 96a7fcd

**2. [Rule 1 - Teste que passaria pelo motivo errado] caso 3 mascarado por índice único**
- **Found during:** mutação 1 da Tarefa 1
- **Issue:** o INSERT da ligação cruzada reutilizava a data do INSERT legítimo da Bia; sob o furo, batia no índice único (23505) antes da FK composta.
- **Fix:** data inédita (+6 min) no payload do caso 3 e comentário no teste.
- **Committed in:** e3bbe57

**3. [Rule 1 - Bug no teste] contagem errada e tipo `dinheiro` no `is()`**
- **Found during:** primeira execução do 75
- **Issue:** `is(dinheiro, numeric)` não existe no pgTAP (faltava `::numeric`) e eu esperava 3 preços no alvo da A quando o correto é 2 (o original e o da Ana).
- **Fix:** cast e valor 2. O número esperado vem do desenho do teste, não do resultado; nenhuma asserção de segurança foi afrouxada.
- **Committed in:** e3bbe57

**4. [Rule 2 - Aperto no Vitest] DELETE da autenticada sem vínculo**
- **Found during:** leitura das expectativas de `acesso-sem-vinculo` (aviso do 02-03)
- **Issue:** as tabelas fechadas agora respondem 42501 ao DELETE (sem grant), mas o Vitest só conferia "0 linhas" e `error` apenas para o visitante; passaria mesmo se o grant voltasse com RLS escondendo.
- **Fix:** lista `SEM_DELETE` (confeitaria, categoria, ingrediente, ingrediente_preco, receita, membro) com 42501 obrigatório para a autenticada. As demais (custo_fixo, produto e receita_ingrediente) seguem "0 linhas". Nenhuma expectativa foi afrouxada, e `70_acesso` não precisou mudar (suas leituras e INSERT continuam válidos).
- **Committed in:** e3bbe57, 96a7fcd

### Desvios de processo (regras do projeto sobrepostas ao GSD)

- **RED sem commit próprio**, como nos planos anteriores: CLAUDE.md proíbe commit com `npm test` vermelho; o RED foi executado e registrado acima. O "TDD Gate Compliance" do GSD pode acusar RED/GREEN por commit; é intencional.
- Tipo de commit `feat(02-04)` nas duas tarefas (cada uma traz migration), assunto em PT-BR.
- A contagem de asserções do `plan()` foi acertada depois da primeira execução (75: 40 para 38; 76: 77 para 81), porque o plano de pgTAP é uma contagem manual e o erro era meu, não do comportamento testado.

**Total de desvios:** 4 correções (3 de teste, 1 aperto de Vitest) + 3 de processo documentados.
**Impacto no plano:** nenhum teste foi afrouxado; nenhuma decisão aprovada (D1 a D16, OQ*) foi alterada.

## Issues Encountered

- A mutação 1 do 76 (policy de DELETE isolada) não deixou nada vermelho: é o comportamento do Postgres (comando precisa enxergar a linha pelo SELECT), registrado como na 02-03. A prova do DELETE vem da 1b.

## Stubs

Nenhum stub, TODO ou dado placeholder introduzido.

## Threat Flags

Nenhuma superfície nova fora do `<threat_model>`. T-02-17 (preço de outra confeitaria): mutações 1 e 4 do 75. T-02-18 (data/DELETE de preço): 2 e 3 do 75. T-02-19 (ligação cruzada): mutação 7 do 76 e o caso 3 de ambos. T-02-20 (apagar em vez de arquivar): 2 e 4 do 76. T-02-21 (IDOR em receitas): 3 e 9 do 76. Dados dos testes só com `@exemplo.test`, sem senha nem hash.

## User Setup Required

None - nada executado contra Supabase Cloud.

## Next Phase Readiness

- Pronto para o `02-05`: as policies de `receita` já deixam `v_receita_custo` legível pela dona; falta `produto` para `v_produto_preco` e para reativar a leitura como Ana no `74` (candidato do plano de integração final).
- Pontos a lembrar para os próximos planos:
  - `71_grants` (A7, LOCK TABLE) usa `ingrediente` como alvo; `receita_ingrediente` mantém DELETE de tabela de propósito (D4) e continua "trancável" por quem tiver conexão SQL direta como `authenticated`; o PostgREST não expõe LOCK TABLE (resíduo para a auditoria 02-09).
  - A tela (Fase 4) precisa tratar o 23505 ao restaurar categoria, receita, ingrediente ou produto arquivados.
  - O 02-06 deve criar o registro imutável de correção de preço (D5): hoje a Ana pode corrigir `preco_embalagem` sem rastro.
  - Depois de `db reset`, rodar um pgTAP isolado exige `000-setup.sql` antes (`npx supabase test db supabase/tests/database/000-setup.sql <arquivo>`).
  - Ao fechar `custo_fixo` e `produto` nos planos seguintes, acrescentar `produto`/`custo_fixo` à lista `SEM_DELETE` do Vitest se perderem o DELETE.
- Comandos para o Lukas conferir sozinho: `npx supabase db reset && npx supabase test db` (espera `Files=19, Tests=463, Result: PASS`), `npm run test:js` (`138 passed`), e no banco local `select has_column_privilege('authenticated','public.ingrediente_preco','vigente_desde','UPDATE') or has_table_privilege('authenticated','public.ingrediente_preco','DELETE')` deve imprimir `f`.

## Self-Check: PASSED

- Arquivos existem: as 2 migrations (`20261203150241_policies_ingrediente_preco.sql`, `20261203150827_policies_receitas.sql`) e os 2 testes (`75_ataque_ingrediente_preco.test.sql`, `76_ataque_receitas.test.sql`).
- Commits `e3bbe57` e `96a7fcd` presentes na branch `fase-2/multi-confeitaria`; `git rev-list --count e3e9a62..HEAD` = 2.
- Critérios: `Files=18` e `Files=19` com `Result: PASS`; `grep -c "to authenticated"` na migration de preço = 6 (>= 3); `grep -c 23503` no 75 = 2; `grep -c receita_ingrediente_delete` = 1; `grep -c v_receita_custo` no 76 = 9; catálogos `f` e `t`; mutações registradas (15).

---
*Phase: 02-multi-confeitaria-e-seguranca*
*Completed: 2026-12-03*
