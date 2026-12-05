---
phase: 03-esqueleto-do-app-e-1o-deploy
plan: 04
subsystem: protecao-de-login
tags: [captcha, turnstile, auth, hmac, rate-limit, csp, ipv6, playwright, mutacao, b2, q1]
status: complete

requires:
  - phase: 03-03
    provides: tabela interno.tentativa_login e as RPCs login_situacao, login_registrar_falha, login_registrar_sucesso
  - phase: 03-02
    provides: sessão no servidor, middleware, CSP estrita, helper tests/integracao/app.ts
provides:
  - "[auth.captcha] (Turnstile) ligado no Auth: login, cadastro e recuperação de senha sem token são recusados (captcha_failed), venha a chamada de onde vier (Q1)"
  - src/lib/seguranca/hash.ts (HMAC-SHA-256 de e-mail e IP, com segredo só do servidor), ip.ts (IP só de CF-Connecting-IP, IPv6 pelo /64), turnstile.ts, protecao-login.ts (3 RPCs + texto da espera)
  - tela /entrar com contador por e-mail e por IP, desafio visível a partir da 4ª falha, espera a partir da 6ª, link "Esqueci minha senha" e rate limit do Worker (20 POSTs por minuto por IP)
  - CSP com Turnstile SÓ em /entrar (script-src e frame-src para challenges.cloudflare.com, sem unsafe-inline)
  - scripts/gerar-dev-vars.mjs gera LOGIN_HMAC_SEGREDO e propaga TURNSTILE_SITE_KEY no .dev.vars
affects: [03-05, 03-06, 03-07, 03-08, 03-09]

actuals:
  tokens: 120000
  tasks: 2
  commits: 7
plan_head_before: ca184367481f6a79b90518cf289a4231cc2c6955
plan_head_after: b9d52f015682df8e2ca28c0ebfbda7c8361302bf

tech-stack:
  added: []
  patterns:
    - "CAPTCHA no próprio Auth: a única barreira que vale também para quem chama a API pública sem passar pelo app"
    - "HMAC etiquetado por tipo (email: / ip:) com segredo do servidor: o banco só vê hashes"
    - "IP só de quem o servidor confia (CF-Connecting-IP); IPv6 reduzido ao /64"
    - "Registrar a falha ANTES de responder; durante a espera o servidor não chama o Auth (a conta não sobe sozinha)"
    - "Widget do Turnstile implícito (div data-*), sem ilha Svelte: a CSP só ganha um domínio, sem hash nem nonce"
    - "Teste de login pelo app manda CF-Connecting-IP IPv6 aleatório por pedido (e o Playwright, por teste)"

key-files:
  created:
    - src/lib/seguranca/hash.ts
    - src/lib/seguranca/ip.ts
    - src/lib/seguranca/turnstile.ts
    - src/lib/seguranca/protecao-login.ts
    - tests/unidade/hash.test.ts
    - tests/unidade/ip.test.ts
    - tests/unidade/protecao-login.test.ts
    - tests/integracao/auth-direto.test.ts
    - tests/integracao/protecao-login.test.ts
    - tests/e2e/base.ts
    - tests/e2e/protecao-login.spec.ts
    - Claude-Outputs/capturas/03-04/ (30 PNG)
  modified:
    - supabase/config.toml
    - wrangler.jsonc
    - .env.example
    - .github/workflows/ci.yml
    - src/pages/entrar.astro
    - src/middleware.ts
    - src/lib/seguranca/cabecalhos.ts
    - src/lib/supabase/servidor.ts
    - src/env.d.ts
    - scripts/gerar-dev-vars.mjs
    - tests/integracao/ambiente.ts
    - tests/integracao/app.ts
    - tests/integracao/app-no-ar.test.ts
    - tests/integracao/sessao.test.ts
    - tests/integracao/configuracao.test.ts
    - tests/integracao/acesso-logado.test.ts
    - tests/integracao/acesso-sem-vinculo.test.ts
    - tests/integracao/tentativa-login.test.ts
    - tests/unidade/cabecalhos.test.ts
    - tests/unidade/gerar-dev-vars.test.ts
    - tests/e2e/login.spec.ts
    - CLAUDE.md
    - Claude-Outputs/CLAUDE.md

