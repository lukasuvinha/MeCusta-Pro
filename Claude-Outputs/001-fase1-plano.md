# 001 — Fase 1: Fundação do banco — plano

> Data: 2026-12-01 · Status: **aprovado** com as recomendações D1–D12, exceto D8 (alterada pelo Lukas). Etapa B: T0 em andamento.

## 1. Objetivo

Criar, só com migrations versionadas, as tabelas de cadastro do MeCusta Pro (confeitaria, ingrediente +
histórico de preço, categoria, receita, composição, custo fixo, produto), as 4 views de cálculo, o `seed.sql`
que reproduz a planilha v1 e a suíte pgTAP que prova: (1) os números batem com a planilha, (2) entradas
ruins são recusadas pelo banco, (3) dados de confeitarias diferentes não se misturam e `anon`/`authenticated`
não leem nada. Fora desta fase: `membro`, policies, Auth, combos, desconto por quantidade, venda.

## 2. Ambiente encontrado (servidor, 2026-12-01)

| Item | Encontrado |
|---|---|
| Docker / Compose | 29.9.2 / v5.6.1 (usuário no grupo `docker`) |
| Node / npm | v22.22.1 / 9.2.0 |
| Portas do Supabase (54320–54329, 8083) | todas livres; nenhum container do servidor as usa |
| RAM | 7,1 GiB total, ~3,2 GiB disponível com os outros containers → desliguei serviços não usados |
| Disco | 32 GB livres |
| Supabase CLI | **3.2.0** fixo (devDependency, `--save-exact`). A 3.5.0 saiu hoje; preferi uma com 2 semanas de uso. `npm audit`: 0 vulnerabilidades |

Preparação feita (sem commit):
- Repositório git já existia (branch `master`, sem commits).
- `ESCOPO.md`, `DECISOES.md`, `ROADMAP.md`, `STATUS.md` estavam na raiz → **movidos** para `Claude-Outputs/`. `CLAUDE.md` ficou na raiz.
- `package.json` (`name: "mecusta-pro"`, scripts `db:*`), `.gitignore`, `npx supabase init`.
- `config.toml`: `project_id` corrigido de `MeCusta-Pro` (nome da pasta) para `mecusta-pro` (checklist item 4).
  Desligados `realtime`, `storage`, `edge_runtime`, `analytics` (comentados com o motivo). Ficam ligados:
  Postgres, API (PostgREST), Auth, Studio, Mailpit (e-mails de teste, útil na Fase 3).

**Rede (não verificado ainda — o Supabase não foi iniciado):** o `config.toml` não tem opção de "escutar só em
127.0.0.1". O Docker, por padrão, publica portas em `0.0.0.0` (todas as interfaces) e **passa por cima do UFW**.
Na prática: Studio (54323), API (54321) e Postgres (54322, usuário `postgres`/senha `postgres`, que são
padrões públicos) ficarão acessíveis **na LAN**, não na internet (não há port forwarding dessas portas).
Vou confirmar com `docker ps` no primeiro `supabase start`. Ver dúvida D8.

## 3. Modelo de dados

### 3.1 Diagrama

