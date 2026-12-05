# 019 — Auditoria "aja como atacante" da Fase 3 (parte local)

> Data: 2026-12-05 · Branch `fase-3/esqueleto-do-app` em `24638fa` · **AGUARDA A SUA VALIDAÇÃO.**
> **Nada foi corrigido.** Nenhum código, migration ou configuração mudou; os scripts de ataque ficaram só no scratchpad
> (fora do repositório) e o banco local foi recriado com `db reset` no fim (conferido: zero resíduos).
> Alvo: o app (`astro preview` no `workerd`) + o Supabase local (Auth, PostgREST, Postgres, Mailpit). **Nada na nuvem.**
> Marcadores: e-mails de teste `@exemplo.test`, IPs de documentação `2001:db8::/32`; nenhum dado real.

## 1. Resumo

- 15 itens: **1 ALTA, 6 MÉDIAS, 7 BAIXAS, 1 INFO** (tabela na seção 2). Nenhuma CRÍTICA.
- O que mais importa: **F1** (qualquer pessoa na internet, só com a chave `anon` pública, enche o banco de linhas) e **F2/F3**
  (o contador de falhas por e-mail pode ser driblado por rajada paralela e por uma letra Unicode).
- O que **segurou**: o `aal2` no banco (todas as tabelas), CSRF, redirect aberto, JWT forjado, XSS no alerta, CSP com hashes,
  segredos fora do navegador e dos logs, link de recuperação de uso único.
- Pelo CLAUDE.md, a fase **não fecha com ALTA aberta sem decisão sua explícita**.

## 2. Tabela de achados

| ID | Sev. | Ator | Achado (uma linha) | Correção proposta (não aplicada) |
|---|---|---|---|---|
| **F1** | **ALTA** | visitante anônimo | `login_registrar_falha` aceita hashes aleatórios sem limite: 579 chamadas/s, ~664 bytes por chamada; enche disco | provar a origem da chamada (segredo do Worker conferido no banco) + teto global de linhas com falha fechada |
| F2 | MÉDIA | atacante com tokens do Turnstile | corrida: 40 palpites simultâneos no mesmo e-mail passaram TODOS (a escada permitiria 6) | reservar a tentativa no banco antes de chamar o Auth (uma RPC, lock por hash) |
| F3 | MÉDIA | atacante | `İ` (U+0130) vira outro hash no app e a mesma conta no Auth: 2^k contadores por e-mail com k letras "i" | normalizar como o Auth ou aceitar só ASCII na chave do contador |
| F4 | MÉDIA | visitante | enumeração por tempo: `/entrar` 181 ms (conta existe) x 71 ms (não existe), sem sobreposição | tempo mínimo fixo + jitter nas respostas de falha |
| F5 | MÉDIA | visitante com token | `POST /auth/v1/otp` direto diz se o e-mail tem conta (200 x 422 `otp_disabled`) e manda e-mail de login | bloquear `/auth/v1/otp` no WAF do domínio da API (Q6) ou aceitar e registrar |
| F6 | MÉDIA | quem tem a senha (aal1) | TOTP: palpites diretos no Auth sem passar pelo contador (12 seguidos sem 429), mesmo código vale em 2 sessões | medir os limites do Auth na nuvem no 03-09; avaliar o hook de verificação MFA (plano pago) |
| F7 | MÉDIA (dev) | quem alcançar a máquina de dev | portas 54321 a 54324 escutam em todas as interfaces; `/pg/query` roda SQL sem chave | conferir o firewall desta máquina; nunca expor a 54321 |
| F8 | BAIXA | visitante | sem teto global de alertas: 6 e-mails distintos no teto = 6 e-mails ao administrador | resumo agrupado (N contas por hora) |
| F9 | BAIXA | atacante que sabe o e-mail | trava a dona fora (429 até para a senha certa) por até 10 min, repetidamente | aceitar e documentar; recuperação de senha destrava |
| F10 | BAIXA | dona com senha vazada (aal1) | cookie com `user.factors` adulterado passa o portão do middleware (200 na casca); dados continuam 0 | decidir pelo claim `aal` + RPC, não pela dica do cookie |
| F11 | BAIXA | quem rouba o cookie | token vale até 15 min após o logout (B4); cookie dura 400 dias | aceitar (decisão 2026-12-04) ou `getUser()` nas rotas que gravam |
| F12 | BAIXA | atacante com lista de senhas | política de senha só de tamanho: `123456789012` e `aaaaaaaaaaaa` aceitas | `password_requirements` do Auth + checagem de senha vazada |
| F13 | BAIXA | quem usa uma sessão alheia | qualquer sessão (não só a do link) abre `/redefinir-senha` e troca a senha sem a atual | exigir sessão de recuperação recente (claim `amr`) |
| F14 | BAIXA | atacante com tokens | no caminho direto ao Auth os contadores do app não existem; sobra Turnstile + limites do Auth (local não barrou 64 logins) | confirmar os limites e o Turnstile real na nuvem (03-09) |
| F15 | INFO | n/a | sem HSTS no preview local (esperado); PUT e multipart em `/entrar` respondem como POST; hashes iguais em toda página; cookie `tema` legível | nenhuma ação obrigatória |

