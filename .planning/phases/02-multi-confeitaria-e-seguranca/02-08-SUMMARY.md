---
phase: 02-multi-confeitaria-e-seguranca
plan: 08
subsystem: database
tags: [pgtap, rls, security-invoker, gabarito, grants, supabase-cloud, catalogo-postgres]

requires:
  - phase: 02-multi-confeitaria-e-seguranca
    provides: policies e grants (02-04/05), registro imutável e view de impacto (02-06), configuração (02-07)
provides:
  - 66_gabarito_como_ana.test.sql (29 asserções: 13 do gabarito como Ana, impacto, 5 views lidas por Bia e Caio)
  - 70_acesso.test.sql com o cenário "com vínculo" (41 asserções)
  - infra/producao/conferir-grants-nuvem.sql (roteiro somente leitura, parte 1 e parte 2, RESULTADO_GERAL)
affects: [02-09, fase-3-deploy]

actuals:
  tokens: 28000
  tasks: 2
  commits: 2
plan_head_before: e50cb77b0fc8468269afef73dd4f43fc5f6cc6ee
plan_head_after: fff3016990bc4ed3019c84e10ae3caa3534ee035

tech-stack:
  added: []
  patterns:
    - "Gabarito repetido sob o papel da usuária (authenticated + JWT): prova que policy e security_invoker não estragam número"
    - "Roteiro de conferência de produção = mesmas consultas de catálogo dos meta-testes, em formato nome|OK/FALHA, numa única consulta com CTE dentro de transação somente leitura"

key-files:
  created:
    - supabase/tests/database/66_gabarito_como_ana.test.sql
    - infra/producao/conferir-grants-nuvem.sql
  modified:
    - supabase/tests/database/70_acesso.test.sql

key-decisions:
  - "RESULTADO_GERAL cobre só a parte 2; a parte 1 tem o próprio RESULTADO_PARTE1 (versão e UTF8), porque a parte 1 roda antes das tabelas existirem na nuvem"
  - "A parte 2 termina sem rollback explícito: o psql imprime a tag ROLLBACK depois do resultado e a última linha precisa ser RESULTADO_GERAL; a transação é somente leitura e a sessão termina sem commit"
  - "Escopo da regra SECURITY DEFINER no roteiro: schemas public e interno; funções gerenciadas pelo Supabase na nuvem saem em linhas INFO da parte 1, sem contar no resultado"

requirements-completed: [SEC-10, SEC-03, SEC-01, SEC-AUD-01]

coverage:
  - id: SEC-10-gabarito-como-ana
    description: "As 13 asserções do gabarito da planilha batem lidas como a Ana, pelas views sob RLS, com os mesmos valores do 60_gabarito"
    requirement: "SEC-10"
    verification:
      - kind: integration
        ref: "supabase/tests/database/66_gabarito_como_ana.test.sql"
        status: pass
    human_judgment: false
  - id: caso-12-views
    description: "Bia (dona da B) e Caio (sem vínculo) leem 0 linhas da A nas 5 views; a view de impacto como Ana mostra só a A"
    requirement: "SEC-03"
    verification:
      - kind: integration
        ref: "supabase/tests/database/66_gabarito_como_ana.test.sql"
        status: pass
    human_judgment: false
  - id: acesso-com-vinculo
    description: "70_acesso: cenário antigo (sem vínculo não vê nada, visitante 42501) mantido e cenário novo (Ana lê 14 ingredientes e 6 produtos da A, nada da B)"
    requirement: "SEC-01"
    verification:
      - kind: integration
        ref: "supabase/tests/database/70_acesso.test.sql"
        status: pass
    human_judgment: false
  - id: criterio-7-roteiro-nuvem
    description: "Roteiro somente leitura que confere grants, default privileges, RLS, policies, views e funções; rodado no local dá RESULTADO_GERAL|OK e, com furo, FALHA. Execução na nuvem fica para a Fase 3"
    requirement: "SEC-AUD-01"
    verification:
      - kind: integration
        ref: "infra/producao/conferir-grants-nuvem.sql"
        status: pass
    human_judgment: true

duration: 40min
completed: 2026-12-03
status: complete
---

# Phase 2 Plan 08: Gabarito como a dona e roteiro de conferência da nuvem Summary

