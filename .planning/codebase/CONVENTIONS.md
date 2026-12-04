---
last_mapped_commit: b99b66afc75fcb934394e7ed8ff362ef90b47619
last_mapped_at: 2026-12-04
---
# Coding Conventions

**Analysis Date:** 2026-12-04

> Mapa refeito em 2026-12-03, depois da Fase 2 (HEAD `46a13da`), e atualizado em 2026-12-04, depois da Fase 2.1 (HEAD `b99b66a`). O código de aplicação (Astro/Svelte, `src/`) ainda não existe:
> as convenções abaixo são de SQL (migrations, policies, views, triggers), de testes pgTAP e de testes Vitest em `tests/`.
> Regras completas: `CLAUDE.md` da raiz (vale sobre o GSD) e `~/.claude/CLAUDE.md`.

## Escopo atual do código

- `supabase/migrations/` (23 arquivos, SQL): fonte da verdade do schema. Toda mudança de banco entra aqui.
- `supabase/seed.sql`: dados fictícios e gabarito da planilha v1 (Confeitaria A `…00a`, B `…00b`).
- `supabase/tests/database/` (27 arquivos pgTAP: `000-setup` + 26 testes): ver `TESTING.md`.
- `tests/integracao/` e `tests/unidade/` (TypeScript, Vitest, ESM): ver `TESTING.md`.
- `scripts/verificar-licencas.mjs` (Node ESM, função pura exportada para os testes).
- `vitest.config.ts`, `package.json` (`"type": "module"`, Node `>=24`, `.nvmrc` = 24).
- Não existem ESLint, Prettier, Biome, `.editorconfig` nem `tsconfig.json` no repositório. Formatação é por disciplina
  manual, não por ferramenta. Não invente um formatador por conta própria: se a Fase 3 precisar, é decisão do Lukas.

## Naming Patterns

**Migrations (`supabase/migrations/`):**
- Arquivo: `AAAAMMDDHHMMSS_assunto.sql`, gerado por `npx supabase migration new <nome>`. Ex.: `20261203150241_policies_ingrediente_preco.sql`.
- Um assunto por arquivo. Prefixos usados: `policies_<tabela>`, `grants_base`, `<tabela>` (tabela nova com RLS),
  `<assunto>_regra`, `<assunto>_correcao`, `<coluna>_finito` (CHECK `isfinite`), `nome_curto_<regra>` (constraint de domínio),
  `nome_unico_<regra>` (índices de nome).
- Migration aplicada em produção não se edita: cria-se outra.

**Banco (tabelas, colunas, funções, views, triggers, policies):**
- `snake_case`, português, singular: `ingrediente`, `receita_ingrediente`, `custo_fixo`, `vigente_desde`, `arquivado_em`.
- PK: `id uuid primary key default gen_random_uuid()`. Tenant: `confeitaria_id uuid not null` em toda tabela de dado.
- Datas: `criado_em timestamptz not null default now()`; arquivamento por `arquivado_em timestamptz null` (nunca apagar).
- Domínios reutilizáveis com nome de conceito: `dinheiro`, `quantidade`, `fracao`, `markup`, `nome_curto`, `texto_longo`
  (`supabase/migrations/20261202013805_dominios_e_funcoes.sql`).
- Funções de trigger: verbo no infinitivo que descreve a regra: `impedir_troca_de_confeitaria`,
  `limitar_vigente_desde`, `interno.registrar_correcao_de_preco`.
- Policies: `<tabela>_<comando>`: `ingrediente_preco_select`, `ingrediente_preco_insert`, `ingrediente_preco_update`.
- Constraints e índices sempre **nomeados** (o nome aparece na mensagem de erro e nos testes):
  `check`, `unique`, `foreign key` com nome explícito. Ex.: `nome_curto_permitidos`, `nome_curto_sem_espaco_duplo`,
  `ingrediente_preco_vigente_finito`, `<tabela>_arquivado_em_finito`, `<tabela>_nome_unico_ativo`.
- Índice recriado mantém o **mesmo nome** (`drop index` + `create unique index` na mesma migration): testes e tela citam o
  nome na mensagem do 23505 (`supabase/migrations/20261203233647_nome_unico_equivalencia.sql`).
