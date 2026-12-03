---
phase: 02-multi-confeitaria-e-seguranca
plan: 06
subsystem: database
tags: [postgres, supabase, triggers, security-definer, immutability, audit-log, pgtap, vitest]

requires:
  - phase: 02-multi-confeitaria-e-seguranca
    provides: grants por coluna e policies de ingrediente_preco (02-04); meta-testes 71/72 e isolamento 78 (02-05)
provides:
  - migration vigente_desde_regra (função INVOKER limitar_vigente_desde + trigger BEFORE INSERT, D6)
  - migration ingrediente_preco_correcao (tabela imutável, schema interno, trigger SECURITY DEFINER, imutabilidade, view de impacto, D5)
  - 18_vigente_desde, 16_ingrediente_preco_correcao, 79_ataque_historico (pgTAP)
  - 01_estrutura (10 tabelas, 5 views), 71 (piso 15), 78 (15 relações; uma correção real por confeitaria no preparo)
  - Vitest: registro de correção e v_ingrediente_impacto atacados pela API real; foto inclui a contagem do registro
affects: [02-07, 02-08, 02-09, fase-4-tela-de-preco]

actuals:
  tokens: 60000
  tasks: 3
  commits: 3
plan_head_before: c7f785b1225851d1441d3d3518623d0bede9435d
plan_head_after: ea522e5f626ea60d0d10c8b318ce18c3321f0d9c

tech-stack:
  added: []
  patterns:
    - "Regra que depende de QUEM chama = função SECURITY INVOKER lendo current_user (em DEFINER o papel viraria postgres)"
    - "Registro imutável = tabela sem grant de escrita + trigger de linha (UPDATE/DELETE) + trigger de comando (TRUNCATE) + escrita só por trigger SECURITY DEFINER em schema fora da API"
    - "Ataque conferido pela MENSAGEM do erro (permission denied for table/schema, registro imutável) e não só pelo SQLSTATE, para provar a camada certa"

key-files:
  created:
    - supabase/migrations/20261203153101_vigente_desde_regra.sql
    - supabase/migrations/20261203153536_ingrediente_preco_correcao.sql
    - supabase/tests/database/18_vigente_desde.test.sql
    - supabase/tests/database/16_ingrediente_preco_correcao.test.sql
    - supabase/tests/database/79_ataque_historico.test.sql
  modified:
    - supabase/tests/database/01_estrutura.test.sql
    - supabase/tests/database/71_grants.test.sql
    - supabase/tests/database/78_ataque_isolamento.test.sql
    - tests/integracao/acesso-sem-vinculo.test.ts

key-decisions:
  - "Função do registro em schema `interno` (OQ1 aprovada), não em public: nenhum SECURITY DEFINER em public (meta do 71 continua verde)"
  - "Imutabilidade por trigger e não só por GRANT: barra também service_role e acidente do postgres; limite aceito (T-02-33): o dono pode desligar o trigger de propósito"
  - "corrigido_por sem FK para auth.users (qualquer ação da FK conflitaria com a imutabilidade); nulo quando o admin corrige"

patterns-established:
  - "Nova tabela/view exige: set_eq do 78, tables_are/views_are do 01, piso do 71, SELECT to authenticated na forma D1; tabela sem linhas no seed exige uma linha criada no preparo do 78"

requirements-completed: [SEC-05, SEC-07, SEC-01, SEC-AUD-01]

