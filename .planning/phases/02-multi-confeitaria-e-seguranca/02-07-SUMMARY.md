---
phase: 02-multi-confeitaria-e-seguranca
plan: 07
subsystem: database
tags: [postgres, unicode, nfc, domain, supabase-auth, config-toml, graphql, vitest, pgtap]

requires:
  - phase: 02-multi-confeitaria-e-seguranca
    provides: domínio nome_curto (Fase 1), grants/policies (02-04/05), registro imutável (02-06)
provides:
  - migration nome_curto_unicode (constraints nome_curto_nfc e nome_curto_sem_invisiveis no domínio)
  - config.toml revisado (cadastro fechado, senha 12, reautenticação, GraphQL fora, serviços sem uso desligados, motivo comentado em cada serviço ligado)
  - tests/integracao/configuracao.test.ts (12 testes HTTP/arquivo) e acesso-logado.test.ts (3 testes, controle positivo)
  - 00_dominios (47 asserções) e 73_ataque_ingrediente (25) estendidos
affects: [02-08, 02-09, fase-3-deploy, fase-5-email]

actuals:
  tokens: 55000
  tasks: 2
  commits: 2
plan_head_before: ea522e5f626ea60d0d10c8b318ce18c3321f0d9c
plan_head_after: 9b06bb4ea8f2a138a01e6feb95bbe13da43759c6

tech-stack:
  added: []
  patterns:
    - "Regra de texto no DOMÍNIO (alter domain add constraint) vale para toda coluna do tipo de uma vez e confere os dados existentes"
    - "Literais Unicode sempre em U&'\\XXXX': o invisível nunca é colado no arquivo"
    - "Configuração provada por HTTP (settings, signup, graphql) e por contagem de UMA variável do container, sem imprimir o ambiente"

key-files:
  created:
    - supabase/migrations/20261203154407_nome_curto_unicode.sql
    - tests/integracao/configuracao.test.ts
    - tests/integracao/acesso-logado.test.ts
  modified:
    - supabase/tests/database/00_dominios.test.sql
    - supabase/tests/database/73_ataque_ingrediente.test.sql
    - supabase/config.toml

key-decisions:
  - "U+00AD, U+2800 e U+3164 recusados além da faixa da D13 (ajustes de 2026-12-02 e 2026-12-03, já aprovados); NBSP continua aceito e caracterizado em teste"
  - "Política de senha provada por admin.createUser (suposição A4 do RESEARCH confirmada: o admin também respeita minimum_password_length)"
  - "Gate D14 vira teste Vitest além do awk do plano: o CI e o Lukas pegam serviço ligado sem motivo"

patterns-established:
  - "Mudou o config.toml: npx supabase stop && npx supabase start (o db reset não recria containers), depois db reset e conferir containers saudáveis"

requirements-completed: [SEC-08, SEC-09, SEC-AUD-01]

coverage:
  - id: D13-nome-unicode
    description: "Nome em NFD ou com caractere invisível (U+00AD, 200B-200F, 2028-202F, 2060-206F, 2800, 3164, FEFF) é recusado com 23514; NFC, acento, emoji, U+2010, U+2801 e NBSP são aceitos"
    requirement: "SEC-08"
    verification:
      - kind: integration
        ref: "supabase/tests/database/00_dominios.test.sql"
        status: pass
      - kind: integration
        ref: "supabase/tests/database/73_ataque_ingrediente.test.sql#caso 13"
        status: pass
    human_judgment: false
  - id: D8-cadastro-fechado
    description: "disable_signup = true em /auth/v1/settings e signUp pela chave anon recusado (422 signup_disabled), sem criar usuária"
    requirement: "SEC-09"
    verification:
      - kind: integration
        ref: "tests/integracao/configuracao.test.ts#cadastro público fechado"
        status: pass
    human_judgment: false
  - id: D9-senha
    description: "Senha de 11 caracteres recusada e 12 aceita; 73 bytes recusada e 72 aceita; 37 'é' (74 bytes) recusada e 36 (72 bytes) aceita; reautenticação ligada no container de Auth"
    requirement: "SEC-09"
    verification:
      - kind: integration
        ref: "tests/integracao/configuracao.test.ts#política de senha e troca de senha"
        status: pass
    human_judgment: false
  - id: D14-superficie
    description: "/graphql/v1 responde 406 (PGRST106), local_smtp/s3_protocol/vector desligados, cada enabled = true com 'Ligado (D14):' na linha de cima"
    requirement: "SEC-AUD-01"
    verification:
      - kind: integration
        ref: "tests/integracao/configuracao.test.ts#GraphQL fora da API e config.toml"
        status: pass
    human_judgment: false

