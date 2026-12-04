---
phase: 02-multi-confeitaria-e-seguranca
plan: 03
subsystem: database
tags: [postgres, supabase, rls, policies, column-grants, partial-unique-index, archiving, pgtap, security-hardening]

requires:
  - phase: 02-multi-confeitaria-e-seguranca
    provides: tabela membro, helpers tests.* (02-01); grants_base com anon fechado e default privileges (02-02)
provides:
  - migration categoria_arquivamento (categoria.arquivado_em + índice único parcial categoria_nome_unico_ativo)
  - migration policies_confeitaria (grants por coluna + policies confeitaria_select e confeitaria_update, sem INSERT nem DELETE)
  - 17_categoria_arquivamento.test.sql (25 asserções: unidade, regra, abuso, integração com o gabarito)
  - 74_ataque_confeitaria.test.sql (28 asserções: A4, IDOR, colunas protegidas, valores absurdos, D11)
  - CLAUDE.md (e espelho) com a armadilha do índice parcial atualizada: categoria arquiva
affects: [02-04, 02-05, 02-06, 02-07, 02-08, 02-09]

actuals:
  tokens: 11000
  tasks: 2
  commits: 2
plan_head_before: b1fbf5cf1261feaa795d2f0f05b6b38779c92d24
plan_head_after: e3e9a62aac20650165f240f25811c24d7c5f4ffe

tech-stack:
  added: []
  patterns:
    - "Tabela do inquilino compara o PRÓPRIO id com membro (id in (select m.confeitaria_id ...)); as demais comparam confeitaria_id"
    - "Contador de linhas afetadas pg_temp.afetadas(comando) no teste: diferencia UPDATE 'permitido' (1 linha) de UPDATE 'escondido pelo RLS' (0 linhas), já que data-modifying CTE não cabe dentro de select is(...)"
    - "throws_ok 42501 com a MENSAGEM esperada ('permission denied for table ...') para provar que a barreira é o GRANT e não a policy (as duas dão 42501)"
    - "Assertivas de controle usam array_agg em vez de subconsulta escalar, para um vazamento do RLS deixar o teste vermelho em vez de abortar o arquivo"

key-files:
  created:
    - supabase/migrations/20261203144801_categoria_arquivamento.sql
    - supabase/migrations/20261203145122_policies_confeitaria.sql
    - supabase/tests/database/17_categoria_arquivamento.test.sql
    - supabase/tests/database/74_ataque_confeitaria.test.sql
  modified:
    - CLAUDE.md
    - Claude-Outputs/CLAUDE.md

key-decisions:
  - "Ninguém do app cria nem apaga confeitaria (D3): sem grant de INSERT/DELETE e sem policy desses comandos; a confeitaria nasce com o convite, feito pelo admin"
  - "Dona edita só 5 colunas de confeitaria (D7); id e criado_em nunca (A6)"
  - "Categoria passa a arquivar (D4): nome único só entre ativas, restaurar com conflito dá 23505; só custo_fixo mantém nome único sempre"

patterns-established:
  - "Mutação de grant de coluna só é discriminante se o teste conferir a mensagem do erro: UPDATE de id com o grant aberto ainda cai no WITH CHECK da policy (também 42501)"
  - "Uma policy de UPDATE permissiva sozinha não vaza: o UPDATE precisa enxergar a linha pela policy de SELECT; o furo real exige as duas permissivas"

requirements-completed: [SEC-01, SEC-02, SEC-04, SEC-06, SEC-AUD-01]

