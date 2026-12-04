# 013 — Auditoria "aja como atacante" — Fase 2.1 (B3, B5 e N5)

> Data: 2026-12-03 · Auditor: Claude Code · **Nada foi corrigido** (regra da seção 6 do CLAUDE.md global): cada achado espera a
> validação do Lukas. Para cada achado aprovado: primeiro um teste que reproduz o ataque, depois a correção.
>
> Escopo: o que a Fase 2.1 mudou: as 3 migrations novas (`20261203232719_nome_curto_permitidos.sql`,
> `20261203233154_vigente_desde_finito_e_teto.sql`, `20261203233647_nome_unico_equivalencia.sql`), os testes novos e o CLAUDE.md. Tudo foi atacado no
> **banco e na pilha locais** (Supabase CLI em Docker, Postgres 17), nunca na nuvem. Pergunta-guia: **uma dona mal-intencionada, a dona de outra
> confeitaria, uma usuária sem vínculo ou um visitante consegue driblar a lista de nomes, o teto da data ou o nome único agora que as 3 migrations existem?**

## Veredito

**Nenhum achado CRÍTICO, ALTO ou MÉDIO.** A fase pode ser fechada quando você validar este relatório. Há **2 achados BAIXOS** (C1, C2) e **7 observações INFO**
(I1 a I7). Nenhum dos 3 mecanismos novos (lista de permitidos, teto de data, nome único equivalente) foi driblado: 166 tentativas por SQL como Ana, Bia, Caio, visitante,
service_role e admin, mais 38 resultados por HTTP real (PostgREST, Auth e gateway), incluindo 30 requisições concorrentes. O que achei não é furo dos mecanismos novos: é
um **vizinho com a mesma forma** (C1: `arquivado_em` aceita infinito) e uma **dependência do ambiente** (C2: o `lower()` do banco da nuvem).

## Resumo

| # | Severidade | Ator | Achado | Onde se corrige |
|---|---|---|---|---|
| C1 | **BAIXA** | dona | `arquivado_em` aceita `infinity`, `epoch` e o ano 294276 (mesma classe do B5, mas reversível: a dona desarquiva) | migration nova (CHECK) |
| C2 | **BAIXA** (a confirmar na nuvem) | dona | O nome único (N5 e o que já existia) depende do `lower()` do locale do banco; em locale `C` o par `Pão`/`PÃO` não colide. Local está certo; nuvem **não verificado** | checklist de deploy da Fase 3 |
| I1 | INFO | dona | Nomes quase iguais **dentro** da lista continuam coexistindo (`Ilha`/`llha`, `Clara`/`Cl4ra`, `Gema`/`Gema.`/`Gema!`/`Gema .`, `Gemo`/`Gemº`) | limite já declarado na fase |
| I2 | INFO | dona | `+` e `-` no início do nome passam (`-2+3`, `+1`); `=` e `@` são recusados | Fase 8 (CSV) |
| I3 | INFO | dona | `, ( ) . :` são permitidos: o nome `a,nome.neq.(b)` é gravado. Vira problema só se o front montar filtro do PostgREST por concatenação | Fase 4 (front) |
| I4 | INFO | dona | Nome só de pontuação (`...`, `-`) ou só de dígitos (`12345`, inclusive enviado como número JSON) é aceito | decisão sua |
| I5 | INFO | front | Upsert por nome (`on_conflict=confeitaria_id,nome`) falha com 42P10, porque o índice único é de expressão (já era assim com `lower(nome)`) | Fase 4 (front) |
| I6 | INFO | service_role e admin | Sem teto de data (+2 anos e o ano 3000 passam), por desenho (P2); a mensagem do CHECK traz a linha, mas só para quem já vê tudo | aceito |
| I7 | INFO | dona | `texto_longo` (`observacoes`) aceita `<script>`, fórmula e U+202E (inversão de direção do texto); só limite de 500 caracteres | proteção na saída (A13) |

## Como foi feito

