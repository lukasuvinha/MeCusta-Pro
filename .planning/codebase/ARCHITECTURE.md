---
last_mapped_commit: b99b66afc75fcb934394e7ed8ff362ef90b47619
last_mapped_at: 2026-12-04
---
<!-- refreshed: 2026-12-04 (incremental, Fase 2.1) -->
---
last_mapped_commit: b99b66a
last_mapped_at: 2026-12-04
---
# Arquitetura

**Analysis Date:** 2026-12-04

## System Overview

```text
(Fase 3+)  navegador ──► Astro SSR (adaptador Cloudflare Workers) ──► supabase-js com o JWT da usuária
                                                                          │
                                  PostgREST (papel `authenticated`) ◄─────┘
                                          │  só o schema `public` é exposto (supabase/config.toml, [api] schemas)
                                          ▼
   Postgres ── RLS (policies `to authenticated`, consultam `membro`) ──► tabelas de negócio
                 │                                                        │
                 ├── GRANTs por coluna (default privileges revogados)     ├── triggers BEFORE/AFTER
                 ├── views `security_invoker = true` (cálculos)           └── schema `interno` (fora da API)
                 └── constraints, domínios, FKs compostas (regras de negócio)
```

Hoje existe só a camada do banco (Fases 1, 2 e 2.1 fechadas, sem front-end; 23 migrations). O front-end entra na Fase 3.

## Component Responsibilities

| Componente | Responsabilidade | Onde |
|---|---|---|
| Domínios | validam valor: `dinheiro`, `quantidade`, `fracao`, `markup`, `nome_curto` (5 constraints: `nome_curto_check`, `nome_curto_nfc`, `nome_curto_permitidos` (lista de permitidos), `nome_curto_sem_espaco_duplo`, `nome_curto_sem_invisiveis`), `texto_longo` | `supabase/migrations/20261202013805_dominios_e_funcoes.sql`, `20261203154407_nome_curto_unicode.sql` e `20261203232719_nome_curto_permitidos.sql` |
| Vínculo de acesso | `membro` liga usuária (`auth.users`) a confeitaria; é a base de todas as policies | `supabase/migrations/20261203134702_membro.sql` |
| Tabelas de negócio (9) | `confeitaria`, `ingrediente`, `ingrediente_preco`, `categoria`, `receita`, `receita_ingrediente`, `custo_fixo`, `produto`, `ingrediente_preco_correcao` (log) | migrations `…014003` a `…014223` e `…153536` |
| Trigger de imutabilidade do dono | nenhuma linha muda de `confeitaria_id` | `impedir_troca_de_confeitaria()` em `…013805_dominios_e_funcoes.sql` |
| Trigger de vigência | a dona (`authenticated`) não lança preço com `vigente_desde` anterior a 1 dia (D6) nem posterior a 1 ano (B5) | `limitar_vigente_desde()`, criada em `…153101_vigente_desde_regra.sql` e substituída em `…233154_vigente_desde_finito_e_teto.sql` |
| Datas finitas | `CHECK (isfinite(...))` para todos os papéis: `ingrediente_preco_vigente_finito` (B5) e `<tabela>_arquivado_em_finito` em `ingrediente`, `categoria`, `receita` e `produto` (C1) | `…233154_vigente_desde_finito_e_teto.sql`, `…20261204143559_arquivado_em_finito.sql` |
| Índices de nome único | `lower(translate(nome, '’–', '''-'))`: `’`/`'` e `–`/`-` contam como o mesmo nome (N5); parciais `where arquivado_em is null` em 4 tabelas, total em `custo_fixo` | `…233647_nome_unico_equivalencia.sql` |
| Log de correções | grava cada correção de quantidade/preço do ingrediente | `interno.registrar_correcao_de_preco()` em `…153536_ingrediente_preco_correcao.sql` |
| Imutabilidade do log | UPDATE, DELETE e TRUNCATE do log são recusados | `interno.recusar_alteracao_do_registro()` no mesmo arquivo |
| Views de custo (4) | todo cálculo de custo e preço, sem arredondar | `supabase/migrations/20261202014227_views_custo.sql` |
| View de impacto | "corrigir este ingrediente muda N receitas e M produtos" | `…153536_ingrediente_preco_correcao.sql` (`v_ingrediente_impacto`) |
| Grants base | revoga o padrão amplo do Supabase; libera só o que cada papel usa | `supabase/migrations/20261203141925_grants_base.sql` |
| Policies | quem vê e altera quais linhas | `supabase/migrations/20261203134706_policies_*.sql`, `…145122`, `…150241`, `…150827`, `…151720`, `…151724` |
| Seed (gabarito) | planilha v1 e uma segunda confeitaria de teste | `supabase/seed.sql` |
| Helpers de teste | criam "usuárias" fictícias no schema `tests` (só no banco de teste) | `supabase/tests/database/000-setup.sql` |
| Testes de banco | pgTAP: estrutura, regras, gabarito, acesso e ataques | `supabase/tests/database/` (27 arquivos: `000-setup` + 26 testes, 800 asserções) |
| Testes de API | Vitest + supabase-js contra o Supabase local real; limpeza pelo helper `limpar()`, que lança se um delete falhar | `tests/integracao/` |
| Guarda de licença | reprova dependência com licença incompatível com AGPL-3.0-only | `scripts/verificar-licencas.mjs` |
| Firewall do servidor de dev | fecha as portas 54320–54329 para a rede | `infra/dev/servidor/` |
| Roteiro da nuvem | confere grants, policies, views e funções no Supabase Cloud (somente leitura) | `infra/producao/conferir-grants-nuvem.sql` |