duration: 45min
completed: 2026-12-03
status: complete
---

# Phase 2 Plan 07: Unicode no nome e configuração do Auth Summary

**O nome único deixa de ser burlado por acento decomposto ou caractere invisível (duas constraints no domínio `nome_curto`, valendo para todas as tabelas), e o `config.toml` fecha o cadastro público, exige senha de 12 caracteres (teto de 72 bytes), reautenticação para trocar senha, tira o GraphQL da API e desliga serviços sem uso, tudo provado por HTTP contra o Supabase local recriado.**

## Performance

- **Duração:** cerca de 45 min
- **Tarefas:** 2
- **Arquivos:** 3 criados, 3 alterados

## Accomplishments

- Migration `20261203154407_nome_curto_unicode.sql`: `nome_curto_nfc check (value is nfc normalized)` e `nome_curto_sem_invisiveis check (value !~ U&'[\00AD\200B-\200F\2028-\202F\2060-\206F\2800\3164\FEFF]')`. Cabeçalho em PT-BR explica code point, UTF-8, NFC x NFD, por que `lower(nome)` do índice único não pega a diferença, cada faixa, por que o NBSP fica de fora e como `alter domain ... add constraint` age em todas as colunas e valida o que já existe. Banco confirmado em UTF8 (`show server_encoding`). O seed passou sem ajuste (nenhum nome em NFD).
- `00_dominios` (30 para 47 asserções): NFD recusado, NFC aceito, 10 pontos da faixa um a um (no meio do nome), aceitos de propósito (emoji U+1F600, U+2010, U+2801), NBSP caracterizado como aceito, e as 2 constraints no catálogo (`pg_constraint.contypid`).
- `73_ataque_ingrediente` (23 para 25): caso 13 ("Ovo" + U+200B recusado com **23514** e não 23505, ou seja, na entrada, antes do índice único) com controle positivo ("Ovo caipira" aceito).
- `config.toml`: `[api] schemas = ["public"]`, `enable_signup = false`, `minimum_password_length = 12`, `secure_password_change = true`, `local_smtp`, `storage.s3_protocol` e `storage.vector` desligados, e `# Ligado (D14): <motivo>` em cada um dos 7 `enabled = true` que restam.
- `configuracao.test.ts` (12 testes) e `acesso-logado.test.ts` (3 testes, controle positivo: Ana logada lê 14 ingredientes e 6 produtos da A, nada da B, produto da B por id volta vazio).
- Contagens finais: pgTAP `Files=25, Tests=655, Result: PASS` (eram 636); Vitest `4 files, 197 passed` (eram 182).

## Task Commits

1. **Tarefa 1: nome_curto em NFC e sem invisíveis (D13, A9)** - `d87e74f` (feat)
2. **Tarefa 2: config.toml (D8, D9, D14) e testes HTTP** - `9b06bb4` (feat)

**Plan metadata:** não commitado (`commit_docs: false`; skipped (commit_docs disabled)).

## RED (saída vermelha sanitizada)

**Tarefa 1** (testes novos, sem a migration): falha pelo motivo certo, o banco aceita o que deveria recusar.

```
00_dominios: Failed 12/47  testes 31 (NFD aceito), 33-42 (os 10 invisíveis aceitos), 47 (constraints não existem)
73_ataque:   Failed 1/25   teste 5 (caso 13: "Ovo" + U+200B aceito)
Controles verdes: NFC, emoji, U+2010, U+2801, NBSP, "Ovo caipira".
```

**Tarefa 2** (`configuracao.test.ts` com o `config.toml` antigo): 7 de 12 falham pelo motivo certo.

```
disable_signup: expected false to be true
signUp pela chave anon: expected null not to be null  (cadastro passou)
11 caracteres: expected null not to be null            (senha de 11 aceita)
reautenticação: expected +0 to be 1                    (variável ausente no container)
POST /graphql/v1: expected 200 not to be 200
"Ligado (D14)": 10 linhas "enabled = true" sem motivo
local_smtp/s3/vector: ainda enabled = true
```

`acesso-logado.test.ts` passou de primeira (3/3), como esperado de controle positivo.

## Mutações (furo aberto no ambiente local, teste vermelho, ambiente restaurado)

| # | Furo | Testes que ficaram `not ok`/`×` | Desfeito |
|---|------|----------------------------------|----------|
| T1-1 | `alter domain public.nome_curto drop constraint nome_curto_nfc` | 00: #31 (NFD recusado) e #47 (catálogo) | `db reset` |
| T1-2 | `alter domain public.nome_curto drop constraint nome_curto_sem_invisiveis` | 00: #33 a #42 (os 10 invisíveis) e #47; 73: #5 (caso 13) | `db reset` |
| T2-1 | `enable_signup = true` no config.toml + `stop`/`start` | Vitest: `GET /auth/v1/settings informa disable_signup = true` e `signUp pela chave anon é recusado e não cria usuária` (as outras 10 seguiram verdes) | config revertido, `stop`/`start`, `db reset`, 12/12 verdes |

