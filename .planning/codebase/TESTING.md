---
last_mapped_commit: b99b66afc75fcb934394e7ed8ff362ef90b47619
last_mapped_at: 2026-12-04
---
# Testing Patterns

**Analysis Date:** 2026-12-04

> Mapa refeito em 2026-12-03 (HEAD `46a13da`, depois da Fase 2) e atualizado em 2026-12-04 (HEAD `b99b66a`, depois da Fase 2.1).
> As contagens desta atualização foram **reexecutadas** em 2026-12-04 (`npx supabase test db` e `npx vitest run`, sem `db reset`
> nem mutação) e batem com o `02.1-04-SUMMARY.md`. Não há Playwright ainda (Fase 6).

## Pirâmide de testes do projeto

Regra de `CLAUDE.md` (seção "Testes: a pirâmide do projeto"). Da base (muitos, rápidos) ao topo (poucos, lentos):

1. **Unidade:** uma função ou regra isolada. pgTAP por tabela (`10`–`19`), view (`50`) e gabarito (`60`); Vitest em `tests/unidade/` para TS/JS.
2. **Integração no banco:** o dado atravessa camadas (tabela → view → view). pgTAP `65_integracao` em diante
   (`65_integracao`, `66_gabarito_como_ana`).
3. **Integração pela API:** Vitest + `supabase-js` contra o Supabase **local de verdade** (HTTP, sem mock do banco), em `tests/integracao/`.
   Chaves lidas do `supabase status` em tempo de execução, nunca em arquivo.
4. **Ataque:** atravessa as camadas acima (IDOR, outra confeitaria, sem vínculo, valores absurdos, corrida).
   Todo teste de ataque é **validado por mutação** (ver abaixo).
5. **E2E:** navegador (Playwright), a partir da Fase 6. Ainda não existe.

Toda tarefa tem pelo menos 1 teste de integração (banco ou API), além dos de unidade. O CI roda tudo a cada push;
vermelho no CI = a fase não fecha.

Três tipos em toda feature (regra global): **caminho feliz**, **entradas ruins** (vazio, gigante, formato errado,
caracteres especiais), **ataque / regra de negócio** (usuária B lendo ou editando dado da A; duas requisições ao mesmo tempo;
burlar limite, preço, prazo ou saldo).

## Test Framework

**Banco (pgTAP):**
- Runner: `pg_prove` dentro do container, chamado por `npx supabase test db` (Supabase CLI 3.2.0, em `devDependencies`).
- Asserções: pgTAP (`plan`, `ok`, `is`, `is_empty`, `cmp_ok`, `lives_ok`, `throws_ok`, `results_eq`, `has_function`, `tables_are`, `views_are`...).
- Extensão: `create extension if not exists pgtap with schema extensions;` no topo de cada arquivo.

**API e unidade (Vitest):**
- Runner: Vitest `5.1.2` (`devDependencies`), config em `vitest.config.ts`.
- Asserções: `expect` do Vitest (`toBeNull`, `toHaveLength`, `toEqual`, `toBe`, `it.each`, `describe.each`).
- Cliente: `@supabase/supabase-js` `2.120.0`.
- Ambiente: `tests/integracao/ambiente.ts`.
- Vitest config relevante (`vitest.config.ts`):
  - `include: ['tests/**/*.test.ts']`.
  - `fileParallelism: false`: os testes de integração falam com o **mesmo** banco local; um arquivo por vez.
  - `testTimeout: 20_000`, `hookTimeout: 60_000`.
  - Cobertura v8 sobre `scripts/**/*.mjs` e `src/**/*.ts` (não sobre os testes).

**Run Commands:**
```bash
npx supabase start                 # sobe o Supabase local (Docker); o CI faz o mesmo no runner
npx supabase db reset              # migrations + seed do zero (só local). Apaga o schema `tests`
npx supabase test db               # pgTAP: todos os arquivos de supabase/tests/database/
npx vitest run tests/integracao/acesso-logado.test.ts   # um arquivo Vitest
npm test                           # pgTAP + Vitest (scripts "db:test" e "test:js")
npm run test:js                    # só Vitest
npm run test:cobertura             # vitest run --coverage (v8)
npm run licencas                   # checagem de licenças (também roda no CI)
```