## Pattern Overview

**Overall:** "banco como guardião" em camadas de defesa. Toda regra crítica mora no Postgres; o front (Fase 3) só exibe e dá conforto de validação. Cada proteção vale sozinha: se uma camada falhar, as outras seguem barrando.

**Key Characteristics:**
- Multi-tenant por `confeitaria_id` em todas as tabelas de negócio. Toda FK entre tabelas de negócio é composta `(confeitaria_id, id)`, o que impede ligar dados de confeitarias diferentes.
- Acesso em duas etapas no Postgres: primeiro o **privilégio** (GRANT, por tabela ou por coluna), depois o **RLS** (policy, por linha). Ambas são necessárias.
- Cálculo em views (fonte única), nunca em coluna gravada. Views com `security_invoker = true` para o RLS valer.
- Arquivar em vez de apagar (`arquivado_em`, sempre finito). Nomes únicos só entre os ativos, por índice único parcial sobre `lower(translate(nome, ...))`. FKs `RESTRICT`.
- O banco recusa, não corrige: nenhum trim ou troca de caractere automática. O texto é guardado como veio; só o índice compara normalizado. Quem normaliza antes de enviar é o front (Fase 4).
- Papel da API: `anon` sem nada; `authenticated` com SELECT amplo na própria confeitaria e DML só em colunas listadas; `service_role` e `postgres` fora do app.
- Schema `interno` fora de `public`: só o código que o banco executa (funções de trigger `SECURITY DEFINER`) fica ali. O PostgREST não expõe esse schema.

## Layers

**Domínios e constraints (valor válido sempre):**
- Purpose: recusar valor inválido em todo INSERT/UPDATE, inclusive NaN, negativo, texto com caractere fora da lista de permitidos ou com espaço duplo, e data infinita.
- Location: `supabase/migrations/20261202013805_dominios_e_funcoes.sql`, `…154407_nome_curto_unicode.sql`, `…232719_nome_curto_permitidos.sql` (lista de permitidos por code point, B3), `…233154_vigente_desde_finito_e_teto.sql` e `…20261204143559_arquivado_em_finito.sql` (CHECKs `isfinite`).
- Depends on: nada.
- Used by: todas as tabelas de negócio.