```mermaid
erDiagram
    confeitaria ||--o{ ingrediente : "tem"
    confeitaria ||--o{ categoria : "tem"
    confeitaria ||--o{ receita : "tem"
    confeitaria ||--o{ custo_fixo : "tem"
    confeitaria ||--o{ produto : "tem"
    ingrediente ||--o{ ingrediente_preco : "histórico de preço"
    categoria |o--o{ receita : "classifica"
    receita ||--o{ receita_ingrediente : "composição"
    ingrediente ||--o{ receita_ingrediente : "usado em"
    receita ||--o{ produto : "vira"

    confeitaria {
        uuid id PK
        text nome
        numeric markup_padrao
        numeric taxa_cartao
        int producao_mensal_estimada
        numeric meta_lucro_mensal
    }
    ingrediente {
        uuid id PK
        uuid confeitaria_id FK
        text nome
        text unidade "g | ml | un"
        text observacoes
        timestamptz arquivado_em
    }
    ingrediente_preco {
        uuid id PK
        uuid confeitaria_id FK
        uuid ingrediente_id FK "composta"
        numeric qtd_embalagem
        numeric preco_embalagem
        timestamptz vigente_desde
    }
    categoria {
        uuid id PK
        uuid confeitaria_id FK
        text nome
    }
    receita {
        uuid id PK
        uuid confeitaria_id FK
        uuid categoria_id FK "composta, opcional"
        text nome
        numeric massa_pronta_g
        numeric peso_por_doce_g
        int rendimento_informado
        timestamptz arquivado_em
    }
    receita_ingrediente {
        uuid confeitaria_id FK
        uuid receita_id PK "FK composta"
        uuid ingrediente_id PK "FK composta"
        numeric quantidade
    }
    custo_fixo {
        uuid id PK
        uuid confeitaria_id FK
        text nome
        numeric valor_mensal
        numeric percentual_confeitaria
    }
    produto {
        uuid id PK
        uuid confeitaria_id FK
        uuid receita_id FK "composta"
        text nome
        numeric custo_embalagem
        numeric custo_mao_de_obra
        numeric markup_desejado "nulo = padrão"
        numeric preco_praticado
        int unidades_por_caixa
        numeric desconto_caixa
        timestamptz arquivado_em
    }
```

### 3.2 Domínios (tipos com regra embutida)

Em vez de repetir o mesmo `check` em 20 colunas, crio **domínios**: um tipo novo = tipo base + regra.
Uma regra, um lugar; muda num lugar só.

| Domínio | Base | Regra | Usado em |
|---|---|---|---|
| `dinheiro` | `numeric(12,2)` | `>= 0` e `<> 'NaN'` | preços, custos, valor mensal, meta, desconto |
| `quantidade` | `numeric(12,3)` | `> 0` e `<> 'NaN'` | qtd na embalagem, qtd na receita, massa, peso |
| `fracao` | `numeric(5,4)` | `between 0 and 1` e `<> 'NaN'` | taxa do cartão, % da confeitaria |
| `markup` | `numeric(6,4)` | `between 0 and 10` e `<> 'NaN'` | markup padrão e desejado (0% a 1000%) |
| `nome_curto` | `text` | sem espaço nas pontas e `1..80` caracteres | todos os `nome` |
| `texto_longo` | `text` | `<= 500` caracteres | `observacoes` |

**Por que `<> 'NaN'`:** o `numeric` do Postgres aceita o valor especial `NaN` ("não é número"), e o Postgres
o ordena como **maior que qualquer número**. Então `check (preco >= 0)` **aceita** `'NaN'`. Sem essa
regra, um `NaN` entraria e contaminaria todos os cálculos (custo da receita = NaN). Está nos casos de abuso (item 5).

**Por que `numeric` e não `float`:** `float` guarda binário aproximado (0,1 + 0,2 = 0,30000000000000004).
`numeric` guarda decimal exato; dinheiro não pode perder centavos.

**Por que `numeric(12,2)`:** até R$ 9.999.999.999,99. O limite de precisão também barra valores "gigantes".
Observação: um preço digitado com 3 casas (4,999) é **arredondado na entrada** para 5,00 (arredonda para o centavo mais próximo). Isso é
arredondar o dado de entrada, não o cálculo, e é o comportamento esperado para dinheiro.

### 3.3 Colunas comuns

- `id uuid primary key default gen_random_uuid()` — ver D1.
- `confeitaria_id uuid not null references confeitaria(id) on delete restrict` — dona de cada linha.
- `unique (confeitaria_id, id)` em toda tabela que é referenciada. Parece redundante (o `id` já é único),
  mas é **obrigatório** para que outra tabela possa apontar para o par `(confeitaria_id, id)` — uma FK só
  pode referenciar colunas com `unique`/`primary key`.
- `criado_em timestamptz not null default now()` — auditoria básica.
- `arquivado_em timestamptz` (nulo = ativo) em `ingrediente`, `receita`, `produto` (como o ESCOPO pede).

### 3.4 Tabela por tabela

