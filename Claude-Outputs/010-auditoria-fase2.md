# 010 — Auditoria "aja como atacante" — Fase 2 (multi-confeitaria e segurança)

> Data: 2026-12-03 · Auditor: Claude Code · **Nada foi corrigido** (regra da seção 6 do CLAUDE.md global): cada achado espera a
> validação do Lukas. Para cada achado aprovado: primeiro um teste que reproduz o ataque, depois a correção.
>
> Escopo: as 12 migrations novas da Fase 2 (`supabase/migrations/20261203*`), o `supabase/config.toml`, os testes, o roteiro
> `infra/producao/conferir-grants-nuvem.sql`, o CI e o repositório. Tudo foi atacado no **banco e na pilha locais** (Supabase CLI
> em Docker), nunca na nuvem. Pergunta-guia: **o que uma dona mal-intencionada, uma usuária sem vínculo, um visitante ou uma
> página aberta no navegador do Lukas conseguiria fazer agora que as policies existem?**

## Veredito

**Nenhum achado CRÍTICO ou ALTO.** Por isso a frase "A Fase 2 não fecha até o Lukas decidir" **não** se aplica; a fase pode ser
fechada quando você validar este relatório. Há **2 achados MÉDIOS**, **3 BAIXOS** e 4 observações (INFO). **O núcleo da fase (isolar
uma confeitaria da outra) resistiu a tudo que tentei**: mais de 100 tentativas por SQL como Ana/Bia/Caio/visitante, mais de 60 por HTTP real (PostgREST,
Auth e gateway) e as tentativas de adulterar o JWT não vazaram nem alteraram nenhuma linha de outra confeitaria.

Os dois MÉDIOS não são falhas do isolamento: um é do **ambiente de desenvolvimento** (B1) e o outro é um **limite de tentativas de
login que não consegui observar** (B2) e que precisa ser conferido na nuvem antes do primeiro deploy.

## Resumo

| # | Severidade | Ator | Achado | Onde se corrige |
|---|---|---|---|---|
| B1 | **MÉDIA** (só dev) | qualquer coisa que alcance a porta 54321 do servidor de dev, inclusive uma **página web aberta no navegador** com o túnel SSH ligado | A API local expõe `/pg/*` (pg-meta) **sem nenhuma chave**, que executa SQL como `postgres`; CORS `*`; as chaves locais são as padrão públicas | processo + infra (Fase 3) |
| B2 | **MÉDIA** (a confirmar na nuvem) | visitante tentando adivinhar a senha da dona | 300 senhas erradas seguidas, nenhum bloqueio (0 respostas 429), apesar de `sign_in_sign_ups = 30` no `config.toml` | conferir na nuvem; CAPTCHA/MFA (Fase 3) |
| B3 | BAIXA | dona | Nome único ainda é driblado por caracteres invisíveis e espaços que a lista da D13 não cobre (continuação do A9) | migration nova |
| B4 | BAIXA | quem roubar um token de acesso | O token continua valendo no PostgREST por até 1 h depois do logout | Fase 3 (sessão) |
| B5 | BAIXA | dona | `vigente_desde = 'infinity'` (ou ano 294276) é aceito: linha imutável, impossível de apagar | migration nova |
| I1 | INFO | dona | Sem limite de volume por confeitaria também na escrita (3000 ingredientes em 0,2 s): é o A12 já conhecido | observar |
| I2 | INFO | dona com conexão SQL direta | `LOCK TABLE` ainda passa em `custo_fixo` e `receita_ingrediente` (resíduo conhecido); **não alcançável pela API** | aceito |
| I3 | INFO | todos | O repositório e o CI estão limpos; GitHub sem proteção de branch nem Dependabot de segurança (fatos do Lukas, só leitura) | decisão sua |
| I4 | INFO | quem alcançar o banco por SQL | `RLS` pressupõe que a usuária **não** tem SQL direto (ela poderia forjar `request.jwt.claims`); hoje só o PostgREST fala com o banco | Fase 3 |

## Como foi feito

- **Atores:** visitante (`anon`), Caio (logado, sem vínculo), Bia (dona da B atacando a A), Ana (dona da A atacando os próprios
  limites), o admin (`postgres`) e uma página web hostil. Ids e e-mails fictícios (`*@exemplo.test`).
- **SQL:** dentro de transação com `ROLLBACK`, trocando para o papel `authenticated`/`anon` com `request.jwt.claims` (o mesmo que
  o PostgREST faz) e capturando o `SQLSTATE` e a mensagem de cada tentativa.