## 3. Como foi testado (método)

Scripts em Node (só `fetch` e `node:crypto`) no scratchpad, contra o app subido com `astro preview --ignore-lock` e o Supabase local.
Contas e dados criados pelo script (`@exemplo.test`) e apagados no fim; cada resultado foi impresso e guardado em JSON. Onde havia
dúvida, rodei uma segunda medição (por exemplo F1 e F3). Chaves e segredos foram lidos de `supabase status` e `.dev.vars` em tempo de
execução e **nunca impressos**. O token do Turnstile usado foi o da chave de teste da Cloudflare ("sempre passa"), por isso o CAPTCHA
não é obstáculo nos testes locais (e isso está dito em cada achado em que importa).

Para reproduzir, defina:

```bash
cd ~/Projetos/MeCusta-Pro; export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"
API=http://127.0.0.1:54321
ANON=$(npx supabase status -o env | grep '^ANON_KEY' | cut -d= -f2- | tr -d '"')   # chave pública
APP=http://127.0.0.1:4321          # npm run build && npx astro preview --ignore-lock --host 127.0.0.1 --port 4321
```

## 4. Achados em detalhe

### F1 — ALTA — Inundação anônima de `login_registrar_falha` (esgota disco)

- **Como reproduzir:**
  ```bash
  H=$(openssl rand -hex 32); I=$(openssl rand -hex 32)
  curl -s -o /dev/null -w "%{http_code}\n" -X POST "$API/rest/v1/rpc/login_registrar_falha" \
    -H "apikey: $ANON" -H "Authorization: Bearer $ANON" -H 'content-type: application/json' \
    -d "{\"p_email_hash\":\"$H\",\"p_ip_hash\":\"$I\"}"          # 204, sem login nenhum
  ```
  Repetido 2000 vezes (100 em paralelo por vez, hashes aleatórios): **2000 de 2000 devolveram 204, em 3,45 s = 579 chamadas/s**.
  A tabela `interno.tentativa_login` passou de 0 para **4000 linhas** e de 32 KB para 1,36 MB: **~664 bytes por chamada**
  (2 linhas + índices). Também medido: 120 chamadas simultâneas em 250 ms, serviço saudável depois.
- **Impacto:** a URL e a chave `anon` são públicas por definição, e o B1 só protege o caminho do navegador; quem chamar o Supabase
  direto não passa pelo Worker nem pelo rate limit dele. A limpeza de 24 h só apaga o que já passou de um dia, então o volume de um
  dia inteiro fica retido. Extrapolando a taxa medida (sem teto, em ritmo local): ~385 KB/s, ~1,3 GB por hora. Num plano com disco de
  centenas de MB, o banco **fica sem espaço (e o Supabase o coloca em modo somente leitura) em minutos**, derrubando o app inteiro.
  Não mira ninguém em especial: é negação de serviço. (Na nuvem a taxa será menor pela rede; o que ficou provado é a ausência de
  limite, não o tempo exato.)
- **Reavalia:** resíduo 2 do 03-03 ("não testado: volume real"), agora medido.
- **Correção sugerida:** (a) as funções só devem servir ao Worker: o Worker passa uma prova que o banco confere (por exemplo
  um segredo guardado no Vault do Supabase e comparado dentro da função, ou um HMAC dos dois hashes), de modo que chamada anônima
  sem a prova seja recusada antes de gravar; (b) um teto global de linhas (por exemplo, recusar gravar acima de N linhas na última
  hora e deixar o Worker falhar fechado); (c) reduzir a retenção de 24 h do que é só "IP". Testes a escrever primeiro: chamada com
  a chave `anon` e sem prova devolve 42501 e não aumenta a contagem; chamada além do teto não cresce a tabela.

### F2 — MÉDIA — Corrida: a escada de espera não vale para requisições simultâneas