**O gabarito da planilha (a régua do projeto) agora também é conferido lido como a Ana, pelas views sob RLS, e as 5 views são provadas fechadas para a Bia e o Caio; além disso existe um roteiro SQL somente leitura que a Fase 3 roda no Supabase Cloud para provar que a revogação de privilégios lá ficou igual à do local.**

## Accomplishments

- `66_gabarito_como_ana` (29 asserções, novo): cria Ana (vínculo com A), Bia (vínculo com B) e Caio (sem vínculo) como postgres, vira a Ana e repete as 13 asserções do `60_gabarito` **sem mudar nenhum número** (o 60 não foi tocado: `git diff` vazio). Como a view temporária do 60 também funciona para o papel `authenticated`, nada precisou virar subconsulta. Mais: `v_ingrediente_impacto` como Ana (Leite condensado 5 receitas e 5 produtos, nenhuma linha fora da A); como Bia e como Caio, cada uma das 5 views filtrada pela A devolve 0 linhas, uma leitura sem filtro algum também não vaza, e há controles positivos (Bia lê a própria B; como postgres a view tem os produtos da A).
- `70_acesso` (37 para 41): bloco "com vínculo" no fim; Ana lê 14 ingredientes e 6 produtos da A e 0 da B (a B tem ingredientes e produtos no seed, então o 0 não é vácuo). Nada do cenário antigo foi removido.
- `infra/producao/conferir-grants-nuvem.sql` (novo): cabeçalho em PT-BR (para que serve, quando rodar, como rodar com o marcador `<STRING_CONEXAO_NUVEM>`, o que nunca fazer na nuvem, checklist do painel); parte 1 com versão PG >= 17 e UTF8 e listagem informativa dos default privileges; parte 2 com 25 verificações `nome|OK/FALHA` numa única consulta com CTE e a linha final `RESULTADO_GERAL`. Usa `has_table_privilege` e companheiras, nunca as views de grants do `information_schema` (que não mostram MAINTAIN).
- Contagens finais: pgTAP `Files=26, Tests=688, Result: PASS` (eram 25 e 655); Vitest `4 files, 197 passed` (inalterado).

## Task Commits

1. **Tarefa 1: gabarito como a Ana e cenário com vínculo (SEC-10, caso 12)** - `f201ac3` (test)
2. **Tarefa 2: roteiro somente leitura para a nuvem (critério 7)** - `fff3016` (feat)

**Plan metadata:** não commitado (`commit_docs: false`; skipped (commit_docs disabled)).

## Mutações (furo aberto só no banco local, teste vermelho, desfeito com `db reset`)

Os testes foram rodados como `000-setup + 66 + 70` (o `db reset` apaga o schema `tests`, que o `000-setup` recria).

