---
phase: 02-multi-confeitaria-e-seguranca
plan: 05
subsystem: database
tags: [postgres, supabase, rls, policies, column-grants, pgtap, meta-tests, security-hardening, vitest]

requires:
  - phase: 02-multi-confeitaria-e-seguranca
    provides: tabela membro e helpers tests.* (02-01); grants_base (02-02); policies das 7 tabelas anteriores (02-03, 02-04)
provides:
  - migration policies_custo_fixo (grants por coluna, DELETE de tabela, 4 policies)
  - migration policies_produto (grants por coluna, sem DELETE, sem UPDATE de receita_id, 3 policies)
  - 77_ataque_custos_e_produtos.test.sql (77 asserções)
  - 72_policies.test.sql (17 meta-testes de catálogo: policies e matriz de grants por coluna)
  - 78_ataque_isolamento.test.sql (12 asserções: Ana, Bia e Caio contra as 13 relações, com cobertura conferida no catálogo)
  - Vitest acesso-sem-vinculo: TABELAS_COM_DELETE, UPDATE de coluna protegida e INSERT com id pela API real
affects: [02-06, 02-07, 02-08, 02-09]

actuals:
  tokens: 26000
  tasks: 2
  commits: 2
plan_head_before: 96a7fcd74f0d9d2fb06c8aabb9ae0b33f91d54b0
plan_head_after: c7f785b1225851d1441d3d3518623d0bede9435d

tech-stack:
  added: []
  patterns:
    - "Meta-teste = is_empty sobre uma consulta que lista VIOLAÇÕES do catálogo, sempre acompanhado de um controle de universo não vazio"
    - "Função de contagem auxiliar tests.contar_relacoes criada DENTRO da transação do teste (rollback a apaga) e que percorre pg_class: relação nova entra na cobertura sozinha"
    - "Lista TABELAS_COM_DELETE (e não a inversa): tabela nova nasce sem DELETE e o teste HTTP já exige 42501 do GRANT nela"

key-files:
  created:
    - supabase/migrations/20261203151720_policies_custo_fixo.sql
    - supabase/migrations/20261203151724_policies_produto.sql
    - supabase/tests/database/77_ataque_custos_e_produtos.test.sql
    - supabase/tests/database/72_policies.test.sql
    - supabase/tests/database/78_ataque_isolamento.test.sql
  modified:
    - supabase/tests/database/70_acesso.test.sql
    - supabase/tests/database/74_ataque_confeitaria.test.sql
    - tests/integracao/acesso-sem-vinculo.test.ts

key-decisions:
  - "custo_fixo apaga (nada aponta para ele; vendas guardam snapshot) e produto só arquiva (vendas futuras apontam para ele) (D4)"
  - "produto.receita_id entra só no INSERT: trocar a receita reescreveria custo e lucro do produto; quem errou cria outro e arquiva este (decisão 9)"
  - "Meta-testes fixam a forma única D1: toda policy to authenticated, uma por comando (nenhuma for all), auth.uid() embrulhado, subconsulta em membro fora de membro"

patterns-established:
  - "View com security_invoker=false que depende de OUTRA view security_invoker=true não vaza sozinha (o JOIN com a view interna devolve vazio); por isso a mutação das views precisa mirar uma view que lê tabelas direto"
  - "DELETE sem WHERE não lê coluna e por isso não passa pela policy de SELECT: é o ataque que prova uma policy de DELETE permissiva; DELETE com WHERE precisa de SELECT permissivo junto"

requirements-completed: [SEC-01, SEC-03, SEC-04, SEC-06, SEC-AUD-01]