- **Atores:** Ana (dona da A), Bia (dona da B atacando a A), Caio (logado, sem vínculo), visitante (`anon`), `service_role` e admin (`postgres`). Ids e e-mails fictícios (`*@exemplo.test`).
- **SQL (166 tentativas):** dentro de **uma transação com `ROLLBACK`**. Cada tentativa roda numa subtransação que é desfeita na hora, como o papel `authenticated` com
  `request.jwt.claims` (o mesmo que o PostgREST faz); o script captura o `SQLSTATE` e a mensagem de cada uma. Os helpers `tests.*` são os do `000-setup`.
- **HTTP (38 resultados):** usuárias reais criadas no Auth local por API de admin (senha aleatória que nunca foi impressa), login por senha e chamadas ao PostgREST, Auth e
  gateway. As chaves foram lidas do `supabase status` em variável, **nunca impressas nem gravadas**. As duas usuárias, os vínculos e os ingredientes criados foram apagados no
  fim do próprio script. Os scripts ficaram fora do repositório (pasta de rascunho da sessão).
- **Prova de que nada foi corrigido:** o hash de `git diff -- supabase tests src package.json` mais os arquivos não rastreados dessas pastas foi guardado antes e é igual
  depois (ver "Estado final do ambiente").
- **Limite do método SQL (importante):** na minha sessão SQL o usuário de conexão é `postgres`, então `SET ROLE postgres` e `set_config('role', ...)` "funcionam" nesse
  script. Isso é artefato do harness, **não** achado. No ambiente real a conexão do PostgREST é a do papel `authenticator`: conferi que ele **não** é membro de `postgres`
  (`pg_has_role` = false), não é superusuário, não herda privilégios (`rolinherit = false`) e não tem `bypassrls`; e pela API não existe SQL cru.

## Achados

### C1 — BAIXA — `arquivado_em` aceita infinito, `epoch` e o ano 294276 (vizinho do B5)

**O que é.** O B5 fechou `infinity` em `vigente_desde`. A mesma forma de dado ruim existe em `arquivado_em` (timestamptz) de `ingrediente`, `categoria`, `receita` e
`produto`: a dona tem `UPDATE` na coluna (é assim que ela arquiva) e nenhuma regra olha o **valor**. Testei `infinity`, `epoch` (1970) e `294276-12-31`: todos aceitos, em
`ingrediente` e `categoria`. `receita` e `produto` têm o mesmo desenho de grant, mas **não os testei diretamente**.

**Como reproduzir** (transação com rollback; precisa dos helpers `tests.*`, que o `npx supabase test db` deixa no banco local):

```sql
begin;
select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel)
  values ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona');
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
update public.ingrediente set arquivado_em = 'infinity' where nome = 'Ovo';   -- passa: UPDATE 1
select arquivado_em from public.ingrediente where nome = 'Ovo';               -- infinity
update public.ingrediente set arquivado_em = null where nome = 'Ovo';         -- desarquivar também passa (reversível)
rollback;
```

**Impacto.** Diferente do B5, é **reversível**: a dona pode desarquivar, então não existe linha "para sempre". Não dá acesso a nada de outra confeitaria. O dano é dado fora de
faixa na coluna que diz "quando foi arquivado": uma rotina futura do tipo "arquivados há mais de N dias" ou um relatório ordenado por data se comportaria de forma estranha. Por
isso BAIXA. Observação: depois do `infinity`, o ingrediente continuou aparecendo em `v_ingrediente_custo_atual` (essa view não filtra arquivados, o que parece desenho, mas
**não confirmei com o ESCOPO**).

**Correção sugerida (não aplicada).** Um CHECK `arquivado_em is null or isfinite(arquivado_em)` nas 4 tabelas (migration nova, mesmo padrão do `ingrediente_preco_vigente_finito`).
Se quiser fechar mais: um trigger que **força** `arquivado_em := now()` quando a coluna deixa de ser nula, para a dona nem escolher a data (mesma ideia do "snapshot só por trigger").
Primeiro o teste que reproduz o ataque, depois a migration.

