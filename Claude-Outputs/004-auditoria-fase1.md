# 004 — Auditoria "aja como atacante" — Fase 1 (schema)

> Data: 2026-12-02 (madrugada, modo autônomo) · Auditor: Claude Code · **Nada foi corrigido** (regra da seção 6 do
> CLAUDE.md global): cada achado espera a validação do Lukas. Para cada achado aprovado: primeiro um teste que
> reproduz o ataque, depois a correção.
>
> Escopo: as 7 migrations da Fase 1, as 4 views, o seed e os grants do Supabase local. Pergunta-guia: **o que uma
> usuária mal-intencionada (ou um visitante) poderia fazer quando as policies da Fase 2 existirem?**
> Todas as reproduções abaixo foram executadas de verdade no banco local, dentro de transações com `ROLLBACK`.

## Resumo

| # | Severidade | Achado | Fase da correção |
|---|---|---|---|
| A1 | **ALTA** | `TRUNCATE` concedido a `anon`/`authenticated` ignora o RLS e apaga a tabela de **todas** as confeitarias | 2 |
| A2 | **ALTA** | `anon` tem SELECT/INSERT/UPDATE/DELETE em tudo; uma policy da Fase 2 sem `TO authenticated` vale para visitantes | 2 |
| A3 | **CRÍTICA (risco de design)** | Tabela `membro`: se `authenticated` puder inserir, qualquer usuária entra na confeitaria de outra | 2 |
| A4 | **ALTA (risco de design)** | Se `authenticated` puder criar `confeitaria`, o cadastro fechado (caso 12) cai | 2 |
| A5 | MÉDIA | Histórico de preço é editável e apagável: o "histórico" pode ser reescrito | 2 |
| A6 | MÉDIA | Cliente controla colunas que deveriam ser do servidor: `id`, `criado_em`, `vigente_desde` | 2 |
| A7 | MÉDIA | `MAINTAIN` (Postgres 17) concedido a `anon`/`authenticated`: permite `LOCK TABLE` (travar o banco) | 2 |
| A8 | MÉDIA (risco de design) | Funções `SECURITY DEFINER` da Fase 2 (helpers de RLS) contornam o RLS se mal feitas | 2 |
| A9 | BAIXA | Caracteres invisíveis e Unicode não normalizado driblam o nome único | 2 ou 4 |
| A10 | BAIXA | Oráculo de existência de UUID pelo erro de chave primária duplicada | 2 |
| A11 | BAIXA | Seed com UUIDs fixos não pode chegar à produção | 3 (deploy) |
| A12 | BAIXA | Views recalculam tudo a cada consulta; sem limite de volume por confeitaria | observar |
| A13 | INFO | `<script>` e fórmulas de planilha (`=`, `+`, `-`, `@`) são aceitos nos nomes | 3+ e 8 (saída) |

Não encontrei: injeção de SQL (não há SQL dinâmico; a única função fixa `search_path`), ligação cruzada entre
confeitarias (bloqueada pelas FKs compostas, 5 testes), troca de dono (trigger, 6 testes + meta-teste que exige o trigger em toda tabela de negócio), divisão por zero
(constraints + `nullif`, testes), `NaN` (domínios), vazamento por view (todas com `security_invoker`, meta-teste).

---

## A1 — ALTA — `TRUNCATE` ignora o RLS

**Reprodução** (banco local):
```sql
begin;
set local role anon;
truncate public.custo_fixo;   -- TRUNCATE TABLE (sem erro)
reset role;
select count(*) from public.custo_fixo;   -- 0  (eram 5: 4 da A + 1 da B)
rollback;
```
**Causa:** as "default privileges" do schema `public` no Supabase dão a `anon` e `authenticated` todos os privilégios
em toda tabela nova (`DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE` + `MAINTAIN`). O RLS filtra
SELECT/INSERT/UPDATE/DELETE, **mas não se aplica a TRUNCATE**.
**Impacto:** apagaria os dados de todas as confeitarias de uma vez. **Hoje não é alcançável pela API REST**
(o PostgREST não emite TRUNCATE; testei GET/POST/DELETE via HTTP) — exigiria executar SQL com esse papel (ex.: uma
futura função RPC com SQL dinâmico, ou um acesso direto ao banco com o papel). Por isso ALTA, e não CRÍTICA.
**Correção sugerida (migration na Fase 2):**
```sql
revoke truncate, references, trigger, maintain on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate, references, trigger, maintain on tables from anon, authenticated;
```
**Teste do ataque:** `has_table_privilege('anon', 'public.<tabela>', 'TRUNCATE')` = false para toda tabela (meta-teste).