key-decisions:
  - "Widget do Turnstile implícito (div com data-*, script externo da Cloudflare), sem Turnstile.svelte: dispensa ilha, hash e nonce, e a CSP da tela de entrada ganha só um domínio em script-src e frame-src"
  - "Rate limit do Worker: 20 POSTs por 60 s por IP (chave = hash do IP); estouro = 429 com a página inteira e Retry-After: 60"
  - "Falha FECHADA: sem LOGIN_HMAC_SEGREDO, sem TURNSTILE_SITE_KEY, sem o binding ou com a RPC do contador falhando, a tela responde 503 'indisponível' e ninguém entra"
  - "captcha_failed (token vencido, já usado ou ausente) e envio sem token NÃO contam como falha de senha"
  - "Hash etiquetado por tipo ('email:' e 'ip:'): e-mail e IP com o mesmo texto nunca colidem"
  - "Cliente Supabase ANÔNIMO e sem cookies para as RPCs de antes do login (um cookie velho não derruba o contador)"
  - "Segredo do Turnstile do Auth e chaves de teste da Cloudflare só por variável de ambiente (supabase/.env gitignored e env: do CI); allowlist do gitleaks intacta"

requirements-completed: [AUTH-01, AUTH-03, AUTH-06]
---

# 03-04: proteção de login ligada à tela e CAPTCHA no Auth (B2, Q1)

Executado por executor do GSD, sequencial, sem worktree, na branch `fase-3/esqueleto-do-app`. Nada na nuvem, sem push.

## O que foi feito

| Tarefa | Commits | Resultado |
|--------|---------|-----------|
| 1. CAPTCHA nativo do Auth (Q1) e prova do caminho direto | `809ddb1` | `auth-direto.test.ts` (6 testes) visto VERMELHO (login com a senha certa e sem token devolvia 200); `[auth.captcha]` ligado com `env(TURNSTILE_SECRET_AUTH)`; `loginDeTeste()` em `ambiente.ts` usado por todo `signInWithPassword` dos testes; o formulário passa o token ao Auth; teste de config (segredo só por `env()`) |
| 2a. HMAC e IP | `1bdb16e` | `hash.ts` e `ip.ts` com testes de unidade (vistos vermelhos: módulo inexistente) |
| 2b. CSP e variáveis | `47316a4` | `politicaCsp({ turnstile })` só para `/entrar`; `gerar-dev-vars.mjs` gera `LOGIN_HMAC_SEGREDO` e propaga `TURNSTILE_SITE_KEY` |
| 2c. Tela, contadores, rate limit | `3cf4f11` | `entrar.astro` reescrita; `protecao-login.test.ts` (17 testes pela rede); vistos vermelhos contra a tela antiga (13 falhas); 16 mutações |
| 2d. Navegador | `81a0ee3` | `protecao-login.spec.ts` (2 testes x 6 projetos) com o widget REAL da Cloudflare sob a CSP; capturas em `Claude-Outputs/capturas/03-04/` |
| Documentação | `1d23da1`, `b9d52f0` | CLAUDE.md e espelho idênticos (`cmp`); `TURNSTILE_SITE_KEY` nos jobs do CI |

### Como a tela decide (ordem do POST)

1. Rate limit do Worker por hash do IP (estourou: 429, sem tocar o banco).
2. Lê o formulário; limites de tamanho (e-mail 254, senha 72 bytes) antes de hashear.
3. `login_situacao` com os hashes de e-mail e IP. Com espera: 429, **sem chamar o Auth** (nem para a senha certa) e sem somar falha.
4. Sem token válido: 400, sem chamar o Auth e sem contar.
5. `signInWithPassword` com `captchaToken`. `captcha_failed`: 400, não conta.
6. Senha errada: `login_registrar_falha` **antes** de responder; depois consulta de novo para saber se mostra o desafio e a espera. Sucesso: `login_registrar_sucesso` com o cliente da sessão recém-criada.

## Desvios

