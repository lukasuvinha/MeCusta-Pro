# Fase 2: Multi-confeitaria e segurança - Mapa de padrões

**Mapeado:** 2026-12-02
**Arquivos analisados:** 24 (novos/modificados)
**Analogs encontrados:** 22 / 24 (todos os caminhos abaixo são rastreados pelo git)

Fonte da lista: tabela "Ordem recomendada das migrations" e "Wave 0 Gaps" do 02-RESEARCH.md. Nomes de testes são os sugeridos lá.

## Classificação

| Arquivo | Papel | Fluxo | Analog mais próximo | Qualidade |
|---|---|---|---|---|
| `supabase/tests/database/000-setup.sql` | helper de teste | transform | `supabase/tests/database/70_acesso.test.sql` (set role + claims) | parcial |
| `supabase/migrations/*_membro.sql` | migration (tabela+RLS+trigger) | CRUD | `supabase/migrations/20261202014003_confeitaria.sql` + `..013805_dominios_e_funcoes.sql` | exato |
| `supabase/migrations/*_grants_base.sql` | migration (config de privilégio) | config | `20261202013805_dominios_e_funcoes.sql` (estilo/comentários) | sem analog de conteúdo |
| `supabase/migrations/*_categoria_arquivamento.sql` | migration (alter table) | CRUD | `20261202014212_ingrediente.sql` (`arquivado_em`, índice parcial) | exato |
| `supabase/migrations/*_policies_*.sql` | migration (policies+grants) | request-response | `20261202014212_ingrediente.sql` (estrutura da tabela) | papel igual, policies inéditas |
| `supabase/migrations/*_vigente_desde_regra.sql` | migration (trigger BEFORE INSERT) | event-driven | `impedir_troca_de_confeitaria` em `..013805` | exato |
| `supabase/migrations/*_ingrediente_preco_correcao.sql` | migration (tabela + triggers + view) | event-driven | `..014212_ingrediente.sql` + `..014227_views_custo.sql` | role-match |
| `supabase/migrations/*_nome_curto_unicode.sql` | migration (alter domain) | transform | `..013805` (domínios) | exato |
| `supabase/config.toml` | config | config | ele mesmo (linhas 15, 184, 190, 193) | exato |
| `supabase/tests/database/15_membro.test.sql`, `16_ingrediente_preco_correcao.test.sql` | teste pgTAP por tabela | CRUD | `10_confeitaria.test.sql` | exato |
| `71_grants`, `72_policies` | meta-teste de catálogo | transform | `01_estrutura.test.sql` | exato |
| `73_ataque_isolamento`, `74_ataque_historico` | teste de ataque | request-response | `70_acesso.test.sql` | exato |
| `76_gabarito_como_ana` | integração no banco | request-response | `60_gabarito.test.sql` + `70_acesso` | role-match |
| `00_dominios`, `01_estrutura`, `70_acesso`, `11_ingrediente`, `12_receita` (estender) | teste | - | eles mesmos | exato |
| `tests/integracao/configuracao.test.ts` | teste de integração HTTP | request-response | `tests/integracao/acesso-sem-vinculo.test.ts` + `ambiente.ts` | exato |
| `tests/integracao/acesso-sem-vinculo.test.ts` (atualizar) | idem | request-response | ele mesmo | exato |
| roteiro de grants na nuvem (`.sql` + relatório) | doc/script só de escrita | - | nenhum | sem analog |
| Relatório `NNN-*.md` em `Claude-Outputs/` | doc | - | relatórios numerados existentes | role-match |

## Atribuições de padrão

### Migration `membro` (tabela + RLS + trigger)

**Analog:** `supabase/migrations/20261202014003_confeitaria.sql` (tabela, comentários em PT-BR, RLS na mesma migration).

Cabeçalho e estilo (linhas 1-15): bloco de comentário `-- ====` com "Migration N — assunto", lista "Conceitos:" explicando cada termo (PK, DEFAULT, CHECK nomeado). Copiar o estilo: o Lukas estuda SQL por aqui.