coverage:
  - id: D1
    description: "Categoria arquiva em vez de apagar: arquivar libera o nome, duas arquivadas coexistem, restaurar com ativa de mesmo nome (sem diferenciar maiúsculas) é recusado com 23505, arquivar e restaurar não dribla o nome único"
    requirement: "SEC-06"
    verification:
      - kind: integration
        ref: "supabase/tests/database/17_categoria_arquivamento.test.sql#regra + abuso (asserções 8 a 17)"
        status: pass
    human_judgment: false
  - id: D2
    description: "Arquivar a categoria de uma receita do seed A não muda rendimento (28), custo total (2,0760), preço sugerido (4,15) nem nenhuma linha de v_produto_preco"
    requirement: "SEC-06"
    verification:
      - kind: integration
        ref: "supabase/tests/database/17_categoria_arquivamento.test.sql#integração (asserções 20 a 25)"
        status: pass
    human_judgment: false
  - id: D3
    description: "A dona lê e altera só a própria confeitaria, só nas 5 colunas permitidas; com vínculo em A e C vê exatamente 2; Bia e Caio não leem nem alteram a A (0 linhas)"
    requirement: "SEC-01"
    verification:
      - kind: integration
        ref: "supabase/tests/database/74_ataque_confeitaria.test.sql#controles, caso 1, 2, 6, D11"
        status: pass
    human_judgment: false
  - id: D4
    description: "Ninguém do app cria nem apaga confeitaria (INSERT e DELETE recusados com 42501 pelo GRANT, inclusive para a dona); id e criado_em não são alteráveis (A6)"
    requirement: "SEC-02"
    verification:
      - kind: integration
        ref: "supabase/tests/database/74_ataque_confeitaria.test.sql#A4/D3 e A6 (asserções 9-12, 18-19, 23)"
        status: pass
      - kind: integration
        ref: "tests/integracao/acesso-sem-vinculo.test.ts (INSERT 42501, UPDATE/DELETE sem efeito em confeitaria)"
        status: pass
    human_judgment: false

duration: 20min
completed: 2026-12-03
status: complete
---

# Phase 2 Plan 03: categoria arquivável e confeitaria isolada Summary

**Categoria passa a arquivar (índice único parcial) e a tabela `confeitaria` ganha grants por coluna e policies por vínculo, sem INSERT nem DELETE para ninguém do app, com 8 mutações registradas (7 vistas vermelhas e 1 que provou ser redundante).**

## Performance

- **Duração:** cerca de 20 min (14:38Z a 14:57Z, estimada)
- **Tarefas:** 2
- **Arquivos:** 4 criados, 2 alterados

## Accomplishments

- Migration `categoria_arquivamento`: `alter table ... add column arquivado_em timestamptz` (linhas existentes ficam nulas = ativas), `drop index categoria_nome_unico` (era índice, não constraint) e `create unique index categoria_nome_unico_ativo ... where arquivado_em is null`. Cabeçalho em PT-BR explica índice parcial, por que `drop index` basta, por que as linhas ficam ativas e o que acontece ao restaurar.
- `17_categoria_arquivamento.test.sql` (25 asserções): catálogo (coluna, tipo, nulo, índice antigo ausente, índice novo UNIQUE com WHERE), regra (arquivar libera o nome, duas arquivadas coexistem, restaurar com conflito e duplicata por caixa dão 23505, sequência arquivar/restaurar não dribla), apagar categoria em uso segue 23503 (com controle de que o DELETE de categoria sem uso funciona) e integração com o gabarito (foto de `v_produto_preco` antes e depois, diferença vazia nos dois sentidos).
- Armadilha do CLAUDE.md atualizada: a lista de tabelas que arquivam passa a incluir categoria; só `custo_fixo` fica com nome único sempre. Espelho `Claude-Outputs/CLAUDE.md` idêntico (`cmp` sem diferença).
- Migration `policies_confeitaria`: `revoke all ... from anon, authenticated`; `grant select`; `grant update (nome, markup_padrao, taxa_cartao, producao_mensal_estimada, meta_lucro_mensal)`; policies `confeitaria_select` e `confeitaria_update` (USING e WITH CHECK) por `id in (select ... from membro ...)`. Sem grant nem policy de INSERT/DELETE.
- `74_ataque_confeitaria.test.sql` (28 asserções): controles positivos (Ana lê 1, altera markup e as outras colunas), integração (markup 1,5 da Ana leva o sugerido do Brigadeiro Tradicional de 4,15 para 5,19), valores absurdos (produção 0 e taxa 1 dão 23514 depois de atravessar grant e policy), A4/caso 5/D3 (INSERT e DELETE recusados para Ana, Bia e Caio), A6 (id e criado_em), IDOR da Bia e do Caio (vazio e 0 linhas, conferido como postgres) e D11 (Ana com A e C vê exatamente 2; UPDATE na B afeta 0 linhas).
- Suíte: de `Files=15, Tests=291` (fim do 02-02) para `Files=17, Tests=344`; Vitest segue em 138 testes.

## Task Commits

1. **Tarefa 1: categoria arquivável (D4)** - `90a47c5` (feat)
2. **Tarefa 2: confeitaria, dona lê e ajusta a própria (D3, A4)** - `e3e9a62` (feat)

**Plan metadata:** não commitado (`commit_docs: false`; skipped (commit_docs disabled)).