- **[Rule 3] Sem `Turnstile.svelte` e sem hash na CSP.** O plano listava a ilha Svelte e o pedido de execução previa hashes/nonce. O widget "implícito" do Turnstile (uma `<div class="cf-turnstile" data-*>` e o script da Cloudflare) preenche o campo do formulário sozinho e não exige nenhum `<script>`/`<style>` nosso inline. Resultado: a CSP da tela de entrada ganhou **um domínio** em `script-src` e `frame-src`, sem `unsafe-inline`, sem `unsafe-eval`, sem hash que mudaria a cada versão do Astro. A decisão de hash/nonce para ilhas continua do 03-07 (a 1ª ilha). O navegador de verdade confirmou: nenhuma violação de CSP com o fluxo inteiro (widget discreto, desafio visível, token).
- **[Rule 3] A Tarefa 1 incluiu o repasse do token no `entrar.astro` e o ajuste do `sessao.test.ts`.** Ligar o CAPTCHA no Auth quebra o login do app e dos testes na hora; sem isso `npm test` ficava vermelho no commit 1. O e2e só voltou a ficar verde no commit do widget (`3cf4f11` + `81a0ee3`); entre o 1º e o 3º commit o e2e (que não faz parte do `npm test`) ficaria vermelho.
- **[Rule 2] Cliente Supabase anônimo** (`criarClienteAnonimo`) para as RPCs de antes do login: com o cliente da requisição, um cookie de sessão velho ou adulterado faria a chamada anônima falhar por motivo alheio ao contador.
- **[Rule 2] Falha fechada** em 4 pontos (variáveis ausentes, binding ausente, RPC com erro ou formato inesperado): 503 e nenhum login sem contar.
- **[Rule 3] Arquivos fora da lista do plano:** `ci.yml` (variáveis do Turnstile), `.env.example`, `src/middleware.ts` (CSP por caminho), `src/env.d.ts`, `src/lib/supabase/servidor.ts`, `scripts/gerar-dev-vars.mjs`, `tests/integracao/app.ts` (`lerDevVar`), `app-no-ar.test.ts` e `sessao.test.ts` (o "nenhum `<script>`" virou "só o script externo do Turnstile"), 4 testes de integração que fazem login (passam por `loginDeTeste`), `tests/e2e/base.ts` e `login.spec.ts` (IP próprio por teste e espera do token), CLAUDE.md.
- **Ordem do TDD na tela:** os testes de unidade e o `auth-direto.test.ts` foram escritos e vistos vermelhos antes do código. O teste de integração da tela foi escrito DEPOIS do código da tela; o vermelho foi provado trocando temporariamente `entrar.astro` pela versão antiga do commit 1 (13 de 17 testes falharam pelo motivo certo; o mais claro: "senha certa durante a espera: esperado 429, veio 303") e restaurando a nova. O e2e foi escrito depois da tela e validado por mutação (tirar `frame-src` deixa os 2 testes vermelhos).
- **Chave "força interação" (`3x...FF`) não foi usada**: exigiria subir o app com outra chave e clicar dentro do iframe (shadow root fechado). O widget visível foi coberto com a chave "sempre passa" (`appearance: always`).
- **Link "Esqueci minha senha"** aponta para `/esqueci-a-senha`, que só existe no 03-05. Hoje a rota protegida redireciona para `/entrar`. O link só aparece depois de uma falha ou durante a espera.
- **Bug no meu código, corrigido na hora:** a normalização do teste trocou "1 minuto" por "N minuto" (a regex `\d+ (s|min)` casa "1 min"). Ajuste do teste, não do app.

## Testes

| Suíte | Antes | Depois |
|-------|-------|--------|
| pgTAP | 29 arquivos / 864 | 29 / 864 (este plano não toca o banco; migrations inalteradas) |
| Vitest | 17 arquivos / 480 | 22 / 543 (`auth-direto` 6, `protecao-login` integração 17, unidade hash/ip/protecao-login 25, mais casos em `cabecalhos`, `gerar-dev-vars` e `configuracao`) |
| Playwright | 1 arquivo / 54 | 2 / 66 (11 testes x 6 projetos) |

`npm test` verde **duas vezes seguidas** (idempotente), depois dele `ingrediente_preco_correcao` = 0. `npm run licencas` OK, `npm audit --audit-level=high` 0 vulnerabilidades (nenhuma dependência nova). gitleaks limpo em cada commit e em `ca18436..HEAD` (7 commits). Varredura de caractere invisível sem saída. `Claude-Outputs/CLAUDE.md` idêntico ao da raiz (`cmp`).

## Mutações (furo aberto de propósito, teste vermelho, desfeito)