**Acesso: membro, grants e policies (quem vê o quê):**
- Purpose: decidir papel, coluna e linha para `anon` e `authenticated`.
- Location: `…134702_membro.sql` (vínculo), `…141925_grants_base.sql` (grants), `…134706`…`…151724` (policies).
- Depends on: `auth.users` (Supabase Auth) e `auth.uid()`.
- Used by: PostgREST, que aplica a regra a cada requisição com o JWT da usuária.

**Tabelas de negócio e FKs compostas (ligação correta):**
- Purpose: guardar os dados da planilha e impedir ligação cruzada entre confeitarias.
- Location: `…014003_confeitaria.sql`, `…014212_ingrediente.sql`, `…014216_receita.sql`, `…014219_custo_fixo.sql`, `…014223_produto.sql`, `…153536_ingrediente_preco_correcao.sql`.
- Depends on: domínios e tabela `membro` (via policies).

**Triggers (regras que dependem de estado ou de tempo):**
- Purpose: imutabilidade do dono, vigência de preço, registro e bloqueio do log.
- Location: `…013805_dominios_e_funcoes.sql`, `…153101_vigente_desde_regra.sql` (substituída por `…233154_vigente_desde_finito_e_teto.sql`), `…153536_ingrediente_preco_correcao.sql`.
- Depends on: `auth.uid()` (log), `current_user` (vigência, de propósito `SECURITY INVOKER`). O piso e o teto de data valem só para `authenticated`; admin e `service_role` gravam datas finitas distantes.

**Views de cálculo (`security_invoker = true`):**
- Purpose: calcular custo, rateio, preço sugerido, lucro e impacto sem arredondar.
- Location: `supabase/migrations/20261202014227_views_custo.sql`, `…153536_ingrediente_preco_correcao.sql` (impacto).
- Depends on: tabelas de negócio; respeitam o RLS de quem consulta.
- Used by: a futura interface (Fase 3) e os testes `50_views`, `60_gabarito`, `66_gabarito_como_ana`.

**Schema `interno` (código do banco fora da API):**
- Purpose: guardar funções `SECURITY DEFINER` que só triggers chamam. O schema não tem USAGE para `anon`/`authenticated`, e as funções têm `revoke execute` de `public`, `anon` e `authenticated`.
- Location: `supabase/migrations/20261203153536_ingrediente_preco_correcao.sql` (linhas 106 em diante).
- Depends on: `set search_path = ''` (todo nome qualificado, `public.` e `auth.`).

## Data Flow

### Fluxo de leitura (cálculo do preço, Fase 3 em diante)

1. A usuária faz login pelo Supabase Auth (fora deste repositório até a Fase 3). O navegador recebe um JWT.
2. O cliente `supabase-js` chama o PostgREST com esse JWT. O PostgREST assume o papel `authenticated` e ajusta `auth.uid()` para o `sub` do JWT.
3. O grant permite `SELECT` na view (`supabase/migrations/20261203141925_grants_base.sql`, linhas de `grant select on public.v_*`).
4. A view roda com os direitos de quem consulta (`security_invoker`). Cada tabela que ela lê aplica sua policy, que consulta `membro` com `user_id = (select auth.uid())`.
5. A view calcula em precisão total: ingrediente atual, custo da receita, rateio do custo fixo, preço sugerido. A tela arredonda só na exibição.

### Fluxo de escrita com correção de preço

1. A dona faz `UPDATE` em `ingrediente_preco.qtd_embalagem` ou `preco_embalagem`. O grant é por coluna, então colunas fora da lista são recusadas (42501).
2. A policy `ingrediente_preco_update` confere a confeitaria por `membro`.
3. O trigger `ingrediente_preco_limita_vigente_desde` (BEFORE INSERT) confere a data de vigência: piso de 1 dia atrás e teto de 1 ano à frente para a dona. Depois, o CHECK `ingrediente_preco_vigente_finito` recusa `±infinity` para qualquer papel.
4. Se o valor mudou de verdade, o trigger `ingrediente_preco_registra_correcao` (AFTER UPDATE, com `WHEN`) chama `interno.registrar_correcao_de_preco()`. A função roda como dona do schema (`SECURITY DEFINER`), grava uma linha em `ingrediente_preco_correcao` com `auth.uid()` e retorna.
5. O log é imutável: `correcao_imutavel_linha` e `correcao_imutavel_truncate` recusam UPDATE, DELETE e TRUNCATE.