- **Como reproduzir:** 40 `POST /entrar` ao mesmo tempo, mesmo e-mail, `CF-Connecting-IP` diferente em cada, senha errada:
  ```bash
  E="alvo-$RANDOM@exemplo.test"
  seq 40 | xargs -P40 -I{} curl -s -o /dev/null -w "%{http_code}\n" -X POST "$APP/entrar" \
    -H "origin: $APP" -H "cf-connecting-ip: 2001:db8:0:{}::1" \
    --data-urlencode "email=$E" --data-urlencode "senha=chute-errado-123456" --data-urlencode "cf-turnstile-response=XXXX.DUMMY.TOKEN.XXXX" | sort | uniq -c
  ```
  Resultado medido: **40 respostas 401, nenhuma 429**. Depois da rajada, `login_situacao` do e-mail devolveu `desafio: true,
  espera_segundos: 600`: a escada só "acordou" depois que todos tinham passado. Pela escada normal, seriam 6 palpites antes da
  primeira espera.
- **Impacto:** o contador por e-mail não limita rajadas; o limite real é a concorrência e o rate limit do Worker (20/min por IP,
  por IP, não por e-mail). Cada palpite ainda precisa de um token do Turnstile (na nuvem, de uso único), então o ataque exige
  fazenda de tokens; com ela, cada janela de 10 min rende dezenas ou centenas de palpites em vez de 6. A senha mínima de 12
  caracteres e o Turnstile seguram o risco prático; ainda assim o desenho prometido (AUTH-01/03) não vale sob concorrência.
- **Reavalia:** resíduo 4 do 03-03 e 1 do 03-04 (agora com prova).
- **Correção sugerida:** uma única RPC `login_reservar_tentativa` que, sob `pg_advisory_xact_lock(hashtext(hash))`, confere a
  situação **e já grava a tentativa provisória**; no sucesso a tentativa é zerada (já é). Assim as requisições simultâneas
  enxergam umas às outras. Teste primeiro: 40 paralelas devolvem no máximo as permitidas e as demais 429.

### F3 — MÉDIA — `İ` (U+0130) multiplica os contadores por e-mail

- **Como reproduzir:** o Auth (Go) trata `ANAİS@...` e `anais@...` como a mesma conta, mas o app (`toLowerCase` do JavaScript) transforma
  `İ` em `i` + ponto combinante, que gera **outro hash** e portanto outro contador.
  ```text
  e-mail da conta: iii-abc@exemplo.test   (3 letras i)
  variantes: cada "i" trocado ou não por U+0130  ->  2^3 = 8 e-mails diferentes para o app, 1 conta para o Auth
  ```
  Medido: com 8 variantes x 6 palpites errados = **48 palpites, todos 401 (nenhum 429)**, enquanto o e-mail "normal" já estava
  em espera no 7º. O login com a senha certa por uma variante funciona (303). No Auth direto também: `MAIÚSCULAS`, `İ` e `K` do
  Kelvin (U+212A) entram na mesma conta. Variantes com espaço, combinante, largura total, zero width, ponto no local e `+tag` NÃO
  chegam à conta (400) e portanto não são problema. O Kelvin cai no mesmo hash que o original (ok).
- **Impacto:** quem tem `k` letras `i` (ou outro caractere com mapeamento especial) no e-mail multiplica o orçamento de palpites
  por 2^k, sem esbarrar na espera por e-mail (o contador por IP continua valendo). Reduz o valor da escada do B2.
- **Reavalia:** resíduo 3 do 03-04 ("não verificado se alguma variação escapa"): escapa.
- **Correção sugerida:** como as contas são criadas por administrador, a chave do contador deve usar só `[a-z0-9._+@-]`; qualquer
  e-mail com outro caractere vai para um balde único "e-mail inválido" (o login falha do mesmo jeito e a resposta é igual). Ou
  replicar o mapeamento do Go. Teste: lista de variantes (U+0130, U+212A, MAIÚSCULAS, espaço) dá o mesmo hash ou o balde único.

### F4 — MÉDIA — Enumeração de contas por tempo de resposta

- **Como reproduzir:** 12 e-mails que existem e 12 que não, uma tentativa errada por e-mail, mesma senha, medindo `time_total`:
  ```bash
  curl -s -o /dev/null -w "%{time_total}\n" -X POST "$APP/entrar" -H "origin: $APP" -H "cf-connecting-ip: 2001:db8:0:1::1" \
    --data-urlencode "email=$CONTA" --data-urlencode "senha=errada-123456" --data-urlencode "cf-turnstile-response=XXXX.DUMMY.TOKEN.XXXX"
  ```
  Medido: conta existe, mediana **181,1 ms** (132,5 a 198,6); conta não existe, mediana **70,9 ms** (55,0 a 79,4). **Faixas sem
  sobreposição.** Direto no Auth: 133 ms x 19 ms. Em `/esqueci-a-senha`: 62,2 x 48,6 ms (faixas quase encostadas: 50,6 mínimo da que
  existe e 49,8 máximo da que não existe).
  Corpo, cabeçalhos e status são idênticos (isso passou).