- **HTTP:** usuárias reais criadas no Auth local (por API de admin, com senha aleatória que não foi impressa), login por senha e
  chamadas ao PostgREST, Auth e gateway com `urllib`. As chaves foram lidas do `supabase status` em tempo de execução e **nunca
  impressas nem gravadas**. Os scripts ficaram fora do repositório.
- **Estado do ambiente:** os testes HTTP gravaram dados (3 usuárias, 3000 ingredientes, correções de preço); desfeitos com
  `npx supabase db reset`. **A suíte voltou a passar depois** (ver "Estado final" no fim).

## Achados

### B1 — MÉDIA — a API local entrega SQL como `postgres` a qualquer um que alcance a porta 54321

**O que é.** O gateway do Supabase local (Kong, porta 54321) tem, além do PostgREST, a rota `/pg/*` do **pg-meta**, o serviço que o
Studio usa para ler e escrever no banco. Essa rota **não exige chave**. Somando: (a) `POST /pg/query` roda SQL como `postgres`
sem apikey e sem token; (b) o gateway responde `Access-Control-Allow-Origin: *` também nessa rota, inclusive no preflight; (c) o
stack em execução usa as chaves padrão públicas do Supabase local (a mesma `service_role` em toda máquina; o próprio
`.gitleaks.toml` as trata como públicas), então mesmo sem o pg-meta quem alcança a porta teria poder total.

**Como reproduzir** (somente leitura; no servidor de dev ou pelo túnel):

```bash
# sem nenhuma chave: devolve o papel e a contagem de usuárias do Auth
curl -s -X POST http://127.0.0.1:54321/pg/query -H 'Content-Type: application/json' \
  -d '{"query":"select current_user, (select count(*) from auth.users)"}'
# a mesma chamada de OUTRA origem passa (CORS aberto), então uma página web consegue fazê-la:
curl -s -i -X OPTIONS http://127.0.0.1:54321/pg/query -H 'Origin: https://evil.example' \
  -H 'Access-Control-Request-Method: POST' -H 'Access-Control-Request-Headers: content-type' | grep -i allow-origin
```

Resultado observado: `[{"current_user":"postgres", ...}]` e `access-control-allow-origin: *`. Também funcionam `GET /pg/tables`
(lista todas as tabelas, inclusive `auth.users`) e `GET /pg/config/version`.

**Impacto.** Enquanto o túnel SSH com a 54321 estiver aberto no PC do Lukas (é o fluxo do CLAUDE.md), **qualquer página aberta
no navegador pode ler e gravar o banco de dev** (como `postgres`: lê tudo, ignora RLS, escreve nas tabelas). Verifiquei que esse
papel **não** é superusuário e **não** tem `pg_execute_server_program` nem acesso a arquivos do servidor, então não vi como
chegar a execução de comandos no host; **não testei isso a fundo**. Hoje os dados são fictícios, por isso MÉDIA; passaria a ALTA
se algum dado real fosse posto no servidor de dev. Os containers publicam 54321–54323 em todas as interfaces do servidor
(`ss`, e também em um segundo endereço que não identifiquei); a barreira é só o firewall de `infra/dev/servidor/`, que **eu não consegui verificar** (exige root).

**Correção sugerida (não aplicada).**
1. Túnel só com o que for usado: para o Studio basta a 54323 (o Studio fala com o pg-meta por dentro da rede do Docker).
   Abrir a 54321 no túnel só enquanto estiver testando o front, e nesse período usar um perfil de navegador sem outras abas.
2. Publicar as portas só em loopback: hoje o `ss` mostra as portas 54321–54323 escutando em todas as interfaces do servidor,
   e o CLI não oferece essa opção no `config.toml`; então ou se ajusta o compose do CLI ou se mantém o firewall como única
   barreira, **documentada** como tal.
3. Registrar no `infra/dev/servidor/README.md` que "porta 54321 aberta = admin do banco de dev".
4. Na Fase 3, o front fala com o Supabase **pelo servidor** (SSR), não pelo navegador: já era uma pendência no DECISOES
   ("testar o front no celular sem reabrir o banco") e resolve o uso do túnel da 54321.

---

### B2 — MÉDIA (a confirmar na nuvem) — não vi limite de tentativas de login