## RED (saída vermelha sanitizada)

**Tarefa 1** (`17_categoria_arquivamento`, sem a migration; falha pelo motivo certo, coluna e índice inexistentes):

```
Failed test 4: "o índice único total antigo não existe mais"
Failed test 5: "o índice único parcial existe"
Failed test 6/7: matches do indexdef (test result was NULL)
Failed test 8:  "arquivar a categoria ..."   died: 42703: column "arquivado_em" of relation "categoria" does not exist
Failed test 9:  "... nome liberado ..."      died: 23505 duplicate key ... categoria_nome_unico
Failed test 10: died: 42703 column "arquivado_em" ... does not exist
Bad plan. You planned 25 tests but ran 10.   Result: FAIL
```

Os testes 1 a 3 (catálogo da coluna) já falhavam pela mesma causa; o arquivo abortou no 11 (consulta usa `arquivado_em`). Avaliação: rodou até onde a coluna era necessária, cada falha é o comportamento planejado ausente. RED válido.

**Tarefa 2** (`74_ataque_confeitaria`, sem a migration): 20 das 28 asserções vermelhas pelo motivo certo:

```
Failed 1, 2:   Ana lê exatamente 1 confeitaria / é a A        (sem policy: have 0 linhas)
Failed 3, 6:   Ana altera markup e as 4 colunas               (0 linhas afetadas)
Failed 4, 5:   preço sugerido não sobe (4,15 em vez de 5,19)  (o UPDATE não chegou)
Failed 7, 8:   produção 0 e taxa 1 sem exceção 23514          (UPDATE nem alcança a linha)
Failed 10:     DELETE da própria confeitaria: no exception (wanted 42501)   (grant de DELETE ainda existe)
Failed 11, 12: UPDATE de id e criado_em: no exception (wanted 42501)         (grant de UPDATE de tabela inteira)
Failed 13, 14, 17, 19, 20, 24, 25, 26, 27
Result: FAIL   (Tests=28)
```

Passaram de propósito os controles e comportamentos que já eram verdadeiros (INSERT recusado só pela falta de policy, IDOR, Caio vazio, UPDATE escondido da Bia). Eles só ficam discriminantes com as mutações abaixo. Avaliação semântica: o alvo rodou até o fim; nenhuma falha é de fixture. RED válido.

## Mutações (furo aberto no banco local, teste vermelho, `db reset`)

| # | Furo | Teste que ficou `not ok` (74 ou 17) | Desfeito |
|---|------|-------------------------------------|----------|
| 1 | `drop index categoria_nome_unico_ativo; create unique index ... (confeitaria_id, lower(nome))` SEM o WHERE | 17 #7 (WHERE ausente no indexdef), #9 (nome liberado), #11 (duas arquivadas coexistem), #12 (terceira ativa não entra), #13 (restaurar passa sem 23505, pois a terceira nem existe) e #17 | `db reset` |
| 2 | `grant insert on public.confeitaria to authenticated` + policy de INSERT `to authenticated` com `with check (true)` | 74 #9 (Ana cria), #18 (Bia cria), #23 (Caio cria): A4/caso 5 | `db reset` |
| 3 | policy extra `for select to authenticated using (true)` em confeitaria | 74 #1, #2, #14, #15 (IDOR da Bia), #21 (Caio vê tudo), #25, #26 (D11) | `db reset` |
| 4 | `grant update (id, criado_em) on public.confeitaria to authenticated` | 74 #11 (id) e #12 (criado_em): A6 | `db reset` |
| 4b | só `grant update (id)` | 74 #11 (só se o teste conferir a mensagem do GRANT; ver Deviations 2) | `db reset` |
| 5 | `grant delete` + policy de DELETE `using (true)` | 74 #10 (Ana apaga a A) e #19 (Bia apaga a A): D3 | `db reset` |
| 6 | só policy de UPDATE permissiva (`using (true) with check (true)`) | nenhum (PASS): sozinha não vaza, porque o UPDATE precisa enxergar a linha pela policy de SELECT; anotado, não é falha do teste | `db reset` |
| 7 | policy de SELECT e de UPDATE permissivas juntas | 74 #1, #2, #14, #15, #20 e #24 (markup da A mudou para 0,1 pela Bia/Caio), #21, #25, #26, #28 | `db reset` |

Depois de cada furo foi feito `npx supabase db reset` e a suíte voltou ao verde.