| # | Furo | Testes que ficaram `not ok` | Desfeito |
|---|------|------------------------------|----------|
| T1-1 (do plano) | `alter view public.v_produto_preco set (security_invoker = false)` | **nenhum** (ver Deviations: a view continua fechada pelas views de baixo) | `db reset` |
| T1-1b (substituta) | `alter view public.v_custo_fixo_unitario set (security_invoker = false)` | 66: #17 (Bia, v_custo_fixo_unitario), #21 (Bia sem filtro), #24 (Caio, v_custo_fixo_unitario), #28 (Caio sem filtro) | `db reset` |
| T1-1c (substituta) | `v_produto_preco`, `v_receita_custo` e `v_custo_fixo_unitario` com `security_invoker = false` | 66: #17, #18, #19, #21, #24, #25, #26, #28; 70: #28 e #29 (`authenticated não lê pela view v_produto_preco / v_receita_custo`) | `db reset` |
| T1-2 | `drop policy membro_select_proprio on public.membro` | 66: 15 de 29 (#1 a #14 e o controle #22 da Bia); 70: #38 e #39 (Ana lê 14 ingredientes e 6 produtos) | `db reset` |
| T1-3 | `alter view public.v_ingrediente_impacto set (security_invoker = false)` | 66: #15 (Ana, nada fora da A), #20 (Bia), #21 (Bia sem filtro), #27 (Caio), #28 (Caio sem filtro) | `db reset` |
| T2-1 | `grant select on public.produto to anon` | roteiro: `anon_sem_nenhum_privilegio_em_public\|FALHA` e `RESULTADO_GERAL\|FALHA` | `db reset` |
| T2-2 (extra) | `grant truncate on public.produto to authenticated` | roteiro: `authenticated_sem_truncate\|FALHA` e `RESULTADO_GERAL\|FALHA` | `db reset` |
| T2-3 (extra) | `v_produto_preco` sem `security_invoker` | roteiro: `toda_view_com_security_invoker\|FALHA` e `RESULTADO_GERAL\|FALHA` | `db reset` |
| T2-4 (extra) | `alter default privileges for role postgres in schema public grant all on tables to authenticated` | roteiro: `default_privileges_do_postgres_em_public_sem_anon_nem_authenticated\|FALHA` e `RESULTADO_GERAL\|FALHA` | `db reset` |

Depois do último furo: `db reset`, roteiro `RESULTADO_GERAL|OK`, suíte verde. Uma tentativa de `create table` dentro de `begin transaction read only` volta `ERROR: cannot execute CREATE TABLE in a read-only transaction`.

## Saída local do roteiro da nuvem (sem dado de conexão; só o local)

```
BEGIN
versao_postgres_17_ou_maior|OK
codificacao_utf8|OK
RESULTADO_PARTE1|OK
INFO|default_privileges|dono=postgres|schema=(global)|tipo=funcao|papel=postgres|privilegios=EXECUTE
INFO|default_privileges|dono=postgres|schema=public|tipo=funcao|papel=postgres|privilegios=EXECUTE
INFO|default_privileges|dono=postgres|schema=public|tipo=funcao|papel=service_role|privilegios=EXECUTE
INFO|default_privileges|dono=postgres|schema=public|tipo=sequencia|papel=postgres|privilegios=SELECT,UPDATE,USAGE
INFO|default_privileges|dono=postgres|schema=public|tipo=sequencia|papel=service_role|privilegios=SELECT,UPDATE,USAGE
INFO|default_privileges|dono=postgres|schema=public|tipo=tabela|papel=postgres|privilegios=DELETE,INSERT,MAINTAIN,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE
INFO|default_privileges|dono=postgres|schema=public|tipo=tabela|papel=service_role|privilegios=DELETE,INSERT,MAINTAIN,REFERENCES,SELECT,TRIGGER,TRUNCATE,UPDATE
ROLLBACK
BEGIN
public_tem_10_tabelas|OK
public_tem_5_views|OK
anon_sem_nenhum_privilegio_em_public|OK
authenticated_sem_truncate|OK
authenticated_sem_references|OK
authenticated_sem_trigger|OK
authenticated_sem_maintain|OK
authenticated_sem_insert_de_tabela_inteira|OK
authenticated_sem_update_de_tabela_inteira|OK
colunas_id_criado_em_confeitaria_id_sem_update|OK
colunas_id_criado_em_sem_insert|OK
delete_so_em_receita_ingrediente_e_custo_fixo|OK
views_sem_escrita_para_authenticated|OK
toda_view_com_security_invoker|OK
rls_ligado_em_toda_tabela|OK
toda_tabela_tem_policy_de_select_para_authenticated|OK
nenhuma_policy_para_papel_diferente_de_authenticated|OK
nenhuma_policy_sempre_verdadeira|OK
nenhuma_funcao_de_public_executavel_por_anon_ou_authenticated|OK
nenhuma_security_definer_em_public|OK
toda_security_definer_do_projeto_com_search_path_fixo_e_sem_execute_da_api|OK
nenhuma_sequencia_de_public_acessivel_por_anon_ou_authenticated|OK
default_privileges_do_postgres_em_public_sem_anon_nem_authenticated|OK
default_global_de_funcoes_do_postgres_sem_execute_para_public|OK
registro_de_correcao_sem_escrita_para_authenticated|OK
RESULTADO_GERAL|OK
```

## Lembrete para a Fase 3 (só com pedido explícito do Lukas)

1. **Antes do primeiro `npx supabase db push`:** rodar a PARTE 1 do roteiro na nuvem e guardar as linhas `INFO|default_privileges` (o "antes" da revogação; na nuvem devem aparecer anon e authenticated com tudo).
2. **Depois do `db push` e antes do primeiro `npx wrangler deploy`:** rodar a PARTE 2. Qualquer `|FALHA` ou `RESULTADO_GERAL|FALHA` para o deploy; corrigir por migration nova, nunca pelo Studio.
3. **Conferir à mão no painel** (checklist no cabeçalho do roteiro): cadastro desligado, senha mínima 12, reautenticação para trocar a senha, schemas expostos só `public`, GraphQL fora, SMTP próprio antes de convidar alguém. Pendência herdada do 02-07: a configuração equivalente do `config.toml` precisa ser aplicada na nuvem pelo painel ou por `config push` (só com pedido), e `server_encoding = UTF8` é conferido pela parte 1.
4. **Nunca na nuvem:** `000-setup.sql`, `db push --include-seed`, `config push` sem pedido. Nunca colar string de conexão, host ou senha em arquivo, relatório ou commit (usar `<STRING_CONEXAO_NUVEM>`).
5. **Incerteza para a Fase 3:** o roteiro foi provado só no local. Na nuvem, a escolha de restringir a regra SECURITY DEFINER aos schemas `public` e `interno` e a leitura de `pg_default_acl` do papel `postgres` dependem de a nuvem se comportar como o local; a primeira execução lá é, ela mesma, a prova.

## Decisions Made

- Conceito para estudo: **o gabarito como régua sob o papel da usuária**. Um cálculo certo no banco ainda pode chegar errado à tela se uma policy filtrar demais ou uma view rodar com direitos do dono; repetir a asserção como a usuária separa "fórmula errada" de "acesso errado".
- Conceito para estudo: **segurança em camadas dentro das views**. `v_produto_preco` lê `produto` e `confeitaria` direto, mas faz `JOIN` com `v_receita_custo` e `v_custo_fixo_unitario`, que são `security_invoker`. Mesmo com a de cima desligada, o `JOIN` com as de baixo continua filtrando pelo RLS de quem consulta. É defesa em profundidade, e também a razão de a mutação do plano não ficar vermelha.
- Conceito para estudo: **catálogo do Postgres como instrumento de auditoria**. `pg_class`, `pg_policies`, `pg_proc` e `pg_default_acl` respondem "existe algo fora da regra?" sem depender dos dados, e valem igual no local e na nuvem.
- Conceito para estudo: **transação `read only`** faz o próprio Postgres recusar escrita (`cannot execute CREATE TABLE in a read-only transaction`), uma garantia mais forte que "prometo não escrever".

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Mutação do plano não discrimina] `v_produto_preco` sozinha com `security_invoker = false` não deixa o teste vermelho**
- **Found during:** Tarefa 1, mutação 1
- **Issue:** a mutação prescrita (só `v_produto_preco`) deu `Result: PASS` em 66 e 70. Verificado direto: com a view aberta, a Bia (dona da B) lê 0 linhas da A e 1 produto no total (o da B). A causa é a estrutura das views (descrita em Decisions Made), não falha do teste. "Teste que não fica vermelho com o furo aberto não prova nada" (CLAUDE.md), então a mutação foi substituída por outras que abrem o furo de verdade.
- **Fix:** mutações T1-1b (`v_custo_fixo_unitario`, que lê tabelas direto) e T1-1c (as 3 views em cadeia) ficaram vermelhas nos testes do caso 12 do 66 (e, na T1-1c, também no 70). Nenhum teste foi alterado nem afrouxado.
- **Files modified:** nenhum
- **Commit:** n/a