Ordem obrigatória após `db reset`: `supabase test db` (ou `npm test`) antes de rodar um arquivo isolado, porque o reset
apaga o schema `tests` que os helpers usam (ver Armadilhas).

**Contagens (fontes):**
- pgTAP: 27 arquivos (`000-setup` + 26 testes), 800 asserções, `Result: PASS` (rodado em 2026-12-04; registro em
  `.planning/phases/02.1-correcoes-da-auditoria-010/02.1-04-SUMMARY.md`). Na Fase 2 eram 26 arquivos e 688.
- Vitest: 5 arquivos, 213 testes: `acesso-logado` 14, `acesso-sem-vinculo` 146, `configuracao` 12, `limpar` 5,
  `verificar-licencas` 36 (rodado em 2026-12-04). Na Fase 2 eram 4 arquivos e 197.
- Números mudam a cada tarefa; a fonte de verdade é a última execução registrada no SUMMARY da fase.

## Test File Organization

**Banco:** `supabase/tests/database/`
- Naming: `NN_assunto.test.sql`. Prefixo numérico define a ordem alfabética de execução (`supabase test db` roda em ordem).
- Faixas:

| Faixa | Tipo | Arquivos (exemplos) |
|---|---|---|
| `000-setup.sql` | helpers, não é teste de regra | `000-setup.sql` (roda antes de tudo: `'0' < '_'`) |
| `00`–`01` | domínios e meta-teste de estrutura | `00_dominios`, `01_estrutura` |
| `10`–`19` | unidade: uma tabela ou regra por arquivo | `10_confeitaria`, `11_ingrediente`, `12_receita`, `13_custo_fixo`, `14_produto`, `15_membro`, `16_ingrediente_preco_correcao`, `17_categoria_arquivamento`, `18_vigente_desde`, `19_arquivado_em` |
| `50`, `60` | view e gabarito da planilha | `50_views`, `60_gabarito` |
| `65`–`66` | integração no banco | `65_integracao`, `66_gabarito_como_ana` |
| `70`–`72` | acesso e meta-testes de catálogo | `70_acesso`, `71_grants`, `72_policies` |
| `73`–`79` | ataque (A x B e casos de abuso) | `73_ataque_ingrediente`, `74_ataque_confeitaria`, `75_ataque_ingrediente_preco`, `76_ataque_receitas`, `77_ataque_custos_e_produtos`, `78_ataque_isolamento`, `79_ataque_historico` |

**API e unidade:** `tests/`
- `tests/integracao/*.test.ts`: `acesso-logado`, `acesso-sem-vinculo`, `configuracao`, mais o helper `ambiente.ts` (não é teste).
- `tests/unidade/*.test.ts`: `verificar-licencas.test.ts` (função pura de licenças e varredura de projeto falso em pasta temporária) e
  `limpar.test.ts` (helper `limpar()` de `ambiente.ts` com passos falsos que devolvem `{ error }`; importar o módulo não chama o `supabase status`).
- Co-location não é usada: testes ficam em `tests/`, separados do código (`scripts/`, e no futuro `src/`).

## Test Structure

**Arquivo pgTAP (modelo: `supabase/tests/database/73_ataque_ingrediente.test.sql`):**
```sql
-- Cabeçalho: o que é, o que prova, quais casos do CLAUDE.md cobre, armadilhas.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);                       -- número exato de asserções; errado = falha

-- 1) preparação como postgres (BYPASSRLS): usuárias, vínculos e alvos criados PELO TESTE
select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-0000-0000-0000-000000000001');

-- 2) controle positivo: o que DEVE passar passa (prova que o negativo não é falso)
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select is((select count(*)::int from public.ingrediente where confeitaria_id = '...00a'), 15,
  'controle: Ana vê os 15 ingredientes da A (14 do seed + o alvo)');

-- 3) ataque: o que NÃO pode acontecer, com a SQLSTATE e a mensagem esperadas
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('...00b', 'x', 'g') $$, '42501', null, 'ataque: Ana grava na B');

select * from finish();
rollback;                              -- nada persiste
```