## Contagens

| Momento | pgTAP | Vitest |
|---------|-------|--------|
| Fim do 02-02 | Files=15, Tests=291 | 138 testes |
| Depois da Tarefa 1 | Files=16, Tests=316 | 138 testes |
| Depois da Tarefa 2 (final) | Files=17, Tests=344, Result: PASS | 138 testes, 2 arquivos |

Catálogo no banco local após o final: `has_table_privilege('authenticated','public.confeitaria','INSERT') or ...'DELETE'` = `f`; `has_column_privilege(..., 'id', 'UPDATE')` = `f`.

## Mudança no CLAUDE.md

- **O que:** na seção "Armadilhas conhecidas", o item "Índice único parcial com arquivados" agora lista ingrediente, receita, produto e categoria (esta desde a Fase 2, D4), cita o 23505 ao desarquivar sem diferenciar maiúsculas e diz que só `custo_fixo` não arquiva.
- **Onde:** `CLAUDE.md` e, na mesma tarefa, cópia idêntica em `Claude-Outputs/CLAUDE.md` (`cmp` sem diferença).
- **Por quê:** a frase antiga ("`categoria` e `custo_fixo` não arquivam") ficou falsa com a migration `categoria_arquivamento`; o critério `grep -c "não arquivam" CLAUDE.md` = 0.

## Decisions Made

- `confeitaria` não tem policy de INSERT nem de DELETE de propósito: grant ausente (42501) e, depois dele, RLS sem policy do comando. O teste confere a mensagem do GRANT, então só a primeira camada conta como prova.
- Conceito para estudo: em uma tabela de inquilino a policy compara o próprio `id`; e UPDATE/DELETE precisam passar também pela policy de SELECT (a linha tem de ser visível), por isso um furo isolado de UPDATE não vaza. Defesa em profundidade: duas camadas dizendo "não".

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Bloqueio] "v_produto_preco lida como Ana" não é possível ainda**
- **Found during:** Tarefa 2, desenho do teste de integração
- **Issue:** as policies de `produto`, `receita` e demais cadastros só chegam nos planos 02-04 e seguintes. Como a view tem `security_invoker`, a Ana leria 0 linhas hoje, mesmo depois do ajuste de markup.
- **Fix:** a Ana altera o markup (grant + policy provados) e a leitura da view é feita como postgres logo depois (`tests.sair()`), com a explicação no teste. A integração prova que a alteração feita pelo caminho da Ana mexe no cálculo (4,15 para 5,19). Quando 02-04/05 abrirem produto e receita, a leitura como Ana pode ser reativada no `74` (candidato para o plano de integração final).
- **Files modified:** supabase/tests/database/74_ataque_confeitaria.test.sql
- **Committed in:** e3e9a62

**2. [Rule 1 - Teste que passaria pelo motivo errado] 42501 do GRANT x 42501 da policy**
- **Found during:** Tarefa 2, planejando a mutação 4 (`grant update (id)`)
- **Issue:** com o grant de `id` aberto, o UPDATE de `id` ainda era recusado pelo WITH CHECK da policy, também com 42501. O teste ficaria verde com o furo aberto. O mesmo vale para INSERT e DELETE.
- **Fix:** todos os `throws_ok` de 42501 conferem também a mensagem `permission denied for table confeitaria` (barreira do GRANT). Com isso a mutação `grant update (id)` ficou vermelha. Comentário no teste explica.
- **Files modified:** supabase/tests/database/74_ataque_confeitaria.test.sql
- **Committed in:** e3e9a62

**3. [Rule 1 - Bug no teste] Subconsulta escalar abortava o arquivo sob vazamento**
- **Found during:** Tarefa 2, mutação 3
- **Issue:** `select is((select id::text from confeitaria), ...)` aborta com "more than one row returned" se o RLS vazar, deixando os ataques seguintes sem rodar (mutação "verde por abortar").
- **Fix:** `array_agg(id::text)` contra um array esperado; o vazamento vira asserção vermelha e o arquivo roda até o fim.
- **Committed in:** e3e9a62

**4. [Rule 3 - Bloqueio] CTE de escrita não cabe dentro de `select is(...)`**
- **Found during:** Tarefa 2, primeira execução
- **Issue:** `with u as (update ... returning 1)` embutido numa subconsulta dá "WITH clause containing a data-modifying statement must be at the top level".
- **Fix:** função auxiliar `pg_temp.afetadas(comando)` no próprio arquivo (schema temporário, some ao fim da sessão, nunca vira migration), com `grant execute ... to authenticated`.
- **Committed in:** e3e9a62