- **Impacto:** o custo do bcrypt só existe para conta real, então o tempo entrega a resposta que o texto esconde. Local, sem rede
  no meio; na nuvem o ruído é maior, mas a diferença de ~100 ms é grande. Para um produto multi-confeitaria, listar quem é cliente
  ajuda phishing.
- **Reavalia:** resíduo 8 do 03-04 ("tempo não foi medido"): medido, vaza.
- **Correção sugerida:** o Worker espera até um tempo mínimo fixo (por exemplo 400 ms, mais jitter) em toda resposta de falha de
  `/entrar` e de `/esqueci-a-senha`. Teste: as duas medianas ficam dentro de um mesmo intervalo. Não resolve F5 (caminho direto).

### F5 — MÉDIA — O Auth direto responde se o e-mail tem conta (`/auth/v1/otp`) e manda e-mail de login

- **Como reproduzir:**
  ```bash
  curl -s -X POST "$API/auth/v1/otp" -H "apikey: $ANON" -H 'content-type: application/json' \
    -d '{"email":"CONTA@exemplo.test","create_user":false,"gotrue_meta_security":{"captcha_token":"XXXX.DUMMY.TOKEN.XXXX"}}'   # 200
  # com e-mail que não existe: 422 {"error_code":"otp_disabled"}
  ```
  Existe: 200 e o Mailpit recebe o e-mail "Your sign-in link" com link do Auth. Não existe: 422 `otp_disabled`. Sem `create_user`: 422
  `signup_disabled` (o cadastro aberto está de fato fechado: bom). O `/auth/v1/token` direto responde igual para os dois casos
  (`invalid_credentials`, ok).
- **Impacto:** é um oráculo de existência de conta que o app esconde na tela mas o Auth entrega por outra porta; precisa de um
  token do Turnstile (na nuvem, de uso único). Também permite mandar e-mails de login para a dona (ver F8 e o `email_sent` global).
  O link de login por e-mail dá sessão aal1 (contas com MFA continuam travadas no banco).
- **Reavalia:** pergunta aberta do 03-05 (e-mail) e resíduo do 03-04.
- **Correção sugerida:** bloquear `/auth/v1/otp` e `/auth/v1/signup` no WAF do domínio da API (só possível com domínio próprio, Q6),
  ou aceitar o risco e registrar. Não encontrei chave de configuração do Auth que desligue só o `/otp`.
  **Não testado:** `/auth/v1/recover` direto (existe x não existe).

### F6 — MÉDIA — TOTP: caminho direto sem contador e código reutilizável

- **Como reproduzir (precisa da senha e de um token do CAPTCHA):** entrar direto no Auth, receber a sessão aal1, e então:
  ```bash
  # F = id do fator; T = access token aal1; para cada palpite: challenge + verify
  curl -s -X POST "$API/auth/v1/factors/$F/challenge" -H "apikey: $ANON" -H "Authorization: Bearer $T" -H 'content-type: application/json' -d '{}'
  curl -s -X POST "$API/auth/v1/factors/$F/verify" -H "apikey: $ANON" -H "Authorization: Bearer $T" -H 'content-type: application/json' \
    -d '{"challenge_id":"<id>","code":"000000"}'
  ```
  Medido: 12 códigos errados seguidos = 12 respostas 422, **nenhuma 429**, sem passar pelo contador do app. O mesmo código TOTP certo
  foi aceito em duas sessões diferentes (200 e 200). Um `challenge_id` já usado é recusado (`mfa_ip_address_mismatch`). 20
  challenge+verify em paralelo deixaram o Auth local devolvendo 500 (9) e 504 (10) por alguns segundos e voltou ao normal.
- **O que segura:** o atacante precisa antes da senha e do CAPTCHA; mesmo vencendo o TOTP só ganha os dados daquela conta; sem
  o `aal2` o banco não entrega nada (provado, seção 5).
- **Impacto:** um código de 6 dígitos tem 1.000.000 de combinações, com 3 válidas por janela de 30 s; sem limite por tentativa
  no Auth, o contador do app não protege quem foge dele. O limite real é o do Auth na nuvem, **que não medi**.
- **Reavalia:** resíduos 1 e 2 do 03-06.
- **Correção sugerida:** no 03-09, medir na nuvem quantas verificações MFA o Auth aceita por minuto e por IP; se não houver
  limite útil, avaliar o hook de verificação de MFA (plano pago) ou outra camada. O reuso de código depende do Auth.

### F7 — MÉDIA (só ambiente de dev) — Portas do Supabase local escutando em todas as interfaces

- **Como reproduzir:**
  ```bash
  ss -ltn | grep -E ':5432[1-4] '                      # 54321 a 54324 em 0.0.0.0 e [::]
  curl -s -X POST "$API/pg/query" -H 'content-type: application/json' -d '{"query":"select 1 as x"}'   # 200 [{"x":1}], sem chave
  ```
  Medido: as quatro portas escutam no curinga; `/pg/tables` e `/pg/query` responderam sem chave. Pelo app, `/pg/tables` é 404.