**Estrutura real do arquivo:** `begin;` → `create extension` → `select plan(N);` → preparo → controle positivo → ataques → `select * from finish();` → `rollback;`.
O `rollback` garante que o seed volta intacto para o próximo arquivo.

**Arquivo Vitest (modelo: `tests/integracao/acesso-logado.test.ts`):**
```ts
const admin = clienteAdmin();          // service_role: só preparo e conferência
let ana: SupabaseClient;

beforeAll(async () => { /* cria usuária descartável, vínculo, login real */ });
afterAll(async () => {                // limpar() lança se algum passo falhar (IN-02); vínculo antes da usuária (FK RESTRICT)
  await limpar([
    idAna ? ['vínculo da Ana', () => admin.from('membro').delete().eq('user_id', idAna)] : null,
    idAna ? ['usuária Ana', () => admin.auth.admin.deleteUser(idAna)] : null,
  ]);
});

describe('Ana (dona da A) logada pela API real', () => {
  it('lê os 14 ingredientes da A e nenhum da B', async () => {
    const todos = await ana.from('ingrediente').select('confeitaria_id');
    expect(todos.error).toBeNull();
    expect(todos.data).toHaveLength(14);
  });
});
```

**Padrões observados:**
- `describe.each(personas)('$nome', ({ semPrivilegio, cliente }) => ...)`: a mesma bateria roda para visitante e para
  autenticada sem vínculo (`tests/integracao/acesso-sem-vinculo.test.ts`).
- `beforeAll` cria o que o teste precisa; `afterAll` remove com `limpar()` (filhos antes dos pais). Nenhum teste depende da
  ordem de arquivos (só da ordem declarada dentro do arquivo). Resíduo silencioso não acontece mais: a limpeza que falha
  derruba o próprio arquivo, e não a contagem de outro teste.
- Pré-condição explícita: `describe('pré-condição: há dados em todas as relações ...')` confirma que o seed existe antes
  de afirmar "não vê nada" (senão a asserção passaria vazia).
- Foto antes/depois: `describe('depois de todos os ataques')` relê as tabelas com `service_role` e confere que nada mudou.

## Helpers de usuária (banco)

Arquivo: `supabase/tests/database/000-setup.sql`. Schema `tests` existe **só no banco de teste**; nunca em migration
(migration vai para produção).

| Helper | O que faz |
|---|---|
| `tests.criar_usuaria(email, id default gen_random_uuid())` | Insere linha em `auth.users` (só o necessário; **sem senha nem hash**). Serve de id para o RLS (`auth.uid()`). |
| `tests.autenticar_como(id)` | Grava o JWT (`sub`, `role`) em `request.jwt.claims` com `set_config(..., true)` e faz `set local role authenticated`. É o que o PostgREST faz a cada requisição. |
| `tests.sair()` | `reset role` e limpa as claims: volta a ser `postgres` para conferir o resultado "por fora" do RLS. |

Uso típico:
```sql
select tests.criar_usuaria('bia@exemplo.test', 'bbbbbbbb-0000-0000-0000-000000000001');
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001');
-- ... ataque como Bia ...
select tests.sair();
-- ... conferência como postgres ...
```

Por que o DDL fica **fora** do `begin ... rollback` no `000-setup.sql`: DDL é transacional, e um `create` dentro de
transação some no rollback. Fora dela, o schema persiste para os arquivos seguintes.

Usuárias são sempre criadas pelo **teste** dentro do seu próprio `begin ... rollback`. Usuárias fixas com id
`aaaaaaaa-0000-...-0001` (Ana), `bbbbbbbb-...` (Bia), `cccccccc-...` (Caio), mesmo id em todos os arquivos, sem colisão porque cada um faz rollback.

## Test Types

**Caminho feliz:** controle positivo. Ex.: `Ana edita nome ... do alvo da A` (`73_ataque_ingrediente`). Prova que o
negativo não é falso.