## A2 — ALTA — visitante (`anon`) tem DML em tudo

**Reprodução:** `select grantee, privilege_type from information_schema.role_table_grants where table_name = 'produto'`
→ `anon: DELETE, INSERT, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE`.
**Impacto:** hoje nenhum, porque não há policy. Mas uma policy criada na Fase 2 **sem** `to authenticated` vale para
`PUBLIC` (todos os papéis, inclusive `anon`). Um erro de digitação numa policy expõe dados a qualquer visitante — e a
chave `anon` é pública por natureza.
**Correção sugerida:** defesa em profundidade, duas camadas:
1. `revoke all on all tables in schema public from anon;` + `alter default privileges ... revoke all ... from anon;`
   (o visitante só vê a tela de login; não precisa de nenhuma tabela);
2. toda policy com `to authenticated` explícito + meta-teste: `select ... from pg_policies where roles @> '{public}' or roles @> '{anon}'` vazio.

## A3 — CRÍTICA (risco de design da Fase 2) — tomada de confeitaria via `membro`

**Cenário:** na Fase 2, `membro (confeitaria_id, user_id, papel)` decide quem acessa o quê. Se a policy de INSERT em
`membro` for algo como `with check (user_id = auth.uid())`, a usuária B faz:
`POST /rest/v1/membro {"confeitaria_id": "<id da A>", "user_id": "<o próprio id>", "papel": "dona"}`
e passa a ler e editar tudo da A. O id da A é um UUID não adivinhável, mas pode vazar (print, URL compartilhada, log).
**Correção sugerida:** `membro` **sem** policies de INSERT/UPDATE/DELETE para `authenticated` no MVP; vínculos criados só
pelo admin (Studio/CLI) ao convidar a dona. Testes de ataque: B tenta se inserir na A, mudar o próprio `papel`, mudar o
`confeitaria_id` do próprio vínculo e apagar o vínculo da A.

## A4 — ALTA (risco de design) — criação livre de confeitarias

**Cenário:** se `authenticated` puder `INSERT` em `confeitaria` (e depois criar o próprio `membro`), qualquer conta
cria confeitarias em massa (caso de abuso 12) e o "cadastro fechado" vale só no front.
**Correção sugerida:** sem policy de INSERT/DELETE em `confeitaria` para `authenticated` no MVP; a dona só faz SELECT e
UPDATE da própria. Criação junto com o convite, pelo admin.

## A5 — MÉDIA — histórico de preço reescrevível

**Reprodução:** `update public.ingrediente_preco set preco_embalagem = 1.00 where ...` → `UPDATE 1` (aceito).
**Impacto:** o histórico, que substitui o "Atualizado em" da planilha, deixa de ser confiável: a dona (ou alguém com a
sessão dela) muda preços passados e apaga registros. Não afeta vendas (que terão snapshot na Fase 6).
**Correção sugerida:** policies só de SELECT e INSERT em `ingrediente_preco` (sem UPDATE/DELETE); correção de preço
errado = novo registro. Alternativa: trigger que recusa UPDATE. **Decisão de negócio para o Lukas:** pode corrigir um
preço digitado errado no mesmo dia? (Sugestão: não; lança outro com `vigente_desde` = agora.)

## A6 — MÉDIA — colunas que o cliente não deveria controlar

**Reprodução:** `update custo_fixo set id = gen_random_uuid()` → aceito; `update produto set criado_em = '2000-01-01'` → aceito.
**Impacto:** `criado_em` forjado engana relatórios/auditoria; trocar `id` de linhas sem filhos quebra referências guardadas
no front (links, cache) e confunde logs. `vigente_desde` livre permite lançar preços com data retroativa.
**Correção sugerida:** privilégios por coluna — `revoke update on <tabela> from authenticated;` +
`grant update (nome, unidade, observacoes, arquivado_em) on ingrediente to authenticated;` (idem por tabela), e o mesmo
para INSERT sem `id`/`criado_em`. Para `vigente_desde`: aceitar só `>= now() - interval '1 day'`? (decisão de negócio).

## A7 — MÉDIA — `MAINTAIN` permite travar tabelas

**Reprodução:** `select has_table_privilege('anon', 'public.produto', 'MAINTAIN')` → `true`.
**Impacto:** `MAINTAIN` (novo no Postgres 17) libera `VACUUM`, `ANALYZE`, `REINDEX`, `CLUSTER`, `REFRESH MATERIALIZED VIEW`
e **`LOCK TABLE`**. Com acesso SQL, um `LOCK TABLE produto IN ACCESS EXCLUSIVE MODE` numa transação longa trava o app
(DoS). Não alcançável pela API REST hoje.
**Correção:** junto com A1.