- **Impacto:** é o B1 da auditoria 010, já conhecido. O que mudou: nesta máquina nada impede, no que pude ver, que outro
  equipamento da mesma rede chegue à porta. Se o firewall de `infra/dev/servidor/` não estiver ativo aqui, qualquer um na LAN roda
  SQL como `postgres` no banco de dev. Só dados fictícios, mas é banco inteiro.
- **Não testado:** as regras de firewall desta máquina (exigiria `sudo`, proibido) e a visão de outro equipamento.
- **Correção sugerida:** conferir o firewall e testar de outro PC com a porta fechada (`nc -zv <IP_LAN_SERVIDOR> 54321` deve falhar);
  na nuvem, o checklist do 03-09 (`/pg/query` sem chave deve dar 401/404) continua obrigatório.

### F8 — BAIXA — Alertas ao administrador sem teto global

- **Como reproduzir:** 6 e-mails diferentes até 11 falhas cada (aqui as falhas foram gravadas direto no banco só para medir a
  amplificação; pela tela é preciso o mesmo número de POSTs, com o limite de 20/min por IP) e depois uma tentativa pela tela:
  resultado **6 e-mails de alerta ao administrador**, um por e-mail; repetir os mesmos 6 não gera novos (a marca de 24 h vale).
- **Impacto:** inundar a caixa do administrador e, na nuvem, gastar a cota de envio do provedor (e o `email_sent` global do Auth
  é outra cota). Confere com o resíduo 5 do 03-05 ("sem teto global").
- **Passou:** o conteúdo do alerta resistiu: e-mail com `<script>` e domínio de 254 caracteres viraram `***@evil.example??script?...`
  (caracteres fora de `[a-z0-9.-]` viram `?`), `html` vazio, sem tag.
- **Correção sugerida:** resumo agrupado ("N contas atingiram o teto na última hora", no máximo 3 e-mails por hora).

### F9 — BAIXA — Quem sabe o e-mail trava a dona fora por 10 min, repetidamente

- Medido: com o e-mail em espera, a **senha certa** recebe 429 (o app não chama o Auth durante a espera).
- **Impacto:** negação de serviço dirigida a uma conta (inerente a qualquer atraso por conta, resíduo 3 do 03-03). Atenuantes
  confirmados: nunca é bloqueio permanente (teto de 600 s), e o fluxo "Esqueci minha senha" funciona durante a espera.
  Na nuvem o recuperar depende do SMTP e do `email_sent`.
- **Correção sugerida:** aceitar e documentar; opcionalmente exigir mais falhas vindas de IPs diferentes antes de travar a conta.

### F10 — BAIXA — A dica do middleware sobre o 2º fator vem de um cookie adulterável

- **Como reproduzir:** logar numa conta com TOTP (sessão aal1), decodificar o cookie `sb-...-auth-token` (base64 de JSON), trocar
  `user.factors` por `[]` e reenviar: `/` e `/configuracoes/seguranca` respondem **200** (sem o redirecionamento a
  `/entrar/verificar`); mas o nome da confeitaria não aparece (o banco devolveu 0 linhas) e iniciar a ativação de outro fator deu 503.
- **Impacto:** quem já tem a senha (aal1) vê a casca das telas. Dados continuam protegidos pelo banco (provado). Vira problema se
  alguma tela futura mostrar algo sem passar pelo banco.
- **Reavalia:** resíduo 4 do 03-06.
- **Correção sugerida:** decidir pelo claim `aal` do JWT já verificado e por uma consulta à situação do usuário (a RPC que já existe
  no banco), não por dado do cookie.

### F11 — BAIXA — Limite do B4 confirmado; cookie de 400 dias

- Medido: depois do logout, o cookie antigo ainda abre `/` (200); o access token antigo ainda lê o PostgREST (1 linha); o
  `/auth/v1/user` já o recusa (403); o **refresh token está revogado** (`refresh_token_not_found`). O cookie é emitido com
  `Max-Age=34560000` (400 dias) e `HttpOnly; SameSite=Lax`.
- **Impacto:** o já decidido em 2026-12-04: janela de até 15 min. O Max-Age longo só vale enquanto o refresh token não for revogado.
- **Correção sugerida (se quiser fechar):** `getUser()` (ida ao Auth) nas rotas que gravam, mantendo `getClaims()` nas de leitura.

### F12 — BAIXA — Sem política de força de senha além do tamanho