| # | Mutação | Resultado |
|---|---------|-----------|
| M1 | `[auth.captcha] enabled = false` (com `stop`/`start`) | vermelho: 4 do `auth-direto` (senha certa sem token, token vazio, supabase-js, recover) |
| P1 | `ip.ts` também lê `X-Forwarded-For` | vermelho: 1 unidade + 2 integração (XFF forjado espalha o contador) |
| P2 | sem o ramo da espera | vermelho: 3 (senha certa entra durante a espera; falhas, enumeração) |
| P3 | não registra a falha | vermelho: 9 |
| P4 | não registra o sucesso | vermelho: 1 (login certo zera) |
| P5 | sem rate limit | vermelho: 2 |
| P6 | CSP do Turnstile em todas as páginas | vermelho: 1 ("OUTRAS páginas continuam estritas") |
| P7 | e-mail sem minúsculas | vermelho: 2 unidade |
| P8 | IPv6 por endereço inteiro (sem /64) | vermelho: 3 unidade + 1 integração |
| P9 | sem validar o formato do token | vermelho: 5 (token "lixo com espaço" chegaria ao Auth, que aceita qualquer texto com o segredo de teste) |
| P10 | widget sempre discreto | vermelho: 3 |
| P11 | sem `Retry-After` | vermelho: 2 |
| P12 | envio sem token conta como falha | vermelho: 1 |
| P13 | chave do rate limit fixa (todo mundo num balde) | vermelho: 6 |
| P14 | `clientAddress` antes do cabeçalho | vermelho só na unidade (1); o `astro preview` local devolve o mesmo IP nos dois caminhos, então a integração não distingue |
| P15 | hash do IP sem etiqueta de tipo | vermelho: 1 |
| P16 | sem o link "Esqueci minha senha" | vermelho: 1 |
| E1 | e2e: tirar `frame-src` da CSP | vermelho: 2 (o widget não carrega) |

Todas desfeitas por cópia do arquivo; a M1 exigiu `supabase stop && start` de ida e de volta (nunca `--no-backup`).

## Conceitos para estudar

- **CAPTCHA e Turnstile.** Um CAPTCHA pede uma prova de que quem envia é uma pessoa. O Turnstile da Cloudflare quase nunca mostra quebra-cabeça: o navegador faz uma prova invisível e devolve um **token** de uso único. No modo `interaction-only` o widget só aparece se a Cloudflare achar o acesso suspeito; a partir da 4ª falha o servidor força o modo visível. O token só vale quando alguém o confere com o **segredo** do widget (por isso o servidor do app não o confere: o token vale uma vez e quem confere é o Auth).
- **Por que o caminho direto pela API do Auth precisava de CAPTCHA no próprio Auth.** A URL do Supabase e a chave `anon` são públicas por desenho. Quem chama `POST /auth/v1/token` direto nunca passa pelo nosso servidor, então contadores, esperas e desafios do app não existem para ele. Contar falhas DENTRO do Auth exigiria o hook de verificação de senha (plano Team). Ligar `[auth.captcha]` faz o próprio Auth recusar qualquer login sem token válido, de onde vier a chamada. O custo: todo login, inclusive o dos testes, manda `captchaToken`.
- **HMAC e normalização de e-mail.** HMAC é um hash com segredo: `HMAC(segredo, texto)`. O banco guarda só o resultado; sem o segredo (que fica no servidor) ninguém refaz o hash de um e-mail conhecido, ao contrário de um SHA-256 puro, que se desfaz testando e-mails comuns. A normalização (`trim().toLowerCase()`) faz `Ana@X` e ` ana@x ` caírem no mesmo contador, como o Auth já os trata como a mesma conta. A etiqueta `email:`/`ip:` impede que um e-mail e um IP com o mesmo texto colidam.
- **/64 do IPv6.** Quem tem IPv6 recebe uma rede de 2^64 endereços (o "/64") e troca de endereço à vontade. Contar por endereço seria inútil; contar pelos 4 primeiros grupos conta a casa, não o aparelho. IPv4 escrito como IPv6 (`::ffff:a.b.c.d`) vale como o IPv4.
- **De onde vem o IP.** `CF-Connecting-IP` é escrito pela Cloudflare e sobrescreve o que o cliente mandar. `X-Forwarded-For` é escrito pelo cliente: lê-lo deixa o atacante escolher o próprio IP.
- **Rate limit do Workers.** Um binding (`ratelimits` no `wrangler.jsonc`) com `limit(chave)` conta chamadas por chave num período de 10 ou 60 s. É por local de execução e aproximado: uma camada entre várias, não a única. Funciona em `*.workers.dev`; a regra do WAF só em domínio próprio.
- **CSP com domínio, hash e nonce.** A CSP lista o que a página pode carregar. Domínio: libera um arquivo externo de um endereço (`challenges.cloudflare.com`). Hash: libera um `<script>` inline pelo SHA do conteúdo exato. Nonce: libera inline com uma senha descartável por resposta. O widget implícito evita os dois: o único script é um arquivo externo.
- **Shadow root fechado.** O Turnstile monta o iframe dentro dele; o Playwright não o alcança por seletor, só mede a `<div>` que o contém e a lista de frames.
- **Falhar fechado.** Se o contador não responde, a tela recusa (503) em vez de deixar entrar sem contar.