coverage:
  - id: D4-custos-produtos
    description: "Ana cria, edita e APAGA custo fixo da A; cria, edita e arquiva produto da A; DELETE de produto (42501, GRANT) e troca de receita_id (42501, GRANT) recusados"
    requirement: "SEC-06"
    verification:
      - kind: integration
        ref: "supabase/tests/database/77_ataque_custos_e_produtos.test.sql#controle positivo, D4 e decisão 9"
        status: pass
    human_judgment: false
  - id: D4-integracao
    description: "Alterar valor_mensal move custo_fixo_mensal em v_custo_fixo_unitario (68+5 para 123 e 173) e alterar preco_praticado move o lucro em v_produto_preco (9,635 para 19,635), ambas lidas como Ana"
    requirement: "SEC-04"
    verification:
      - kind: integration
        ref: "supabase/tests/database/77_ataque_custos_e_produtos.test.sql#integração"
        status: pass
    human_judgment: false
  - id: D1-isolamento
    description: "Bia e Caio não leem, não criam, não alteram nem apagam custo fixo e produto da A; ligação cruzada dá 23503; Ana lê exatamente as linhas da A nas 13 relações e nenhuma da B"
    requirement: "SEC-01"
    verification:
      - kind: integration
        ref: "supabase/tests/database/77_ataque_custos_e_produtos.test.sql e 78_ataque_isolamento.test.sql"
        status: pass
    human_judgment: false
  - id: D1-meta
    description: "Toda tabela tem SELECT para {authenticated}; nenhuma policy para public/anon, for all ou true; auth.uid() sempre embrulhado; policies fora de membro citam membro"
    requirement: "SEC-03"
    verification:
      - kind: integration
        ref: "supabase/tests/database/72_policies.test.sql#policies"
        status: pass
    human_judgment: false
  - id: D7-grants
    description: "Nenhum INSERT/UPDATE de tabela inteira; id, criado_em, confeitaria_id sem UPDATE; id e criado_em sem INSERT; DELETE só em receita_ingrediente e custo_fixo, com policy correspondente; também por HTTP"
    requirement: "SEC-04"
    verification:
      - kind: integration
        ref: "supabase/tests/database/72_policies.test.sql#grants e tests/integracao/acesso-sem-vinculo.test.ts#colunas protegidas"
        status: pass
    human_judgment: false

duration: 30min
completed: 2026-12-03
status: complete
---

# Phase 2 Plan 05: custo fixo, produto e meta-testes de policies/grants Summary

**As duas últimas tabelas de negócio ficam fechadas por confeitaria (custo fixo apagável, produto só arquiva, receita do produto imutável) e três camadas de vigilância passam a valer para qualquer tabela futura: meta-testes de catálogo (72), isolamento Ana/Bia/Caio em toda relação com cobertura conferida contra o catálogo (78) e as colunas protegidas provadas pela API real (Vitest). 7 mutações planejadas mais 6 extras foram vistas vermelhas.**

## Performance

- **Duração:** cerca de 30 min
- **Tarefas:** 2
- **Arquivos:** 5 criados, 3 alterados

## Accomplishments

- Migration `policies_custo_fixo`: `revoke all`, `grant select`, `grant insert (confeitaria_id, nome, valor_mensal, percentual_confeitaria)`, `grant update (nome, valor_mensal, percentual_confeitaria)`, `grant delete`; policies `custo_fixo_select/insert/update/delete` na forma única. Cabeçalho em PT-BR explica por que pode apagar (nada aponta para ele, vendas guardam snapshot), USING x WITH CHECK e GRANT x RLS.
- Migration `policies_produto`: mesma forma, sem DELETE (arquiva) e sem `receita_id` no UPDATE (decisão 9); `receita_id` só no INSERT; `arquivado_em` só no UPDATE. Cabeçalho explica a ligação cruzada fechada pela FK composta.
- `77_ataque_custos_e_produtos` (77 asserções): controles positivos, integração com as duas views lidas como Ana (custo fixo mensal 123 e 173; lucro 9,635 e 19,635), valores absurdos (preço negativo e NaN, desconto maior que a caixa, caixa com 0 unidades, caixa pela metade, 150%, valor negativo e NaN), colunas protegidas conferindo a MENSAGEM do GRANT, caso 3 com controle positivo, Bia e Caio, e prova de catálogo.
- `72_policies` (17 meta-testes) e `78_ataque_isolamento` (12 asserções) conforme o desenho do plano; a Ana lê EXATAMENTE a contagem do postgres em cada uma das 13 relações.
- Vitest: `SEM_DELETE` foi trocada por `TABELAS_COM_DELETE = [receita_ingrediente, custo_fixo]` (todo o resto exige 42501 com mensagem `permission denied` do GRANT); novos testes de UPDATE de coluna protegida e de INSERT escolhendo o id, conferindo código e mensagem para a causa ser o GRANT e não a policy.
- Suíte final: pgTAP `Files=22, Tests=570, Result: PASS`; Vitest 170 testes, 2 arquivos.