---

### C2 — BAIXA (a confirmar na nuvem) — o nome único depende do `lower()` do locale do banco

**O que é.** Os 5 índices únicos de nome comparam `lower(translate(nome, '’–', '''-'))`. A função `lower()` usa a configuração de locale (`LC_CTYPE`) do banco. No banco local
(`en_US.UTF-8`) ela converte `PÃO` em `pão`, e o teste do `73` prova que `PÃO D’ÁGUA` colide com `pão d'água`. Mas, se o banco usar locale `C`, `lower()` só converte as letras ASCII:

```sql
select lower('PÃO' collate "C") as locale_c, lower('PÃO') as locale_do_banco;
-- resultado observado: pÃo | pão
```

Em locale `C` os nomes `Pão` e `PÃO` (e `Água`/`ÁGUA`) **não colidiriam**: a dona teria dois ingredientes que na tela só diferem por caixa. Isso já valia antes da N5 (o índice era
`lower(nome)`), mas a N5 reforçou a promessa "mesmo nome", e a promessa passa a depender de um fato do ambiente. **Não verifiquei o locale do banco da nuvem** (não toquei na nuvem).

**Como reproduzir.** O comando acima, na nuvem, só com pedido seu (é só leitura). No local: `select datctype, datcollate from pg_database where datname = current_database();`.

**Impacto.** Dado duplicado quase igual para a dona, sem cruzar confeitarias. BAIXA. A suíte atual não pega isso na nuvem, porque roda só no local.

**Correção sugerida (não aplicada).** Acrescentar ao roteiro `infra/producao/conferir-grants-nuvem.sql` (que já será rodado antes do primeiro deploy) uma verificação
`lower(U&'P\00C3O') = U&'p\00E3o'` e `current_setting('server_encoding') = 'UTF8'`, com `FALHA` se não for. Já era pendência da suposição A1 do relatório 012.

---

### Observações (INFO)

**I1 — nomes quase iguais dentro da lista (limite já declarado).** Aceitos juntos: `Ilha` (i maiúsculo) e `llha` (L minúsculo); `Clara` e `Cl4ra`; `Gema`, `Gema.`, `Gema!` e
`Gema .`; `Gemo` e `Gemº`; `Pao` e `Pão`. É o "homóglifo dentro do próprio latino" que a fase deixou fora do escopo (relatório 012, seção 5). Não é regressão. Quem quiser fechar
mais (por exemplo, recusar nome que termina em pontuação) precisa de uma decisão sua sobre o que o nome pode ter.

**I2 — fórmula no começo do nome.** `-2+3` e `+1` são gravados; `=1+1` e `@SOMA(A1)` são recusados (`nome_curto_permitidos`). Já registrado na A13: a neutralização na
exportação do CSV (Fase 8) continua obrigatória.

**I3 — sintaxe de filtro do PostgREST dentro do nome.** `,`, `(`, `)`, `.` e `:` são permitidos, então `a,nome.neq.(b)` é gravado. Se o front da Fase 4 montar um filtro por
concatenação (por exemplo `.or(`nome.eq.${nome}`)`), esse nome vira sintaxe de filtro. O estrago ficaria **dentro da própria confeitaria** (o RLS continua valendo), mas seria
resultado errado na tela. Recomendação para a Fase 4: usar `.eq('nome', valor)` (que escapa) e nunca concatenar nome em filtro. **Não testado contra o front, que ainda não existe.**

**I4 — nome sem letra.** `...`, `-`, `()` e `12345` são aceitos (este último também chegando como número JSON, que o PostgREST converte em texto). Não há risco de segurança;
é decisão de produto se quer exigir ao menos uma letra.

**I5 — upsert por nome não funciona.** `POST /ingrediente?on_conflict=confeitaria_id,nome` com `resolution=merge-duplicates` devolve `400 42P10 there is no unique or exclusion
constraint matching the ON CONFLICT specification`, porque o índice é de **expressão** (`lower(translate(...))`) e o PostgREST só infere índice por coluna. Não é novo (com
`lower(nome)` era igual). A Fase 4 deve fazer `select` + `insert` ou uma função própria, e tratar o 23505.