**Entradas ruins (pgTAP):** `00_dominios` (negativo, zero, `NaN`, `Infinity`, gigante, texto). Cada tabela
tem seu arquivo `10`–`18` com entradas ruins de cada coluna. Ex.: `supabase/tests/database/75_ataque_ingrediente_preco.test.sql`
prova `preco_embalagem = -1`, `qtd_embalagem = 0`, `qtd_embalagem = 'NaN'`.

**Caso 13 (nome invisível):** `'Ovo' + U+200B` precisa ser barrado pelo domínio `nome_curto` (SQLSTATE 23514), não pelo índice
único. Ex. em `73_ataque_ingrediente.test.sql`:
```sql
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('...00a', U&'Ovo\200B', 'un') $$,
  '23514', null, 'caso 13: Ana não cria "Ovo" + espaço de largura zero (recusado na entrada, antes do índice único)');
```

**Domínio `nome_curto` (Fase 2.1, `00_dominios`):** as asserções conferem a mensagem exata com o nome da constraint
(`value for domain nome_curto violates check constraint "nome_curto_permitidos"`), não só a SQLSTATE: NFD cai em `nome_curto_nfc`,
invisíveis e emoji em `nome_curto_permitidos`, espaço duplo em `nome_curto_sem_espaco_duplo` (IN-01). Os code points são escritos
como escape (`U&'Ovo\2003'` no SQL, `'Ovo\u2003'` no TS), nunca colados (WR-01).

**Datas finitas (`18_vigente_desde`, `19_arquivado_em`):** `±infinity` recusado para `postgres`, `service_role` e a dona, com a
mensagem exata; teto de 1 ano só para a dona, com fronteira exata (`now()` é o mesmo dentro da transação); catálogo confere que a
constraint existe e está validada (`convalidated = true`, IN-03). O `19` também caracteriza o que continua aceito (data finita
antiga, 1970), para ninguém achar que está barrado.

**Ataque (A x B):** a Bia (dona da B) tenta ler, mover ou editar dado da A. Cada ataque tem controle positivo do mesmo
comando feito pela dona certa.

**Meta-testes de catálogo:** `01_estrutura`, `71_grants`, `72_policies` perguntam ao catálogo do Postgres
(`pg_class`, `pg_policies`, `has_column_privilege`, `has_function_privilege`), não a uma tabela específica. Pegam também
tabelas que ainda não existem. Cada um tem asserção de universo não vazio (`cmp_ok(..., '>=', 15, 'controle: ...')`).
Ex.: `supabase/tests/database/71_grants.test.sql` conta relações de `public` antes de afirmar que anon não tem nenhum privilégio.

**Integração no banco (`65_integracao`):** muda um preço de ingrediente e confere o efeito em cascata
(`ingrediente_preco → v_ingrediente_custo_atual → v_receita_custo → v_produto_preco`). Fotografia com tabela temporária
(`create temp table antes_receita as ...`) antes da mudança; some no rollback.

**Integração pela API (`tests/integracao/`):**
- `acesso-logado.test.ts`: controle positivo pela API real (login de verdade, Kong → PostgREST → Postgres com RLS), mais os
  describes da Fase 2.1: B3 (nome fora da lista e espaço duplo, 23514 com o nome da constraint), B5 (`infinity`, ano 294276 e
  13 meses recusados; 11 meses aceito), N5 (par `'`/`’`, 23505 `ingrediente_nome_unico_ativo`) e C1 (`arquivado_em = infinity`,
  23514 `ingrediente_arquivado_em_finito`; arquivar e desarquivar como controle).
- `acesso-sem-vinculo.test.ts`: visitante e autenticada sem vínculo. Tem `describe.each` de personas, inclusive o teste de
  registro de correção de preço (`42501` para INSERT/UPDATE/DELETE).
- `configuracao.test.ts`: prova o `supabase/config.toml` por HTTP (`/auth/v1/settings` com `disable_signup = true`, política de
  senha de 72 bytes UTF-8, `/graphql/v1` não responde 200).