**O que é.** O `config.toml` declara `[auth.rate_limit] sign_in_sign_ups = 30` (por 5 minutos, por IP) e `token_refresh = 150`.
Mandei 40 e depois 260 logins errados seguidos para a mesma conta: **300 respostas 400 `invalid_credentials`, zero 429**. Logo
depois, o login certo da mesma conta funcionou (sem bloqueio da conta). Não há CAPTCHA configurado e o MFA está desligado.

**Como reproduzir** (as chaves vêm de `npx supabase status -o env` em variáveis de ambiente; não cole a chave em lugar nenhum):

```bash
for i in $(seq 1 60); do
  curl -s -o /dev/null -w '%{http_code}\n' -X POST "$API_URL/auth/v1/token?grant_type=password" \
    -H "apikey: $ANON_KEY" -H 'Content-Type: application/json' \
    -d "{\"email\":\"ana@exemplo.test\",\"password\":\"$SENHA_ERRADA\"}"
done | sort | uniq -c        # observado: só 400 ($SENHA_ERRADA = qualquer texto errado)
```

**Impacto.** Com cadastro fechado a única forma de entrar é a senha; sem limite, um atacante pode tentar senhas em ritmo
alto contra o e-mail da dona. A senha mínima de 12 caracteres e o fato de existirem poucas contas reduzem o risco, mas
a tomada de uma conta dá acesso a **toda** a confeitaria dela. **Não sei** se na nuvem o limite funciona (lá quem aplica é o
Supabase Cloud, com a configuração do painel) nem por que o local não o aplicou (hipótese não verificada: o limite depende do IP de origem e aqui todas as chamadas vêm da mesma máquina);
por isso peço conferência, não afirmo que a nuvem é vulnerável.

**Correção sugerida.** (1) No checklist de deploy da Fase 3, conferir no painel os limites de Auth e repetir o teste acima contra
o projeto (só com pedido seu); (2) ligar CAPTCHA (Turnstile, que já é da Cloudflare) no login; (3) considerar MFA TOTP para a dona
(`[auth.mfa.totp]` está desligado); (4) avisar a dona por e-mail em login novo, se houver SMTP.

---

### B3 — BAIXA — o nome único ainda é driblado por invisíveis e espaços fora da lista (resíduo do A9)

**O que é.** A D13 recusa uma lista fixa de caracteres (U+00AD, U+200B–U+200F, U+2028–U+202F, U+2060–U+206F, U+2800, U+3164, U+FEFF)
e aceita só NFC. Testei `'Ovo' || caractere` como Ana (a mesma regra vale para todo `nome_curto`): foram **aceitos** U+00A0 (NBSP,
limite já documentado), U+034F, U+061C, U+1680, U+115F, U+1160, U+17B4, U+17B5, U+180E, U+2003, U+2007, U+200A, U+205F, U+3000, U+FFA0,
U+FE00, U+FE0F, os "tags" U+E0001/U+E0020/U+E007F e U+1D159. O mesmo vale para um homóglifo (o `о` cirílico no lugar do `o` latino).
Foram recusados U+0020 ao fim, U+00AD, U+200B, U+202F, U+2060, U+2800, U+3164, U+FEFF e U+2000 (este por NFC).

**Como reproduzir** (transação com rollback; precisa dos helpers `tests.*` que o `npx supabase test db` deixa no banco local):

```sql
begin;
select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.membro values ('00000000-0000-0000-0000-00000000000a','aaaaaaaa-0000-0000-0000-000000000001','dona', now());
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
insert into public.ingrediente(confeitaria_id,nome,unidade)
  values ('00000000-0000-0000-0000-00000000000a', 'Ovo' || chr(x'2003'::int), 'g');   -- passa: "Ovo " visualmente igual a "Ovo"
rollback;
```

**Impacto.** A dona (só dentro da própria confeitaria) consegue dois "Ovo" que parecem idênticos na tela: o problema que o A9 queria
evitar (receita com o ingrediente errado, relatório confuso). Não cruza confeitarias nem dá acesso a nada. Por isso BAIXA, a mesma
gravidade do A9 original. O limite do NBSP já estava aceito; os demais não estavam listados.