## Task Commits

1. **Tarefa 1: custo fixo e produto (D4, D7)** - `203fefc` (feat)
2. **Tarefa 2: meta-testes + isolamento consolidado + HTTP (casos 1, 6, 11)** - `c7f785b` (feat)

**Plan metadata:** não commitado (`commit_docs: false`; skipped (commit_docs disabled)).

## RED (saída vermelha sanitizada)

**Tarefa 1** (`77`, sem as migrations; nos números do plano antes de acertar o `plan()`: 30 asserções vermelhas das 42 que rodaram, pelo motivo certo):

```
Failed 1-2, 5:    Ana vê 5 custos fixos / 7 produtos da A       have 0           (sem policy de SELECT)
Failed 6:         Ana cria custo fixo na A                      died 42501 new row violates row-level security policy
Failed 7, 9, 13:  custo_fixo_mensal lido como Ana               have NULL/0      (a view não enxerga nada)
Failed 14-17:     Ana cria produto / lucro lido como Ana        died 42501 / have NULL
Failed 21-22:     DELETE de produto e UPDATE de receita_id      wanted 42501 'permission denied', sem exceção (grant de tabela inteira)
Failed 23-30:     valores absurdos                              wanted 23514, sem exceção (o UPDATE nem alcança a linha)
Failed 31-39:     id, criado_em, confeitaria_id, INSERT com id  wanted 'permission denied', sem exceção ou veio a mensagem da policy
O arquivo morre no teste 42 (primeira criação da Bia: 42501 da policy ausente).
```

Dois erros do meu teste apareceram na primeira execução com as migrations e foram corrigidos antes do commit: `is(dinheiro, numeric)` sem `::numeric` (mesmo erro do 02-04) e a contagem de custos fixos restantes. Nenhuma asserção de segurança foi afrouxada.

**Tarefa 2** (`72` e `78`): como o plano previa, PASSAM quando criados, porque as migrations já existiam. A prova de que discriminam são as mutações abaixo, feitas antes do commit.

## Mutações (furo aberto no banco local, teste vermelho, `db reset`)

**Tarefa 1 (arquivo 77):**

| # | Furo | Testes que ficaram `not ok` | Desfeito |
|---|------|------------------------------|----------|
| 1a | policy extra de DELETE `using (true)` em `custo_fixo` (versão 1 do teste, só DELETE com WHERE) | #69 (o DELETE do Caio, sem WHERE, apagou tudo) e #74 (catálogo); **a Bia com `where id = ...` NÃO ficou vermelha** (DELETE com WHERE exige a policy de SELECT; mesma regra do 02-03/02-04) | `db reset` |
| 1b | idem, depois de acrescentar um DELETE da Bia SEM WHERE ao teste | #59 (custo fixo-alvo da A sumiu depois da Bia), #70 (contagem restante), #76 (catálogo) | `db reset` |
| 2 | `grant update (receita_id) on public.produto` | #22 (Ana troca a receita do produto), #72 (catálogo) | `db reset` |
| 3 | policy extra de INSERT em `produto` com `with check (true)` | #41 (Ana cria produto na B), #49 (Bia cria na A), #60 (invasor gravado), #66 (Caio cria produto), #75 (catálogo) | `db reset` |
| 4 | `grant delete` + policy de DELETE `using (true)` em `produto` (extra) | #21 (Ana apaga produto), #23-27 (valores absurdos: o arquivo seguiu com o produto-alvo já apagado), #43, #60, #69, #73, #77 | `db reset` |