**Unidade (Vitest):** `tests/unidade/limpar.test.ts`: ordem dos passos, `null` ignorado, lança citando passo e mensagem,
tenta todos depois de uma falha, lança quando a promessa rejeita. `tests/unidade/verificar-licencas.test.ts`: `it.each` de licenças compatíveis e incompatíveis,
expressões SPDX (`OR`, `AND`, parênteses, `WITH`), entradas ruins (licença desconhecida, formato errado), e varredura de
projeto falso gerado em `mkdtempSync(join(tmpdir(), ...))` com limpeza em `afterEach`.

**E2E:** não usado (Playwright na Fase 6).

## Mocking

**Regra: não mocke o banco.** Integração e ataque rodam contra o Supabase local real. Mock de RLS prova o mock, não a política.

**Banco:** troca de papel real, não simulada: `tests.autenticar_como` (role `authenticated` + claims).
Fora de helper: `set local role anon` e `set local request.jwt.claims = '{"sub": "...", "role": "authenticated"}'` (ver `70_acesso`).

**API:** a usuária é real (`admin.auth.admin.createUser` + `signInWithPassword`), com a chave `anon`. `service_role` só no
preparo e na conferência (`clienteAdmin()`), nunca como cliente do "ataque".

**O que mockar:** nada do banco. Para a checagem de licença, o projeto falso em disco (pasta temporária) faz o papel do mock.

**O que NÃO mockar:** RLS, grants, triggers, constraints, views, FK. São o que está sendo testado.

## Fixtures and Factories

**Seed (`supabase/seed.sql`, 186 linhas):**
- Confeitaria A (`00000000-0000-0000-0000-00000000000a`), planilha v1 ("Minha Confeitaria"): 14 ingredientes e 6 produtos
  (conferido por `tests/integracao/acesso-logado.test.ts`).
- Confeitaria B (`...00b`): isolamento; tem "Ovo" com o mesmo nome do da A (testa o índice único por confeitaria).
- O seed é o gabarito: `60_gabarito` confere os números da seção 3 e 9 do `Claude-Outputs/ESCOPO.md`. Se um número não
  bater, a fórmula está errada, não o teste.

**Alvos de ataque: criados pelo teste, nunca do seed.**
Um UPDATE de nome num ingrediente do seed bate no índice único, e um DELETE bate na FK `RESTRICT`. O ataque "falharia" por
constraint, não por segurança. Crie um alvo sem dependentes:
```sql
insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('7a000000-0000-0000-0000-000000000001', '...00a', 'Alvo da A', 'g');
```
Vitest faz o mesmo com `admin.from('produto').insert({...}).select('id').single()` e apaga no `afterAll`.

**Dados de teste:**
- E-mails: sempre `@exemplo.test` (domínio reservado, descartável).
- Senha: gerada com `randomBytes(18).toString('base64url')`, nunca escrita em arquivo ou log. Teste de política usa só `a` e `é` repetidos.
- Ids: UUIDs fixos e legíveis (`aaaaaaaa-0000-...`) só em pgTAP, dentro de transação com rollback.

**Localização:** o seed em `supabase/seed.sql`; helpers de banco em `supabase/tests/database/000-setup.sql`; helpers de API em `tests/integracao/ambiente.ts`.

## Coverage

**Requisito:** sem percentual mínimo automático. Critério do projeto: todo caso de abuso do `CLAUDE.md` tem teste, mais os meta-testes.
Coverage automático (`npm run test:cobertura`) mede só o código TS/JS (`scripts/`, e `src/` no futuro). SQL não entra na métrica.

**Último número registrado:** em `02-09-SUMMARY.md` (linha 58): 82,14% instruções, 89,23% ramos, 71,42% funções, 85,71% linhas,
sobre `scripts/verificar-licencas.mjs`.

**Ver cobertura:**
```bash
npm run test:cobertura              # relatório texto no terminal; json-summary em coverage/
```