## Resíduos para a auditoria da Fase 3 (documentados, não são bugs)

1. **Rajada simultânea (resíduo 4 do 03-03) NÃO foi tratada nem testada.** Requisições paralelas do mesmo e-mail podem passar todas pela leitura de `login_situacao` antes de a primeira gravar. O que limita: cada tentativa precisa de um token do Turnstile de uso único (quem não tem um desafio resolvido por tentativa é barrado), e o rate limit é de 20/min por IP. Não é limite por e-mail em rajada.
2. **Quem troca de /64 a cada tentativa foge do contador por IP**; sobra o por e-mail (espera até 10 min por hora, nunca bloqueio permanente) e o CAPTCHA. A espera imposta à vítima continua inerente (resíduo 3 do 03-03).
3. **Normalização de e-mail só `trim` + minúsculas.** O Auth pode tratar mais variações como a mesma conta; não foi verificado se alguma escapa do contador.
4. **Sem IP confiável (sem cabeçalho nem endereço)** todos caem no balde "desconhecido": 10 falhas de qualquer um impõem o desafio a todos. Só acontece fora da Cloudflare.
5. **Cloudflare fora do ar = ninguém entra** (o token nunca chega e o Auth não valida). Escolha de segurança; riscos a avaliar.
6. **Chave real do Turnstile NÃO foi testada.** Todo o fluxo rodou com as chaves de teste. Com uma chave real, um desafio interativo pode pedir permissões que a CSP ainda não libera (só `script-src` e `frame-src` foram necessários com a chave de teste). Conferir no 03-09, com o domínio final.
7. **Binding de rate limit só foi exercitado no workerd local** (simulado e exato); na nuvem a contagem é aproximada e por local.
8. **Tempo de resposta (enumeração por tempo) não foi medido**; as respostas e mensagens são idênticas, mas o caminho de e-mail inexistente e o de senha errada não foram cronometrados.
9. **A expiração da espera (voltar a poder entrar após 30 s) não foi testada pela rede** (o teste não espera 30 s); a regra do tempo está no pgTAP do 03-03.
10. **Linhas de IP ficam no banco até 24 h** (o Vitest não alcança `interno`); e-mails são zerados no `afterAll`.

## Pendente

- **AUTH-02 não foi marcado como concluído:** a parte local está provada, mas o requisito cita o CI com chaves de teste e o CI não rodou (push só com pedido). Marcar depois do primeiro CI verde.
- **AUTH-07 fica aberto:** o binding do Worker está pronto, mas a regra de rate limit do WAF (só em domínio próprio, Q6) e a conferência dos limites nativos do Auth na nuvem são do 03-09.
- **Não verificado:** `supabase start` lendo `TURNSTILE_SECRET_AUTH` só do ambiente (sem `supabase/.env`); o CI é o primeiro a provar. Um clone novo precisa criar `supabase/.env` ou exportar a variável antes do `start` (`.env.example` explica); o comportamento do CLI sem a variável não foi observado.
- 03-05: criar `/esqueci-a-senha` (hoje o link redireciona) e torná-lo permanente na tela.
- 03-07: decidir hash/nonce para a 1ª ilha Svelte (esta tela não usa ilha).
- 03-09: segredo do widget real no painel do Supabase (Authentication > Attack Protection), `wrangler secret put LOGIN_HMAC_SEGREDO`, `TURNSTILE_SITE_KEY` no Worker, regra do WAF se houver domínio, conferir limites do Auth e as 3 RPCs `login_*` no roteiro de grants (pendência herdada do 03-03).
- Para o DECISOES: widget implícito sem ilha; rate limit 20/min por IP; falha fechada; token ausente e `captcha_failed` não contam como falha de senha.

## Self-Check: PASSED

- Arquivos criados existem (hash, ip, turnstile, protecao-login, 5 testes e `Claude-Outputs/capturas/03-04/` com 30 PNG).
- Commits `809ddb1`, `1bdb16e`, `47316a4`, `3cf4f11`, `81a0ee3`, `1d23da1`, `b9d52f0` são ancestrais de HEAD (7 medidos com `git rev-list --count ca18436..HEAD`).
- `npm test` (pgTAP 864 e Vitest 543, duas vezes) e `npm run e2e` (66) verdes; `ingrediente_preco_correcao` = 0.
