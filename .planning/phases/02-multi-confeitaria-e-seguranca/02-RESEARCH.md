# Phase 2: Multi-confeitaria e segurança - Research

**Researched:** 2026-12-02
**Domain:** Postgres 17 / Supabase (RLS multi-inquilino, grants por coluna, triggers de auditoria, Auth fechado, pgTAP com usuárias reais)
**Confidence:** HIGH (quase tudo foi reproduzido num Postgres 17.12 descartável com a mesma imagem do Supabase local e num PostgREST v16.5 real; os pontos que dependem de reiniciar o stack estão marcados `[ASSUMED]`)

> Como esta pesquisa foi feita (importante para confiar nos rótulos): o banco de desenvolvimento **não foi alterado**
> (só consultas ao catálogo + `npx supabase test db`, que desfaz tudo com rollback). Os experimentos de escrita rodaram num
> **container descartável** (`public.ecr.aws/supabase/postgres:17.12.0.000`, a mesma imagem do banco local, + `postgrest:v16.5` + o
> `pg_prove:3.36` que o CLI usa), já removido. Nele apliquei as 7 migrations + seed da Fase 1 e testei os rascunhos de SQL
> abaixo. Rótulo `[VERIFIED: scratch PG17.12]` = rodei nesse container; `[VERIFIED: local]` = li/consultei o banco ou os arquivos
> do projeto nesta sessão; `[CITED: url]` = documentação oficial; `[ASSUMED]` = não consegui confirmar aqui.

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions

**Fonte da verdade:** `Claude-Outputs/005-fase2-plano.md` (seções 0 e 3) e `Claude-Outputs/DECISOES.md` ("Decisões da Fase 2").
Os IDs abaixo são os do plano 005. Todas estão **travadas** (aprovadas pelo Lukas em 2026-12-02).

#### Acesso e policies
- **D1:** policies com subconsulta direta em `membro` + `(select auth.uid())`; **sem `SECURITY DEFINER`**.
- **D2:** `membro` criado só pelo admin; nenhuma policy de INSERT/UPDATE/DELETE em `membro` para `authenticated`.
- **D3:** dona só faz SELECT e UPDATE da própria `confeitaria` (sem INSERT/DELETE).
- **D10:** `membro.papel text not null check (papel in ('dona'))`.
- **D11:** usuária pode estar em N confeitarias (PK `(confeitaria_id, user_id)`).

#### Dados e integridade
- **D4:** arquivar em vez de apagar; nome único (sem diferenciar maiúsculas) só entre não arquivados em `ingrediente`, `receita`,
  `produto` e `categoria`. `categoria` ganha `arquivado_em` + índice parcial (T4b). DELETE só em `receita_ingrediente` e `custo_fixo`.
  *A confirmar com o Lukas:* `categoria` sem DELETE.
- **D5:** preço editável (`qtd_embalagem`, `preco_embalagem`); cada UPDATE grava por trigger em `ingrediente_preco_correcao`
  (antigo, novo, `auth.uid()`, `now()`); registro imutável para todos (UPDATE/DELETE/TRUNCATE recusados); view de impacto
  `v_ingrediente_impacto` (`security_invoker`). Vendas não mudam (snapshot, Fase 6). *A confirmar na T5b:* FK do registro com RESTRICT.
- **D6:** `vigente_desde` futuro livre; passado até 1 dia; trigger só para `authenticated`.
- **D13:** `nome_curto` em NFC e sem caracteres invisíveis (U+200B–U+200F, U+2028–U+202F, U+2060–U+206F, U+FEFF).
- **D16:** só migrations novas; nada da Fase 1 é editado.

#### Grants e configuração
- **D7:** revoke de tudo para `anon` (+ default privileges); `authenticated` sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN;
  UPDATE por coluna (`id`, `confeitaria_id`, `criado_em` nunca); INSERT sem `id`/`criado_em`.
- **D8:** `enable_signup = false`.
- **D9:** senha mínima 12, `password_requirements = ""`, `secure_password_change = true`; teto real 72 bytes (bcrypt, medido).
- **D14:** tirar `graphql_public` de `[api] schemas`; nenhuma porta/API sem uso ligada (comentar o motivo de cada serviço ligado).

#### Auditoria 004 (validada pelo Lukas em 2026-12-02; Phase 1.1 absorvida aqui)
- **A1–A10 são corrigidos nesta fase** (requisito SEC-AUD-01), cada um com o teste do ataque escrito antes e validado por mutação:
  A1/A7 → D7 (sem TRUNCATE/MAINTAIN) · A2 → D7 (revoke `anon`) · A3 → D2 · A4 → D3 · A5 → D5 (registro imutável) ·
  A6/A10 → D7 (INSERT/UPDATE por coluna, sem `id`/`criado_em`) + D6 (`vigente_desde`) · A8 → D1 (sem `SECURITY DEFINER`) · A9 → D13.
  O plano deve ter uma tabela "achado → teste que o prova".
- **Fora desta fase:** A11 → checklist de deploy da Fase 3; A12 → só observar (CONCERNS); A13 → saída (Fase 3+ e CSV na Fase 8).
- **Grants no Supabase Cloud** (item "não consegui testar" do 004): o plano inclui uma tarefa que escreve o **roteiro de
  conferência** de A1/A2/A7 na nuvem (consultas ao catálogo, só leitura, resultado esperado) para rodar antes do 1º `db push`.
  Nesta fase nada é executado na nuvem (sem `db push`, sem deploy).
- **GraphQL** (outro item não testado do 004): D14 o desliga; um teste confirma que `graphql_public` não está exposto.

#### Testes
- **D12:** helpers próprios em `supabase/tests/database/000-setup.sql` (`tests.criar_usuaria`, `tests.autenticar_como`, `tests.sair`).
- **D15:** ataques em pgTAP nesta fase; teste HTTP de ponta a ponta na Fase 3.
- **Método por tarefa** (pedido do Lukas): skill `migration-tdd` em toda tarefa — teste vermelho antes, três níveis
  (unidade pgTAP, integração banco/API, ataque validado por mutação), migration nova, suíte inteira verde.
  No fim da fase: skill `auditoria-atacante` (relatório numerado, sem corrigir sozinho).
- **Git:** branch `fase-2/multi-confeitaria`; commits pequenos, um assunto cada, `npm test` verde em cada um.
  Sem `push`, `db push`, deploy ou sudo sem pedido explícito.

### Claude's Discretion
- Nomes exatos de policies, índices e funções auxiliares de teste (seguindo as convenções de `.planning/codebase/CONVENTIONS.md`).
- Ordem interna das tarefas, desde que cada uma termine com `db reset` + `test db` verdes.

### Deferred Ideas (OUT OF SCOPE)
- Confirmação de e-mail e SMTP de produção — Fase 3
- Teste HTTP com JWT real — Fase 3 (Vitest)
- Papel "ajudante" — depois do MVP
- Desfazer correção de preço pela tela (30 dias) e aviso de impacto na tela — Fase 4
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Descrição (REQUIREMENTS.md) | Onde a pesquisa dá suporte |
|----|------------------------------|----------------------------|
| SEC-AUD-01 | Achados aprovados da auditoria 004 corrigidos, com teste do ataque escrito antes | Tabela "Achado -> teste -> furo de mutação" (seção Validation Architecture); padrões de grants, policies, trigger D5/D6, domínio D13 |
| SEC-01 | Dona lê e altera só dados da própria confeitaria (IDOR, mover dado, ligação cruzada recusados) | Padrão de policy D1 (verificado, sem recursão, plano de execução); helpers de teste; armadilha "BEFORE trigger roda antes do RLS" |
| SEC-02 | Ninguém cria vínculo em `membro` nem `confeitaria` pelo app | `membro` só com GRANT SELECT + policy de SELECT; `confeitaria` sem INSERT/DELETE (verificado: 42501) |
| SEC-03 | Usuária sem vínculo e visitante não veem nada | `anon` sem privilégio (401/42501 no PostgREST); sem vínculo = 0 linhas; verificado |
| SEC-04 | Grants mínimos (anon sem nada; sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN; colunas protegidas) | Seção "Grants": `ALTER DEFAULT PRIVILEGES`, MAINTAIN dentro de `ALL` no PG17, privilégio por coluna aditivo (revogar a tabela antes) |
| SEC-05 | Correção de preço registrada em registro imutável, com view de impacto | Padrão D5 (trigger SECURITY DEFINER + `search_path=''` + sem EXECUTE; imutabilidade; FK RESTRICT) e view de impacto testada |
| SEC-06 | Arquivar em vez de apagar; nome único só entre ativos, inclusive `categoria` | Troca de índice testada (`drop index` + índice parcial; restaurar com nome em uso -> 23505) |
| SEC-07 | `vigente_desde` sem retroagir mais de 1 dia | Trigger invoker com `current_user = 'authenticated'` (verificado: postgres e service_role passam) |
| SEC-08 | Nomes em NFC e sem caracteres invisíveis | `alter domain ... add constraint` (valida linhas existentes; seed já é NFC); lacunas do conjunto de D13 |
| SEC-09 | Cadastro fechado, senha 12 (teto 72 bytes), GraphQL desligado, serviços sem uso desligados | Mapa `config.toml` -> variáveis dos containers; necessidade de `stop`/`start`; testes Vitest de configuração |
| SEC-10 | Views e gabarito corretos lidos como a dona | View sob RLS verificada (`v_ingrediente_impacto` e as 4 views com `security_invoker`); padrão "gabarito como Ana" |
</phase_requirements>

## Summary

A fase é só Postgres/Supabase, **sem pacote novo** (nenhuma instalação). Tudo o que as decisões D1–D16 pedem é viável como está, e
foi reproduzido: a policy com subconsulta direta em `membro` funciona sem recursão e sem `SECURITY DEFINER` (precisa de
`GRANT SELECT` + uma policy de SELECT em `membro`, senão a dona não vê nada ou recebe "permission denied"); o privilégio por coluna
fecha A6/A10 (`insert` com `id` -> 42501; PostgREST devolve 403), **mas só depois de revogar o INSERT/UPDATE de tabela inteira**, porque
privilégios de coluna são aditivos aos da tabela. O `MAINTAIN` do PG17 faz parte de `ALL` e se revoga como qualquer outro; ele **não
aparece** em `information_schema.role_table_grants`, então os meta-testes têm que usar `has_table_privilege`/`aclexplode`.