**I6 — admin e service_role.** `service_role` e `postgres` gravam `vigente_desde` +2 anos e o ano 3000 (sem teto, por desenho da P2); `infinity` é recusado para eles pelo CHECK. A mensagem
desse CHECK traz `Failing row contains (...)`, mas só para papéis que já leem tudo. A dona nunca chega a esse CHECK (o trigger a barra antes, com mensagem fixa, sem dado da linha).

**I7 — `texto_longo`.** `ingrediente.observacoes` aceita `<script>alert(1)</script>`, `=HYPERLINK(...)` e U+202E, com limite de 500 caracteres (501 é recusado). Já era conhecido
(A13): a proteção está na **saída** (escapar, sem `set:html`/`{@html}`), não na entrada.

## O que foi testado e não deu achado

| Alvo | O que tentei | Resultado |
|---|---|---|
| Lista de permitidos (B3) | `e` + U+0301 (acento separado), `q` + U+0301 (sem forma pré-composta), U+034F, `о` cirílico, NBSP, U+3000, U+FF01, U+FE0F, emoji, U+E0041 (tag), U+2018, U+201C, U+00B4, U+2212, U+2014, U+2010, U+2011, `°`, `×`, `÷`, U+0131, U+0178, U+212B, U+FB01 | todos recusados (23514, `nome_curto_nfc` ou `nome_curto_permitidos`) |
| Controles do mesmo teste | `ß`, `ª`, `º`, `Æ`, `Ð`, `Nº 2`, `1ª fornada`, 80 letras `Ã` (160 bytes) | aceitos, como a P1 manda |
| Quebra de linha, tab e CR (no fim e no meio) | a âncora `$` poderia deixar passar um `\n` no fim | recusados por `nome_curto_check` (caractere de controle) |
| Tamanho | 80 pontos (aceito), 81 pontos (recusado), 5 milhões de caracteres (recusado em 130 ms, sem custo de regex), 1 milhão de caracteres por HTTP (recusado, 23514) | ok |
| Espaço duplo | no meio e no UPDATE | recusado (`nome_curto_sem_espaco_duplo`) |
| UPDATE e desarquivar | nome inválido no UPDATE (U+034F, NBSP, espaço duplo, ZWSP em item arquivado); desarquivar com nome já ocupado | recusados (23514 e 23505) |
| Outras tabelas com `nome_curto` | `categoria`, `custo_fixo`, `receita`, `confeitaria` (UPDATE do próprio nome) | a regra do domínio vale em todas |
| Outras confeitarias | Bia -> A com nome inválido (23514, domínio antes do RLS), com nome novo e com nome que **já existe** na A (os dois 42501 idênticos: **não há oráculo** de nomes da A), Caio e visitante (42501) | isolamento intacto |
| Nome único (N5), 5 tabelas | par `'`/`’` e `-`/`–` nos dois sentidos, em `ingrediente`, `categoria`, `receita`, `produto`, `custo_fixo`; maiúsculas + curvo; dois curvos; hífen e travessão no mesmo nome; arquivar o reto, criar o curvo e desarquivar o reto (23505 nas 3 tabelas que arquivam por esse caminho; produto não foi no teste de arquivar) | todos colidem como devem; texto original guardado (a consulta por `U+2019` acha a linha) |
| N5, o que **não** colide | `‘` (U+2018), `—`, `−`, `‐` (recusados pela lista); ponto final (`Pão d’água.` aceito, nome diferente) | como esperado |
| N5 e outras confeitarias | Bia cria na B o mesmo nome da A; Bia -> A e Caio -> A recebem 42501 | ok |
| Corrida (N5) | 10 pares reto/curvo ao mesmo tempo pela API, mais 10 envios idênticos ao mesmo tempo | 10 pares: um 201 e um 409 em todos (`201+409` x10); 10 idênticos: um 201 e nove 409; no banco, 10 "Race*" e 1 "Duplo clique" |
| Teto de data (B5), formatos de texto | `infinity`, `-infinity`, `+infinity`, `Infinity`, `epoch`, ano 294276, Julian `J5874897`, `4713-01-01 BC`, `2099-01-01`, `12/31/2099`, `31/12/2099`, `NaN`, `1e10`, ano 294277, número JSON, `null`, `""` | todos recusados (23514, 22007, 22008 ou 23502); nenhum 500 |
| Especiais aceitos | `tomorrow`, `today`, `now` | aceitos (estão dentro da janela) |
| Fronteiras exatas | `now()+1 ano` aceito; `+1 microssegundo` recusado; `-1 microssegundo` aceito; piso `now()-1 dia` aceito; `-1 microssegundo` recusado | bate com a P3 e com a D6 |
| Fuso | o mesmo instante escrito em UTC, `+14` e `-12` (aceitos); o instante 1 h depois (recusado); `set local timezone` | sem brecha de fuso |
| Caminhos alternativos de escrita | lote com uma linha ruim (tudo-ou-nada, também por HTTP: 1 preço antes, 1 depois), `INSERT ... SELECT generate_series`, `ON CONFLICT DO UPDATE SET vigente_desde`, `UPDATE vigente_desde`, `DELETE` de preço, troca de `confeitaria_id` | todos recusados (23514 ou 42501) |
| Correção de preço | `UPDATE preco_embalagem` (aceito, é o caminho da D5) não regrava a data de vigência | ok |
| Função do trigger | chamada direta (SQL: 42501; HTTP `rpc/limitar_vigente_desde`: 404 para Ana, visitante e service_role); `interno.registrar_correcao_de_preco` (42501 por SQL; HTTP 406 `Invalid schema: interno`) | não é RPC |
| Atributos da função | `prosecdef = false` (INVOKER), `search_path = ""`, ACL só `postgres` e `service_role`; nenhum `EXECUTE` de `anon`/`authenticated` em `public` e `interno`; trigger `ingrediente_preco_limita_vigente_desde` ligado (`O`) | ok |
| Desligar a proteção | `session_replication_role = replica`, `ALTER TABLE ... DISABLE TRIGGER`, `DROP CONSTRAINT` do CHECK e do domínio, `CREATE OR REPLACE FUNCTION` como dona | 42501 em todos |
| Isolamento do preço | Bia -> A com `infinity` (23514 com a mesma mensagem fixa, ingrediente real ou inexistente: sem oráculo), Bia -> A com data válida (42501), Bia -> B com ingrediente da A (23503 sem valores no detalhe), Caio e visitante | ok |
| CHECK para todos | `infinity` e `-infinity` como `postgres`; `infinity` como `service_role` (também por HTTP) | recusados (`ingrediente_preco_vigente_finito`) |
| Entradas estranhas por HTTP | `\u0000` no nome (400 22P05), substituto UTF-16 solto (400 PGRST102), nome como objeto (23514), `null` (23502), `arquivado_em` no corpo do INSERT (403 42501) | nenhum 500 |
| Regressão dos casos de abuso 2, 3, 5, 10 e 11 | `confeitaria_id` alheio, ligação cruzada, valores absurdos, XSS e fórmula no nome (o caso 1, IDOR por id em leitura e UPDATE, não foi repetido: a fase não tocou nisso) | segue barrado |
| Dependências | `npm audit --audit-level=high`: 0 vulnerabilidades; `npm run licencas`: todas compatíveis com AGPL-3.0-only | ok |
| Dump do esquema | `pg_dump --schema-only` do `public` mostra a constraint com a lista em caracteres normais e os 5 índices com `translate(`; o `isfinite` aparece no CHECK | consistente (restauração em outro banco **não** foi feita) |