- Medido (Auth direto, sessão válida): `123456789012`, `aaaaaaaaaaaa`, `password1234`, `qwertyuiop12` foram **aceitas** (200). O
  `password_requirements` do Auth está vazio e a checagem de senha vazada só existe em plano pago. A mensagem "fraca" da tela
  nunca dispara, porque o Auth não emite esse erro.
- **Correção sugerida:** `password_requirements` (letras e dígitos) e uma lista curta de senhas proibidas na tela (e idealmente
  a consulta k-anonimato de senhas vazadas feita pelo Worker).

### F13 — BAIXA — Qualquer sessão troca a senha sem digitar a atual

- Já documentado no 03-05 (descoberta 5); reavaliado como BAIXA: quem rouba uma sessão aal2 ainda consegue trocar a senha e
  assumir a conta de forma persistente (depois do logout da dona).
- **Correção sugerida:** só abrir `/redefinir-senha` com sessão nascida de recuperação recente (claim `amr`), ou pedir a senha atual.

### F14 — BAIXA — No caminho direto ao Auth, os contadores do app não existem

- Medido: sem token do CAPTCHA o Auth recusa (400 `captcha_failed`, também com token vazio); com o token de teste, 24 senhas erradas
  seguidas e depois a certa = 200, e 64 tentativas seguidas **não chegaram a 429** (o limite `sign_in_sign_ups = 30` por 5 min do
  `config.toml` não barrou aqui). As falhas feitas por esse caminho não aparecem no contador do app.
- **Leitura:** é o desenho do Q1 (a única barreira do caminho direto é o CAPTCHA mais os limites nativos do Auth). Localmente a
  chave de teste "sempre passa", então este teste **não prova a barreira real**.
- **Correção sugerida:** no 03-09, com a chave real do Turnstile, repetir o teste e conferir os limites no painel.

### F15 — INFO

- Sem `Strict-Transport-Security` no preview local: esperado (só em HTTPS); conferir na nuvem.
- `PUT /entrar` e login `multipart` respondem como POST (CSRF segue valendo: origem alheia é 403).
- Os 8 hashes da CSP são os mesmos em toda página e todo bloco inline real (3 em `/configuracoes`) tem o seu hash; nenhum
  atributo `style=`, nenhum handler `on*`.
- O cookie `tema` é legível por JavaScript (de propósito).

## 5. O que foi testado e NÃO deu achado

| Alvo | Resultado medido |
|---|---|
| Sessão e cookie | `HttpOnly`, `SameSite=Lax`, `Path=/`, home com `Cache-Control: private, no-store` |
| Logout | `POST /sair` limpa o cookie; refresh token revogado (400 `refresh_token_not_found`) |
| CSRF | `POST/PUT/PATCH/DELETE` com origem alheia, `null`, ausente, porta diferente, `cross-site`, `same-site`, `text/plain`: todos **403**; `GET /sair` = 405; só `same-origin` sem Origin passa (303) |
| Open redirect (16 cargas em `volta`, mais `next`/`redirect_to` extras e campo no corpo, e rotas sem sessão) | todas terminam em caminho interno; `//x`, `/\x`, tab, `@x`, `javascript:` caem em `/`; as que ficam (`/%2f/x`, `/..//x`) permanecem no mesmo host; CRLF fica codificado |
| `/auth/confirmar` | token falso, `type=signup`: volta a `/esqueci-a-senha?erro=link`; POST = 405; link de uso único (2ª abertura falha) |
| JWT forjado | `alg: none` e HS256 falso: app 302, PostgREST 401 |
| Enumeração por resposta | status, tamanho, cabeçalhos e cookies idênticos com e sem conta em `/entrar` e `/esqueci-a-senha`; repetição do pedido de recuperação sempre 200 |
| `aal2` no banco | com fator verificado e sessão aal1: INSERT 403 (42501), UPDATE afeta 0 linhas, DELETE 403, `ingrediente`, `produto`, `receita`, `custo_fixo`, `categoria`, `ingrediente_preco`, `ingrediente_preco_correcao`, `v_ingrediente_custo_atual`: 0 linhas; o controle com aal2 grava (201). Cadastrar 2º fator e remover o fator em aal1: recusados no Auth |
| Recuperação de conta com TOTP | link cria sessão aal1; `PUT /auth/v1/user` (trocar senha) = 401 `insufficient_aal`; ler dados = 0 linhas |
| RPCs `login_*` e `mfa_*` | por anon: `login_registrar_sucesso` e `login_aviso_dona_devido` = 401 "permission denied"; as `mfa_*` = 401; 13 cargas ruins (null, vazio, curto, maiúsculas, quebra de linha, SQL, número, array, objeto, 5 MB, parâmetro extra, argumento faltando, sem corpo) = 400 `hash em formato inválido` ou 404 de assinatura; `GET` na RPC = 400; `interno.tentativa_login` não é lido por anon (406 "Invalid schema"); 12 logins CERTOS simultâneos = 1 só aviso à dona |
| Alerta ao administrador na corrida | depois da rajada da F2, o e-mail alvo gerou **1** alerta ao administrador (não 40), mesmo com 40 falhas e uma tentativa com a senha certa durante a espera |
| XSS | alerta com `<script>`/domínio de 254 caracteres: sem tag, `html` vazio; o e-mail digitado na tela de entrada volta escapado em `value=` (`&quot;`); query com HTML em `/entrar` e `/esqueci-a-senha?erro=<script>` não é refletida; o nome da confeitaria hostil é barrado pelo domínio (23514) antes de chegar à tela |
| Cabeçalhos e CSP | `default-src 'none'`, `frame-ancestors 'none'`, `form-action 'self'`, `base-uri 'none'`, `object-src 'none'`, `nosniff`, `X-Frame-Options: DENY`, COOP, Referrer-Policy; `/entrar` e `/esqueci-a-senha` só acrescentam o domínio do Turnstile; nenhum `unsafe-*`; 0 blocos inline sem hash; `/_astro/*` com `immutable` |
| Segredos | chave `anon`, `service_role`, `LOGIN_HMAC_SEGREDO`, segredo do Turnstile e a chave do site: **0 ocorrências** em `dist/client`, `dist/server` (incluindo `.map`) e nos 9 logs do app; 0 JWT e 0 `service_role`/URL do Supabase em `dist/client` |
| Rate limit do Worker | do mesmo IP: 20 respostas 401 e depois 429; `X-Forwarded-For` variando **não** burla; endereço do mesmo /64 divide o balde; outro /64 passa |
| Cadastro aberto | `/auth/v1/signup` = 422 `signup_disabled` |
| Entradas malformadas | percent-encoding inválido, caminho de 9000 caracteres, query de 30 KB (431), cookie de 20 KB (431), cookie base64 quebrado, multipart quebrado, corpo de 20 MB (400 em 0,3 s), método PUT: nenhuma resposta vazou pilha ou caminho de arquivo |
| Parâmetros extras | campos duplicados e extras no login: o primeiro vale, sem efeito colateral |
| Auth sobrevive | depois de cada rajada, `/auth/v1/health` = 200 |