**`confeitaria`** (aba Início)
| Coluna | Tipo | Regra | Por quê |
|---|---|---|---|
| nome | `nome_curto` not null | | |
| markup_padrao | `markup` not null default 1 | 0 a 10 | 1 = 100%. **Não** é 0..1: markup passa de 100% (ver D2) |
| taxa_cartao | `fracao` not null default 0 | + `check (taxa_cartao < 1)` | preço no cartão = preço ÷ (1 − taxa): taxa 1 = divisão por zero |
| producao_mensal_estimada | `integer` not null | `> 0` | divisor do custo fixo por unidade (caso 6) |
| meta_lucro_mensal | `dinheiro` not null default 0 | | |

**`ingrediente`**
| Coluna | Tipo | Regra | Por quê |
|---|---|---|---|
| nome | `nome_curto` not null | único por confeitaria entre os **não arquivados**, ignorando maiúsc./minúsc. (índice único parcial em `lower(nome)`) | evita "Leite condensado" duplicado; permite recriar um nome arquivado |
| unidade | `text` not null | `in ('g','ml','un')` | unidades base (DECISOES) |
| observacoes | `texto_longo` | | |

**`ingrediente_preco`** (histórico)
| Coluna | Tipo | Regra | Por quê |
|---|---|---|---|
| ingrediente_id | `uuid` not null | FK composta `(confeitaria_id, ingrediente_id)` → `ingrediente` | preço da A não pode apontar para ingrediente da B |
| qtd_embalagem | `quantidade` not null | `> 0` | divisor do custo por unidade (caso 6) |
| preco_embalagem | `dinheiro` not null | `>= 0` | 0 permitido (brinde/doação) |
| vigente_desde | `timestamptz` not null default now() | `unique (ingrediente_id, vigente_desde)` | sem empate, "o mais recente" é sempre um só |

**`categoria`**: `nome` (`nome_curto`, único por confeitaria, sem diferenciar maiúsculas).

**`receita`**
| Coluna | Tipo | Regra | Por quê |
|---|---|---|---|
| categoria_id | `uuid` (opcional) | FK composta → `categoria` | receita sem categoria é válida. Com `MATCH SIMPLE` (padrão), FK com uma coluna nula não é checada — é o que queremos |
| massa_pronta_g, peso_por_doce_g | `quantidade` | **os dois ou nenhum**; `massa >= peso` | só um preenchido não tem significado; massa < peso daria ⌊massa÷peso⌋ = 0 → divisão por zero no custo/un |
| rendimento_informado | `integer` | `> 0` | |
| — | | `check ((massa e peso preenchidos) or rendimento_informado is not null)` | "receita sem rendimento" (prompt). Se os dois existirem, vale o por peso (= planilha) |

**`receita_ingrediente`** (N:N — tabela de ligação)
| Coluna | Tipo | Regra | Por quê |
|---|---|---|---|
| confeitaria_id, receita_id, ingrediente_id | `uuid` | PK `(receita_id, ingrediente_id)`; **duas** FKs compostas: `(confeitaria_id, receita_id)` → receita e `(confeitaria_id, ingrediente_id)` → ingrediente | como a mesma coluna `confeitaria_id` participa das duas FKs, receita e ingrediente **têm que** ser da mesma confeitaria (caso 3) |
| quantidade | `quantidade` not null | `> 0` | |

**`custo_fixo`**: `nome` (`nome_curto`), `valor_mensal` (`dinheiro`), `percentual_confeitaria` (`fracao`).
Aluguel 0,00 a 0% é válido (está na planilha). Sem `arquivado_em` (nada referencia custo fixo; apagar não quebra nada).

**`produto`**
| Coluna | Tipo | Regra | Por quê |
|---|---|---|---|
| receita_id | `uuid` not null | FK composta → receita, `on delete restrict` | caso 8 |
| nome | `nome_curto` | único por confeitaria entre os ativos | |
| custo_embalagem, custo_mao_de_obra | `dinheiro` not null default 0 | | |
| markup_desejado | `markup` (nulo = usa o padrão) | | |
| preco_praticado | `dinheiro` not null | | |
| unidades_por_caixa | `integer` | `> 0`; ver D5 | |
| desconto_caixa | `dinheiro` | `<= unidades_por_caixa × preco_praticado` | senão o preço da caixa fica negativo |

### 3.5 Integridade "anti-mudança de dono"