Padrão de tabela (linhas 17-36): `create table public.x (... constraint nome_regra check (...))` + `comment on table/column`. Fechamento (linhas ~40-45):
```sql
-- RLS ligado na mesma migration que cria a tabela (regra do projeto).
alter table public.confeitaria enable row level security;
```
Trigger de imutabilidade a reaproveitar (`..013805_dominios_e_funcoes.sql` linhas 71-86): função `language plpgsql set search_path = ''`, `raise exception ... using errcode = 'check_violation'`. Ligação nas tabelas (ex.: `..014212_ingrediente.sql` linha 42): `create trigger ingrediente_confeitaria_imutavel before update ... for each row execute function public.impedir_troca_de_confeitaria();`. O meta-teste `01_estrutura` exige esse trigger em toda tabela exceto `confeitaria`, então `membro` precisa dele (a PK `(confeitaria_id, user_id)` já tem `confeitaria_id`).

Policy de `membro` e índice `(user_id, confeitaria_id)`: sem analog no repo, usar o Padrão 1 do RESEARCH (linhas 235-261), `to authenticated`, `(select auth.uid())`.

### Migrations `grants_base` e `policies_*`

Sem analog de conteúdo: o repo hoje não tem nenhum `grant`/`revoke`/`policy`. Usar RESEARCH Padrão 2 (linhas 263-280) e Padrão 1. Copiar só o estilo de comentário. Regras: policies sempre `to authenticated`; uma única forma de subconsulta em todas (`confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid()))`); `confeitaria` usa `id in (...)`; grant por coluna e policies na mesma migration. Funções novas: seguir `set search_path = ''` da função existente.

### Migration `categoria_arquivamento`

**Analog:** `20261202014212_ingrediente.sql`: coluna `arquivado_em` e índice único parcial `... where arquivado_em is null` (CLAUDE.md "Armadilhas"). Ler o arquivo no momento da tarefa para copiar o nome/forma exatos do índice; a categoria hoje tem nome único sempre, então é preciso trocar o índice (drop + create parcial).

### Migrations de trigger (`vigente_desde_regra`, `ingrediente_preco_correcao`)

**Analog:** `impedir_troca_de_confeitaria` (acima) para a função, `ingrediente_preco_confeitaria_imutavel` (`..014212` linha 80) para a ligação. Para a view de impacto, copiar o estilo das views em `..014227_views_custo.sql` (`with (security_invoker = true)`; meta-teste em `01_estrutura` exige). Para o trigger valer só para `authenticated`, ver RESEARCH (checar `current_user`/papel; seed e admin passam).

### Migration `nome_curto_unicode`

**Analog:** definição de `nome_curto` em `..013805_dominios_e_funcoes.sql`; usar `alter domain public.nome_curto add constraint nome_curto_nfc check (...)` (nome da constraint usado no furo de mutação do RESEARCH, linha 726).

### `supabase/config.toml`

Editar na própria linha: `schemas = ["public", "graphql_public"]` (linha 15, remover `graphql_public`), `enable_signup = true` (184, para false), `minimum_password_length = 6` (190, para 12), `password_requirements = ""` (193). Exige `supabase stop` + `start` (feito só com pedido).

### Testes pgTAP por tabela: `15_membro`, `16_ingrediente_preco_correcao`

**Analog:** `supabase/tests/database/10_confeitaria.test.sql` (estrutura completa):
```sql
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);
select has_table('public', 'confeitaria', 'tabela confeitaria existe');
select throws_ok($$ insert ... $$, '23514', null, 'mensagem em PT-BR');
select * from finish();
rollback;
```
Convenções: `plan(n)` exato, ids de teste fixos (`10000000-...-0001`), códigos SQLSTATE (`23514` check, `23502` not null, `42501` privilégio, `23505` unique), mensagens em português dizendo a regra.

### Meta-testes `71_grants`, `72_policies` e extensões de `01_estrutura`

**Analog:** `01_estrutura.test.sql`: consultas ao catálogo com `is_empty($$ select ... from pg_class ... $$, 'TODA tabela ...')`:
```sql
select is_empty(
  $$ select c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
     where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity $$,
  'TODA tabela do schema public tem RLS ligado');
```
Atualizar nesse arquivo: `plan(8)`, `tables_are` (8 -> 10 tabelas com `membro` e `ingrediente_preco_correcao`), `views_are` (4 -> 5 com a de impacto) e o meta-teste de `confeitaria_id`/trigger (exceções além de `confeitaria`). Para `71`/`72` consultar `information_schema.role_table_grants`/`role_column_grants`, `pg_policies` (`roles`, `cmd`), `pg_proc.prosecdef`/`proconfig`, `has_function_privilege`.