Quatro achados mudam o jeito de planejar e não estavam no plano 005: (1) um trigger BEFORE (D6, `vigente_desde`) dispara **antes** do
`WITH CHECK` do RLS, então um teste de ataque com data antiga falha por **motivo errado** (23514 em vez de 42501) e o teste Vitest
atual de `ingrediente_preco` quebra; (2) o arquivo `000-setup.sql` **precisa ter um `plan(n)` com ao menos uma asserção** e o DDL dele tem que
ficar **antes** do `begin;` para persistir entre arquivos (verificado com o mesmo `pg_prove`); `tests.sair()` só é chamável depois de
`set role authenticated` se o schema `tests` der `USAGE` ao papel; (3) a partir de 30/05/2026 projetos novos do Supabase Cloud **nascem sem grants
automáticos**, então grants explícitos por tabela (em vez de depender de default privileges) deixam local e nuvem iguais; (4) o
registro imutável da D5 não é imutável contra o **dono da tabela** (`postgres` consegue `alter table ... disable trigger`).

**Recomendação principal:** uma migration "base de grants" que revoga tudo de `anon` e deixa `authenticated` **sem nada por padrão**
(`alter default privileges ... revoke all`), e depois, **em cada migration de assunto**, `grant` por coluna + policies `to authenticated`
juntos (padrão recomendado pela documentação do Supabase); helpers de teste em `000-setup.sql` com DDL fora de transação; ataques em pgTAP
sempre com **controle positivo** (a mesma operação feita por Ana passa) para não "passar pelo motivo errado".

## Project Constraints (from CLAUDE.md)

Diretrizes que o planejador deve verificar (valem como decisão travada):

- **PT-BR; explicar o porquê; SQL legível** (este projeto é o estudo de SQL/Postgres do Lukas): toda migration/policy/trigger comentada em português com o conceito.
- **Schema só por migration** (`npx supabase migration new <nome_em_portugues>`); **nunca editar migration existente**; **RLS ligado na mesma migration que cria a tabela**.
- **Operações proibidas sem pedido:** `git commit/push`, `db push`, `wrangler deploy`, `sudo`, `supabase stop --no-backup`, `docker compose down -v`. `db reset` só no local.
- **Repositório PÚBLICO:** nenhum IP, hostname, nome de interface, dado pessoal, segredo ou **hash de senha** em arquivo versionado, relatório, teste ou seed. Usar `<IP_LAN_SERVIDOR>`, `<HOST_SERVIDOR>`, `<EMAIL>`... (por isso o seed **não** pode criar usuárias em `auth.users` com senha; ver Open Question 5).
- **Teste de ataque contra dado do seed engana:** mirar linhas criadas pelo próprio teste, sem dependentes, senão falha por índice único/RESTRICT e não por segurança.
- **Todo teste de ataque é validado por mutação** (abrir o furo no banco local, ver vermelho, `db reset`).
- **Pirâmide:** toda tarefa tem >= 1 teste de integração (banco ou API) além dos de unidade; CI vermelho = fase não fecha.
- **Senha: teto de 72 bytes** (bytes UTF-8); testes que geram senha não podem passar disso; para provar o teto use `'a'.repeat(73)` (não gerar segredo realista).
- **Dependência nova exige licença compatível com AGPL-3.0-only** (`npm run licencas`). Esta fase **não adiciona nenhuma**.
- **Marca:** nenhum identificador interno com o nome da marca (schema `tests`, funções, policies, colunas são neutros).
- **Commits pequenos, um assunto por commit, `npm test` verde em cada um**; `.planning/config.json` não muda.
- Alteração no `CLAUDE.md` da raiz -> copiar para `Claude-Outputs/CLAUDE.md` na hora e descrever no relatório (se a fase der uma nova armadilha, ex.: "BEFORE trigger roda antes do RLS", isso vale).
- Skills do Lukas: `migration-tdd` em toda tarefa (3 níveis; teste vermelho salvo para o relatório) e `auditoria-atacante` no fim (relatório `NNN-auditoria-fase2.md`, sem corrigir).

## Architectural Responsibility Map

| Capacidade | Tier primário | Tier secundário | Por quê |
|------------|--------------|-----------------|---------|
| Isolamento entre confeitarias (quem vê o quê) | Banco (RLS + FK composta) | API (PostgREST só repassa o JWT) | Regra crítica mora no banco (CLAUDE.md); front nunca decide dono |
| Grants mínimos / colunas protegidas | Banco (GRANT por coluna, default privileges) | — | Camada de baixo: vale mesmo se uma policy errar |
| Vínculo `membro` (quem é dona de quê) | Banco / admin (Studio, SQL) | — | D2: o app não cria vínculo |
| Cadastro fechado, política de senha, GraphQL off | Config do stack (`config.toml` -> GoTrue/PostgREST) | Teste HTTP (Vitest) | Não é schema; vira variável de ambiente dos containers |
| Registro de correção de preço | Banco (trigger SECURITY DEFINER + tabela imutável) | — | O cliente não pode forjar nem apagar |
| Regra `vigente_desde` | Banco (trigger BEFORE INSERT para `authenticated`) | Front (conforto, Fase 4) | Regra de negócio crítica |
| Normalização de nome (NFC/invisíveis) | Banco (domínio `nome_curto`) | Front (normaliza antes de enviar, Fase 4) | Garantia no banco; front só conforto |
| Provas (ataques A x B) | pgTAP (`set role` + claims, mesmo mecanismo do PostgREST) | Vitest HTTP só para config e visitante | D15 |

## Standard Stack

### Core (já no projeto; nada novo)
| Item | Versão | Fonte | Papel |
|------|--------|-------|-------|
| Supabase CLI (`supabase`, npm) | **3.2.0** (nova disponível: 3.5.0; **não atualizar nesta fase**) | `package.json` `"supabase": "3.2.0"`; `npx supabase --version` -> `3.2.0` [VERIFIED: local] | start/reset/test db/migration |
| PostgreSQL | **17.12** (`major_version = 17` em `config.toml`; imagem `supabase/postgres:17.12.0.000`) | `select version()` -> `PostgreSQL 17.12 ... 64-bit`; `show server_encoding` -> `UTF8` [VERIFIED: local] | Banco |
| GoTrue (Auth) | v2.198.0 | `docker ps` [VERIFIED: local] | Auth |
| PostgREST | v16.5 | `docker ps` [VERIFIED: local] | API REST |
| Kong | 2.8.1 | `docker ps` [VERIFIED: local] | Gateway |
| pg_prove | 3.36 (imagem usada pelo CLI) | `docker images` [VERIFIED: local] | Executa os `.sql` de teste |
| pgTAP | extensão do Supabase (criada em cada arquivo com `create extension if not exists pgtap with schema extensions`) | arquivos de teste existentes [VERIFIED: local] | Testes de banco |
| `@supabase/supabase-js` | 2.120.0 | `package.json` [VERIFIED: local] | Vitest de integração |
| Vitest | 5.1.2 (`fileParallelism: false`, timeouts 20 s/60 s) | `vitest.config.ts` [VERIFIED: local] | Testes de API/config |

No CI a versão do CLI vem do `package-lock` (`npm ci`) e as imagens são as fixadas por ele; `major_version = 17` vale igual lá [VERIFIED: local, `.github/workflows/ci.yml`].

### Alternatives Considered
| Em vez de | Poderia usar | Por que NÃO |
|-----------|--------------|-------------|
| Helpers próprios `tests.*` (D12) | `basejump-supabase_test_helpers` via dbdev | Travado por D12; dependência extra (dbdev + pg_tle) e licença a checar; o padrão da documentação do Supabase exige essas extensões [CITED: supabase.com/docs/guides/local-development/testing/pgtap-extended] |
| Função auxiliar `SECURITY DEFINER` para as policies | — | Travado por D1; a subconsulta direta foi verificada (sem recursão, plano eficiente) |

**Instalação:** nenhuma. **Verificação de versão:** feita acima (`npx supabase --version`, `select version()`, `docker ps`).

## Package Legitimacy Audit

Esta fase **não instala nenhum pacote externo** (nem npm, nem extensão Postgres nova, nem imagem nova). Nada a auditar.

| Package | Registry | Age | Downloads | Source Repo | Verdict | Disposition |
|---------|----------|-----|-----------|-------------|---------|-------------|
| (nenhum) | — | — | — | — | — | — |

**Packages removed due to [SLOP] verdict:** nenhum. **Flagged [SUS]:** nenhum.
Se alguém propuser o `basejump-supabase_test_helpers`, ele é `[ASSUMED]` e exige `checkpoint:human-verify` + checagem da licença contra a allowlist de `scripts/verificar-licencas.mjs` (D12 já decidiu por helpers próprios).

## Architecture Patterns

### System Architecture Diagram

```
 visitante (chave anon)        dona Ana / Bia (login real)           admin (Lukas)
        |                              |                                  |
        |  GET/POST /rest/v1/...       |  JWT (sub = id em auth.users)    |  Studio / SQL (papel postgres)
        v                              v                                  v
   +--------------------------- Kong (54321) ----------------------------+
   |  /rest/v1 -> PostgREST (schemas = public)     /auth/v1 -> GoTrue    |
   |  /graphql/v1 -> PostgREST com Content-Profile: graphql_public       |
   |        => 406 PGRST106 depois da D14 (schema nao exposto)           |
   +---------------------------------------------------------------------+
        |                              |
        v  SET LOCAL ROLE anon         v  SET LOCAL ROLE authenticated + request.jwt.claims
  [camada 1: GRANT]  anon: nada  ->  42501 (HTTP 401)        authenticated: SELECT + INSERT/UPDATE por COLUNA
        |                              |   coluna proibida -> 42501 (HTTP 403)
        |                              v
        |                      [camada 2: triggers BEFORE]  vigente_desde (D6), impedir_troca_de_confeitaria
        |                              |   (rodam ANTES do WITH CHECK do RLS!)
        |                              v
        |                      [camada 3: RLS]  confeitaria_id in (select ... from membro where user_id = (select auth.uid()))
        |                              |   linha alheia: SELECT vazio / UPDATE-DELETE 0 linhas / INSERT 42501
        |                              v
        |                      [camada 4: FK composta (confeitaria_id, id) + CHECK/domínios + índices únicos parciais]
        |                              |
        |                              v  AFTER UPDATE (preco/qtd)
        |                      trigger SECURITY DEFINER -> ingrediente_preco_correcao (so o trigger escreve; imutavel)
        v                              v
   tudo recusado               dados da propria confeitaria (views security_invoker herdam o RLS)
```

### Ordem recomendada das migrations (uma por assunto; cada tarefa fecha com `db reset` + `test db` verdes)