As FKs compostas já fazem um `update ... set confeitaria_id = B` falhar quando a linha tem pai ou filhos.
Mas uma linha **solta** (ex.: ingrediente sem preço e sem uso, ou um custo fixo) poderia ser "movida"
sem quebrar FK nenhuma. Proposta (D7): um trigger genérico
`impedir_troca_de_confeitaria()` (`before update`) em todas as tabelas de negócio, que dá erro se
`new.confeitaria_id is distinct from old.confeitaria_id`. Isso garante o item "não altera `confeitaria_id`"
das regras de acesso no próprio banco, independente das policies da Fase 2.

### 3.6 Views (todas `with (security_invoker = true)`, sem arredondar nada)

| View | Uma linha por | Colunas principais |
|---|---|---|
| `v_ingrediente_custo_atual` | ingrediente (inclusive sem preço, via `left join`) | preço vigente (o mais recente com `vigente_desde <= now()`), `custo_por_unidade = preco / qtd` |
| `v_custo_fixo_unitario` | confeitaria | `custo_fixo_mensal = coalesce(Σ valor × %, 0)`, `custo_fixo_por_unidade = mensal / produção` |
| `v_receita_custo` | receita | `rendimento_usado` (`floor(massa/peso)` ou informado), `custo_receita`, `custo_por_unidade`, `qtd_ingredientes`, `qtd_ingredientes_sem_preco` |
| `v_produto_preco` | produto | custo total, markup aplicado (`coalesce(desejado, padrão)`), sugerido, lucro, markup real, cartão, caixa (preço/custo/markup) |

Detalhes de segurança e de conta:
- Ingrediente **sem preço** numa receita: `sum()` ignora nulos, então o custo sairia **menor** que o real, sem
  aviso. Proposta (D11): `custo_receita` fica **nulo** se algum ingrediente não tem preço, e a coluna
  `qtd_ingredientes_sem_preco` diz por quê. Receita sem nenhum ingrediente → custo 0.
- Markup real e markup da caixa dividem pelo custo: uso `nullif(custo, 0)` → resultado nulo em vez de erro.
- Nenhum `round()` nem cast para `numeric(14,6)` dentro das views (ver D3).

## 4. Dúvidas e decisões em aberto (com minha recomendação)

| # | Dúvida | Recomendação |
|---|---|---|
| D1 | Chave primária: `uuid` ou `bigint` sequencial? | **uuid.** Não é adivinhável nem revela volume (id 1042 diz quantas receitas existem no sistema); pode ser gerado no cliente (útil para idempotência na Fase 6); é o padrão do Supabase. Custo: menos legível nos exercícios (resolvo buscando por nome). |
| D2 | **Contradição no prompt:** "percentuais como fração com check 0..1" vale para markup? | **Não.** Markup de 150% = 1,5 é normal (a planilha tem markup real até 168%). Taxa do cartão e % da confeitaria: 0..1. Markup: 0..10 (até 1000%, limite de sanidade). |
| D3 | **Contradição:** "custo por unidade com mais casas (ex.: `numeric(14,6)`)" × "calcular sem arredondar no banco". | O custo por unidade **não é gravado**, é calculado na view. Fazer cast para `numeric(14,6)` lá **seria arredondar**. Recomendo deixar o `numeric` sem limite na view (precisão total). O `numeric(14,6)` só faria sentido se gravássemos o custo, o que só acontece no snapshot de venda (Fase 6). |
| D4 | FKs: `RESTRICT` em tudo, ou `CASCADE` nas relações "parte de"? | `RESTRICT` em tudo, **exceto** `receita_ingrediente → receita` e `ingrediente_preco → ingrediente` em `CASCADE`: a composição e o histórico de preço são parte do pai. Apagar uma receita **sem uso** leva junto a composição dela; apagar um ingrediente **sem uso** leva junto o histórico. Ingrediente em uso continua bloqueado (RESTRICT em `receita_ingrediente → ingrediente`). Alternativa: RESTRICT em tudo, aí apagar exige limpar os filhos à mão. |
| D5 | Caixa obrigatória? | **Opcional:** `unidades_por_caixa` e `desconto_caixa` os dois nulos = "não vende em caixa"; as colunas de caixa da view ficam nulas. Todos os produtos do seed têm caixa. |
| D6 | Preço com `vigente_desde` no futuro (reajuste agendado)? | Permitir; a view só considera preços com `vigente_desde <= now()`. |
| D7 | Trigger que impede trocar `confeitaria_id` (3.5)? | **Sim**, já nesta fase. É pequeno e fecha o caso de abuso 2 no banco. |
| D8 | Studio/API/Postgres acessíveis na LAN com senha padrão `postgres`. | **Decisão do Lukas (2026-12-01): não aceito.** Portas 54320–54329 fechadas para fora do localhost por firewall (`DOCKER-USER` + `INPUT`), acesso por túnel SSH, só dados fictícios no servidor. Ver `002-t0-ambiente-e-firewall.md`. |
| D9 | Usar domínios (3.2)? | **Sim.** Menos repetição, regras num lugar só, e é um ótimo conceito para estudar. |
| D10 | Nome único por confeitaria? | **Sim**, sem diferenciar maiúsculas e só entre os ativos (índice único parcial), em ingrediente, categoria, receita e produto. |
| D11 | Custo de receita com ingrediente sem preço. | Custo **nulo** + contador `qtd_ingredientes_sem_preco` (3.6). Nunca subestimar o custo em silêncio. |
| D12 | Grants padrão do Supabase. | Verificar na execução: se `anon`/`authenticated` têm `SELECT` nas tabelas, o RLS sem policy devolve **0 linhas**; se não têm, dá **permission denied**. O teste vai aceitar "não lê nada" nas duas formas e o relatório vai dizer qual foi. Revisão dos grants (ex.: tirar `DELETE`, travar colunas) fica para a Fase 2. |