### Ataque: `73_ataque_isolamento`, `74_ataque_historico`, `76_gabarito_como_ana`, e atualizar `70_acesso`

**Analog:** `70_acesso.test.sql` (linhas 1-60): troca de papel e claims dentro da transação:
```sql
set local role anon;
select is_empty('select * from public.produto', 'anon não lê produto');
select throws_ok($$ insert into public.confeitaria (nome, producao_mensal_estimada) values ('Invasora', 10) $$,
  '42501', null, 'anon não cria confeitaria');
reset role;
set local role authenticated;
set local request.jwt.claims = '{"sub": "<uuid>", "role": "authenticated"}';
```
Pontos de atenção: (1) UPDATE/DELETE bloqueados por RLS afetam 0 linhas e NÃO dão erro, então conferir por `reset role` + `count`; (2) com `revoke` de `anon`, a seção anon passa de `is_empty` para `throws_ok '42501'` (atualizar na T3, `plan(34)` muda); (3) alvos de ataque devem ser linhas sem dependentes criadas pelo teste (CLAUDE.md, armadilha de teste que "falha por constraint"); (4) `set local role` não funciona sem `000-setup` criando usuárias Ana/Bia/Caio e vínculos (helpers `tests.*`); `reset role` antes de preparar dados como postgres. `76_gabarito_como_ana` reaproveita as asserções de `60_gabarito.test.sql` rodando como Ana.

### `000-setup.sql` (helpers `tests.*`)

Analog parcial: o uso de `set local role` + `request.jwt.claims` de `70_acesso`. Atenção do RESEARCH: este arquivo nunca vai em `supabase/migrations`. Seguir o template `begin; ... rollback;` ou o padrão de persistência definido no RESEARCH (linha 701: "helpers existem e persistem").

### `tests/integracao/configuracao.test.ts` e `acesso-sem-vinculo.test.ts`

**Analog:** `tests/integracao/acesso-sem-vinculo.test.ts` + `ambiente.ts`.
Imports (acesso-sem-vinculo linhas 13-17):
```ts
import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteAdmin, clienteAnon } from './ambiente';
```
`ambiente.ts`: chaves lidas de `npx supabase status -o json` em tempo de execução (`ambienteLocal()`), trava `urlEhLocal` recusa URL não local, `clienteAnon()`/`clienteAdmin()` sem sessão persistida. Reusar; para o teste de signup/senha/GraphQL usar `ambienteLocal().url` com `fetch` (`/auth/v1/signup`, `/graphql/v1`) e `clienteAdmin().auth.admin` para criar/limpar usuárias. Padrão do teste existente: constantes `TABELAS`/`VIEWS` (atualizar com as novas relações), alvos criados pela service_role (`alvo`, `apoio`), foto antes/depois (`fotoAntes`) para provar que nada mudou, `afterAll` de limpeza. Não escrever chave nem e-mail real; gerar com `randomBytes`/`randomUUID`.

## Padrões compartilhados

- **Estilo de migration:** cabeçalho de comentários PT-BR com conceitos, nomes de constraint/trigger explícitos, `comment on`, `set search_path = ''` em função.
- **Teste = transação:** `begin; create extension if not exists pgtap with schema extensions; select plan(n); ... finish(); rollback;`.
- **Nomes neutros:** nada de nome de marca em identificadores (CLAUDE.md).
- **Público:** sem IP, host, e-mail real, chave em arquivo; usar marcadores.
- **Ataque validado por mutação:** cada teste de ataque tem um "furo" na tabela achado->teste->furo do RESEARCH (linhas 714-731); aplicar no local, ver vermelho, `db reset`.
- **Ciclo por tarefa:** `npx supabase db reset && npx supabase test db`; fim de onda `npm test`.

## Sem analog

| Arquivo | Motivo |
|---|---|
| `grants_base` / `policies_*` (conteúdo) | repo não tem grant/revoke/policy ainda; usar RESEARCH Padrões 1-2 |
| Roteiro de grants na nuvem | primeiro script SQL "só escrita" do projeto; seguir RESEARCH e marcar claramente que nada roda na nuvem sem pedido |

## Metadados

**Escopo:** `supabase/migrations`, `supabase/tests/database`, `tests/integracao`, `supabase/config.toml`
**Arquivos lidos/inspecionados:** ~8 (leituras parciais; `14212`, `014227` e `60_gabarito` devem ser lidos pelo executor para copiar linhas exatas)
**Data:** 2026-12-02