| Ordem | Tarefa | Migration (nome sugerido, `npx supabase migration new ...`) | Observação |
|------|--------|-------------------------------------------------------------|------------|
| 1 | T1 | (nenhuma) `supabase/tests/database/000-setup.sql` | helpers de teste; **nunca** em `supabase/migrations` |
| 2 | T2 | `membro` | tabela + índice `(user_id, confeitaria_id)` + RLS + `grant select` + policy de SELECT próprio + trigger `impedir_troca_de_confeitaria` (os meta-testes exigem) |
| 3 | T3 | `grants_base` | revoga tudo de `anon`; `authenticated` sem padrão; `revoke execute` das funções; **atualiza `70_acesso` na mesma tarefa** (a seção `anon` passa a 42501) |
| 4 | T4b | `categoria_arquivamento` | precisa vir **antes** das policies/grants de `categoria` (o grant inclui `arquivado_em`) |
| 5 | T4 | `policies_confeitaria`, `policies_cadastros`... (uma por assunto) | cada uma traz **grant por coluna + policies** juntos |
| 6 | T5 | `vigente_desde_regra` | trigger BEFORE INSERT para `authenticated` |
| 7 | T5b | `ingrediente_preco_correcao` | tabela + RLS + trigger de log + triggers de imutabilidade + view de impacto; depende da T4 (`ingrediente_preco` com grants/policies) e da T5 |
| 8 | T6 | `nome_curto_unicode` | `alter domain ... add constraint` |
| 9 | T7 | (nenhuma migration) `config.toml` | exige `supabase stop` + `start` |
| 10 | T8 | (nenhuma) testes | gabarito como Ana + `70_acesso` |
| 11 | nova | roteiro de grants na nuvem (arquivo `.sql` + relatório) | só escrita; nada roda na nuvem |
| 12 | T9 | — | auditoria `auditoria-atacante` + relatório |

### Padrão 1 — Policy por membro (D1) `[VERIFIED: scratch PG17.12]`

```sql
-- membro: a dona só enxerga as PRÓPRIAS linhas. É isso que faz a subconsulta das outras policies funcionar.
-- Sem esta policy (RLS ligado e nenhuma policy) a subconsulta devolve vazio -> a dona não vê NADA (testado: count = 0).
-- Sem o GRANT SELECT em membro -> "permission denied for table membro" dentro de toda policy (testado).
alter table public.membro enable row level security;
grant select on public.membro to authenticated;
create policy membro_select_proprio on public.membro
  for select to authenticated
  using (user_id = (select auth.uid()));

-- Policy-padrão das tabelas de negócio (using = quais linhas existem para a usuária; with check = o que ela pode gravar).
create policy ingrediente_select on public.ingrediente for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));
create policy ingrediente_insert on public.ingrediente for insert to authenticated
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));
create policy ingrediente_update on public.ingrediente for update to authenticated
  using      (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())))
  with check (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));
```

- **Recursão: nenhuma.** A policy de `membro` só compara `user_id` com `auth.uid()`, sem consultar outra tabela. Testado: Ana vê 14 ingredientes e 1 `membro`; Bia vê 0 da A; Caio (sem vínculo) 0; anon -> erro de privilégio.
- **Desempenho:** `explain (analyze)` mostra `hashed SubPlan` + `Bitmap Index Scan on membro_user_idx`: a subconsulta roda uma vez, não por linha. Criar `create index membro_user_idx on public.membro (user_id, confeitaria_id)` (a PK `(confeitaria_id, user_id)` não serve para buscar por `user_id`).
- `exists (... where m.confeitaria_id = t.confeitaria_id ...)` (esboço do 005) também serve; o `in (select ...)` foi o que medi. Qualquer um dos dois é aceitável; **usar o mesmo em todas as tabelas** e testar a equivalência por meta-teste.
- Todas as tabelas de negócio têm `confeitaria_id`, **exceto `confeitaria`**, cuja policy usa `id` (`using (id in (select m.confeitaria_id ...))`). Isso inclui `receita_ingrediente` (PK `(receita_id, ingrediente_id)`, coluna `confeitaria_id` própria) [VERIFIED: local, migrations lidas].
- **Policies sempre `to authenticated`** (o `\d`/`pg_policies` mostra `roles = {authenticated}`); sem `to`, a policy vale para `public` e inclui `anon` (A2).

### Padrão 2 — Grants: tirar o padrão, conceder por tabela/coluna `[VERIFIED: scratch PG17.12 + CITED hardening doc]`

Estado atual do banco local [VERIFIED: local]: `anon`, `authenticated` e `service_role` têm `arwdDxtm` (inclui `m` = MAINTAIN) em **todas** as 8 tabelas e 4 views; `pg_default_acl` tem entradas para `postgres` **e** `supabase_admin` em `public` (tabelas `r`, sequências `S`, funções `f`) dando tudo a `anon/authenticated/service_role`. As migrations rodam como **`postgres`**, então só o default ACL de `postgres` importa para tabelas novas. `postgres` **não** consegue alterar o de `supabase_admin` (`ERROR: permission denied to change default privileges`, verificado), o que é irrelevante aqui (objetos de `supabase_admin` são das extensões).

```sql
-- 1) objetos que já existem
revoke all on all tables in schema public from anon;                       -- A2: visitante sem NADA
revoke all on all tables in schema public from authenticated;              -- recomendado: começar do zero
--    (mínimo exigido pela D7 seria só: revoke truncate, references, trigger, maintain ... from authenticated;
--     mas então INSERT/UPDATE/DELETE de tabela inteira continuariam e anulariam os grants por coluna — ver Armadilha 1)
revoke execute on all functions in schema public from public, anon, authenticated;

-- 2) objetos FUTUROS criados por postgres (o papel das migrations)
alter default privileges for role postgres in schema public revoke all on tables    from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated;
alter default privileges for role postgres                  revoke execute on functions from public;  -- GLOBAL (sem "in schema")
```

- **`MAINTAIN` faz parte de `ALL` no PG17** e some com `revoke all` / `revoke maintain` (letra `m` em `relacl`): verificado — `grant all` -> `arwdDxtm`; `revoke maintain` -> `arwdDxt`.
- **`service_role` não é tocado** (BYPASSRLS, usado só pelo Vitest local e por ferramentas de admin; D7 não pede). Ver Open Question 10 sobre a nuvem.
- **PUBLIC em funções só se revoga no default GLOBAL.** Um `alter default privileges ... in schema public revoke execute ... from public` **não** remove o `EXECUTE` de PUBLIC que o Postgres dá por padrão a toda função nova (default por schema é somado ao global) `[CITED: postgresql.org/docs/17/sql-alterdefaultprivileges.html]`. A documentação do Supabase recomenda exatamente `revoke execute on functions from public` global `[CITED: supabase.com/docs/guides/api/hardening-data-api]`. Efeito colateral que **medi não ser problema**: as funções do `pgtap` pertencem a `supabase_admin` (têm `=X/supabase_admin`), então continuam chamáveis por `anon` nos testes.
- **Função de trigger não precisa de EXECUTE para o papel que dispara o trigger** (a checagem é no `CREATE TRIGGER`): verificado com `authenticated` sem EXECUTE e o trigger ainda disparando.
- Depois do `revoke all ... from authenticated`, a **migration de cada assunto** concede o que cabe (matriz abaixo) — padrão recomendado: "grants junto com RLS e policies na mesma migration" `[CITED: supabase.com/changelog/45329-...]`.

**Matriz de grants para `authenticated`** (colunas lidas dos CREATE TABLE da Fase 1 nesta sessão [VERIFIED: local]; `id`, `confeitaria_id`(UPDATE), `criado_em` nunca em UPDATE; `id`/`criado_em` nunca em INSERT):

| Tabela | SELECT | INSERT (colunas) | UPDATE (colunas) | DELETE |
|--------|--------|------------------|------------------|--------|
| `confeitaria` | sim | — (D3) | `nome, markup_padrao, taxa_cartao, producao_mensal_estimada, meta_lucro_mensal` | — (D3) |
| `membro` | sim | — (D2) | — | — |
| `categoria` | sim | `confeitaria_id, nome` | `nome, arquivado_em` | — (D4) |
| `ingrediente` | sim | `confeitaria_id, nome, unidade, observacoes` | `nome, observacoes, arquivado_em` (+ `unidade`? ver Open Question 9) | — |
| `ingrediente_preco` | sim | `confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde` | `qtd_embalagem, preco_embalagem` (D5) | — |
| `ingrediente_preco_correcao` | sim | — (só o trigger) | — | — |
| `receita` | sim | `confeitaria_id, categoria_id, nome, massa_pronta_g, peso_por_doce_g, rendimento_informado` | `categoria_id, nome, massa_pronta_g, peso_por_doce_g, rendimento_informado, arquivado_em` | — |
| `receita_ingrediente` | sim | `confeitaria_id, receita_id, ingrediente_id, quantidade` | `quantidade` | **sim** (D4) |
| `custo_fixo` | sim | `confeitaria_id, nome, valor_mensal, percentual_confeitaria` | `nome, valor_mensal, percentual_confeitaria` | **sim** (D4) |
| `produto` | sim | `confeitaria_id, receita_id, nome, custo_embalagem, custo_mao_de_obra, markup_desejado, preco_praticado, unidades_por_caixa, desconto_caixa` | as mesmas menos `confeitaria_id`, mais `arquivado_em` (e `receita_id`, a decidir) | — |
| 4 views (+ `v_ingrediente_impacto`) | sim | — | — | — |

### Padrão 3 — Colunas e PostgREST `[VERIFIED: scratch, PostgREST v16.5 real]`

- `insert` **sem** `id`/`criado_em`: ok (default gera); `Prefer: return=representation` devolve a linha (precisa SELECT, que existe) -> HTTP 201.
- `insert` **com** `id` (ou `criado_em`): `42501 permission denied for table ingrediente` -> **HTTP 403** (fecha A6/A10; o oráculo de UUID some porque o erro é de privilégio, antes de qualquer checagem de chave).
- `update` de `id`/`confeitaria_id`: `42501` por coluna; `update` de `nome`: ok. `truncate` e `lock table`: `permission denied`.
- `upsert` (`INSERT ... ON CONFLICT ... DO UPDATE`): funciona **se** `authenticated` tem INSERT **e** UPDATE nas colunas do payload; supabase-js `upsert` manda todas as colunas do objeto, então qualquer coluna sem UPDATE derruba o upsert inteiro [ASSUMED para o comportamento exato do `merge-duplicates`; o caminho `ON CONFLICT` foi verificado em SQL]. A Fase 4 deve preferir `insert`/`update` separados.
- Mapeamento HTTP do PostgREST: `42501` -> **401** para `anon` e **403** para `authenticated` `[CITED: docs.postgrest.org/en/v14/references/errors.html]` e verificado (anon -> 401; Ana sem coluna -> 403). `PGRST106` (schema fora de `db-schemas`) -> **406** (verificado).

### Padrão 4 — Registro imutável de correções (D5) `[VERIFIED: scratch PG17.12]`

**Quem escreve no registro?** Recomendação: **trigger `SECURITY DEFINER`**, dono `postgres`, `set search_path = ''`, **sem EXECUTE para ninguém** (`revoke all on function ... from public, anon, authenticated`), e **nenhum INSERT** concedido a `authenticated` na tabela do registro. Testado: Ana corrige o preço -> 1 linha (antigo 6.79, novo 7.00, `corrigido_por` = Ana, hora do banco); Ana tenta INSERT direto forjando `corrigido_por` = Bia -> `permission denied`; chamar a função direto -> `permission denied for function`; Bia vê 0 linhas; UPDATE sem mudar o valor **não** grava (cláusula `when (old... is distinct from new...)`).