coverage:
  - id: D6-vigente-desde
    description: "A dona (authenticated) não lança preço com vigente_desde anterior a 1 dia atrás (23514); até 23 h atrás e data futura passam; postgres e service_role lançam qualquer data; preço futuro não muda o custo atual"
    requirement: "SEC-07"
    verification:
      - kind: integration
        ref: "supabase/tests/database/18_vigente_desde.test.sql"
        status: pass
    human_judgment: false
  - id: D5-registro
    description: "Cada correção de qtd_embalagem ou preco_embalagem grava 1 linha (valores antigos e novos, auth.uid(), now()); UPDATE sem mudança não grava; admin grava com corrigido_por nulo"
    requirement: "SEC-05"
    verification:
      - kind: integration
        ref: "supabase/tests/database/16_ingrediente_preco_correcao.test.sql#unidade"
        status: pass
    human_judgment: false
  - id: D5-imutavel
    description: "UPDATE, DELETE e TRUNCATE no registro recusados para postgres e service_role (trigger) e para a dona (GRANT); inserção direta e chamada da função recusadas; ingrediente com correção não apaga (23503)"
    requirement: "SEC-05"
    verification:
      - kind: integration
        ref: "supabase/tests/database/16_ingrediente_preco_correcao.test.sql#caso 15 e 79_ataque_historico.test.sql"
        status: pass
    human_judgment: false
  - id: D5-impacto
    description: "v_ingrediente_impacto lida como Ana mostra Leite condensado com 5 receitas e 5 produtos; Bia e Caio só veem o que é deles; pela API real o registro e a view não vazam para visitante nem autenticada sem vínculo"
    requirement: "SEC-01"
    verification:
      - kind: integration
        ref: "16 (impacto), 79 (Bia/Caio) e tests/integracao/acesso-sem-vinculo.test.ts"
        status: pass
    human_judgment: false

duration: 70min
completed: 2026-12-03
status: complete
---

# Phase 2 Plan 06: histórico de preço protegido Summary

**A dona não reescreve o custo do passado (preço retroativo só até 1 dia, D6) e toda correção de preço vira uma linha imutável com quem, quando e de quanto para quanto (D5), gravada só por um trigger SECURITY DEFINER no schema `interno` que a API não enxerga; a view `v_ingrediente_impacto` já diz quantas receitas e produtos cada ingrediente afeta. 10 furos planejados foram abertos no banco local e vistos vermelhos.**

## Performance

- **Duração:** cerca de 70 min
- **Tarefas:** 3
- **Arquivos:** 5 criados, 4 alterados

## Accomplishments

- `limitar_vigente_desde()` (INVOKER, `set search_path = ''`, sem EXECUTE da API) e trigger `ingrediente_preco_limita_vigente_desde` (BEFORE INSERT). Cabeçalho em PT-BR explica BEFORE x AFTER, INVOKER x DEFINER (`current_user`), search_path e a Armadilha 2 (o BEFORE roda antes do WITH CHECK do RLS, então a mensagem da regra não cita dado da linha).
- `ingrediente_preco_correcao` com FK composta RESTRICT para `ingrediente_preco (confeitaria_id, id)` (nova unique `ingrediente_preco_confeitaria_id_id_key`), RLS na mesma migration, `grant select` só para authenticated, policy D1.
- Schema `interno` fechado; `interno.registrar_correcao_de_preco()` SECURITY DEFINER grava via trigger `AFTER UPDATE OF qtd_embalagem, preco_embalagem ... WHEN (mudou de fato)`; `interno.recusar_alteracao_do_registro()` com os triggers `correcao_imutavel_linha` (UPDATE/DELETE) e `correcao_imutavel_truncate` (TRUNCATE).
- `v_ingrediente_impacto` (`security_invoker = true`, receitas e produtos ativos, `count(distinct)`).
- Testes: `18` (14 asserções), `16` (30), `79` (22), mais `01`, `71` e `78` atualizados. Vitest: 182 testes (eram 170).
- Contagens finais: pgTAP `Files=25, Tests=636, Result: PASS`; Vitest `2 files, 182 passed`. Registro de correção no banco local depois de `npm test`: **0 linhas**. Catálogo: `has_table_privilege('authenticated','public.ingrediente_preco_correcao','INSERT, UPDATE, DELETE, TRUNCATE')` = `f`; `prosecdef` de `limitar_vigente_desde` = `f`.

## Task Commits

1. **Tarefa 1: vigente_desde (D6)** - `cd1bbf6` (feat)
2. **Tarefa 2: registro imutável e view de impacto (D5)** - `7ebd938` (feat)
3. **Tarefa 3: teste HTTP do registro e da view de impacto** - `ea522e5` (feat)

**Plan metadata:** não commitado (`commit_docs: false`; skipped (commit_docs disabled)).

## RED (saída vermelha sanitizada)

**Tarefa 1** (`18` sem a migration): falha pelo motivo certo, a dona lança data antiga sem erro.

```
Failed 3: Ana não lança preço de 2 dias atrás     caught: no exception, wanted: 23514
Failed 4: Ana não lança preço de 1 ano atrás      caught: no exception, wanted: 23514
Failed 8: Bia, 1 ano atrás na A                   caught: 42501 (RLS), wanted: 23514 (regra de data)
O arquivo morre no teste 12: function "public.limitar_vigente_desde()" does not exist
```