## 5. Casos de abuso além dos 13 do ESCOPO

- **A14 — `NaN` passando no `check (x >= 0)`** → domínios com `<> 'NaN'`.
- **A15 — Rendimento por peso = 0** (peso maior que a massa) → divisão por zero → `check (massa >= peso)`.
- **A16 — Taxa do cartão = 100%** → divisão por zero no preço no cartão → `check (taxa_cartao < 1)`.
- **A17 — Custo subestimado em silêncio** (ingrediente sem preço some do `sum()`) → D11.
- **A18 — Desconto da caixa maior que o preço da caixa** → preço negativo → check cruzado.
- **A19 — "Mover" linha solta para outra confeitaria** (sem pai/filho, a FK composta não pega) → D7.
- **A20 — Nome com espaços nas pontas / só espaços** para burlar o nome único ("Ovo" vs "Ovo ") → domínio `nome_curto`.
- **A21 — Dois preços com o mesmo `vigente_desde`** → "preço atual" ambíguo → `unique`.
- **A22 — Custo total 0** → markup real = divisão por zero → `nullif`.
- **Fase 2 (anotar, não resolver agora):** histórico de preço deveria ser só-inserção (sem UPDATE/DELETE pela dona)?
  Os grants padrão dão `DELETE` a `authenticated`; avaliar se a dona pode apagar ou só arquivar.

## 6. Tarefas (uma de cada vez; `db reset` + `test db` ao fim de cada uma)

| # | Tarefa | Entrega |
|---|---|---|
| T0 | Pesquisar boas práticas atuais de pgTAP no Supabase; primeiro `supabase start`; conferir binding das portas (`docker ps`) e grants | nota no relatório |
| T1 | Migration `dominios_e_funcoes`: domínios + função do trigger de D7 | + teste de estrutura |
| T2 | Migration `confeitaria` (+ RLS) | + testes de entrada ruim |
| T3 | Migration `ingrediente` (ingrediente + ingrediente_preco + RLS + trigger) | + testes |
| T4 | Migration `receita` (categoria, receita, receita_ingrediente) | + testes, inclusive ligação cruzada |
| T5 | Migration `custo_fixo` | + testes |
| T6 | Migration `produto` | + testes |
| T7 | Migration `views_custo` (4 views) | + testes de comportamento (sem preço, custo 0) |
| T8 | `seed.sql` (Minha Confeitaria + Confeitaria Teste B) | + teste do gabarito |
| T9 | Teste de acesso `anon`/`authenticated` + meta-testes (toda tabela com RLS, toda view com `security_invoker`) | |
| T10 | Atualizar ROADMAP (FKs compostas, RLS ligado e `security_invoker` vieram para a Fase 1) | |
| T11 | Auditoria "aja como atacante" → `NNN-auditoria-fase1.md` (sem corrigir) | |
| T12 | `NNN-fase1-aprendizado.md` (conceitos + 8–10 exercícios com respostas) | |
| T13 | STATUS, DECISOES, relatório final `NNN-fase1-relatorio.md` | |