## O que NÃO consegui testar

- **A nuvem inteira:** locale (`LC_CTYPE`) e `server_encoding` do banco, a lista por code point com os dados reais de lá, o `db push` com linhas existentes. Tudo local; é a base do C2 e da suposição A1.
- **O front:** não existe ainda (Fase 4). I3 e I5 são riscos previstos, não reproduzidos.
- **`receita` e `produto` com `arquivado_em` absurdo** (C1): mesmo desenho de grant, mas só testei `ingrediente` e `categoria`. Também não testei o arquivar/desarquivar de **produto** com o par `'`/`’` (só o INSERT do par).
- **Mudança de horário de verão:** o teto usa `interval '1 year'` em fuso de calendário; testei fusos diferentes da sessão, mas **não** a virada exata de horário de verão (a diferença é de no máximo 1 hora).
- **Restauração de backup:** `pg_dump` mostra as constraints, mas não restaurei num banco novo (criar e apagar banco está fora do que posso fazer sem pedido). A condição do CHECK é imutável, então deve restaurar; **não verificado**.
- **Carga e concorrência pesada:** só 30 requisições simultâneas e strings de até 5 milhões de caracteres no SQL; PostgREST e Kong têm limites próprios de corpo que **não** medi.
- **Auth, sessão e rede:** B1, B2 e B4 da auditoria 010 continuam abertos e fora desta fase; não os repeti.
- **O histórico inteiro do git** com gitleaks (rodei por arquivo nos documentos novos; o CI roda no histórico).