Por que não "trigger invoker + policy de INSERT": o `authenticated` precisaria de INSERT na tabela, e a única trava seria uma policy "esperta" (ex.: `pg_trigger_depth() > 0`), mais frágil e mais difícil de provar por mutação. `auth.uid()` continua funcionando dentro do `SECURITY DEFINER` porque lê o GUC `request.jwt.claims` da sessão (verificado: `corrigido_por = auth.uid()` da Ana).
**Conflito com D1/A8?** D1 fala de **policies** sem função auxiliar `SECURITY DEFINER`; A8 fala de helper de RLS exposto como RPC. Uma função de trigger `returns trigger`, com `search_path=''`, sem EXECUTE para os papéis da API, não é chamável como RPC. **Mesmo assim, por ser a primeira `SECURITY DEFINER` do projeto, vira a Open Question 1** (o Lukas confirma) e o meta-teste do item 12 passa a exigir: "toda `SECURITY DEFINER` em `public` tem `search_path` fixo **e** nenhum EXECUTE para `anon`/`authenticated`/PUBLIC".

```sql
create table public.ingrediente_preco_correcao (
  id                    uuid primary key default gen_random_uuid(),
  confeitaria_id        uuid not null references public.confeitaria (id) on delete restrict,
  ingrediente_preco_id  uuid not null,
  qtd_antiga            public.quantidade not null,
  preco_antigo          public.dinheiro   not null,
  qtd_nova              public.quantidade not null,
  preco_novo            public.dinheiro   not null,
  corrigido_por         uuid,                                   -- NULL = correção feita pelo admin (sem JWT); SEM FK para auth.users (ver abaixo)
  corrigido_em          timestamptz not null default now(),
  -- FK RESTRICT (aprovada): ingrediente com correção registrada nunca é apagado, só arquivado
  constraint ingrediente_preco_correcao_preco_fk
    foreign key (confeitaria_id, ingrediente_preco_id)
    references public.ingrediente_preco (confeitaria_id, id) on delete restrict
);
-- a FK composta exige uma unique (confeitaria_id, id) em ingrediente_preco (hoje só existe a PK em id):
-- alter table public.ingrediente_preco add constraint ingrediente_preco_confeitaria_id_id_key unique (confeitaria_id, id);
alter table public.ingrediente_preco_correcao enable row level security;
grant select on public.ingrediente_preco_correcao to authenticated;       -- e NADA mais
create policy correcao_select on public.ingrediente_preco_correcao for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

create function public.registrar_correcao_de_preco() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.ingrediente_preco_correcao
    (confeitaria_id, ingrediente_preco_id, qtd_antiga, preco_antigo, qtd_nova, preco_novo, corrigido_por)
  values (old.confeitaria_id, old.id, old.qtd_embalagem, old.preco_embalagem, new.qtd_embalagem, new.preco_embalagem, auth.uid());
  return null;                                   -- AFTER trigger: o retorno é ignorado
end $$;
revoke all on function public.registrar_correcao_de_preco() from public, anon, authenticated;

create trigger ingrediente_preco_registra_correcao
  after update of qtd_embalagem, preco_embalagem on public.ingrediente_preco
  for each row
  when (old.qtd_embalagem is distinct from new.qtd_embalagem or old.preco_embalagem is distinct from new.preco_embalagem)
  execute function public.registrar_correcao_de_preco();

-- imutabilidade: linha (UPDATE/DELETE) + tabela inteira (TRUNCATE); função INVOKER simples
create function public.recusar_alteracao_do_registro() returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'registro imutável (%): % não é permitido', tg_table_name, tg_op using errcode = 'insufficient_privilege';
end $$;
revoke all on function public.recusar_alteracao_do_registro() from public, anon, authenticated;
create trigger correcao_imutavel_linha     before update or delete on public.ingrediente_preco_correcao for each row       execute function public.recusar_alteracao_do_registro();
create trigger correcao_imutavel_truncate  before truncate          on public.ingrediente_preco_correcao for each statement execute function public.recusar_alteracao_do_registro();
```

- **"Imutável para todos" tem limite real:** como `postgres` (inclusive via Studio) é **dono** da tabela, ele consegue `alter table ... disable trigger` e `set session_replication_role = replica` (verificado: `postgres` não é superusuário e ainda assim conseguiu desligar o trigger e apagar). Os triggers barram `authenticated`, `service_role` e **acidentes** do `postgres` (UPDATE/DELETE/TRUNCATE falham com o trigger ativo, verificado), não um admin deliberado. Registrar isso no relatório e no teste (o caso 15 "até o postgres" vale **com o trigger ativo**).
- **Sem FK de `corrigido_por` para `auth.users`:** uma FK `ON DELETE SET NULL/CASCADE` tentaria alterar/apagar o registro (bloqueado pelo trigger) e uma `RESTRICT` impediria apagar a usuária. Guardar o `uuid` solto é o que não conflita com a imutabilidade.
- `corrigido_por` fica **nulo** quando o `postgres`/`service_role` altera o preço (sem `request.jwt.claims`) — verificado. Aceitar (admin), ou exigir NOT NULL só se a Fase 4 quiser; **não** pôr NOT NULL: o seed/admin corrigir um preço quebraria.
- **RESTRICT verificado:** apagar um `ingrediente` com preço corrigido (o CASCADE tentaria apagar o `ingrediente_preco`) falha com `violates foreign key constraint "...correcao_ingrediente_preco_id_fkey"`; ingrediente **sem** correção continua apagável pelo admin. O `01_estrutura` (set_eq de FKs com CASCADE) **não** muda: a nova FK é RESTRICT.
- **View de impacto** (`security_invoker`, testada: Ana vê 16 linhas, todas da A; "Leite condensado" -> 5 receitas, 5 produtos):

```sql
create view public.v_ingrediente_impacto with (security_invoker = true) as
select i.confeitaria_id, i.id as ingrediente_id, i.nome,
       count(distinct r.id) as qtd_receitas, count(distinct p.id) as qtd_produtos
from public.ingrediente i
left join public.receita_ingrediente ri on ri.confeitaria_id = i.confeitaria_id and ri.ingrediente_id = i.id
left join public.receita r on r.confeitaria_id = ri.confeitaria_id and r.id = ri.receita_id and r.arquivado_em is null
left join public.produto p on p.confeitaria_id = r.confeitaria_id and p.receita_id = r.id and p.arquivado_em is null
group by i.confeitaria_id, i.id, i.nome;
grant select on public.v_ingrediente_impacto to authenticated;
```
  (A view lê `receita`, `receita_ingrediente` e `produto` **como a dona**, então essas três tabelas precisam de SELECT + policy para ela — já terão pela T4.)

### Padrão 5 — Trigger de `vigente_desde` (D6) `[VERIFIED: scratch]`

```sql
create function public.limitar_vigente_desde() returns trigger language plpgsql set search_path = '' as $$
begin
  -- current_user = papel EFETIVO da sessão. PostgREST faz SET LOCAL ROLE authenticated, então vale 'authenticated'
  -- para a dona; 'postgres' (seed/migration/Studio) e 'service_role' passam livres. Função INVOKER de propósito:
  -- em SECURITY DEFINER current_user viraria 'postgres' e a regra nunca valeria.
  if current_user = 'authenticated' and new.vigente_desde < now() - interval '1 day' then
    raise exception 'vigente_desde não pode ser anterior a 1 dia atrás' using errcode = 'check_violation';
  end if;
  return new;
end $$;
revoke all on function public.limitar_vigente_desde() from public, anon, authenticated;
create trigger ingrediente_preco_limita_vigente_desde before insert on public.ingrediente_preco
  for each row execute function public.limitar_vigente_desde();
```
Resultado medido: `postgres` passa com `2000-01-01`; `service_role` passa; `authenticated` com 2 dias atrás -> 23514; com 23 horas atrás e com +30 dias -> aceito. `auth.role()` também funciona (lê o claim), mas `current_user` não depende do JWT e é a opção recomendada. Basta `BEFORE INSERT`: UPDATE de `vigente_desde` já é proibido por coluna (D7).

### Padrão 6 — D13 (`nome_curto`) e D4 (`categoria`) `[VERIFIED: scratch]`

```sql
-- D13: o ALTER DOMAIN valida as linhas existentes (o seed já está em NFC: 0 nomes fora de NFC nas 6 tabelas)
alter domain public.nome_curto add constraint nome_curto_nfc
  check (value is nfc normalized);
alter domain public.nome_curto add constraint nome_curto_sem_invisiveis
  check (value !~ U&'[\200B-\200F\2028-\202F\2060-\206F\FEFF]');   -- U&'...' = escapes Unicode visíveis (sem caractere invisível no arquivo)

-- D4: coluna + troca do índice. categoria_nome_unico é um ÍNDICE (não constraint), então "drop index" basta
alter table public.categoria add column arquivado_em timestamptz;
drop index public.categoria_nome_unico;
create unique index categoria_nome_unico_ativo on public.categoria (confeitaria_id, lower(nome)) where arquivado_em is null;
```
- Codificação do banco `UTF8` [VERIFIED: local] (necessária para `is nfc normalized`). Constraint violada -> `23514` (`value for domain nome_curto violates check constraint "nome_curto_nfc"`).
- Escreva a classe **sempre com `U&'...'`** (escapes visíveis `\200B` etc.; `select` puro no banco local confirmou: ZWSP e BOM detectados, "é" e NBSP não). Evita colar caracteres invisíveis num arquivo versionado. A regex com `\uXXXX` também funciona no Postgres (verificado: ZWSP U+200B, U+200D, U+202F detectados; emoji comum 😀, "é" e NBSP U+00A0 **não**).
- `categoria`: a única FK que aponta para ela é `receita_categoria_fk` (RESTRICT) [VERIFIED: local]. Testado: arquivar libera o nome (`teste cat` entra com `Teste Cat` arquivada); **restaurar** com o nome em uso -> `23505` (`duplicate key ... categoria_nome_unico_ativo`). O teste existente de nome duplicado em `12_receita` (linha 55, `23505`) continua passando (linhas não arquivadas).
- **Lacunas do D13 (informativo, ver Open Question 2):** o intervalo trava também U+200C/U+200D (joiners), logo emoji com ZWJ (ex.: (emoji composto com ZWJ)) são recusados; e **não** cobre U+00AD (soft hyphen), U+3164 (Hangul filler), U+2800 e U+00A0 (NBSP) — medido: `soft hyphen`, `hangul filler` e `NBSP` **não** são detectados.

### Padrão 7 — Helpers de teste (D12) `[VERIFIED: scratch com pg_prove 3.36 real]`