Depois de cada furo de domínio: `npx supabase db reset` e suíte verde (`Files=25, Tests=655, PASS`).

## Observações do ambiente local (para o Lukas e para o 02-08)

- **signUp pela anon:** HTTP 422, `error_code = signup_disabled`.
- **GET /auth/v1/settings:** `disable_signup = True`.
- **POST /graphql/v1 (anon):** HTTP **406**, `PGRST106`, "Only the following schemas are exposed: public" (suposição A5 confirmada: 406 e não 404).
- **Senha de 11 caracteres via admin.createUser:** HTTP 422, `weak_password` ("at least 12 characters"). **Caminho usado para provar a política de senha: `admin.createUser`** (suposição A4 verdadeira; não precisou do plano B com `updateUser`).
- **Senha de 73 caracteres:** HTTP 400, `validation_failed` ("Password cannot be longer than 72 characters"). Apesar da mensagem falar em "caracteres", o teste de 37 "é" (37 letras, 74 bytes) é recusado e 36 "é" (72 bytes) é aceito: o teto conta bytes.
- **Reautenticação:** a variável `GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_REAUTHENTICATION=true` existe no container de Auth (contagem = 1, conferida só com `grep -c` e, no teste, por contagem em JS sem imprimir o ambiente).
- **Registro do `stop`/`start`:** foram 4 ciclos `npx supabase stop` (backup ligado, sem `--no-backup`) e `npx supabase start` (um para aplicar o config, um para corrigir a posição dos comentários de `enabled = false`, dois da mutação). Depois de cada um, `db reset` e conferência dos containers (`db`, `rest`, `auth`, `kong`, `studio`, `pg_meta` saudáveis). Stack deixada rodando. Por quê: o `db reset` só recria o banco, não os containers; sem `stop`/`start` o Auth continuaria com a configuração antiga e o teste passaria ou falharia por motivo errado.
- No fim, `ingrediente_preco_correcao` tem 0 linhas e `auth.users` tem 0 linhas (os testes limpam o que criam).

## Decisions Made

- Conceito para estudo: **normalização Unicode**. O mesmo texto visual pode ter bytes diferentes (NFC x NFD); para o nome único valer, só uma forma é aceita, e a recusa acontece no domínio, antes do índice.
- Conceito para estudo: **constraint de domínio** (`alter domain ... add constraint`) vale para todas as colunas do tipo e valida os dados existentes: uma regra, vários lugares.
- Conceito para estudo: **configuração também é superfície de ataque**: cadastro aberto, GraphQL exposto e serviços sem uso são portas. O gate "Ligado (D14)" obriga a escrever o motivo de cada porta aberta.
- Conceito para estudo: **bcrypt corta em 72 bytes**, e bytes não são letras (acento ocupa 2). Por isso o teto é testado em bytes UTF-8.

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug de posição] comentários entre o cabeçalho de seção e `enabled = false`**
- **Found during:** Tarefa 2, primeira execução com o config novo
- **Issue:** os comentários "Desligado (D14)" estavam entre `[local_smtp]` (e as outras duas seções) e `enabled = false`; o teste e o critério de aceite (`grep -A1 ... '^enabled = false'`) exigem a linha logo abaixo do cabeçalho.
- **Fix:** comentários movidos para ANTES do cabeçalho de cada seção.
- **Files modified:** supabase/config.toml
- **Committed in:** 9b06bb4

**2. [Rule 1 - Bug no config] comentário "Ligado (D14)" de `[experimental.pgdelta]` em duas linhas**
- **Found during:** Tarefa 2, gate `awk`
- **Issue:** o motivo ocupava duas linhas e a palavra "Ligado (D14):" ficava na de cima; o gate confere a linha imediatamente acima de `enabled = true`.
- **Fix:** o motivo em duas linhas, com "Ligado (D14):" na de baixo.
- **Committed in:** 9b06bb4

### Desvios menores e de processo