**Cobertura de caso de abuso (o que vale):** tabela de mutações dos casos 1 a 15 e dos achados A1 a A10 em `02-09-SUMMARY.md` (seção "Mutações consolidadas"); da Fase 2.1, M1 a M9 em `02.1-01-SUMMARY.md` e M10 a M17 em `02.1-04-SUMMARY.md`.

**Fora da cobertura automática:** `tests/integracao/ambiente.ts` (inclusive o `limpar()`) não entra no `include` da cobertura
(`scripts/**/*.mjs` e `src/**/*.ts`); o `limpar()` é provado pelos 5 testes de unidade e pela mutação M14.

## Mutação: prova que o teste de ataque é verdadeiro

Regra do `CLAUDE.md` (Testes, nível 4): todo teste de ataque é **validado por mutação**.
1. Abra o furo de propósito no banco local (ex.: `drop policy membro_select_proprio`, `grant update (confeitaria_id)` em
   ingrediente, `enable_signup = true` no `config.toml` + restart, `drop constraint ingrediente_preco_ingrediente_fk`).
2. Rode o teste: tem que ficar **vermelho**.
3. Desfaça com `npx supabase db reset` (só local).

Teste que não fica vermelho com o furo aberto não prova nada. Registre cada mutação no relatório (`Claude-Outputs/NNN-*.md`) com
o furo, o arquivo/teste e "visto vermelho: sim".

Meta-teste de catálogo também tem mutação própria (`Mutação manual para provar que um meta-teste falha de verdade`).

## Armadilhas de teste (leia antes de escrever)

Fonte: `CLAUDE.md`, seção "Armadilhas conhecidas". Os pontos que valem para teste:

1. **Trigger BEFORE roda antes do `WITH CHECK` do RLS.** Um ataque com dado que o trigger recusa é barrado pelo trigger
   e "passa" pelo motivo errado. O payload do ataque usa dado **válido para as outras camadas**, e o teste confere a
   **mensagem** do erro. A SQLSTATE 42501 é igual para GRANT, policy e trigger de imutabilidade: `throws_ok(..., '42501', null, ...)`
   não basta; confira a mensagem ou o `errmsg` (ver `75_ataque_ingrediente_preco.test.sql`, cabeçalho: "por que os `throws_ok` conferem a MENSAGEM").
2. **UPDATE/DELETE que o RLS esconde não dão erro.** Afetam 0 linhas. Para provar "não alterou", volte a ser `postgres`
   (`tests.sair()`) e releia o valor (`with x as (update ... returning 1) select count(*)` comparado a 0).
3. **Nunca corrigir preço em Vitest.** Cada correção de `qtd_embalagem`/`preco_embalagem` grava uma linha imutável em
   `ingrediente_preco_correcao` que nenhum `afterAll` consegue limpar (nem `DELETE` como admin passa pelo trigger). O ataque
   de correção de preço fica no pgTAP (`75_ataque_ingrediente_preco.test.sql`), que dá rollback.
   Conferência depois de `npm test`: a contagem de `ingrediente_preco_correcao` deve ser `0`.
4. **Alvo do ataque é criado pelo teste**, não do seed (ver Fixtures).
5. **`db reset` apaga o schema `tests`.** Depois dele, rode `npx supabase test db` completa antes de um arquivo isolado.
6. **Mudar `supabase/config.toml` exige `npx supabase stop && npx supabase start`.** `db reset` recria o banco, não os containers
   (Auth, API). O teste HTTP de `configuracao.test.ts` só prova o valor novo depois do reinício.
7. **Senha: teto de 72 bytes UTF-8** (bcrypt). Teste que gera senha não passa do limite. A letra `é` ocupa 2 bytes.
8. **Testes de grant:** só `revoke all` + grants por coluna na migration. Grant de tabela inteira esquecido passa despercebido
   sem o meta-teste `71_grants`/`72_policies`.
9. **Tabela, view e função nova nascem sem privilégio** (default privileges revogados na migration `grants_base`). Precisam de grant
   explícito e policy de SELECT `to authenticated`. Os meta-testes `71`/`72`/`78` reprovam o que ficar de fora.
   Roteiro de conferência na nuvem: `infra/producao/conferir-grants-nuvem.sql` (roda antes do primeiro deploy, onde os default privileges são os do Supabase).