Antes disso, a primeira execução morreu na Bia (`permission denied for function autenticar_como`): a Ana não tem EXECUTE no helper, o teste precisava de `tests.sair()` antes de trocar de usuária (mesmo aviso do 02-05).

**Tarefa 2** (`16`, `79`, `01`, `71`, `78` sem a migration):

```
01: Failed 1-2   tables_are (10) e views_are (5): tabela e view não existem
16: Failed 1-4   fk_ok, unique, RESTRICT, função em interno; o arquivo morre no teste 5 (função inexistente)
71: Failed 1     piso de 15 relações
78: Failed 1     cobertura: set_eq com as 15 relações
79: morre no preparo: relation "public.ingrediente_preco_correcao" does not exist
```

**Tarefa 3**: os itens passam quando escritos, porque a migration do T2 já existia (como o plano previa); a prova é a mutação (abaixo).

Dois erros do MEU teste apareceram na primeira execução com a migration e foram corrigidos sem tocar em regra: a contagem de ingredientes da A no `16` foi tirada antes de o próprio teste apagar um alvo (16 e não 17) e o `plan()` do `79` foi acertado (22). Nenhuma asserção de segurança foi afrouxada.

## Mutações (furo aberto no banco local, teste vermelho, `db reset`)

| # | Furo | Testes que ficaram `not ok` | Desfeito |
|---|------|------------------------------|----------|
| T1-1 | `disable trigger ingrediente_preco_limita_vigente_desde` | 18: #3 e #4 (Ana 2 dias e 1 ano), #8 (Bia: veio 42501 do RLS em vez de 23514) | `db reset` |
| T1-2 | função recriada com `current_user = 'postgres'` no lugar de `'authenticated'` | 18: o arquivo aborta já no teste 1 (o postgres lançando 2000-01-01 passa a ser recusado com a mensagem da regra), então os testes seguintes nem rodam, inclusive "Ana 1 ano atrás". Vermelho pelo motivo certo, mas só a primeira asserção é mostrada | `db reset` |
| T2-1 | `disable trigger correcao_imutavel_linha` | 16: #8, #15, #16, #18, #19 (UPDATE/DELETE como postgres e service_role), #21, #22, #26, #30 (efeito em cascata: o DELETE passou e levou o registro junto) | `db reset` |
| T2-2 | `grant insert` + policy de INSERT por membro em `ingrediente_preco_correcao` | 79: #2 (Ana forja linha), #3 (forja corrigido_por = Bia), #8 (catálogo), #17 (linha nova no registro), #20 (Caio); 71: #9 e #12 (INSERT de tabela inteira; id inserível) | `db reset` |
| T2-3 | `grant usage on schema interno` + `grant execute` da função para authenticated | 79: #4 (Ana chama a função: veio erro de trigger, não 42501), #10 (catálogo do schema); 16: #6; 71: #10 (SECURITY DEFINER com EXECUTE da API) | `db reset` |
| T2-4 | `alter view v_ingrediente_impacto set (security_invoker = false)` | 79: #14, #15, #19; 78: #5, #6, #8, #9, #10, #11; 16: #28, #29; 01: #4 (meta de security_invoker) | `db reset` |
| T2-5 | `alter function interno.registrar_correcao_de_preco() set schema public` | 16: #4 (mora em interno), #5 (não existe em public); 71: #9 (nenhuma SECURITY DEFINER em public); 79 aborta (função não existe em interno) | `db reset` |
| T3-1 | `grant select on public.ingrediente_preco_correcao to anon` | Vitest: `SELECT: visitante recebe 42501...` (`expected undefined to be '42501'`); pgTAP também vermelho (71/79) | `db reset` |
| T3-2 | `alter view v_ingrediente_impacto set (security_invoker = false)` | Vitest: `SELECT em v_ingrediente_impacto não devolve nenhuma linha` (a autenticada sem vínculo passou a ver 18 linhas) | `db reset` |

Depois de cada furo foi feito `npx supabase db reset` e a suíte voltou ao verde (última confirmação: `Files=25, Tests=636, PASS`; Vitest 182).

## Decisions Made