**Tarefa 2 (arquivos 72, 78 e Vitest):**

| # | Furo | Testes que ficaram `not ok` | Desfeito |
|---|------|------------------------------|----------|
| 1 | policy extra de SELECT em `produto` SEM `to` e `using (true)` | 72: #4 (papel diferente de authenticated), #5 (expressão true), #7, #8 (forma D1); 78: #5, #6, #8, #9, #10, #11 (Ana vê B, Bia vê A, Caio vê tudo) | `db reset` |
| 2a | `alter view v_produto_preco set (security_invoker = false)` | **nenhum (PASS)**: a view depende de `v_receita_custo` e `v_custo_fixo_unitario`, ambas invoker, e o JOIN com elas devolve vazio; a view fica protegida em profundidade pelas de baixo | `db reset` |
| 2b | `alter view v_custo_fixo_unitario set (security_invoker = false)` (substitui a 2a, ver Deviations) | 78: #5, #6, #8, #9, #10, #11 e #12 (as 4 views) | `db reset` |
| 2c | idem em `v_ingrediente_custo_atual` | 78: os mesmos 7 | `db reset` |
| 2d | idem em `v_receita_custo` | 78: os mesmos 7 | `db reset` |
| 3 | `grant update on public.receita to authenticated` (tabela inteira) | 72: #9 (sem UPDATE de tabela inteira) e #11 (colunas protegidas atualizáveis) | `db reset` |
| 4 | `grant update (id) on public.custo_fixo to authenticated` | Vitest: `UPDATE de coluna protegida em custo_fixo é recusado pelo GRANT` (vira 0 linhas sem erro: `expected undefined to be '42501'`) | `db reset` |

Depois de cada furo foi feito `npx supabase db reset` e a suíte voltou ao verde.

## Contagens

| Momento | pgTAP | Vitest |
|---------|-------|--------|
| Fim do 02-04 | Files=19, Tests=463 | 138 testes |
| Depois da Tarefa 1 | Files=20, Tests=541 | 138 testes |
| Depois da Tarefa 2 (final) | Files=22, Tests=570, Result: PASS | 170 testes, 2 arquivos |

Catálogo no banco local: `has_column_privilege('authenticated','public.produto','receita_id','UPDATE') or has_table_privilege('authenticated','public.produto','DELETE')` = `f`. `grep -c "'42501'"` no `70_acesso` = 20 (era 19).

## Mudança por desenho no `70_acesso`

O `delete from public.produto;` solto da seção authenticated abortaria o arquivo (produto não tem mais grant de DELETE). Virou `throws_ok(..., '42501', ...)` com `plan(37)` (era 36). O cenário foi mantido (sem vínculo não apaga nada) e a contagem "7 produtos" logo depois continua. Comentário no arquivo explica.

## Resíduo de LOCK (para a auditoria 02-09)

`custo_fixo` (e `receita_ingrediente`) têm DELETE de tabela (D4); no PG17 isso basta para `LOCK TABLE ... ACCESS EXCLUSIVE` por uma conexão SQL direta como `authenticated`. O PostgREST não expõe LOCK TABLE, o app nunca dá conexão SQL à dona; fica registrado como T-02-26 (aceito, baixo).

## Decisions Made