### Fluxo do administrador

1. O admin (`postgres`, via Supabase Studio ou CLI) cria confeitarias e vínculos em `membro`. Não existe superusuário dentro do app.
2. Mudanças de schema só entram por migration (`npx supabase migration new`), aplicadas com `db reset` no local e `db push` na nuvem (só com pedido explícito).

**State Management:**
- Estado da aplicação fica no Postgres. Não há cache nem fila no MVP.
- O estado da sessão é o JWT do Supabase Auth (Fase 3).

## Key Abstractions

**Confeitaria (tenant):**
- Purpose: dona dos dados. Toda tabela de negócio tem `confeitaria_id` `not null` e imutável.
- Examples: `supabase/migrations/20261202014003_confeitaria.sql`
- Pattern: FK composta `(confeitaria_id, id)` nas tabelas filhas, por exemplo em `receita_ingrediente`.

**Vínculo (membro):**
- Purpose: responde "esta usuária é dona de qual confeitaria?". Uma usuária pode ter várias confeitarias (D11). PK composta `(confeitaria_id, user_id)`.
- Examples: `supabase/migrations/20261203134702_membro.sql`
- Pattern: policy de SELECT apenas (`membro_select_proprio`). Só o admin escreve.

**Registro imutável (log de correções):**
- Purpose: histórico de correções de preço, para mostrar quanto uma correção mexeu no custo.
- Examples: `ingrediente_preco_correcao` e `v_ingrediente_impacto` em `…153536_ingrediente_preco_correcao.sql`
- Pattern: escrito só por trigger `SECURITY DEFINER` em `interno`; nenhum GRANT de escrita para a API.

**Arquivamento com índice único parcial:**
- Purpose: arquivar em vez de apagar, sem bloquear o nome para sempre.
- Examples: `ingrediente_nome_unico_ativo`, `receita_nome_unico_ativo`, `produto_nome_unico_ativo`, `categoria_nome_unico_ativo` (criados em `…014212`, `…014216`, `…014223` e `…144801`; recriados com o mesmo nome em `…233647_nome_unico_equivalencia.sql`)
- Pattern: `create unique index ... on t (confeitaria_id, lower(translate(nome, U&'\2019\2013', '''-'))) where arquivado_em is null`. Só `custo_fixo` não arquiva, por isso o índice dele é total (`custo_fixo_nome_unico`). Busca por "mesmo nome" só usa o índice se repetir a mesma expressão (Fase 4). `arquivado_em` nunca é infinito (CHECK C1).

**Gabarito (planilha v1):**
- Purpose: fonte de verdade dos números. Se um número não bater, a fórmula está errada, não o teste.
- Examples: `supabase/seed.sql`, `supabase/tests/database/60_gabarito.test.sql`, `supabase/tests/database/66_gabarito_como_ana.test.sql`

## Entry Points

**Banco (migrations e seed):**
- Location: `supabase/migrations/`, `supabase/seed.sql`, `supabase/config.toml`
- Triggers: `npx supabase db reset` (local), `npx supabase db push` (nuvem, só com pedido).
- Responsibilities: criar o schema do zero e carregar a planilha de teste.

**API pública (PostgREST):**
- Location: `supabase/config.toml`, seção `[api]`, `schemas = ["public"]`
- Triggers: requisição HTTP do cliente `supabase-js` com o JWT da usuária, ou com a chave `anon` sem login.
- Responsibilities: expor tabelas e views de `public` conforme os grants e as policies. Não expõe `interno`.

**Testes de banco:**
- Location: `supabase/tests/database/` (`npx supabase test db` ou `npm run db:test`)
- Triggers: `npm test` e o job "Testes (pgTAP + Vitest)" do CI.
- Responsibilities: provar regras, gabarito, RLS, grants e ataques. Cada arquivo dá rollback no fim.