```sql
-- supabase/tests/database/000-setup.sql
-- DDL FORA de transação: persiste para os arquivos seguintes (cada arquivo roda numa conexão psql própria, em ordem alfabética).
create schema if not exists tests;

create or replace function tests.criar_usuaria(p_email text, p_id uuid default gen_random_uuid()) returns uuid
language plpgsql as $$
begin
  -- só id é NOT NULL em auth.users (verificado); sem senha: nunca gravar hash em repositório público.
  insert into auth.users (id, email, aud, role, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
  values (p_id, p_email, 'authenticated', 'authenticated', now(), '{}'::jsonb, '{}'::jsonb, now(), now());
  return p_id;
end $$;

create or replace function tests.autenticar_como(p_id uuid) returns void language plpgsql as $$
begin
  -- mesmo mecanismo do PostgREST: claims em JSON + papel authenticated (SET LOCAL: some no fim da transação)
  perform set_config('request.jwt.claims', json_build_object('sub', p_id, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create or replace function tests.sair() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', '', true);
end $$;
-- sair() é chamada DEPOIS de "set role authenticated/anon": sem estes dois grants -> "permission denied for schema tests" (testado)
grant usage on schema tests to anon, authenticated;
grant execute on function tests.sair() to anon, authenticated;

-- Dentro de begin/rollback: o pgTAP exige plan() E ao menos uma asserção. Sem isso o pg_prove marca o ARQUIVO como falha
-- ("No plan found in TAP output"); com no_plan() e zero testes, finish() levanta "No tests run!" (ambos testados).
begin;
create extension if not exists pgtap with schema extensions;
select plan(3);
select has_function('tests', 'criar_usuaria',    'helper criar_usuaria existe');
select has_function('tests', 'autenticar_como',  'helper autenticar_como existe');
select has_function('tests', 'sair',             'helper sair existe');
select * from finish();
rollback;
```
Uso num arquivo de teste: `select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-...'::uuid);` + `insert into public.membro ...` (como `postgres`) + `select tests.autenticar_como(<id>);` ... `select tests.sair();`. Tudo é desfeito pelo `rollback` do arquivo (verificado: o arquivo seguinte vê 0 usuárias). **Usar UUIDs fixos para Ana/Bia/Caio** no topo de cada arquivo facilita as asserções.

### Anti-Patterns to Avoid
- **Conceder coluna sem revogar a tabela:** `grant insert (a,b)` + INSERT de tabela inteira ainda ativo = nada protegido (testado: o `insert` com `id` passou até eu revogar o INSERT de tabela).
- **`create policy ... using (true)` ou sem `to authenticated`:** policy vale para `public`/`anon` (A2); meta-teste proíbe.
- **Teste de ataque com payload "quase válido":** data antiga, nome repetido ou alvo com dependente fazem o ataque falhar por **outra** regra. Sempre: payload idêntico, feito por Ana = aceito (controle positivo), feito por Bia = 42501.
- **`SECURITY DEFINER` sem `search_path = ''` ou chamável pela API** (A8).
- **Criar o schema `tests` numa migration** (iria para produção). Só em `supabase/tests/database/000-setup.sql`.
- **Colocar usuárias com senha/hash no `seed.sql`** (repositório público; o seed também não roda em produção, mas o arquivo é versionado).

## Don't Hand-Roll

| Problema | Não construir | Usar | Por quê |
|----------|---------------|------|---------|
| Quem é a usuária no banco | Tabela/sessão própria | `auth.uid()` (lê `request.jwt.claims`), embrulhado em `(select auth.uid())` | JWT já validado pelo PostgREST; o `select` faz o Postgres calcular 1 vez por consulta |
| Isolamento entre confeitarias | Filtro `where confeitaria_id = ...` no front/Worker | RLS + FK composta | A regra tem que valer mesmo com o front comprometido (CLAUDE.md) |
| Imutabilidade de registro | Convenção "ninguém mexe" | triggers `BEFORE UPDATE OR DELETE` + `BEFORE TRUNCATE` + sem grants | TRUNCATE ignora RLS e triggers de linha (precisa do trigger de *statement*) |
| Cadastro fechado | Checar "pode cadastrar?" no front | `enable_signup = false` (GoTrue `DISABLE_SIGNUP`) | O endpoint `/auth/v1/signup` é público; só o servidor de Auth pode recusar |
| Limite de senha de 72 bytes | Validação própria no banco | Limite do GoTrue (bcrypt); a tela só conta bytes | Já medido (73 bytes -> 400); hash nunca passa por aqui |
| Normalização Unicode | Função de normalização própria | `is nfc normalized` / `normalize(x, NFC)` do Postgres | Nativo (UTF8) |
| Helpers de teste de Auth | Pacote de terceiros | 3 funções `tests.*` (D12) | Travado; ~30 linhas |

**Insight:** quase tudo aqui é **configuração de privilégio e catálogo**, não código; o risco está em esquecer uma camada (grant de tabela x de coluna, trigger x RLS, default privilege x objeto existente), não em lógica complexa.

## Runtime State Inventory

> Esta fase **não é** rename/refactor/migration de dados do usuário. Ela altera privilégios e acrescenta objetos. Mesmo assim, estado de runtime relevante:

| Categoria | Itens encontrados | Ação necessária |
|-----------|-------------------|------------------|
| Stored data | Seed (A e B) e linhas dos testes Vitest; **nenhum** dado real (dev só tem fictícios). `categoria` ganha coluna (linhas existentes ficam `arquivado_em = null` = ativas) | migration (code edit); sem migração de dados |
| Live service config | GoTrue e PostgREST leem `config.toml` **só no `start`** (variáveis `GOTRUE_DISABLE_SIGNUP`, `GOTRUE_PASSWORD_MIN_LENGTH`, `PGRST_DB_SCHEMAS` visíveis nos containers) | `npx supabase stop` + `npx supabase start` (nunca `--no-backup`) depois do T7 |
| OS-registered state | Nenhum | — |
| Secrets/env vars | Nenhuma variável nova; chaves locais continuam lidas de `supabase status` em tempo de execução | — |
| Build artifacts | Schema `tests` e extensão pgtap ficam no banco local depois de `test db` (o schema persiste de propósito) | `db reset` limpa; **nunca** gerar migration a partir de `db diff` sem reset antes |

## Common Pitfalls

### Pitfall 1: Privilégio por coluna é ADITIVO ao da tabela `[VERIFIED: scratch]`
**O que dá errado:** `grant insert (nome, unidade) ...` mas a tabela ainda tem `INSERT` inteiro (default ACL `arwd`) -> `insert` com `id` e `criado_em` passa.
**Como evitar:** `revoke insert, update on <tabela> from authenticated` (ou `revoke all`) **antes** dos grants por coluna; meta-teste com `has_column_privilege('authenticated', tabela, 'id', 'UPDATE'/'INSERT')` = false para `id`/`criado_em` (e `confeitaria_id` em UPDATE), para **todas** as tabelas via catálogo.
**Sinal:** teste "insert com id é recusado" fica verde na primeira vez que alguém o escreve errado (sempre rodar o furo de mutação).

### Pitfall 2: Trigger BEFORE roda antes do `WITH CHECK` do RLS `[VERIFIED: scratch]`
**O que dá errado:** Caio (sem vínculo) insere `ingrediente_preco` com `vigente_desde` de 5 dias atrás -> erro **23514** do trigger D6, não 42501 do RLS. O ataque "falha", mas por motivo errado, e uma policy `with check (true)` não seria detectada.
**Impacto concreto no repositório:** `tests/integracao/acesso-sem-vinculo.test.ts` monta `linhaValida('ingrediente_preco')` com `vigente_desde` até ~11 dias no passado e espera `42501`; passa a quebrar para a persona "autenticada sem vínculo" (para `anon` continua 42501, privilégio vem primeiro). **Corrigir o teste** (usar `new Date().toISOString()`/`now()`), não afrouxar.
**Como evitar:** em todo ataque pgTAP, usar valores que passam em **todas** as outras camadas; incluir `lives_ok` do mesmo comando como Ana.

### Pitfall 3: `000-setup.sql` sem `plan()` falha; sem `begin` o `create extension` persiste; `sair()` sem grant falha `[VERIFIED: scratch com pg_prove 3.36]`
Ver Padrão 7. Ordem alfabética: `000-setup.sql` < `00_dominios.test.sql` (`'0' < '_'`), e a documentação do Supabase confirma "executados em ordem alfabética" `[CITED: supabase.com/docs/guides/local-development/testing/pgtap-extended]`. Cada arquivo = conexão separada; o rollback do arquivo anterior desfaz usuárias criadas (verificado).
**Aviso:** o CLI 3.2.0 imprime `NOTICE: extension "pgtap" already exists, skipping` em todo arquivo e o catálogo local **não** mostra pgtap depois do run (`pg_extension` sem pgtap) [VERIFIED: local] — ou seja, o CLI cria/remove o pgtap por conta própria. Como o `tests` é DDL **comum** (não depende do pgtap), isso não o afeta; **mesmo assim o primeiro passo da T1 é o teste vermelho** (arquivo `10_...` usando `tests.criar_usuaria` falhando antes de existir o setup) para provar a persistência no CLI real `[ASSUMED: persistência entre arquivos no CLI 3.2.0 real; verificada com o mesmo pg_prove, não com o CLI]`.

### Pitfall 4: Os meta-testes da Fase 1 mudam de expectativa por desenho `[VERIFIED: local, arquivos lidos]`
- `01_estrutura.test.sql`: `tables_are` (8 -> **10** tabelas: + `membro`, + `ingrediente_preco_correcao`), `views_are` (4 -> **5**: + `v_ingrediente_impacto`), `plan(8)` se mantém se só os arrays mudam.
- O meta-teste "toda tabela de negócio tem o trigger `impedir_troca_de_confeitaria`" e "tem `confeitaria_id` NOT NULL" **obriga `membro` e `ingrediente_preco_correcao` a terem o trigger** (anexar às duas; no registro imutável ele é redundante mas barato).
- O `set_eq` de FKs com CASCADE (`'ingrediente_preco -> ingrediente'`, `'receita_ingrediente -> receita'`) falharia se `membro.user_id -> auth.users` fosse `ON DELETE CASCADE` (o `connamespace = 'public'` inclui constraints de tabelas do `public` que apontam para `auth`). **Recomendação: `on delete restrict`** em `membro.user_id` e `membro.confeitaria_id` (mantém o meta-teste intacto; Open Question 8).
- `70_acesso.test.sql` (34 testes): a seção **anon** passa a dar erro de privilégio (42501) em `select` e em `update/delete` — `is_empty(select...)` e os `update`/`delete` soltos **abortam o arquivo** com "permission denied". Reescrever: `throws_ok(..., '42501')`. A seção **authenticated sem vínculo** continua válida para SELECT/INSERT, mas o `delete from public.produto;` solto também aborta (sem privilégio de DELETE) -> `throws_ok`. É exatamente a "mudança de expectativa por desenho" do plano 005 (§7); o cenário antigo (sem vínculo não vê nada) permanece e o novo (com vínculo vê a própria) é **acrescentado**.
- Baseline atual: `Files=11, Tests=209, Result: PASS` em ~5 s [VERIFIED: local, `npx supabase test db` desta sessão]. (`.planning/codebase/TESTING.md` ainda diz 10 arquivos/193 — desatualizado.)