- Schema interno sem API: `interno` (funções SECURITY DEFINER que não podem virar RPC).

**Testes:**
- pgTAP: `NN_assunto.test.sql` (`10_confeitaria`, `73_ataque_ingrediente`). Helper: `000-setup.sql`. Ver `TESTING.md`.
- Vitest: `assunto.test.ts` em `tests/integracao/` ou `tests/unidade/`; helper de ambiente `ambiente.ts` (sem `.test`).
- Descrições de `describe`/`it` e mensagens de asserção em **português**, frases que descrevem o comportamento:
  `it('lê os 14 ingredientes da A e nenhum da B', ...)`, `select is(..., 'controle: Ana vê os 15 ingredientes da A ...')`.

**TypeScript/JS:**
- Variáveis e funções em `camelCase` com nomes em português (`ambienteLocal`, `urlEhLocal`, `criarComSenha`, `clienteAdmin`, `avaliarLicenca`).
- Constantes de domínio em maiúsculas curtas quando são identificadores de fixture: `const A = '00000000-...-00000000000a'`.
- Módulos ESM com `import ... from 'node:...'` para builtins (`node:crypto`, `node:child_process`).

## Code Style

**SQL:**
- Legível antes de esperto (regra do projeto, o repositório é material de estudo). Palavras-chave em minúsculas,
  uma cláusula por linha em blocos longos, identificadores qualificados quando dentro de função (`public.x`).
- Cabeçalho de migration: bloco `-- ====` com título `Migration — assunto (Fase N, plano NN-XX)`, depois "Conceitos de banco"
  explicando cada termo usado. Modelo: `supabase/migrations/20261203141925_grants_base.sql`,
  `supabase/migrations/20261203150241_policies_ingrediente_preco.sql`.
- Funções PL/pgSQL: sempre `language plpgsql set search_path = ''` (ex.: `impedir_troca_de_confeitaria`). Nomes dentro
  da função sempre qualificados.
- `create or replace function` troca o corpo **e** os atributos: repetir `set search_path = ''`, `security definer` (se houver)
  e o `revoke` de EXECUTE (modelo: `limitar_vigente_desde()` em `supabase/migrations/20261203233154_vigente_desde_finito_e_teto.sql`).
- CHECK só com expressão IMMUTABLE (`isfinite()` cabe; `now()` não): regra que depende do relógio, como o teto de 1 ano do
  `vigente_desde`, mora no trigger. `CHECK (isfinite(col))` sozinho já aceita NULL (CHECK só reprova FALSE).
- Caractere especial em SQL é escrito por code point, nunca colado: `U&'\2019'`, faixas `U&'\00C0-\00D6'` na expressão
  regular. Classe `[[:alpha:]]` não é usada porque depende da colação do banco. O mesmo vale para TS (`'Ovo\u2003'`, WR-01)
  e para documentos (escrever `U+2003` como texto).
- O banco recusa, não corrige: nada de `trim`, troca de caractere ou normalização em silêncio. Normalizar para comparar
  fica no índice (`lower(translate(nome, ...))`); o texto é guardado como veio.
- Views: `with (security_invoker = true)` obrigatório (meta-teste em `supabase/tests/database/01_estrutura.test.sql`).
  Cálculo sem `round()`: arredondar só na exibição (decisão do projeto, `Claude-Outputs/DECISOES.md`).
- Dinheiro em `numeric` (domínio `dinheiro`); unidades base `g`, `ml`, `un`.
- `SECURITY DEFINER` só com justificativa escrita e blindagem completa (search_path vazio, sem EXECUTE para
  anon/authenticated/PUBLIC, schema `interno`, nunca receber identificador do cliente). Único caso hoje:
  `supabase/migrations/20261203153536_ingrediente_preco_correcao.sql` (registro de correção de preço).

**TypeScript (Vitest):**
- Aspas simples, ponto e vírgula, `const` por padrão, `async/await` (não `.then`).
- Tipos explícitos em retornos de helper exportado (`Ambiente`, `SupabaseClient`); `import type` para tipos.
- Comentário de topo em cada arquivo de teste dizendo **o que prova e por que existe** (ex.: `tests/integracao/acesso-logado.test.ts`:
  "controle positivo, não é teste de ataque").