10. **Índice único parcial com arquivados:** desarquivar pode falhar (23505) se já houver um ativo com o mesmo nome. Teste esse caminho com alvo criado pelo teste.
    Desde a Fase 2.1 (N5), `’`/`'` e `–`/`-` contam como o mesmo nome também ao desarquivar.
11. **Só `custo_fixo` não arquiva** (o nome é único sempre). Não espere `arquivado_em` nele.
12. **Constraints do domínio são conferidas em ordem alfabética** (`nome_curto_check` → `nfc` → `permitidos` → `sem_espaco_duplo` →
    `sem_invisiveis`), e a mensagem cita só a primeira que falhou. A `nome_curto_sem_invisiveis` é redundante e não fica vermelha
    sozinha numa mutação. Constraint nova muda a ordem: conferir os testes que citam a mensagem.
13. **O domínio é conferido antes de trigger e RLS.** Ataque de outra confeitaria com nome inválido recebe 23514 do domínio, não
    42501: o payload do teste de RLS usa nome válido. Mesma ideia para datas: a tentativa da Bia em `19_arquivado_em` usa `now()`,
    para só o RLS barrar.
14. **Mutação de RLS em UPDATE precisa abrir também o SELECT:** um UPDATE com `WHERE` passa pelas policies de SELECT, então abrir
    só a de UPDATE não deixa o teste vermelho (M17 do `02.1-04-SUMMARY.md`).
15. **Limpeza nunca ignora `{ error }`:** o supabase-js não lança quando um delete é recusado. Use `limpar()` (IN-02).
16. **Caractere invisível nunca colado** em teste ou documento: escreva o escape (`U&'\2003'`, `'\u2003'`) ou o texto `U+2003` (WR-01).

## Common Patterns

**Erro esperado (pgTAP):**
```sql
select throws_ok($$ update public.ingrediente_preco set preco_embalagem = -1 where id = '...' $$,
  '23514', null, 'preço negativo recusado pelo domínio');
```
Quando a mensagem importa (trigger ou GRANT), passe o trecho esperado no 3º argumento.

**"Não vê" sem erro (pgTAP):**
```sql
select is((select count(*)::int from public.ingrediente where confeitaria_id = '...00b'), 0,
  'controle: Ana não vê nenhum ingrediente da B');
```

**Erro esperado (Vitest):**
```ts
const r = await cliente.from('produto').insert({ ... });
expect(r.error).not.toBeNull();
expect(r.error?.code).toBe('42501');   // conferir o código; nunca só "houve erro"
```

**Async (Vitest):** `beforeAll`/`afterAll` com `async`; `await` em toda chamada do supabase-js; checagem `error` antes de `data`.

**Foto antes/depois (pgTAP):**
```sql
create temp table antes_produto as select ... from public.v_produto_preco where ...;
-- ... mudança ...
select results_eq($$ select ... $$, $$ values (...) $$, 'mensagem');
```

**Preparo com service_role (Vitest):**
```ts
const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
```

## Ao criar um teste novo (checklist)

1. Pergunte: qual caso do `CLAUDE.md` ou qual regra da tabela de testes este cobre?
2. Escolha a faixa certa (unidade → integração → ataque). Toda tarefa tem pelo menos um de integração (banco ou API).
3. Escreva o cabeçalho (o que prova, por que existe, armadilhas).
4. Crie o alvo e as usuárias **dentro** do teste; nada fixo do seed para ataque.
5. Controle positivo antes do negativo.
6. Negativo: conferir a SQLSTATE **e** a mensagem (pgTAP) ou o `error` (Vitest).
7. Rode a mutação do furo correspondente e confirme que ficou vermelho. Registre no relatório.
8. Rode a suíte inteira (`npm test`) ao fim da tarefa, não só o arquivo novo.

---

*Testing analysis: 2026-12-03; atualização incremental: 2026-12-04*