### Pitfall 5: Teste Vitest que corrige preço deixa lixo imutável `[VERIFIED: scratch + local]`
Depois da D5, qualquer UPDATE de `qtd_embalagem`/`preco_embalagem` (inclusive por `service_role`) grava uma linha **que ninguém apaga**, e o `ingrediente_preco` correspondente deixa de poder ser apagado (RESTRICT) -> o `afterAll` do Vitest (que apaga `ingrediente_preco`/`ingrediente`) passa a falhar. Os testes de D5 devem ser **pgTAP** (rollback) e o Vitest nunca deve corrigir preço por `service_role`.

### Pitfall 6: Visitante vira 401, não "lista vazia" `[VERIFIED: scratch PostgREST v16.5]`
Depois da D7, `GET /rest/v1/<tabela>` como `anon` devolve HTTP 401 com `code 42501`, e supabase-js devolve `error.code = '42501'`, `data = null`. O `acesso-sem-vinculo.test.ts` atual usa `expect(data ?? []).toHaveLength(0)` e **continua verde** (null vira []), mas deixa de provar a causa: **reforçar** com `expect(error?.code).toBe('42501')` só para a persona anon (a autenticada sem vínculo continua `200 []`). Os `INSERT` esperam `42501` e continuam valendo (privilégio ou RLS).

### Pitfall 7: Mudar `config.toml` não vale até reiniciar `[VERIFIED: local]`
O CLI traduz `config.toml` em variáveis de ambiente dos containers no `start` (verificado: `GOTRUE_DISABLE_SIGNUP=false`, `GOTRUE_PASSWORD_MIN_LENGTH=6`, `GOTRUE_PASSWORD_REQUIRED_CHARACTERS=` vazio, `PGRST_DB_SCHEMAS=public,graphql_public`, `GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_REAUTHENTICATION=false`). `db reset` recria o **banco**, não os containers [ASSUMED]. Logo T7 = editar + `npx supabase stop` + `npx supabase start` (sem `--no-backup`; só dados fictícios) e **só então** rodar os testes de configuração. O CI não tem esse problema (sobe do zero com o `config.toml` do commit).

### Pitfall 8: `information_schema.role_table_grants` não mostra MAINTAIN `[VERIFIED: local]`
A consulta de `information_schema` listou 7 privilégios (sem MAINTAIN) enquanto `has_table_privilege(..., 'MAINTAIN')` era `t`. Meta-testes de A1/A7 devem usar `has_table_privilege`/`has_any_column_privilege` (ou `aclexplode`), nunca `information_schema`.

### Pitfall 9: GoTrue com colunas NULL em `auth.users`
Para os pgTAP só `id` é NOT NULL (verificado). Mas usuária inserida "à mão" com colunas de token NULL (`confirmation_token`, `recovery_token`...) pode causar erro de leitura no GoTrue **se alguém tentar logar com ela pela API** `[ASSUMED: comportamento conhecido do GoTrue; não reproduzido]`. Para login real nos testes Vitest, usar `admin.auth.admin.createUser` (como já é feito), não `insert` em `auth.users`.

### Pitfall 10: Semântica de lista em `has_table_privilege`
`has_table_privilege('authenticated', oid, 'TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')` devolve verdadeiro se **qualquer um** vale; serve para "nenhum deles" (resultado deve ser falso), mas a mensagem do teste não diz qual. Para depuração, um teste por privilégio (ou listar `relname, priv`).

### Pitfall 11: Seed + `db reset` x `tests`
`db reset` apaga o schema `tests` (some até a próxima `test db`); tudo bem. `npx supabase test db <caminho>` de **um** arquivo depende de o `000-setup` já ter rodado desde o último reset: rodar a suíte inteira antes (ou o setup primeiro).

## Code Examples

Todos os blocos de SQL das seções de padrão acima foram executados no PG 17.12 descartável. Complementos:

### Meta-testes no catálogo (A1, A2, A7, A8, policies) `[VERIFIED: scratch — sintaxe e semântica]`

```sql
-- anon sem NENHUM privilégio em relação do public (tabela, coluna ou view). Resultado esperado: vazio.
select c.relname from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p','f')
  and (has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
       or has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES'));

-- authenticated sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN (tabela ou coluna). Esperado: vazio.
select c.relname from pg_class c
where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v','m','p','f')
  and (has_table_privilege('authenticated', c.oid, 'TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
       or has_any_column_privilege('authenticated', c.oid, 'REFERENCES'));

-- nenhuma policy para public/anon, nenhuma que não seja só {authenticated}, nenhuma "true". Esperado: vazio (3 consultas).
select tablename, policyname from pg_policies where schemaname = 'public' and (roles && array['public','anon']::name[] or roles <> array['authenticated']::name[]);
select tablename, policyname from pg_policies where schemaname = 'public' and (qual = 'true' or with_check = 'true');

-- toda tabela tem policy de SELECT to authenticated. Esperado: vazio.
select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname
                  and p.cmd in ('SELECT','ALL') and p.roles = array['authenticated']::name[]);

-- colunas protegidas: id/criado_em/confeitaria_id nunca atualizáveis; id/criado_em nunca insertáveis. Esperado: vazio.
select c.relname, a.attname from pg_class c join pg_attribute a on a.attrelid = c.oid and not a.attisdropped and a.attnum > 0
where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
  and ((a.attname in ('id','criado_em','confeitaria_id') and has_column_privilege('authenticated', c.oid, a.attnum, 'UPDATE'))
    or (a.attname in ('id','criado_em') and has_column_privilege('authenticated', c.oid, a.attnum, 'INSERT')));

-- SECURITY DEFINER em public: search_path fixo E sem EXECUTE para anon/authenticated/PUBLIC. Esperado: vazio.
select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef
  and (not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false)
       or has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'));
-- e para TODAS as funções do public: ninguém da API executa (as de trigger não precisam)
select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace
  and (has_function_privilege('anon', p.oid, 'EXECUTE') or has_function_privilege('authenticated', p.oid, 'EXECUTE'));
```
(`has_column_privilege(rel_oid, attnum, ...)` com `attnum` existe; nos testes de coluna específica usar o nome: `has_column_privilege('authenticated', 'public.ingrediente', 'id', 'UPDATE')` — verificado.) Observação: `roles` em `pg_policies` é `name[]` e aparece como `{authenticated}`; `public` aparece como `{public}`.

### Ataque com controle positivo (padrão para todos os casos)

```sql
-- Ana (dona da A) consegue; Bia (dona da B) usando o MESMO comando e ids da A, não.
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', 'Alvo do teste', 'g') $$, 'controle: Ana cria ingrediente na A');
select tests.sair();
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', 'Invasor', 'g') $$, '42501', null, 'Bia não insere na A');
select tests.sair();
```

### Roteiro de conferência na nuvem (A1/A2/A7) — para rodar na Fase 3, **antes** do 1º `db push`, só leitura `[ASSUMED: resultados esperados na nuvem; as consultas foram validadas no local]`

Rodar no SQL Editor da nuvem (ou `psql` com a string de conexão do painel, que **não** vai para o repositório). Antes do push, `public` está vazio; as consultas 1–3 dizem **o que a nuvem entrega por padrão**; depois do push, 4–8 devem voltar vazias.

```sql
-- 1) versão e codificação (esperado: PostgreSQL 17.x, UTF8)
select version(); show server_encoding;
-- 2) default privileges do papel que roda o db push (postgres) e do supabase_admin, no schema public
select pg_get_userbyid(defaclrole) as dono, defaclobjtype as tipo, defaclacl from pg_default_acl where defaclnamespace = 'public'::regnamespace order by 1,2;
--    local hoje: anon/authenticated/service_role = arwdDxtm (tabelas), rwU (sequências), X (funções).
--    Projeto criado depois de 30/05/2026 com "Automatically expose new tables" desmarcado: pode vir SEM essas linhas.
--    Em qualquer caso: depois do push, o de `postgres` deve NÃO conceder nada a anon/authenticated.
-- 3) privilégios globais de função (PUBLIC executa por padrão) e config de exposição
select proname, proacl from pg_proc where pronamespace = 'public'::regnamespace;
-- 4..8) DEPOIS do db push: as mesmas consultas do bloco "Meta-testes no catálogo" (anon vazio; authenticated sem
--       TRUNCATE/REFERENCES/TRIGGER/MAINTAIN; policies só {authenticated}; toda tabela com SELECT policy; SECURITY DEFINER ok).
-- 9) painel: Data API -> Exposed schemas = só "public" (sem graphql_public); Authentication -> "Allow new users to sign up" = OFF;
--    senha mínima 12; confirmação de e-mail (Fase 3).
```
Alternativa executável: `npx supabase test db --remote` aceita caminhos de arquivo (verificado no `--help`); os meta-testes `71`/`72` (abaixo) foram pensados para **não depender** de `tests.*` nem do seed, então poderiam rodar na nuvem. **Não rodar o `000-setup.sql` na nuvem** (criaria o schema `tests` em produção). Decisão da Fase 3.
**Lembrete:** `db push` não envia o `config.toml` de Auth (cadastro fechado etc.); `npx supabase config push` envia, e é "só com pedido explícito" `[ASSUMED]`.

## State of the Art

| Antes | Agora | Quando mudou | Impacto |
|-------|-------|--------------|---------|
| Tabela nova em `public` já liberada para `anon`/`authenticated`/`service_role` | Projetos **novos** do Supabase Cloud não expõem tabelas novas sem `GRANT` explícito (opt-out em 28/04/2026; padrão em 30/05/2026; existentes em 30/10/2026) | 2026 `[CITED: supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically]` | Local (hoje: tudo liberado) e nuvem (nova: nada liberado) divergem se a migration depender do default; **grants explícitos por tabela** igualam os dois. O roteiro da nuvem deve registrar qual comportamento o projeto de produção tem |
| `pg_graphql` ligado por padrão | Desligado por padrão em projetos novos (18/05/2026); no local já responde `"pg_graphql extension is not enabled."` (HTTP 200) [VERIFIED: local] | 2026 | A D14 continua válida (superfície): com `graphql_public` fora de `schemas` o PostgREST responde **406 PGRST106** |
| `MAINTAIN` inexistente | PG17 inclui `MAINTAIN` em `ALL` | PG 17 | A1/A7 entram no mesmo revoke |