- Sem `any` novo; quando o tipo do supabase-js não basta, use `as` pontual com comentário.

**Formatação de dados na interface (regra do projeto, ainda sem código de tela):**
- Moeda `R$ 1.234,56`, percentual `3,5%`, datas `dd/mm/aaaa`. Aplica-se a qualquer texto exibido.

## Import Organization

**Ordem (observada em `tests/integracao/*.test.ts`):**
1. Builtins do Node (`node:crypto`, `node:child_process`, `node:fs`).
2. Pacotes externos (`@supabase/supabase-js`, `vitest`).
3. Imports relativos (`./ambiente`, `../../scripts/verificar-licencas.mjs`).

**Path aliases:** nenhum configurado (não há `tsconfig.json`). Use caminhos relativos.

**Módulo de ambiente compartilhado:** toda integração HTTP usa `tests/integracao/ambiente.ts`
(`ambienteLocal()`, `clienteAnon()`, `clienteAdmin()`, `limpar()`). Não crie cliente Supabase ad hoc num teste.

## Error Handling

**No banco (regra central: o banco recusa, nada de "corrigir em silêncio"):**
- Erro de regra de negócio: `raise exception ... using errcode = 'check_violation'` (SQLSTATE 23514), com `hint` dizendo
  o caminho certo. Modelo: `impedir_troca_de_confeitaria` em `supabase/migrations/20261202013805_dominios_e_funcoes.sql`.
- **A mensagem de erro do trigger nunca traz dado da linha** (dado da usuária não pode vazar em log ou resposta).
- Mesma SQLSTATE 42501 serve para GRANT, policy e trigger de imutabilidade: quem testa precisa conferir a mensagem.
- UPDATE/DELETE que o RLS esconde **não dá erro**: afetam 0 linhas. Quem depende disso confere a contagem ou relê o dado.

**Na API (Vitest):**
- O cliente `supabase-js` devolve `{ data, error }`; não lança. Teste sempre confere `error` antes de `data`:
  `expect(todos.error).toBeNull()`.
- Erro esperado: `expect(r.error).not.toBeNull()` + conferir `code` ou `message`, nunca só "houve erro".
- Preparo com `service_role` que falha lança: `if (criada.error || !criada.data.user) throw criada.error ?? new Error('...')`.
- Limpeza também falha alto (IN-02): todo `afterAll` com delete usa `limpar([[oQue, () => admin.from(...).delete()...], ...])`.
  Os passos rodam na ordem dada (filhos antes dos pais), todos são tentados, e no fim o helper lança listando as falhas.
  Entrada `null` é ignorada (passo que não se aplica).
- Nunca imprima segredo em erro (chave, senha, token). Mensagens de erro do teste não incluem a senha gerada.

**No script (`scripts/verificar-licencas.mjs`):** função pura devolve `{ ok, ... }` e não lança para entrada ruim;
a casca que lê o disco é que decide saída e código de erro.

## Logging

- Não há framework de log no app ainda (Fase 3+). Nos scripts Node, `console` só para resultado final.
- Nada de segredo, e-mail real ou dado de cliente em log. Os e-mails de teste são sempre `@exemplo.test`.

## Comments

**Regra geral (CLAUDE.md global, seção 1):** comentários em **português**, explicando o **porquê** e o conceito por trás,
nunca o óbvio do que a linha faz.

**Padrão observado:**
- Cabeçalho de arquivo: o que é, por que existe, o que prova, armadilhas conhecidas (ver `supabase/tests/database/73_ataque_ingrediente.test.sql`).
- Dentro de migration: bloco "Conceitos de banco" antes do código, e comentário curto acima de cada policy/grant
  explicando a escolha (ex.: `-- Sem DELETE: o histórico de preço não se apaga.`).
- Números e casos rastreáveis citados no comentário: `caso 13`, `A10`, `D5`, `plano 02-04`. Quem lê volta ao relatório.
- Armadilhas conhecidas do CLAUDE.md são citadas pelo nome no comentário (`Armadilha 8`, `armadilha A2`).