- Conceito para estudo: **trigger AFTER para registrar, BEFORE para recusar**. O registro só faz sentido depois que o UPDATE valeu (AFTER); a regra da data e a imutabilidade precisam barrar antes de gravar (BEFORE).
- Conceito para estudo: **SECURITY DEFINER é um poder emprestado**. O trigger precisa inserir onde a dona não pode, então roda com o poder do dono; a blindagem é search_path vazio, nomes qualificados, sem EXECUTE da API e um schema que a API nem expõe.
- Conceito para estudo: **imutável tem limite**. Trigger barra a dona, a service_role e o acidente do postgres, mas o dono da tabela pode desligá-lo de propósito (T-02-33, aceito, só o admin via Studio/CLI). Isso fica dito no cabeçalho da migration.
- Conceito para estudo: **a mensagem do erro prova a camada**. 42501 é o mesmo código para falta de GRANT, falta de policy e trigger de imutabilidade; por isso os testes novos conferem o texto.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Fora da lista de arquivos] `71_grants` precisou do piso novo**
- **Found during:** Tarefa 2 (carry-over do 02-05, citado no plano)
- **Issue:** o piso `>= 13` não vigia 15 relações. Arquivo fora de `files_modified`.
- **Fix:** piso `>= 15` e texto do controle ("10 tabelas e 5 views"); nada afrouxado, só apertado.
- **Committed in:** 7ebd938

**2. [Rule 1 - Teste que passaria pelo motivo errado] controle "a A tem linhas em TODA relação" do `78` quebra com tabela vazia**
- **Found during:** Tarefa 2 (previsto na leitura do 78)
- **Issue:** o registro nasce vazio no seed; sem linha, "Bia lê 0 linhas da A" não provaria nada naquela tabela e o controle do 78 falharia.
- **Fix:** o preparo do `78` faz uma correção real em cada confeitaria (como postgres; o trigger grava), então a A e a B têm linha no registro e a Ana lê exatamente a contagem do postgres. Mesmos 12 testes.
- **Committed in:** 7ebd938

**3. [Rule 1 - Bug no teste] contagem e plano do `16`/`79`**
- **Found during:** Tarefa 2, primeira execução com a migration
- **Fix:** gabarito de ingredientes da A relido depois de o próprio teste apagar um alvo; `plan()` do 79 de 25 para 22. Números esperados vêm do desenho do teste.
- **Committed in:** 7ebd938

**4. [Honestidade do teste HTTP] "0 linhas" no registro não prova o RLS pela API**
- **Found during:** Tarefa 3
- **Issue:** o registro tem 0 linhas por desenho (nenhum Vitest corrige preço), então a lista vazia da autenticada sem vínculo é vazia de qualquer jeito. O plano pedia o item; foi feito, mas o comentário no arquivo diz com todas as letras que a prova do RLS do registro, com linhas reais, é o `79` (pgTAP), e que o valor do teste HTTP é a prova dos PRIVILÉGIOS (INSERT/UPDATE/DELETE = 42501 do GRANT; visitante não lê).
- **Committed in:** ea522e5

### Desvios de processo (regras do projeto sobrepostas ao GSD)

- **RED sem commit próprio** (CLAUDE.md proíbe commit com `npm test` vermelho). O "TDD Gate Compliance" do GSD pode acusar RED/GREEN por commit; é intencional.
- Tipo de commit `feat(02-06)` nas três tarefas, assunto em PT-BR. SUMMARY, STATE e ROADMAP não commitados (`commit_docs: false`).
- A mutação T1-2 só mostra a primeira asserção vermelha (o arquivo aborta). O plano esperava ver duas vermelhas; a segunda ("Ana 1 ano atrás") não chega a rodar.

**Total de desvios:** 4 correções (1 arquivo fora da lista, 2 de teste, 1 de honestidade), 3 de processo.
**Impacto no plano:** nenhum teste foi afrouxado; nenhuma decisão aprovada (D1 a D16, OQ*) foi alterada.

## Issues Encountered

- Chamar uma função de trigger "à mão" (`select interno.registrar_correcao_de_preco()`) com USAGE e EXECUTE abertos não dá 42501: dá erro de "trigger functions can only be called as triggers". Ou seja, mesmo se o schema `interno` ou o EXECUTE vazassem, a função não faria nada como RPC; as duas defesas ficam em camadas, e o teste exige a mensagem `permission denied for schema interno`.
- `interno` não está em `[api] schemas` do `config.toml` (só `public` e `graphql_public`): é isso que impede RPC, e quem vigia o resto é o meta-teste do 71.