**2. [Rule 1 - Plano de testes] `plan()` ajustado ao número real de asserções**
- 66 tem 29 asserções (13 do gabarito, 2 de impacto, 7 da Bia, 6 do Caio, 1 de controle como postgres) e o 70 passou de 37 para 41; o plano pedia "plan(n) exato" sem fixar o n.

**3. [Rule 3 - Processo] Última linha do roteiro e `rollback`**
- O plano pede `begin transaction read only; ... rollback;` e também que a última linha impressa seja `RESULTADO_GERAL`. O psql imprime a tag `ROLLBACK` depois do resultado (conferido: `BEGIN`, linhas, `ROLLBACK`), o que quebraria a verificação automática. A parte 1 tem `rollback;`; a parte 2 termina sem ele (sessão sem commit se desfaz), com nota no arquivo e instrução de rodar `rollback;` no SQL Editor.

### Desvios menores e de processo

- **Mutações do 66/70 exigem o `000-setup`:** a primeira rodada, com os arquivos sozinhos depois de um `db reset`, deu 29/29 e 4/41 falhos por falta do schema `tests` (não por causa do furo). Foi refeita com `000-setup + 66 + 70`; as linhas da tabela acima vêm da segunda rodada.
- **Mutações extras no roteiro (T2-2, T2-3, T2-4):** além da prescrita, para provar que verificações diferentes realmente discriminam.
- **Verificações além do mínimo do plano:** 11 sequências, DELETE por lista exata, policy sempre verdadeira, views sem escrita, default global de funções e registro de correção sem escrita.
- **RED sem commit próprio** (CLAUDE.md proíbe commit com `npm test` vermelho): o "TDD Gate Compliance" do GSD pode acusar, é intencional. SUMMARY, STATE e ROADMAP não commitados (`commit_docs: false`).