## A8 — MÉDIA (risco de design) — funções `SECURITY DEFINER`

**Cenário:** o padrão comum de RLS multi-tenant usa uma função auxiliar (`minhas_confeitarias()`) para não recursar nas
policies. Se ela for `SECURITY DEFINER`, roda como o dono (postgres, `BYPASSRLS`). Sem `search_path` fixo, sem filtrar
por `auth.uid()` ou exposta no schema `public` (vira RPC na API), ela vaza dados.
**Correção sugerida:** função em schema não exposto (ex.: `privado`), `set search_path = ''`, `stable`, filtro por
`auth.uid()`, `revoke execute ... from anon, public`. Meta-teste: toda função `SECURITY DEFINER` fora do `public` e com
`search_path` fixo.

## A9 — BAIXA — caracteres invisíveis e Unicode não normalizado

**Reprodução:** `insert ... nome = E'Ovo​'` (espaço de largura zero) → aceito, coexistindo com "Ovo".
`normalize('Açúcar refinado', NFD)` (acento como caractere separado) → aceito, coexistindo com o "Açúcar refinado" normal.
**Impacto:** dois itens que parecem idênticos na tela; confusão na hora de montar receita (custo errado) ou fraude leve.
**Correção sugerida:** no domínio `nome_curto`: `value is nfc normalized` e recusar caracteres de formato
(`value !~ '[​-‏ - ⁠-⁯﻿]'`). O front normaliza (NFC + trim) antes de enviar.

## A10 — BAIXA — oráculo de existência de UUID

**Reprodução:** inserir na A um ingrediente com o `id` de um ingrediente da B →
`duplicate key ... Key (id)=(...) already exists`. A mensagem confirma que aquele UUID existe em alguma confeitaria.
**Impacto:** baixo (UUID v4 tem 122 bits aleatórios; não dá para varrer). Mas é informação que não precisava vazar.
**Correção sugerida:** não aceitar `id` vindo do cliente (privilégio de INSERT por coluna, sem `id`; ver A6). A exceção
futura é a venda (Fase 6), que usa `chave_idempotencia` própria, e não o `id`.

## A11 — BAIXA — seed na produção

O seed tem UUIDs fixos e conhecidos (`...00a`, `...00b`) e dados fictícios. `supabase db push` não roda o seed por padrão,
mas `--include-seed` roda. **Correção:** checklist de deploy (Fase 3): nunca `--include-seed` em produção; o `config.toml`
de produção não é usado pelo push, mas documentar.

## A12 — BAIXA — custo das views

As views recalculam custo de tudo a cada SELECT, sem limite de linhas por confeitaria. Para o volume do <USUARIO> (dezenas de
itens) é irrelevante. O PostgREST já limita a resposta (`max_rows = 1000` no `config.toml`). **Observar** se virar produto.

## A13 — INFO — XSS e fórmula de CSV são aceitos no banco

**Reprodução:** categoria `<script>alert(1)</script>` e `=HYPERLINK("http://x")` → aceitas.
É **intencional**: o banco guarda o texto como veio; a proteção é na **saída** (casos 10 e 11): nunca `set:html`/`{@html}`
com dado da usuária (Fase 3+) e prefixar `'` em células que começam com `= + - @` no CSV (Fase 8). Os testes de front
precisam usar exatamente esses dois nomes.

---

## O que NÃO consegui testar (revisar à mão)

- **Ataques com usuárias reais (A × B logadas):** não existem `membro`, policies nem Auth configurado nesta fase. Os testes
  de `authenticated` só provam que, sem policy, nada é visível.
- **API GraphQL (`/graphql/v1`):** não testei; ela respeita o mesmo RLS, mas vale um teste na Fase 2.
- **Produção (Supabase Cloud):** os grants padrão da nuvem podem diferir do local; conferir A1/A2/A7 lá antes do 1º deploy.
- **Firewall:** restart do Docker e Studio pelo túnel SSH (pendentes do T0, fora do escopo do schema).
- **Concorrência:** não há operação de dinheiro/estoque nesta fase; as únicas corridas possíveis (nome duplicado,
  preço com mesmo `vigente_desde`) são resolvidas por índices únicos, que o Postgres garante sob concorrência. Não
  executei teste com duas conexões simultâneas.