## Limites já aceitos (não são novidade desta fase)

B1 (porta 54321 expõe o `/pg/*` do pg-meta), B2 (limite de tentativas de login não observado), B4 (token vale até 1 h depois do logout), homóglifos dentro do latino, `+`/`-` no nome chegando ao CSV,
`texto_longo` sem lista de caracteres, falta de limite de volume por confeitaria (A12). Todos seguem como decididos em `DECISOES.md`.

## Perguntas para o Lukas

1. **C1:** quer o CHECK `isfinite(arquivado_em)` nas 4 tabelas numa migration pequena (e, se quiser mais, o trigger que fixa a data em `now()`)? Ou aceita como está por ser reversível?
2. **C2:** posso acrescentar a verificação de locale e de encoding ao `infra/producao/conferir-grants-nuvem.sql`? (É só leitura; eu **não** rodaria na nuvem sem pedido seu.)
3. **I4:** quer exigir pelo menos uma letra ou dígito no nome (`...` e `-` passam a ser recusados)? Hoje o banco aceita.
4. **I1:** quer recusar nome que termina em pontuação (`Gema.`, `Gema!`)? Reduz quase-duplicatas, mas pode recusar nomes legítimos como `Bolo 2 kg.`.

## Estado final do ambiente

Conferido depois do último ataque (comandos no fim):

- **Código igual antes e depois:** o hash de `git diff -- supabase tests src package.json` mais `git ls-files --others --exclude-standard -- supabase tests src` guardado antes da auditoria é **igual** ao de depois. Nada foi corrigido.
- **Registro de correção de preço:** `select count(*) from public.ingrediente_preco_correcao` = **0**.
- **Banco sem resíduo:** 16 ingredientes, 16 preços, 0 usuárias no Auth, 0 vínculos (os mesmos números do seed; o script HTTP apagou o que criou e todo o SQL foi em transação com `ROLLBACK`).
- **Suíte:** `npm test` rodado depois do último ataque: pgTAP `Files=26, Tests=782, Result: PASS` e Vitest `206 passed (206)`.

```bash
# conferir você mesmo (esperado: 0, 16, 16, 0)
DB="$(docker ps --filter name=supabase_db_ --format '{{.Names}}' | head -n1)"
docker exec -i "$DB" psql -U postgres -d postgres -At \
  -c "select count(*) from public.ingrediente_preco_correcao" \
  -c "select count(*) from public.ingrediente" \
  -c "select count(*) from public.ingrediente_preco" \
  -c "select count(*) from auth.users"
npm test        # pgTAP Files=26 Tests=782 PASS; Vitest 206 passed
```