- **Teste extra além do plano:** o gate D14 também virou teste Vitest (`configuracao.test.ts`, 2 testes: cada `enabled = true` com motivo, e as 3 seções desligadas), para o CI vigiar o que o `awk` do plano só roda à mão. Não afrouxa nada.
- **`acesso-logado.test.ts`:** o produto da B é criado pelo teste (receita da B do seed) e removido no afterAll, como o plano pedia; a service_role só aparece no preparo e no teste.
- **RED sem commit próprio** (CLAUDE.md proíbe commit com `npm test` vermelho): o "TDD Gate Compliance" do GSD pode acusar, é intencional. Tipo de commit `feat(02-07)` nas duas tarefas. SUMMARY, STATE e ROADMAP não commitados (`commit_docs: false`).
- **Mutação:** o plano pedia 2 furos de domínio e 1 de configuração; foram feitos os 3, cada um visto vermelho.
- **Segredo na tela:** o `npx supabase start` imprime no terminal as chaves padrão públicas do Supabase local; não foram copiadas para nenhum arquivo nem para este relatório.

**Total de desvios:** 2 correções de posição de comentário, 1 teste extra, 3 de processo.
**Impacto no plano:** nenhum teste foi afrouxado; nenhuma decisão aprovada (D1 a D16, OQ*) foi alterada.

## Issues Encountered

- O ambiente da mutação T1 precisou de `bash -c` (o zsh não separa palavras de uma variável com o comando); a primeira tentativa rodou vazia e foi refeita, sem efeito no banco.
- `config.toml` mudou: quem recriar o stack em outra máquina (ou o CI) já sobe com a configuração nova; o CI usa o `config.toml` do commit. `config push` para a nuvem NÃO foi feito (só com pedido do Lukas; entra no checklist do 02-08).

## Known Stubs

Nenhum stub, TODO ou dado placeholder.

## Threat Flags

Nenhuma superfície nova fora do `<threat_model>`; ao contrário, o plano reduz superfície. T-02-34 (Unicode): T1-1 e T1-2. T-02-35 (contas em massa): T2-1. T-02-36 (senha): testes de fronteira e variável de reautenticação. T-02-37 (GraphQL e serviços): 406 observado e gate "Ligado (D14)". T-02-38 (segredos do container): a conferência só conta uma variável, sem imprimir o ambiente.

## User Setup Required

None - nada executado contra Supabase Cloud. Pendência para o 02-08/deploy: aplicar a configuração equivalente na nuvem (cadastro fechado, senha 12, reautenticação) por `config push` ou painel, e conferir `server_encoding = UTF8` lá; só com pedido do Lukas.

## Next Phase Readiness

- Pronto para o `02-08`: critério 5 do ROADMAP (cadastro fechado, senha 12 com teto de 72 bytes, GraphQL desligado) e A9 provados; casos 13 e 14 cobertos.
- Pontos a lembrar:
  - O `local_smtp` está desligado: a Fase 3/5, quando precisar de convite ou recuperação de senha por e-mail, volta a ligá-lo (e o gate pede o motivo).
  - Com `enable_signup = false`, toda usuária nova nasce por `admin.createUser` ou pelo Studio (convite); o app não cria conta.
  - Mensagem de senha longa do Auth fala em "72 characters", mas o teto real é em bytes; a tela (Fase 4) precisa avisar e contar bytes UTF-8.
  - O front deve normalizar nomes com `normalize('NFC')` antes de enviar, senão a dona verá 23514 em nome decomposto colado de outro programa.
  - Nenhum Vitest pode corrigir preço (registro imutável) e `ingrediente_preco` lançado pela dona precisa de `vigente_desde` futuro ou até 1 dia atrás (carry-over do 02-06 segue valendo).
- Comandos para o Lukas conferir sozinho: `npx supabase db reset && npx supabase test db` (espera `Files=25, Tests=655, Result: PASS`), `npm run test:js` (`197 passed`), `grep -c 'Ligado (D14):' supabase/config.toml` (espera 7) e `grep '^enable_signup' supabase/config.toml` (espera `false`).

## Self-Check: PASSED

- Arquivos existem: `20261203154407_nome_curto_unicode.sql`, `configuracao.test.ts`, `acesso-logado.test.ts`.
- Commits `d87e74f` e `9b06bb4` na branch `fase-2/multi-confeitaria`; `git rev-list --count ea522e5..HEAD` = 2.
- Critérios: `Files=25` com `Result: PASS`; `grep -ci "nfc normalized"` na migration = 3; `2800` na migration (4) e no 00 (2); `U&'` no 73 >= 1; `enable_signup = false`, `minimum_password_length = 12` e `secure_password_change = true` presentes; `graphql_public` fora de comentário = 0; `grep -A1 ... enabled = false` = 3; `Ligado (D14):` = 7 e o gate `awk` passa; variável de reautenticação = 1; 3 mutações registradas.

---
*Phase: 02-multi-confeitaria-e-seguranca*
*Completed: 2026-12-03*