**Testes de API:**
- Location: `tests/integracao/` (`vitest.config.ts`, `fileParallelism: false`)
- Triggers: `npm run test:js`
- Responsibilities: HTTP real contra o Supabase local. O módulo `tests/integracao/ambiente.ts` se recusa a rodar fora de localhost.

**Roteiro da nuvem (manual):**
- Location: `infra/producao/conferir-grants-nuvem.sql`
- Triggers: colado no SQL Editor do Supabase Cloud ou rodado com `psql` antes do primeiro deploy (Fase 3).
- Responsibilities: confirmar pelo catálogo que a revogação chegou à nuvem, onde os default privileges são amplos.

## Architectural Constraints

- **Threading:** não se aplica. Não há código de aplicação rodando no servidor ainda. O Postgres atende cada conexão em processo próprio.
- **Global state:** não há estado de aplicação em memória. Estado compartilhado está no banco (tabelas, sequências, e `set search_path` das funções).
- **Ordem dos testes pgTAP:** `supabase test db` roda os arquivos em ordem alfabética. `000-setup.sql` precisa vir antes dos demais (o schema `tests` é criado fora de transação). Os arquivos de teste dão rollback.
- **Ordem dos guardas num INSERT/UPDATE:** GRANT por coluna e domínio (o valor vira o tipo; os dois antes de qualquer trigger) → `USING` da policy (no UPDATE) → triggers BEFORE → `WITH CHECK` da policy → CHECKs e índices da tabela. Um dado inválido para o domínio ou para um trigger BEFORE é barrado antes do RLS (23514, não 42501). Teste de ataque precisa usar dado válido nas outras camadas para provar o motivo certo.
- **Constraints de domínio em ordem alfabética:** a mensagem do 23514 cita só a primeira que falhou (`nome_curto_check` → `nfc` → `permitidos` → `sem_espaco_duplo` → `sem_invisiveis`). Constraint nova muda a ordem e pode mudar a mensagem que os testes conferem.
- **`create or replace function` troca o corpo e os atributos:** `set search_path = ''` e `security definer` precisam ser repetidos; trigger, dono, grants e comentário ficam. O `revoke` de EXECUTE é repetido por segurança (ver `…233154`).
- **Grants por coluna somam aos de tabela:** `revoke all` na tabela e só depois `grant ... (colunas)`, na mesma migration. Um `grant update` de tabela inteira reabre `id`, `criado_em` e `confeitaria_id`.
- **Default privileges:** local e nuvem diferem. A revogação é feita por migration (`…141925_grants_base.sql`); a nuvem precisa do roteiro `infra/producao/conferir-grants-nuvem.sql`.
- **Tabela, view e função nova nascem sem acesso:** precisam de grant explícito, policy `to authenticated` e entrada nos meta-testes `71_grants`, `72_policies` e `78_ataque_isolamento` (ou o teste que cobrir o caso).
- **Mudança em `supabase/config.toml` exige reinício dos containers:** `npx supabase stop && npx supabase start`. O `db reset` recria só o banco.
- **Nome da marca nunca em identificador interno:** tabelas, funções, schemas e pastas são neutros (`CLAUDE.md`, "Marca e renomeação").
- **Função de trigger sem EXECUTE para a API:** `limitar_vigente_desde()` e as de `interno` têm `revoke execute`, para não virarem RPC pelo PostgREST.

## Anti-Patterns

Padrões que o projeto recusa, com o motivo e o lugar onde a regra está garantida.

### View sem `security_invoker`
**What happens:** a view roda com os direitos do dono e ignora o RLS das tabelas de origem. O teste `supabase/tests/database/70_acesso.test.sql` mostra o vazamento que isso causaria (produtos visíveis para `anon`).
**Why it's wrong:** quem consulta a view deixa de ser filtrado pelo RLS.
**Do this instead:** `with (security_invoker = true)` em toda view (ver `supabase/migrations/20261202014227_views_custo.sql`). O meta-teste em `supabase/tests/database/01_estrutura.test.sql` confere.