**Correção sugerida.** Trocar a lista de proibidos por **lista de permitidos** (letras latinas com acento, dígitos, espaço ASCII
simples e pontuação comum: `^[A-Za-zÀ-ÖØ-öø-ÿ0-9 .,'()/%+&-]+$`) na constraint do domínio, mais "sem dois espaços seguidos". Homóglifos
entre alfabetos deixam de existir de graça com a lista de permitidos. Como a regra mora no domínio, é uma migration só
(`alter domain ... add constraint`), e os dados já gravados são validados na hora. Primeiro o teste que reproduz o ataque (os
códigos acima), depois a migration.

---

### B4 — BAIXA — o token de acesso continua valendo depois do logout

**O que é.** Depois do `POST /auth/v1/logout` (escopo global) o **refresh token** é revogado (400 `refresh_token_not_found`) e o
`GET /auth/v1/user` recusa (403 `session_not_found`), mas o **access token** antigo continuou funcionando no PostgREST
(`GET /rest/v1/ingrediente` → 200 com dados) até expirar: `jwt_expiry = 3600` (1 h). É a natureza do JWT (assinado, sem consulta
a sessão), mas é o caso 13 do CLAUDE.md ("sessão válida após logout").

**Como reproduzir:** logar como uma dona, guardar o `access_token`, chamar `/auth/v1/logout` com ele e repetir uma leitura em
`/rest/v1/ingrediente` com o mesmo token (o resultado observado foi 200 com 1 linha).

**Impacto.** Um token roubado (XSS futuro, log, máquina emprestada) funciona por até 1 h mesmo depois de a dona sair.
Só atinge a confeitaria da dona do token.

**Correção sugerida.** Reduzir `jwt_expiry` (ex.: 600–900 s) com renovação silenciosa no servidor; guardar o token só em cookie
`HttpOnly; Secure; SameSite` (Fase 3, critério 2); opcional: policy que confere `auth.jwt()->>'session_id'` contra uma função que
consulta `auth.sessions` (mais caro por requisição; só vale se o risco justificar).

---

### B5 — BAIXA — `vigente_desde` aceita `infinity` e datas absurdas

**O que é.** A regra da D6 só barra o passado (> 1 dia). Como Ana, `vigente_desde = 'infinity'` e `'294276-01-01'` foram
**aceitos**. A linha é imutável para a dona (sem DELETE, sem UPDATE da data), então fica para sempre. As views continuaram
funcionando com ela (conferi as 4 de custo/preço/impacto na mesma transação), e o preço "atual" ignora datas futuras.

**Como reproduzir** (mesma preparação do B3):

```sql
insert into public.ingrediente_preco(confeitaria_id, ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde)
select confeitaria_id, id, 1, 1, 'infinity' from public.ingrediente where confeitaria_id = '00000000-0000-0000-0000-00000000000a' limit 1;
```

**Impacto.** Poluição permanente do histórico da própria confeitaria e risco de a data infinita quebrar tela, exportação ou
cálculo futuro (Fase 4+). Não cruza confeitarias. BAIXA.

**Correção sugerida.** Estender a trigger `limitar_vigente_desde` (ou um CHECK) para recusar, quando o papel for `authenticated`,
datas além de, por exemplo, 1 ano à frente e valores infinitos. Teste do ataque primeiro (como o do `18_vigente_desde`).

---

### I1 a I4 — observações

- **I1 — volume.** `POST /rest/v1/ingrediente` com 3000 linhas numa requisição: 201 em 0,2 s. Não há limite de linhas por
  confeitaria nem por requisição de escrita (o `max_rows = 1000` só limita leitura). É o A12 (já "só observar"), agora também para escrita:
  uma dona mal-intencionada pode encher o banco (plano Free). Contas são fechadas e poucas; acompanhar.
- **I2 — LOCK residual.** Como Ana, em SQL direto, `LOCK TABLE custo_fixo` e `receita_ingrediente` em `ACCESS EXCLUSIVE` passam
  (têm DELETE de tabela, D4); em `ingrediente`, `membro` e nas views dá 42501. O PostgREST não executa `LOCK` e não há função
  exposta (as 3 funções de `public` dão 404 por RPC), então só alcança quem tem **conexão SQL** como `authenticated`, o que a dona
  não tem. Limite já documentado; sem fato novo.