**Total de desvios:** 1 mutação substituída, 2 ajustes de plano/forma, 3 de processo.
**Impacto no plano:** nenhum teste afrouxado; nenhuma decisão aprovada (D1 a D16, OQ*) alterada.

## Issues Encountered

- Nenhuma falha real de código. Os achados acima (mutação 1 e `000-setup`) eram do método de verificação.
- Pendência do Lukas (decisão leve): o plano e o roteiro tratam o roteiro como uma verificação pontual de pré-deploy. Se quiser que o CI também o rode contra o Supabase local (para o roteiro não envelhecer), é um teste Vitest pequeno; não foi feito por estar fora do escopo.

## Known Stubs

Nenhum stub, TODO ou dado placeholder.

## Threat Flags

Nenhuma superfície nova fora do `<threat_model>`. T-02-39 (view vazando A para Bia/Caio): T1-1b, T1-1c, T1-3. T-02-40 (gabarito errado só para a dona): T1-2. T-02-41 (grants da nuvem): T2-1 a T2-4. T-02-42 (dado de conexão no repositório): varredura do arquivo novo sem IP, URL de conexão, chave ou e-mail; gitleaks do pre-commit passou nos dois commits. T-02-43 (seed/helpers na nuvem): avisos no cabeçalho do roteiro (2 linhas citam `000-setup` e `include-seed`).

## User Setup Required

None - nada executado contra Supabase Cloud. O roteiro é para a Fase 3, com pedido explícito do Lukas.

## Next Phase Readiness

- Critério 3 do ROADMAP (gabarito como Ana) e caso 12 (5 views) provados; critério 7 (roteiro escrito e provado no local, execução na nuvem na Fase 3).
- Para o `02-09` (auditoria): citar a camada extra das views (item acima) como ponto positivo; a auditoria pode propor uma mutação por view na base (`v_ingrediente_custo_atual`, `v_custo_fixo_unitario`, `v_receita_custo`) como complemento. O que NÃO foi testado: o roteiro na nuvem de verdade.
- Comandos para o Lukas conferir sozinho:
  - `npx supabase db reset && npx supabase test db` (espera `Files=26, Tests=688, Result: PASS`)
  - `npm run test:js` (espera `197 passed`)
  - `docker exec -i "$(docker ps --filter name=supabase_db_ --format '{{.Names}}' | head -n1)" psql -U postgres -d postgres -At -v ON_ERROR_STOP=1 < infra/producao/conferir-grants-nuvem.sql | tail -n 1` (espera `RESULTADO_GERAL|OK`)
  - `git diff --stat d8fb52e -- supabase/tests/database/60_gabarito.test.sql` (espera saída vazia)

## Self-Check: PASSED

- Arquivos existem: `66_gabarito_como_ana.test.sql`, `conferir-grants-nuvem.sql`; `70_acesso.test.sql` alterado.
- Commits `f201ac3` e `fff3016` na branch `fase-2/multi-confeitaria`; `git rev-list --count e50cb77..HEAD` = 2.
- Critérios: `Files=26` com `Result: PASS`; `autenticar_como` no 66 >= 3 e no 70 >= 1; `transaction read only` = 2; `RESULTADO_GERAL` = 3; `has_table_privilege` = 13; `create temp table` = 0; `include-seed|000-setup` = 2; roteiro local termina em `RESULTADO_GERAL|OK`; mutações registradas.

---
*Phase: 02-multi-confeitaria-e-seguranca*
*Completed: 2026-12-03*