- Conceito para estudo: DELETE com `WHERE` lê colunas e por isso precisa da policy de SELECT; DELETE sem `WHERE` não lê nada e passa só pela policy de DELETE. Uma policy de DELETE permissiva isolada só vaza para o comando sem WHERE (a mutação 1a x 1b mostra isso).
- Conceito para estudo: `security_invoker` em views aninhadas. Uma view com `security_invoker=false` que só lê views invoker não vaza (JOIN vazio); uma que lê tabela direto vaza tudo. Por isso o furo da view se testa nas três que leem tabela e não só na última da cadeia.
- A lista de DELETE no Vitest é a lista "com DELETE" (e não "sem"): tabela nova já começa exigindo 42501 do GRANT.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Teste que passaria pelo motivo errado] mutação 2 do plano não abre furo na `v_produto_preco`**
- **Found during:** Tarefa 2, mutação 2
- **Issue:** `alter view v_produto_preco set (security_invoker = false)` deixa a suíte verde porque a view depende de views invoker (join vazio). O teste não estava errado, a mutação planejada é que não cria um vazamento.
- **Fix:** mutação feita também em `v_custo_fixo_unitario`, `v_ingrediente_custo_atual` e `v_receita_custo` (as que leem tabela direto): 78 fica vermelho em todas. A 2a (v_produto_preco) registrada como PASS com a explicação.
- **Committed in:** c7f785b (sem mudança de código)

**2. [Rule 1 - Teste que não discriminava] DELETE da Bia com `WHERE` não denuncia policy de DELETE permissiva**
- **Found during:** Tarefa 1, mutação 1
- **Issue:** com `using (true)` só na policy de DELETE, o "Bia apaga custo fixo da A" ficava verde (DELETE com WHERE precisa da policy de SELECT); só o DELETE sem WHERE do Caio denunciava.
- **Fix:** acrescentado ao teste um DELETE da Bia sem WHERE (só alcança os custos fixos da B) e conferências como postgres (custo fixo-alvo da A existe; só restam os 5 da A). Mutação 1b: vermelha em #59, #70, #76. `plan(75)` virou `plan(77)`.
- **Committed in:** 203fefc

**3. [Rule 2 - Aperto no Vitest] DELETE e colunas protegidas pela API**
- **Found during:** Tarefa 1 (carry-over do 02-04) e Tarefa 2
- **Fix:** `produto` entrou em `SEM_DELETE` na Tarefa 1; na Tarefa 2 a lista foi invertida para `TABELAS_COM_DELETE` e as tabelas com DELETE agora exigem `error === null` (antes nada era afirmado). Nenhuma expectativa foi afrouxada.
- **Committed in:** 203fefc, c7f785b

**4. [Rule 3 - Fora da lista de arquivos] `74_ataque_confeitaria` volta a ler `v_produto_preco` como Ana**
- **Found during:** Tarefa 2 (pendência registrada no 02-03 e no 02-04: "fazer se couber")
- **Issue:** a leitura de integração do `74` era feita como postgres porque a Ana ainda leria 0 linhas.
- **Fix:** retirado o `tests.sair()` antes da leitura (agora lê como Ana) e acrescentado um `sair()` antes do `autenticar_como` seguinte (a Ana não tem EXECUTE no helper). Mesmos 28 testes; só a leitura ficou mais forte. Arquivo fora da lista `files_modified` do plano, mudança de 4 linhas.
- **Committed in:** c7f785b

**5. [Rule 1 - Bug no teste] `is(dinheiro, numeric)` e contagens**
- **Found during:** primeira execução do 77
- **Fix:** `::numeric` no preço; plano do pgTAP acertado (75, depois 77) e contagem de custos fixos restantes corrigida (7, depois 5 com o DELETE da Bia). Números esperados vêm do desenho do teste.
- **Committed in:** 203fefc

### Desvios de processo (regras do projeto sobrepostas ao GSD)

- **RED sem commit próprio** (CLAUDE.md proíbe commit com `npm test` vermelho). O "TDD Gate Compliance" do GSD pode acusar RED/GREEN por commit; é intencional.
- Tipo de commit `feat(02-05)` nas duas tarefas, assunto em PT-BR. SUMMARY, STATE e ROADMAP não commitados (`commit_docs: false`).

**Total de desvios:** 5 correções (3 de teste, 1 aperto de Vitest, 1 arquivo fora da lista), 2 de processo.
**Impacto no plano:** nenhum teste foi afrouxado; nenhuma decisão aprovada (D1 a D16, OQ*) foi alterada.