**JSDoc/TSDoc:** não usado. Documente helpers exportados com um `/** ... */` curto em português quando o nome não basta
(ex.: `/** Cliente com service_role: SÓ para preparar e conferir dados no teste. Ignora o RLS. */`).

## Function Design

**SQL:**
- Regra crítica no banco (constraint, trigger, view, policy). Validação no front é só conforto.
- Funções de teste (`tests.criar_usuaria`, `tests.autenticar_como`, `tests.sair`) vivem só no schema `tests`, nunca em migration.
- Função nova nasce fechada: default privileges revogados (migration `grants_base`); conceda EXECUTE/grant explicitamente.

**TypeScript:**
- Helper pequeno, com um propósito, retorno tipado. Ex.: `bytes(texto)` e `email()` em `configuracao.test.ts`.
- Dados descartáveis gerados com `randomUUID()` / `randomBytes()`; nada fixo que possa colidir entre execuções.

## Module Design

**Migrations:** cada arquivo cria/altera um assunto e fecha com a própria matriz de privilégio e policies.
Ordem: `revoke all` na tabela, depois `grant` por coluna, depois `create policy` (ver a seção Grants abaixo).

**Grants por coluna (regra da Fase 2, armadilha conhecida):**
- Sempre `revoke all on public.<tabela> from anon, authenticated;` **antes** dos `grant ... (colunas)`, na mesma migration.
  Motivo: privilégio de tabela e de coluna se **somam**; um `grant update` de tabela inteira esquecido reabre
  `id`, `criado_em`, `confeitaria_id`.
- `revoke` de tabela apaga os grants por coluna que já existiam: a matriz da tabela é escrita de uma vez.
- Exemplo (`supabase/migrations/20261203150241_policies_ingrediente_preco.sql`):
  ```sql
  revoke all on public.ingrediente_preco from anon, authenticated;
  grant select on public.ingrediente_preco to authenticated;
  grant insert (confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
    on public.ingrediente_preco to authenticated;
  grant update (qtd_embalagem, preco_embalagem) on public.ingrediente_preco to authenticated;
  -- Sem DELETE: o histórico de preço não se apaga.
  ```
- Policies: sempre `to authenticated`; a forma da subconsulta é única:
  `confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid()))`.
  `(select auth.uid())` (e não `auth.uid()` puro) faz o Postgres avaliar uma vez por consulta.
- `USING` escolhe as linhas que a usuária pode mirar; `WITH CHECK` confere a linha depois do INSERT/UPDATE.
- Tabela nova: RLS ligado **na mesma migration** que a cria (`alter table ... enable row level security`).

**Chave estrangeira composta (isolamento):**
- Tabela referenciada tem `unique (confeitaria_id, id)`; quem referencia usa `(confeitaria_id, x_id)`. Impede
  ligação cruzada entre confeitarias (caso de abuso 3).

**TypeScript:** sem barrel files (`index.ts`). Importe o arquivo direto.

## Padrões de segurança que o código de aplicação deve seguir

- `service_role` nunca no navegador nem em rota que atende a usuária. Só em `tests/integracao/` (preparo e conferência) e
  em ferramentas de admin.
- A chave `anon` é pública; quem protege os dados é o RLS e o grant por coluna.
- Não aceite `confeitaria_id`, `criado_em`, `id`, `criado_por` ou snapshot de venda vindos do cliente.

## Process Conventions (do projeto)

- TDD: escreva o teste antes quando fizer sentido; em migration de policy, o "vermelho" é a mutação (furo aberto
  no banco local, teste falha, `db reset`).
- Toda tarefa tem teste de integração (banco ou API), além dos de unidade. Ver `TESTING.md`.
- Commits pequenos, um assunto por commit, com `npm test` verde em cada um. Nada de `git commit`/`push`/`db push`
  sem pedido explícito.
- Dependência nova precisa de licença compatível com AGPL-3.0-only (`npm run licencas`).
- Nenhum IP, hostname, interface, e-mail real ou segredo em arquivo versionado: use marcadores (`<IP_LAN_SERVIDOR>`, `<EMAIL>`).

---

*Convention analysis: 2026-12-03; atualização incremental: 2026-12-04*