## 7. Critérios de pronto

1. `npx supabase db reset` do zero, sem erro.
2. `npx supabase test db` 100% verde, nenhum teste pulado.
3. Toda tabela de `public` com RLS ligado (provado por meta-teste) e toda view com `security_invoker` (idem).
4. Os 66 valores do gabarito + custo fixo + rendimento conferem com `round(x, 2)`.
5. Nenhum nome de marca em tabela, coluna, função ou view (`grep` no `supabase/migrations`).
6. ROADMAP, DECISOES, STATUS atualizados; auditoria, aprendizado e relatório salvos.
7. Nada commitado.

## 8. Testes (pgTAP em `supabase/tests/database/`)

Cada arquivo: `begin; select plan(n); ... select * from finish(); rollback;` — o `rollback` desfaz tudo,
então os testes não sujam o banco nem dependem um do outro.

**00_estrutura** — tabelas e views existem; RLS ligado em **toda** tabela de `public` (pega tabela nova
esquecida no futuro); `security_invoker` em toda view; FKs compostas existem; `confeitaria_id` em toda tabela de negócio.

**01_gabarito** — custo fixo 68,00 / 0,34; rendimento usado do Brigadeiro Tradicional = 28; para os 6
produtos: custo receita, custo/un, custo total, sugerido, lucro/un, markup real, cartão, preço caixa, custo caixa,
markup caixa (tabela do prompt, `round(x, 2)`). Markup aplicado = padrão quando o desejado é nulo, e = desejado quando preenchido.

**02_entradas_ruins** — cada uma recusada (`throws_ok` com o código de erro do Postgres):
preço negativo; preço `NaN`; quantidade 0 e negativa (embalagem e receita); embalagem 0; % > 1 e < 0;
taxa do cartão = 1; markup negativo e > 10; unidade `kg`, `G`, vazia; nome vazio, só espaços, com espaço nas
pontas, com 81 caracteres; observação com 501; receita sem rendimento; só massa sem peso; peso por doce 0;
massa < peso; rendimento informado 0; produção estimada 0; desconto da caixa > preço da caixa; nome duplicado
(inclusive "ovo" × "Ovo"); dois preços com o mesmo `vigente_desde`; apagar ingrediente usado em receita;
apagar receita usada em produto; apagar categoria usada. Positivos: nome duplicado de item **arquivado** é aceito;
apagar ingrediente sem uso leva o histórico junto (se D4 aprovada).

**03_integridade** (A × B) — composição receita A + ingrediente B falha; produto A com receita B falha;
preço A em ingrediente B falha; receita A com categoria B falha; `update` de `confeitaria_id` falha em linha
com vínculos **e** em linha solta (trigger D7).

**04_comportamento_views** — ingrediente sem preço → custo da receita nulo e contador = 1; receita sem
ingredientes → custo 0; preço futuro ignorado e preço mais recente usado; custo total 0 → markup real nulo sem erro;
produto sem caixa → colunas de caixa nulas.

**05_acesso** — com `set local role anon` e `set local role authenticated`: `select` em cada tabela e view não
devolve nada (0 linhas ou permission denied, ver D12); `insert` falha.

**Por que os testes enxergam os dados mesmo com RLS sem policies:** o `supabase test db` conecta como
`postgres`, que tem o atributo `BYPASSRLS` (conferido no T0: não é superusuário, mas ignora o RLS). O RLS simplesmente não se aplica a ele.
Isso é bom para testar as regras de cálculo e as constraints, mas significa que **esses testes não provam nada
sobre RLS** — por isso o arquivo 05 troca de papel (`set local role`) para testar como `anon`/`authenticated`
de verdade. Na Fase 2 o mesmo truque simula a dona A e a dona B.