## Issues Encountered

- `v_produto_preco` com `security_invoker=false` não vaza sozinha (ver Deviations 1). Vale lembrar para a auditoria 02-09: a proteção da view mais alta da cadeia depende das de baixo; o meta-teste do `01_estrutura` (toda view com `security_invoker=true`) continua sendo a barreira principal.

## Known Stubs

Nenhum stub, TODO ou dado placeholder.

## Threat Flags

Nenhuma superfície nova fora do `<threat_model>`. T-02-22 (custo fixo e produto alheios): 77, mutações 1b e 3. T-02-23 (policy sem `to authenticated`/`true`): mutação 1 da Tarefa 2. T-02-24 (view sem security_invoker): mutações 2b a 2d. T-02-25 (grant de tabela inteira): mutações 3 e 4 da Tarefa 2. T-02-26 (LOCK): aceito, registrado acima para a 02-09. A função `tests.contar_relacoes` e as tabelas temporárias do 78 existem só dentro da transação do teste (rollback), nunca em migration.

## User Setup Required

None - nada executado contra Supabase Cloud.

## Next Phase Readiness

- Pronto para o `02-06`: as 9 tabelas estão fechadas, o critério 2 do ROADMAP está inteiro e o `78` e o `72` já vigiam qualquer tabela nova. O 02-06 cria duas tabelas novas (registro de correção de preço e o que mais o plano disser): terá de (a) acrescentar as duas à lista do `set_eq` do `78` (sem isso o teste cai, de propósito), (b) dar às novas policy de SELECT `to authenticated` na forma única, (c) atualizar `TABELAS`/`TABELAS_COM_DELETE` no Vitest e o `tables_are` do `01_estrutura` (contagem de 9) e o piso `>= 13` do `71_grants`.
- Pontos a lembrar:
  - A tela (Fase 4) precisa tratar o 23505 ao restaurar categoria, receita, ingrediente ou produto arquivados.
  - O registro imutável de correção de preço (D5) ainda não existe; a Ana corrige `preco_embalagem` sem rastro até o 02-06.
  - Depois de `db reset`, rodar um pgTAP isolado exige `000-setup.sql` antes (`npx supabase test db supabase/tests/database/000-setup.sql <arquivo>`).
  - No `78`, `tests.contar_relacoes` assume coluna `confeitaria_id` (ou `id` em `confeitaria`) em toda relação; relação sem ela derruba o teste, de propósito.
- Comandos para o Lukas conferir sozinho: `npx supabase db reset && npx supabase test db` (espera `Files=22, Tests=570, Result: PASS`), `npm run test:js` (`170 passed`), e no banco local `select has_column_privilege('authenticated','public.produto','receita_id','UPDATE') or has_table_privilege('authenticated','public.produto','DELETE')` deve imprimir `f`.

## Self-Check: PASSED

- Arquivos existem: 2 migrations (`20261203151720_policies_custo_fixo.sql`, `20261203151724_policies_produto.sql`) e os 3 testes novos (`72_policies`, `77_ataque_custos_e_produtos`, `78_ataque_isolamento`).
- Commits `203fefc` e `c7f785b` na branch `fase-2/multi-confeitaria`; `git rev-list --count 96a7fcd..HEAD` = 2.
- Critérios: `Files=20` e `Files=22` com `Result: PASS`; `grep -c custo_fixo_delete` na migration >= 1; `grep -c produto_update` >= 1; `grep -c "'42501'"` no 70 = 20 (>= 17); `grep -c pg_policies` no 72 = 13 (>= 3); `has_column_privilege` = 3; `set_eq` no 78 = 2; `TABELAS_COM_DELETE` no Vitest = 2; catálogo `f`; 13 mutações registradas (planejadas: 3 + 4).

---
*Phase: 02-multi-confeitaria-e-seguranca*
*Completed: 2026-12-03*