- **I3 — repositório e GitHub.** `gitleaks` no histórico inteiro (`--log-opts=--all`, 53 commits): nenhum vazamento. Nenhum IP não
  loopback, nenhum e-mail real, nenhum hostname e nenhum `.env*` rastreado. `npm audit`: 0 vulnerabilidades; licenças compatíveis.
  O CI tem `permissions: contents: read`, ações fixadas por SHA e `persist-credentials: false`. Fatos do GitHub (verificados hoje em modo somente leitura pelo
  orquestrador, mais uma consulta minha às branches e execuções do CI): repositório público, Secret scanning e Push protection ligados, PR só de colaboradores, **sem regra de
  proteção na `main`** (qualquer commit de quem tem escrita entra direto) e **Dependabot de segurança desligado**. Sugestão
  (decisão sua): proteger a `main` (exigir CI verde) e ligar o Dependabot de segurança. A branch `fase-2/multi-confeitaria` já
  está no GitHub até o fim do 02-07; o CI foi verde nesses commits.
- **I4 — RLS sem SQL direto.** Com conexão SQL como `authenticated`, a usuária poderia forjar `request.jwt.claims` com `set_config`
  e virar outra. Só o PostgREST fala com o banco hoje (e ele só aceita JWT assinado). Se algum dia houver SQL direto para usuárias
  (ex.: Hyperdrive, que a decisão de stack já rejeitou) isto vira ALTO.

## O que foi testado e **não** deu achado

| Área | O que tentei | Resultado |
|---|---|---|
| IDOR (SQL, 12 relações) | Bia lê por id e por filtro `confeitaria_id` cada tabela e view da A | 0 linhas em todas |
| IDOR (HTTP) | `GET`/`PATCH` por id da A; embedding `receita?select=...,receita_ingrediente(ingrediente(*))` e `confeitaria?select=ingrediente(*)` | só a confeitaria B apareceu; `PATCH` da A = `[]` |
| Escrita cruzada | `UPDATE`/`DELETE` em massa **sem WHERE** como Bia (conferido depois como `postgres`) | tocou só linhas da B; a A ficou intacta (30 composições, 4 custos fixos) |
| Tomada de confeitaria | `INSERT`/`UPDATE`/`DELETE` em `membro` como Bia e Caio; criar/apagar `confeitaria` | 42501 em todos (SQL e HTTP) |
| Colunas protegidas | `PATCH` do próprio ingrediente com `confeitaria_id`, `id`, `criado_em`, `unidade` extras; Caio com parâmetros extras (`select`, `limit`, `order`) | 403/42501 |
| Upsert | `POST ... on_conflict=id` com `merge-duplicates` sobre o ingrediente da A | 403, nada mudou |
| Oráculo de UUID | `INSERT` com id existente da B x id inexistente | os dois dão 42501 (sem diferença) |
| Oráculo de FK | `INSERT` em preço com ingrediente da A existente x aleatório (como Bia) | mesma mensagem: "Key is not present" |
| Ligação cruzada | receita→categoria, produto→receita, preço→ingrediente, composição→ingrediente de outra confeitaria | 23503 |
| Histórico | registro de correção: `INSERT` por HTTP, `UPDATE`, `DELETE`, `TRUNCATE`, desligar trigger | 403 / 42501 / "must be owner" |
| Corrida | 4 correções de preço simultâneas da mesma linha por HTTP | 4 linhas no registro, cadeia coerente (cada "de" = "para" da anterior ou o original); preço final = a última gravada |
| Papéis/funções | funções de `public` e `interno` chamáveis por API; schemas expostos | nenhuma; `Accept-Profile`/`Content-Profile` para `interno`, `auth`, `storage`, `graphql_public` → 406 |
| RPC | `POST /rpc/<função>` das 3 funções de `public` | 404 |
| DDL / privilégios | `ALTER TABLE`, `CREATE TABLE`, `TRUNCATE` (inclusive `CASCADE`), `session_replication_role`, ler `auth.users`, chamar `tests.criar_usuaria` | negados |
| Views | `security_invoker` em todas; RLS em toda tabela (catálogo) | 0 exceções |
| Valores absurdos | `Infinity`, `1e100000` em preço/quantidade; observações com 501 caracteres; NFD | recusados (overflow de `numeric(p,s)`, domínios) |
| Cadastro | `signup`, `otp` com `create_user`, `magiclink`, login anônimo, `invite`, `admin/users` (anon e com token de dona) | 422 / 401 / 403 |
| Enumeração de contas | login de e-mail inexistente x senha errada; `recover` inexistente x existente | mesmas respostas |
| Metadados | dona grava `role: service_role` em `user_metadata` e renova a sessão | o claim `role` continua `authenticated`; só vê a B (as policies não leem metadado) |
| JWT adulterado | `sub` trocado com assinatura antiga; `alg: none`; `role: service_role` forjado; token no lugar da apikey | 401 |
| GraphQL, Storage, Realtime, Functions | chamadas diretas | GraphQL → 406; os outros → 500 (desligados), nenhum 200 |
| Segredos | gitleaks no histórico inteiro; chaves, JWT e chave privada em arquivos rastreados (fora a allowlist pública do gitleaks) | nenhum achado |
| Dependências | `npm audit --audit-level=high` | 0 vulnerabilidades |
| Roteiro da nuvem | rodado no banco local | `RESULTADO_GERAL|OK` (25 verificações) |