**Obsoleto/desatualizado:** `.planning/codebase/TESTING.md` (10 arquivos/193 testes; hoje 11/209).

## Assumptions Log

| # | Afirmação | Seção | Risco se errada |
|---|-----------|-------|-----------------|
| A1 | Persistência do schema `tests` entre arquivos vale no CLI 3.2.0 real (verificada só com o mesmo `pg_prove`) | Pitfall 3 | T1 precisaria de outro mecanismo (ex.: cada arquivo recriar o helper); mitigação: teste vermelho primeiro |
| A2 | `db reset` não recria containers, então mudança de config exige `stop`/`start` | Pitfall 7 | Pequeno: só custa um restart a mais |
| A3 | `enable_signup = false` não afeta `auth.admin.createUser` (usado pelo Vitest) | Validation | Persona do `acesso-sem-vinculo.test.ts` deixaria de ser criada; confirmar logo após a T7 |
| A4 | `admin.createUser` aplica `minimum_password_length` (para o teste de senha) | Validation | O teste de senha de 11 caracteres precisaria usar `signUp`/`updateUser` em vez do admin |
| A5 | O Kong local manterá a rota `/graphql/v1` e o PostgREST responderá 406 depois da D14 (visto: rota no `kong.yml` + 406 no PostgREST real sobre banco descartável) | Pitfall/Config | O teste esperaria 406 e receberia outro status (404); ajustar ao observado |
| A6 | Mensagem/código exato do `signUp` fechado do GoTrue v2.198.0 (`signup_disabled`, "Signups not allowed...") | Validation | Asserir também `GET /auth/v1/settings -> disable_signup === true` (campo hoje é `false`, verificado) |
| A7 | Comportamento do `upsert` do supabase-js com colunas sem UPDATE (todas as colunas do payload entram no `DO UPDATE`) | Padrão 3 | Fase 4 descobre ao implementar telas |
| A8 | Na nuvem, `postgres` é o papel do `db push` e o default ACL dele é o que vale | Roteiro nuvem | Roteiro verifica antes do push |
| A9 | `supabase config push` envia as configurações de Auth | Roteiro nuvem | Só a Fase 3 usa |
| A10 | Colunas de token NULL em `auth.users` quebram login pela API do GoTrue | Pitfall 9 | Irrelevante se os testes só usarem `createUser` do admin |
| A11 | `[experimental.pgdelta] enabled = true` no `config.toml` é inócuo para esta fase (não pesquisado) | Config | Revisar na T7 (item "nenhuma API sem uso") |

## Open Questions (RESOLVED = só para o Lukas decidir; nada foi alterado)

1. **D1 x D5 — primeira função `SECURITY DEFINER` do projeto.** A pesquisa recomenda o trigger do registro de correções como `SECURITY DEFINER` (`search_path=''`, sem EXECUTE para API, dono `postgres`) porque é a única forma de **ninguém da API ter INSERT** no registro. D1 proíbe `SECURITY DEFINER` em **policies/helpers de RLS**. Confirmar que essa exceção é aceita (e o meta-teste do item 12 a vigia). Alternativa: trigger invoker + INSERT para `authenticated` + policy com `pg_trigger_depth()` (mais frágil).
2. **D13 — intervalo escolhido.** Recusa também U+200C/U+200D (emoji com ZWJ como (emoji composto com ZWJ) são rejeitados) e deixa passar U+00AD (hífen suave), U+3164, U+2800 e U+00A0. Manter exatamente a D13 (recomendado, é o travado) ou ampliar o conjunto? Não bloqueia.
3. **D5 — FK composta.** Para a FK `(confeitaria_id, ingrediente_preco_id)` precisa de `unique (confeitaria_id, id)` em `ingrediente_preco` (nova constraint por migration). Alternativa: FK simples só em `id` (menos defesa em profundidade). Recomendado: composta.
4. **D7 vai além do pedido?** A pesquisa recomenda `authenticated` **sem nenhum privilégio por padrão** (revoke all + default privileges + grants por tabela). A D7 literal ("sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN") não bastaria para os grants por coluna (Armadilha 1). Confirmar.
5. **Seed de usuárias (T1 do plano 005).** O plano fala em "seed de teste com Ana, Bia e Caio em `auth.users` (só local)". O repositório é público e proíbe hash de senha; recomendo **não** pôr usuárias no `seed.sql`: criar Ana/Bia/Caio e os `membro` **dentro de cada arquivo pgTAP** (rollback), com `tests.criar_usuaria` sem senha. Confirmar.
6. **D15 x "HTTP quando existir a camada de API".** Recomendação sem contrariar D15: na Fase 2, **HTTP só para** (a) visitante (`anon` -> 401/42501 em todas as relações), (b) autenticada sem vínculo (já existe), (c) configuração (`disable_signup`, signUp recusado, `/graphql/v1` != 200, senha curta/longa). **Nenhum** ataque A x B por HTTP (fica para a Fase 3). Um único "smoke" de dona vendo a A por HTTP seria útil para pegar problemas só do PostgREST (colunas com `returning`), mas é um teste "login real -> GET" que a D15 adia; deixar como opção do Lukas.
7. **D4 `categoria` sem DELETE:** já aprovada em 02/12 (DECISOES). Nenhuma ação.
8. **`membro` FKs.** `on delete restrict` em `user_id -> auth.users` e `confeitaria_id` (recomendado: mantém intacto o meta-teste de CASCADE e impede o admin de apagar uma usuária sem antes desfazer o vínculo). Alternativa `cascade` exige acrescentar uma linha ao `set_eq` do `01_estrutura`.
9. **`unidade` do ingrediente editável pela dona?** Trocar g -> un depois de haver receitas reprecifica tudo com unidade errada. O ESCOPO/DECISOES não dizem. Recomendação: **não** conceder UPDATE em `unidade` (arquivar e recriar). Pergunta de regra de negócio (CLAUDE.md manda perguntar, não inventar).
10. **`service_role` e a nuvem nova.** Em projeto Cloud criado depois de 30/05/2026 `service_role` também nasce sem grants. O app **nunca** usa `service_role` (regra), então só afeta ferramentas de admin e, no local, o Vitest (que depende do default). Esta fase não mexe nos grants de `service_role`; o roteiro da nuvem só registra o estado.
11. **D5 "imutável para todos".** O dono da tabela (`postgres`) consegue desligar o trigger (verificado). Aceitar como limite (admin deliberado) e escrever isso no relatório, ou exigir algo a mais (fora de escopo: auditoria externa/log de DDL).

## Environment Availability

| Dependência | Necessária para | Disponível | Versão | Alternativa |
|-------------|-----------------|-----------|--------|-------------|
| Docker | Supabase local, pg_prove | sim | em uso (containers do projeto rodando) | — |
| Supabase local (db, auth, rest, kong, studio, mailpit, pg_meta) | tudo | sim (rodando) | PG 17.12, GoTrue v2.198.0, PostgREST v16.5, Kong 2.8.1 | — |
| Node | Vitest | sim | `.nvmrc` = 24; `engines.node >= 24` | — |
| `psql` no host | consultas manuais | **não** | — | `docker exec -i supabase_db_mecusta-pro psql -U postgres -d postgres` |
| `curl` | checagens HTTP | sim | — | — |
| `npx supabase test db` | pgTAP | sim | CLI 3.2.0 (`Files=11, Tests=209` em ~5 s) | — |
| Internet / Supabase Cloud | **não necessária** nesta fase | — | — | roteiro só escrito |

**Missing dependencies with no fallback:** nenhuma. **Com alternativa:** `psql` (usar `docker exec`).
No CI: `supabase start -x realtime,storage-api,imgproxy,mailpit,postgres-meta,studio,edge-runtime,logflare,vector,supavisor` mantém Postgres, Auth, REST e Kong (tudo o que a fase usa); `config.toml` novo e arquivos de teste novos funcionam **sem alteração** no workflow, e `db reset` recria o schema `tests` a cada execução [VERIFIED: local, `ci.yml` lido; execução no CI não testada aqui].

## Validation Architecture

### Test Framework
| Propriedade | Valor |
|-------------|-------|
| Frameworks | pgTAP (via `npx supabase test db`, pg_prove 3.36) + Vitest 5.1.2 com `@supabase/supabase-js` 2.120.0 |
| Config | `supabase/config.toml`, `vitest.config.ts` (`include: ['tests/**/*.test.ts']`, `fileParallelism: false`) |
| Quick run (um arquivo pgTAP) | `npx supabase test db supabase/tests/database/<arquivo>.sql` (CLI aceita caminhos; `000-setup` já deve ter rodado desde o último `db reset`) |
| Quick run (um arquivo Vitest) | `npx vitest run tests/integracao/<arquivo>.test.ts` |
| Suíte do banco | `npx supabase db reset && npx supabase test db` (hoje 11 arquivos / 209 testes / ~5 s) |
| Suíte completa | `npm test` (= `npm run db:test && npm run test:js`) |
| Cobertura / licenças / audit | `npm run test:cobertura` · `npm run licencas` · `npm audit` |

### Phase Requirements -> Test Map (arquivos sugeridos; nomes finais a critério do planejador)

| Req | Comportamento | Tipo | Comando automatizado | Arquivo existe? |
|-----|---------------|------|----------------------|-----------------|
| (infra) | helpers `tests.*` existem e persistem | unidade | `npx supabase test db supabase/tests/database/000-setup.sql` | Wave 0 |
| SEC-02, SEC-01 (caso 4) | Bia/Caio não criam/alteram/apagam `membro`; Ana lê só o próprio vínculo | unidade + ataque | `... 15_membro.test.sql` | Wave 0 |
| SEC-04, SEC-AUD-01 (A1, A2, A7, A6, A10, A8) | meta-testes de grants, colunas protegidas, SECURITY DEFINER | meta (catálogo) | `... 71_grants.test.sql` | Wave 0 |
| SEC-01, SEC-03 (casos 1,2,3,5,6,8,9,10,11) | IDOR, mover dado, ligação cruzada, sem vínculo, `anon`, policies completas | ataque (pgTAP) | `... 72_policies.test.sql`, `73_ataque_isolamento.test.sql` | Wave 0 |
| SEC-05 (casos 7, 15) | correção grava 1 linha; registro imutável; forjar INSERT recusado; impacto só da A | unidade + integração + ataque | `... 16_ingrediente_preco_correcao.test.sql`, `74_ataque_historico.test.sql` | Wave 0 |
| SEC-06 (caso 9) | arquivar libera o nome; restaurar com nome em uso = 23505; DELETE só em `receita_ingrediente`/`custo_fixo` | unidade + ataque | `... 12_receita.test.sql` (estender) ou `17_categoria_arquivamento.test.sql` | Parcial (12 existe) |
| SEC-07 | `vigente_desde`: passado > 1 dia recusado só para `authenticated`; seed/admin passam | unidade + ataque | `... 11_ingrediente.test.sql` (estender) ou novo | Parcial |
| SEC-08 (caso 13) | NFD e invisíveis recusados; NFC e emoji aceitos | unidade | `... 00_dominios.test.sql` (estender) | Parcial |
| SEC-09 (casos 12, 14) | signup fechado, senha 11 recusada, 73 bytes recusado, 72 ok, `/graphql/v1` != 200, settings `disable_signup` | integração HTTP | `npx vitest run tests/integracao/configuracao.test.ts` | Wave 0 |
| SEC-10 (caso 12) | as 4 views + impacto lidos como Ana batem com o gabarito; Bia/Caio veem 0 | integração no banco | `... 76_gabarito_como_ana.test.sql` (reaproveita as asserções do `60_gabarito`) | Wave 0 |
| SEC-03, SEC-01 | `acesso-sem-vinculo` atualizado (anon 42501; novas tabelas; payload sem data antiga) | integração HTTP | `npx vitest run tests/integracao/acesso-sem-vinculo.test.ts` | Existe (atualizar) |
| regressão | `01_estrutura` (10 tabelas, 5 views, triggers), `70_acesso` (anon 42501) | meta/ataque | `npx supabase test db` | Existe (atualizar por desenho) |