## 6. Residuais dos SUMMARY, um por um

| Origem | Residual | Veredito |
|---|---|---|
| 03-02 | limite B4 | confirmado, **F11** |
| 03-02 | CSP x ilhas | resolvido e conferido (F15): todo bloco inline tem hash |
| 03-02 | `Secure` por host | **não exercitado** (o `fetch` não muda o `Host`); só os testes unitários cobrem |
| 03-03 #1 | dona logada zera hash conhecido | não explorável sem o segredo do HMAC, que não aparece em bundle nem log |
| 03-03 #2 | inundação por anon | **confirmada e medida, F1 (ALTA)** |
| 03-03 #3 | atraso imposto à vítima | confirmado, **F9** |
| 03-03 #4 | corrida situação x falha | **confirmada, F2** |
| 03-03 #5 | IP forjável | **não ocorre**: `X-Forwarded-For` ignorado; `CF-Connecting-IP` inválido não derruba (401) |
| 03-03 #6 | resíduo no banco local | confirmado (2282 linhas de `tentativa_login` e 66 de `aviso_login` antes da limpeza; zerados com `db reset`) |
| 03-03 #7 | carga e `EXPLAIN` | carga de escrita medida (F1); `EXPLAIN` com milhões de linhas **não testado** |
| 03-04 #1 | rajada | **F2** |
| 03-04 #2 | troca de /64 | **não testado** (precisaria de muitos IPs); só confirmei que o mesmo /64 divide o balde |
| 03-04 #3 | normalização do e-mail | **F3** (escapa) |
| 03-04 #4 | IP desconhecido | **não testado** o balde "desconhecido"; só que cabeçalho inválido não quebra |
| 03-04 #5 | Cloudflare fora do ar | **não testado** |
| 03-04 #6 | chave real do Turnstile | **não testado** (nuvem) |
| 03-04 #7 | binding só no workerd local | exato no local (20 e depois 429); na nuvem: **não testado** |
| 03-04 #8 | tempo de resposta | **medido, F4** |
| 03-04 #9 | expiração da espera | **não testado** pela rede |
| 03-04 #10 | linhas de IP por 24 h | confirmado |
| 03-05 | alertas em massa | confirmado, **F8** |
| 03-05 | hash conhecido consome alerta | não explorável sem o segredo |
| 03-05 | marca antes do envio | **não testado** |
| 03-05 | texto no alerta | **testado, seguro** |
| 03-05 | concorrência no teto | testada: 1 alerta e 1 aviso, ok |
| 03-05 | troca de senha sem a atual | **F13** |
| 03-05 | e-mail real e Mailpit fora do ar | **não testado** |
| 03-06 #1 e #2 | caminho direto e código repetido | confirmados, **F6** |
| 03-06 #3 | sem Turnstile no código | 24 códigos errados em paralelo no app: 2 contados (401) e 22 viraram 503 sem contar (o Auth cai sob concorrência); não consegui dizer se há forma de explorar |
| 03-06 #4 | dica do middleware | **F10** |
| 03-06 #5 e #6 | sem recuperação automática; fator abandonado | **não testados** (operacionais) |
| 03-07 #1 | mesma lista de hashes | confirmada, inofensiva (F15) |
| 03-07 #2 | `style=` bloqueado | confirmado: 0 atributos `style=` nas páginas |
| 03-07 #3 | cookie `tema` legível | confirmado, só preferência |
| 03-07 #4 e #5 | segurança fora da navegação; flakes | funcionais, sem efeito de segurança |