### Desvios de processo (regras do projeto sobrepostas ao GSD)

- **RED sem commit próprio**, como nos planos anteriores: CLAUDE.md proíbe commit com `npm test` vermelho; o RED foi executado e está registrado acima. O "TDD Gate Compliance" do GSD pode acusar RED/GREEN por commit; é intencional.
- Tipo de commit `feat(02-03)` nas duas tarefas (cada uma traz migration), assunto em PT-BR.
- **Comando de mutação isolada:** depois de um `db reset` o schema `tests` some; para rodar só o `74` é preciso incluir antes o `000-setup.sql` (`npx supabase test db supabase/tests/database/000-setup.sql supabase/tests/database/74_ataque_confeitaria.test.sql`). Detalhe de ferramenta, sem efeito na suíte inteira.

**Total de desvios:** 4 correções (1 de escopo de integração, 2 de teste, 1 de ferramenta) + 3 de processo documentados.
**Impacto no plano:** nenhum teste foi afrouxado (as correções 2 e 3 deixaram os testes mais estritos); nenhuma decisão aprovada (D1 a D16, OQ*) foi alterada.

## Issues Encountered

- A mutação 6 (policy de UPDATE permissiva isolada) não deixou nada vermelho: não é buraco do teste, é o comportamento do Postgres (UPDATE exige visibilidade pela policy de SELECT). A prova do UPDATE vem da mutação 7 (SELECT e UPDATE permissivas).
- O plano pedia 3 furos para a Tarefa 2; foram feitos 7 (incluindo o par e o DELETE), mais 1 na Tarefa 1.

## Stubs

Nenhum stub, TODO ou dado placeholder introduzido.

## Threat Flags

Nenhuma superfície nova fora do `<threat_model>`. T-02-13 (INSERT em confeitaria) provada pela mutação 2; T-02-14 (alterar confeitaria alheia) pelas mutações 3 e 7; T-02-15 (id/criado_em) pela 4; T-02-16 (nome duplicado via arquivar/restaurar) pela 1. Dados dos testes só com `@exemplo.test`, sem senha, sem hash.

## User Setup Required

None - nenhuma configuração de serviço externo. Nada foi executado contra Supabase Cloud.

## Next Phase Readiness

- Pronto para `02-04`: `categoria.arquivado_em` existe, então o grant de UPDATE de categoria pode incluir a coluna. A policy de `produto`/`receita` fará a view `v_produto_preco` voltar a ser legível pela dona (então a integração do `74` pode ler a view como Ana).
- Pontos a lembrar: a tela da Fase 4 precisa tratar o 23505 ao restaurar categoria/ingrediente/receita/produto; `70_acesso` e o Vitest ainda contam com UPDATE/DELETE "sem efeito" nas tabelas ainda não migradas.
- Comandos para o Lukas conferir sozinho: `npx supabase db reset && npx supabase test db` (espera `Files=17, Tests=344, Result: PASS`), `npm test` (Vitest `138 passed`), `cmp CLAUDE.md Claude-Outputs/CLAUDE.md` (sem saída) e, no banco local, `select has_table_privilege('authenticated','public.confeitaria','INSERT') or has_table_privilege('authenticated','public.confeitaria','DELETE')` deve imprimir `f`.

## Self-Check: PASSED

- Arquivos existem: `supabase/migrations/20261203144801_categoria_arquivamento.sql`, `supabase/migrations/20261203145122_policies_confeitaria.sql`, `supabase/tests/database/17_categoria_arquivamento.test.sql`, `supabase/tests/database/74_ataque_confeitaria.test.sql`.
- Commits `90a47c5` e `e3e9a62` presentes na branch `fase-2/multi-confeitaria`; `git rev-list --count b1fbf5c..HEAD` = 2.
- Critérios: `Files=17` e `Result: PASS`; `grep -c "where arquivado_em is null"` na migration de categoria >= 1; `grep -c "não arquivam" CLAUDE.md` = 0; `cmp CLAUDE.md Claude-Outputs/CLAUDE.md` = 0; `grep -c confeitaria_select` na migration = 1; catálogo `f` e `f`; mutações registradas (8).

---
*Phase: 02-multi-confeitaria-e-seguranca*
*Completed: 2026-12-03*