Ressalva honesta de método: num dos meus testes SQL, `set role postgres` "funcionou" por **artefato do meu harness** (a sessão do teste
já era `postgres`); no PostgREST real a sessão é `authenticator`, que não pode virar `postgres`. Não conto isso como achado.

## O que **não consegui testar** (para você revisar na mão)

- **Nuvem inteira:** Supabase Cloud (limites de Auth, B2; se `/pg/*` existe lá, B1; `config push` ainda não feito, então o
  cadastro fechado só vale lá depois de aplicar o checklist do painel; roteiro `conferir-grants-nuvem.sql` rodado só no local).
- **Firewall do servidor de dev:** não consegui ler as regras (exige root) nem testar a 54321 de outra máquina da rede; a
  proteção de B1 depende dele.
- **CI nos commits do 02-08 e do 02-09:** ainda não foram enviados ao GitHub.
- **Ataques A × B por HTTP no front:** não existe interface; os que fiz por HTTP foram com `curl`/Python direto na API. O front
  (Fase 3) precisa repetir: cookies `HttpOnly`, logout, XSS em nomes (`<script>`, fórmulas de CSV: A13).
- **Execução de comandos no host via pg-meta** (B1): vi que o papel não é superusuário nem tem acesso a arquivos; não tentei
  caminhos indiretos.
- **E-mail:** SMTP desligado; não testei fluxo de convite, recuperação de senha nem confirmação de troca de e-mail.
  (A troca de e-mail por uma dona logada devolve 200; como `enable_confirmations = false` e `double_confirm_changes = true`,
  não verifiquei se a troca só vale depois da confirmação.)
- **Carga e desempenho:** `EXPLAIN` com milhares de vínculos; as views sob RLS com muito dado (A12).
- **Backup/restauração, `pg_dump` agendado:** fora do escopo da fase.

## Limites aceitos já documentados (não são achados novos sem fato novo)

- `postgres` pode desligar os triggers do registro de correção (decisão a confirmar 10).
- NBSP (U+00A0) aceito no nome (D13) — o B3 amplia a lista, não a contradiz.
- Resíduo de `LOCK` em `custo_fixo` e `receita_ingrediente` (I2).
- Preço retroativo de até 1 dia, e preço futuro livre (D6).
- A11 (seed na produção), A12 (volume) e A13 (`<script>` e fórmulas) seguem nas fases já indicadas.

## Perguntas para você

1. **B1:** você prefere (a) túnel só com a 54323 e abrir a 54321 só quando testar o front, ou (b) mudar o front para chamar o
   Supabase pelo servidor (SSR) já na Fase 3 e nunca mais abrir a 54321?
2. **B2:** posso incluir no checklist da Fase 3 "repetir o teste de 60 logins errados contra a nuvem e ligar o CAPTCHA do
   Turnstile"? (Só com pedido seu para tocar a nuvem.)
3. **B3 e B5:** viram **uma** migration de correção (lista de permitidos no `nome_curto` + limite superior em `vigente_desde`), com o teste
   do ataque antes? Prefere fazer agora (fase 2.1) ou junto da Fase 4, quando as telas de nome existirem?
4. **B4:** `jwt_expiry` de 15 minutos serve, ou você prefere manter 1 h até ver o front?
5. **I3:** quer proteger a `main` (exigir CI verde) e ligar o Dependabot de segurança? Eu não mexo em configuração do GitHub.

## Estado final do ambiente

Depois dos testes que gravaram dados (HTTP), o banco local foi recriado com `npx supabase db reset` e a suíte conferida de novo
(ver o relatório `010-fase2-multi-confeitaria-e-seguranca.md` e a SUMMARY do 02-09). Nenhum arquivo de código, migration, teste ou
configuração foi alterado por esta auditoria; só este relatório foi criado.