## 7. O que NÃO consegui testar

- **Tudo na nuvem:** limites reais do Auth (`sign_in_sign_ups`, `token_verifications`, `email_sent`), Turnstile real, SMTP real,
  WAF, cabeçalhos pela Cloudflare (HSTS), `jwt_expiry` no painel, grants nos default privileges da nuvem.
- **Firewall desta máquina** e acesso de outro equipamento da rede (F7): sem `sudo`.
- **Rotação de muitos IPs e de muitos /64**, ataque distribuído e carga prolongada.
- **Prompt injection** em dados que um agente lê: as telas atuais não exibem texto longo da usuária (`observacoes` só aparece nas
  fases seguintes); o único texto livre é o nome (restrito pelo domínio).
- **E-mail real** num provedor e o comportamento com o Mailpit fora do ar; `/auth/v1/recover` direto como oráculo.
- **Atributo `Secure` do cookie** com Host real; cadeia de suprimento além do `npm audit` (0 vulnerabilidades).
- **`EXPLAIN` com tabela grande**; a expiração da espera (30 s) pela rede.

## 8. Perguntas para você

1. **F1 (ALTA):** aceita a proposta de provar a origem da chamada no banco (segredo do Worker) e de um teto global, ou prefere
   resolver só na borda (WAF, que depende do domínio da Q6)? Eu recomendo as duas.
2. **F2 e F3:** corrijo antes do 03-09? São pequenas e têm teste claro.
3. **F4 e F5:** quanta enumeração aceitar? Para a dona piloto o risco é baixo; para o produto multi-confeitaria, F4 vale corrigir e F5
   exige o domínio (Q6).
4. **F11:** mantém o limite do B4 aceito, ou paga o `getUser()` nas rotas que gravam?
5. **F6:** na nuvem, se o Auth não limitar tentativas de TOTP, aceita o risco (precisa da senha) ou quer o plano pago do hook?

## 9. Estado deixado pela auditoria

- Nada versionado mudou além desta auditoria e do `STATE.md`/`STATUS.md`.
- Banco local recriado (`npx supabase db reset`): `tentativa_login`, `aviso_login`, `auth.users`, `membro` e `mfa_factors` com 0 linhas;
  Mailpit esvaziado.
- Scripts de ataque ficaram no scratchpad da sessão (não versionados). Para virar teste de regressão, cada achado precisa do
  **teste que reproduz o ataque primeiro**, depois a correção (regra do CLAUDE.md global, seção 6).

## 10. Conceitos para estudar

- **Condição de corrida (TOCTOU):** "olhar e depois gravar" em dois passos deixa entrar quem chega junto; a saída é reservar no banco
  com lock em um passo só.
- **Canal lateral por tempo:** o que a resposta esconde, o relógio mostra.
- **Normalização Unicode:** duas pontas do sistema (JavaScript e Go) que "minúsculam" diferente criam duas identidades para uma conta.
- **Superfície pública do Supabase:** a chave `anon` é pública, então toda função `EXECUTE` por `anon` é uma porta aberta para a internet.
- **Defesa em profundidade, na prática:** o portão do middleware falhou (F10) e o banco segurou (`aal2`).

## 11. Comandos para você conferir sozinho

```bash
cd ~/Projetos/MeCusta-Pro; export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"
git status --short && git log --oneline -3
npx supabase status | head -5
docker exec supabase_db_mecusta-pro psql -U postgres -tAc "select count(*) from interno.tentativa_login"      # 0 depois da auditoria
docker exec supabase_db_mecusta-pro psql -U postgres -tAc "select count(*) from auth.users"                     # 0
ss -ltn | grep -E ':5432[1-4] '                                                                                 # F7
```