### Tabela "achado -> teste -> furo de mutação" (exigida pelo CONTEXT; furo aplicado no banco **local** como `postgres`, desfeito com `npx supabase db reset`)

| Achado | Teste que prova | Furo para ver vermelho |
|--------|-----------------|------------------------|
| A1 TRUNCATE | meta 71 + ataque `truncate` como Ana/anon -> 42501 | `grant truncate on public.custo_fixo to authenticated;` |
| A2 anon DML / policy sem `to` | meta 71 (anon vazio) + meta 72 (nenhuma policy `public`/`anon`) | `grant select on public.produto to anon;` e `create policy furo on public.produto for select using (true);` |
| A3 tomada via `membro` | `15_membro`: Bia insere/muda/apaga vínculo -> 42501 / 0 linhas | `grant insert on public.membro to authenticated; create policy furo on public.membro for insert to authenticated with check (user_id = (select auth.uid()));` |
| A4 criar confeitaria | Bia/Caio `insert into confeitaria` -> 42501 | `grant insert on public.confeitaria to authenticated; create policy furo on public.confeitaria for insert to authenticated with check (true);` |
| A5 histórico | `74`: forjar/alterar/apagar registro; DELETE em `ingrediente_preco` | `alter table public.ingrediente_preco_correcao disable trigger correcao_imutavel_linha;` e `grant insert on public.ingrediente_preco_correcao to authenticated;` + policy `with check (true)` |
| A6/A10 colunas | `73`/meta 71: UPDATE `id`/`criado_em`/`confeitaria_id`, INSERT com `id` -> 42501 | `grant update (id) on public.ingrediente to authenticated;` / `grant insert (id) on public.ingrediente to authenticated;` |
| A7 MAINTAIN | meta 71 + `lock table` como authenticated -> 42501 | `grant maintain on public.produto to authenticated;` |
| A8 SECURITY DEFINER | meta 71: definer sem `search_path` ou executável | `create function public.furo() returns int language sql security definer as 'select 1';` |
| A9 Unicode | `00_dominios` estendido: NFD/ZWSP recusados | `alter domain public.nome_curto drop constraint nome_curto_nfc;` |
| IDOR / sem vínculo (casos 1, 6) | `73`: Bia/Caio `select` em toda tabela e view | `create policy furo on public.ingrediente for select to authenticated using (true);` e `alter view public.v_produto_preco set (security_invoker = false);` |
| Mover dado (caso 2) | `73`: Bia insere/atualiza/move linha da A | `create policy furo_i on public.ingrediente for insert to authenticated with check (true);` / `create policy furo_u on public.ingrediente for update to authenticated using (true) with check (true);` |
| D6 `vigente_desde` | teste do trigger (Ana 2 dias atrás -> 23514) | `alter table public.ingrediente_preco disable trigger ingrediente_preco_limita_vigente_desde;` |
| D4 categoria | arquivar/restaurar | recriar o índice **sem** `where arquivado_em is null` |
| D8/D9/D14 | `configuracao.test.ts` | editar `enable_signup = true` / `schemas` com `graphql_public` + `stop`/`start` (rodar **uma vez**, é caro) |

### Sampling Rate
- **Por commit de tarefa:** `npx supabase db reset && npx supabase test db` (5 s) — e `npx vitest run tests/integracao/<arquivo tocado>` se mexeu em grants/policies/config.
- **Por onda (fim de grupo de tarefas):** `npm test` completo.
- **Gate da fase:** `npm test` verde + `npm run test:cobertura` + `npm audit` + `npm run licencas` + CI verde no GitHub + checklist de mutação (cada linha da tabela acima vista vermelha e desfeita) + auditoria `auditoria-atacante`.

### Wave 0 Gaps
- [ ] `supabase/tests/database/000-setup.sql` (helpers; o **primeiro** teste vermelho da fase: um arquivo usando `tests.criar_usuaria` falhando antes)
- [ ] `15_membro`, `16_ingrediente_preco_correcao`, `71_grants`, `72_policies`, `73_ataque_isolamento`, `74_ataque_historico`, `76_gabarito_como_ana` (nomes sugeridos)
- [ ] `tests/integracao/configuracao.test.ts` (novo) e ajustes em `acesso-sem-vinculo.test.ts`
- [ ] Nenhuma instalação de framework (pgTAP e Vitest já existem)

## Security Domain

`security_enforcement` está ligado em `.planning/config.json` (`security_block_on: "high"`).

### Applicable ASVS Categories

| Categoria ASVS | Aplica | Controle padrão |
|----------------|--------|-----------------|
| V2 Autenticação | sim | Supabase Auth (GoTrue); `enable_signup=false`; senha >= 12, teto 72 bytes (bcrypt); sem auth própria |
| V3 Sessão | parcial | JWT do GoTrue (`jwt_expiry`, rotação de refresh); cookies/logout = Fase 3 |
| V4 Controle de acesso | **sim (núcleo da fase)** | RLS `to authenticated` por `membro`; grants mínimos por coluna; sem `SECURITY DEFINER` em policy; FK composta |
| V5 Validação de entrada | sim | domínios (`nome_curto` NFC/invisíveis), CHECK, constraints, trigger `vigente_desde` |
| V6 Criptografia | não novo | nenhuma cripto própria; bcrypt é do GoTrue |
| V7 Registro/auditoria | sim | registro imutável de correções de preço (D5) |
| V14 Configuração | sim | `config.toml` (signup, GraphQL, serviços sem uso), headers/CORS = Fase 3 |

### Known Threat Patterns (Postgres/Supabase multi-inquilino)

| Padrão | STRIDE | Mitigação padrão |
|--------|--------|------------------|
| IDOR (trocar id) | Information disclosure | RLS por `membro` + `SELECT` vazio; UUID v4 |
| Gravar com `confeitaria_id` alheio | Tampering | `WITH CHECK` + trigger `impedir_troca_de_confeitaria` + FK composta |
| Tomada de confeitaria via `membro` | Elevation of privilege | `membro` sem INSERT/UPDATE/DELETE para `authenticated` |
| Policy sem `to authenticated` expõe a `anon` | Information disclosure | revoke `anon` + meta-teste de `pg_policies` |
| TRUNCATE/LOCK ignoram RLS | DoS / Tampering | revoke TRUNCATE/MAINTAIN; sem EXECUTE em funções |
| View ignora RLS | Information disclosure | `security_invoker = true` (meta-teste existente) |
| Reescrever histórico de preço | Repudiation | trigger de log + imutabilidade + sem DELETE |
| Nome duplicado por Unicode | Spoofing | `nfc normalized` + sem invisíveis |
| Cadastro em massa | DoS / Spoofing | `enable_signup=false` |
| Função `SECURITY DEFINER` sem `search_path` | Elevation of privilege | `set search_path = ''`, sem EXECUTE da API, meta-teste |
| Oráculo de existência de UUID (A10) | Information disclosure | INSERT sem `id` (erro é de privilégio) |

## Sources

### Primary (HIGH)
- Banco e stack locais (esta sessão): `select version()`, `show server_encoding`, `pg_default_acl`, `pg_class.relacl`, `has_table_privilege(..., 'MAINTAIN')`, `docker ps`, `docker inspect` (somente as variáveis `PGRST_DB_*` e `GOTRUE_*` relevantes), `kong.yml` (trechos `graphql-v1`), `npx supabase status`/`test db`/`--help`, `/auth/v1/settings`, `/graphql/v1`.
- Experimentos em `supabase/postgres:17.12.0.000` + `postgrest:v16.5` + `pg_prove:3.36` (descartáveis, removidos).
- Arquivos do projeto lidos: as 7 migrations, `seed.sql`, `config.toml`, `70_acesso`, `01_estrutura`, `00_dominios`, `65_integracao`, `tests/integracao/*`, `vitest.config.ts`, `package.json`, `ci.yml`, plano 005, auditoria 004, DECISOES, CONTEXT, REQUIREMENTS.
- PostgREST: https://docs.postgrest.org/en/v14/references/errors.html (42501 -> 401/403; PGRST106 -> 406)
- Supabase, protegendo a API: https://supabase.com/docs/guides/api/hardening-data-api (revoke de default privileges; `revoke execute on functions from public` global)
- Supabase, mudança de grants em 2026: https://supabase.com/changelog/45329-breaking-change-tables-not-exposed-to-data-and-graphql-api-automatically
- Supabase, pgTAP avançado (ordem alfabética, arquivo `000-` de setup): https://supabase.com/docs/guides/local-development/testing/pgtap-extended

### Secondary (MEDIUM)
- PostgreSQL 17, `ALTER DEFAULT PRIVILEGES` (default por schema é somado ao global): https://www.postgresql.org/docs/17/sql-alterdefaultprivileges.html `[CITED, conteúdo conhecido e confirmado experimentalmente]`
- Supabase KB "Can't change the default privileges of supabase_admin in the public schema" (confirmado: `permission denied to change default privileges`)

### Tertiary (LOW)
- Comportamento de GoTrue com colunas NULL e do `upsert` do supabase-js (ver Assumptions A7, A10).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH (nenhum pacote novo; versões lidas do ambiente)
- Architecture / SQL: HIGH (cada padrão executado no PG 17.12 descartável; PostgREST real para os códigos HTTP)
- Config/Auth (T7): MEDIUM (mapeamento config -> env verificado; efeito pós-restart e mensagens do GoTrue são `[ASSUMED]`)
- Pitfalls: HIGH (a maioria reproduzida), com 3 itens `[ASSUMED]` listados

**Research date:** 2026-12-02
**Válido até:** 30 dias (stack do Supabase muda rápido; reconferir versões das imagens e o comportamento de grants da nuvem antes da Fase 3)