## Known Stubs

Nenhum stub, TODO ou dado placeholder.

## Threat Flags

Nenhuma superfície nova fora do `<threat_model>`. T-02-27 (preço retroativo): mutações T1-1, T1-2. T-02-28/29 (rastro e imutabilidade): 16 e T2-1. T-02-30 (forjar linha/`corrigido_por`): T2-2. T-02-31 (chamar a SECURITY DEFINER): T2-3 e T2-5. T-02-32 (view de impacto ignorando o RLS): T2-4, T3-2. T-02-33 (dono postgres desliga o trigger): aceito, registrado aqui e no cabeçalho da migration para a auditoria 02-09. A função `tests.*` e as tabelas temporárias (`antes`, `gabarito`, `foto_*`) existem só na transação do teste.

## User Setup Required

None - nada executado contra Supabase Cloud.

## Next Phase Readiness

- Pronto para o `02-07`: critério 4 do ROADMAP (D5) e a regra D6 provados; `01`, `71` e `78` já contam 10 tabelas e 5 views.
- Pontos a lembrar:
  - **Nenhum teste Vitest pode corrigir preço** (UPDATE de `qtd_embalagem`/`preco_embalagem` com valor diferente, nem pela service_role): o registro é imutável, o afterAll não limparia e o `ingrediente_preco` ficaria sem poder ser apagado (RESTRICT). Há uma asserção no fim do arquivo que exige registro com 0 linhas.
  - Qualquer Vitest que lance `ingrediente_preco` pela dona (authenticated) precisa de `vigente_desde` futuro ou até 1 dia atrás.
  - O seed e a service_role continuam podendo lançar datas antigas (D6 vale só para authenticated).
  - Em `78`, uma tabela nova sem linha no seed exige uma linha criada no preparo do teste.
  - Depois de `db reset`, rodar um pgTAP isolado exige `000-setup.sql` antes (`npx supabase test db supabase/tests/database/000-setup.sql <arquivo>`).
  - Pendências do 02-05 que seguem: a tela (Fase 4) precisa tratar 23505 ao restaurar arquivados e o aviso "isto muda N receitas e M produtos" lê `v_ingrediente_impacto`; "desfazer correção em 30 dias" (Fase 4) é uma nova correção de volta ao valor antigo.
- Comandos para o Lukas conferir sozinho: `npx supabase db reset && npx supabase test db` (espera `Files=25, Tests=636, Result: PASS`), `npm run test:js` (`182 passed`), e no banco local `select count(*) from public.ingrediente_preco_correcao` (espera `0` depois da suíte) e `select has_table_privilege('authenticated','public.ingrediente_preco_correcao','INSERT, UPDATE, DELETE, TRUNCATE')` (espera `f`).

## Self-Check: PASSED

- Arquivos existem: 2 migrations (`20261203153101_vigente_desde_regra.sql`, `20261203153536_ingrediente_preco_correcao.sql`) e os 3 testes novos (`16_ingrediente_preco_correcao`, `18_vigente_desde`, `79_ataque_historico`).
- Commits `cd1bbf6`, `7ebd938` e `ea522e5` na branch `fase-2/multi-confeitaria`; `git rev-list --count c7f785b..HEAD` = 3.
- Critérios: `Files=23` (depois da Tarefa 1) e `Files=25` (depois da 2 e da 3) com `Result: PASS`; `grep -c "interval '1 day'"` na migration de vigente_desde = 2; `prosecdef` = `f`; `grep -c "Date.now() - "` no Vitest = 0; `grep -c ingrediente_preco_correcao` no 01 e `v_ingrediente_impacto` no 01 >= 1; `security_invoker = true` e `before truncate` na migration >= 1; `has_table_privilege` = `f`; registro com 0 linhas; `grep -c v_ingrediente_impacto` no Vitest = 1 e `ingrediente_preco_correcao` = 8; 9 mutações registradas (planejadas: 2 + 5 + 2).

---
*Phase: 02-multi-confeitaria-e-seguranca*
*Completed: 2026-12-03*