### Função `SECURITY DEFINER` em `public` usada como regra de acesso
**What happens:** a regra "é dona desta confeitaria?" não é uma função privilegiada; é uma subconsulta direta em `membro`.
**Why it's wrong:** função `SECURITY DEFINER` em `public` vira RPC pelo PostgREST e a policy passa a depender de código que ignora o RLS.
**Do this instead:** subconsulta direta em `membro`, com `to authenticated` e `(select auth.uid())`, como em `supabase/migrations/20261203134706_policies_ingrediente.sql`. Função privilegiada só em `interno`, sem EXECUTE para `anon`/`authenticated`.

### Policy sem `to authenticated`
**What happens:** a policy sem a cláusula `to` vale para `PUBLIC`, incluindo `anon`.
**Why it's wrong:** o visitante anônimo passa a ser avaliado pela regra.
**Do this instead:** `for select to authenticated` em toda policy (ver `supabase/migrations/20261203145122_policies_confeitaria.sql`).

### Arredondar no banco
**What happens:** arredondar no meio do cálculo muda o resultado (a planilha v1 dá 4,15 onde o arredondamento intermediário daria 4,16).
**Why it's wrong:** o erro se acumula entre ingrediente, receita e produto.
**Do this instead:** precisão total nas views; arredondar só na tela.

### Mensagem de erro com dado da linha
**What happens:** a mensagem de um trigger ou constraint que inclui nome ou valor da linha vaza dado a quem recebe o erro.
**Why it's wrong:** a mensagem passa a ser um canal de leitura de dado de outra linha.
**Do this instead:** mensagem fixa, como em `limitar_vigente_desde()` e `impedir_troca_de_confeitaria()`.

## Error Handling

**Strategy:** o banco levanta erro com SQLSTATE padrão e mensagem fixa. O front (Fase 3) traduz o código, não a mensagem.

**Patterns:**
- `42501` (insufficient_privilege): falta de GRANT, de policy ou trigger de imutabilidade. A mesma SQLSTATE é usada para as três causas.
- `23514` (check_violation): domínio (mensagem com o nome da constraint, sem o valor), CHECK (`*_vigente_finito`, `*_arquivado_em_finito`), trigger de troca de confeitaria e `vigente_desde` (piso e teto, mensagens fixas). O DETAIL de um CHECK de tabela traz a linha (`Failing row contains ...`), mas só para quem já pode ler aquela linha (a dona na própria, admin e `service_role`).
- `23503` (foreign_key_violation): FK `RESTRICT`, por exemplo apagar ou arquivar item em uso.
- `23505` (unique_violation): nome ativo repetido (sem diferenciar maiúsculas, e com `’`/`'` e `–`/`-` iguais), inclusive ao desarquivar. A tela precisa tratar este caso.

## Cross-Cutting Concerns

**Validação:** domínios (lista de permitidos no `nome_curto`) + CHECK + FKs compostas + triggers. O front só repete para dar conforto e normaliza antes de enviar (NFC, trim, NBSP vira espaço, espaços seguidos viram um).
**Autenticação:** Supabase Auth (fora deste repositório até a Fase 3). O banco lê o JWT por `auth.uid()`. Cadastro fechado no MVP.
**Autorização:** `membro` + policies `to authenticated` + grants por coluna. Testes em `70_acesso`, `71_grants`, `72_policies` e `73` a `79` (ataques).
**Auditoria e histórico:** `ingrediente_preco_correcao` (imutável) registra quem corrigiu, quando e o valor antes e depois.
**Logging:** não há aplicação própria. Os logs são os do Postgres e dos serviços do Supabase local.
**Segurança de transporte e rede:** portas do Supabase local fechadas para a rede pelo firewall de `infra/dev/servidor/` (camada `raw`, com `--syn`). Acesso de outro PC só por túnel SSH.

---

*Architecture analysis: 2026-12-03; atualização incremental: 2026-12-04*
