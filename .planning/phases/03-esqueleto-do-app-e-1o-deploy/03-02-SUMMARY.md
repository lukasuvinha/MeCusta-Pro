---
phase: 03-esqueleto-do-app-e-1o-deploy
plan: 02
subsystem: sessao-e-seguranca-do-front
tags: [astro, middleware, supabase-ssr, cookie-httponly, jwt, csrf, csp, redirect-aberto, playwright, b1, b4]

requires:
  - phase: 03-01
    provides: Astro 7 SSR no workerd, marca.ts, tokens.css, Base.astro, Playwright com 6 projetos, helper de integração
provides:
  - cliente Supabase de servidor por requisição (cookie HttpOnly, SameSite=Lax, Secure fora do localhost)
  - middleware com getClaims (assinatura conferida, renovação sem pedir login), lista fechada de rotas públicas, CSRF e cabeçalhos
  - telas /entrar, /sair (só POST) e / mínima com o nome da confeitaria
  - jwt_expiry = 900 (B4) e prova de que nada do Supabase chega ao navegador (B1)
  - helper tests/integracao/app.ts (sobe o app no workerd) e scripts/gerar-dev-vars.mjs
affects: [03-03, 03-04, 03-05, 03-06, 03-07, 03-08, 03-09]

actuals:
  tokens: 28000
  tasks: 3
  commits: 7
plan_head_before: d1cabce6a75c3c809f1ecbef0f613d0c8c12eca5
plan_head_after: 5eb0e9e74419619d248b8eea1a19bb222901013e

tech-stack:
  added:
    - "@supabase/ssr 0.12.7"
    - "@supabase/supabase-js 2.120.0 (passou de devDependencies para dependencies)"
  patterns:
    - "Um cliente Supabase por requisição, com os cookies daquela requisição"
    - "Rota nova nasce protegida: só a lista fechada ROTAS_PUBLICAS abre sem sessão"
    - "CSRF no middleware para qualquer método que altera estado e qualquer content-type"
    - "CSP estrita sem inline: CSS sempre em arquivo (inlineStylesheets: never)"
    - "Varredura de vazamento depois do build (lida dentro do teste, não na declaração do describe)"

key-files:
  created:
    - src/lib/supabase/servidor.ts
    - src/lib/supabase/cookies.ts
    - src/lib/seguranca/volta.ts
    - src/lib/seguranca/origem.ts
    - src/lib/seguranca/cabecalhos.ts
    - src/middleware.ts
    - src/env.d.ts
    - src/pages/entrar.astro
    - src/pages/sair.ts
    - scripts/gerar-dev-vars.mjs
    - tests/integracao/app.ts
    - tests/integracao/sessao.test.ts
    - tests/integracao/sem-supabase-no-navegador.test.ts
    - tests/unidade/volta.test.ts
    - tests/unidade/cabecalhos.test.ts
    - tests/unidade/gerar-dev-vars.test.ts
    - tests/e2e/login.spec.ts
    - tests/e2e/preparar.ts
    - Claude-Outputs/capturas/03-02/ (12 PNG)
  modified:
    - supabase/config.toml
    - src/pages/index.astro
    - astro.config.mjs
    - playwright.config.ts
    - .github/workflows/ci.yml
    - .env.example
    - package.json
    - package-lock.json
    - tests/integracao/ambiente.ts
    - tests/integracao/app-no-ar.test.ts
    - tests/integracao/configuracao.test.ts
    - tests/integracao/verificar-compilador.test.ts
    - CLAUDE.md
    - Claude-Outputs/CLAUDE.md
  removed:
    - tests/e2e/amostra.spec.ts

key-decisions:
  - "CSRF só no nosso middleware: security.checkOrigin do Astro fica desligado (ele responde 403 antes do middleware, sem cabeçalhos de segurança, e só olha content-types de formulário)"
  - "Logout com scope local: derruba só o aparelho que saiu (o padrão global derrubaria o celular ao sair do PC)"
  - "Secure do cookie decidido pelo host (fora do localhost), não pelo esquema http/https"
  - "getClaims sem consulta ao Auth a cada requisição: limite do B4 aceito e documentado (access token vale até 15 min depois do logout)"
  - "A página pública de amostra do esqueleto deixou de existir: ela passou a ser /entrar"

requirements-completed: [APP-02, APP-06]
---

# 03-02: sessão no servidor, B1 e B4

Executado por executor do GSD, sequencial, sem worktree, na branch `fase-3/esqueleto-do-app`.

## O que foi feito

| Tarefa | Commits | Resultado |
|--------|---------|-----------|
| Preparo | `1f62c97` | `@supabase/ssr` 0.12.7 (MIT; licenças OK, `npm audit` 0 vulnerabilidades); `scripts/gerar-dev-vars.mjs` copia URL e chave anon do `supabase status` local para o `.dev.vars` (recusa URL não local, nunca a service_role) |
| 1. `jwt_expiry = 900` e cliente de servidor | `e83ef34`, `b499f41`, `3a1b1b1` | config.toml com 900 e comentário (containers reiniciados); teste de configuração confere `exp - iat = 900` e `expires_in = 900`; cookie HttpOnly + SameSite=Lax + Path=/ + Secure fora do localhost |
| 2. Middleware, /entrar, /sair e cabeçalhos | `b499f41`, `3a1b1b1` | `getClaims()`, rotas protegidas por lista fechada, CSRF, ?volta= por allowlist, CSP/Referrer-Policy/nosniff/frame-ancestors/Permissions-Policy/COOP/HSTS (só https), `Cache-Control: no-store` em HTML; `sessao.test.ts` com 39 testes |
| 3. Prova do B1 | `f745d6e` | varre `src/`, `dist/client/` e o HTML servido; e2e confere que o navegador só fala com o próprio app |
| e2e e CI | `cfbca9c` | `login.spec.ts` (9 testes x 6 projetos); job `app` do CI sobe o Supabase local |
| Documentação | `5eb0e9e` | CLAUDE.md e espelho idênticos |

## Desvios

- **[Rule 3] `/` deixou de ser pública:** o plano pede que toda rota exija sessão, então a página de amostra (usada por `app-no-ar.test.ts` e `amostra.spec.ts`) saiu. Os testes passaram a usar `/entrar` (HTML, marca, fontes, 404); `amostra.spec.ts` foi removido e suas checagens (tema, fontes, foco, 44 px, sem rolagem horizontal) viraram parte de `login.spec.ts`. As capturas de 03-01 ficam como histórico.
- **[Rule 2] CSRF próprio em vez do `checkOrigin` do Astro:** com o do Astro ligado, a resposta 403 sai sem os cabeçalhos de segurança (ele roda antes do middleware) e o content-type JSON passa batido. A conferência é nossa e cobre os dois casos.
- **[Rule 3] Arquivos fora da lista do plano:** `.github/workflows/ci.yml` (o e2e agora faz login, então o job precisa do Supabase local), `package.json` (`predev`/`prepreview` geram o `.dev.vars`), `.env.example`, `tests/integracao/ambiente.ts` (exporta `statusLocal()`), `tests/integracao/verificar-compilador.test.ts` (o `predev` ganhou um segundo passo; o check do compilador continua o primeiro), CLAUDE.md.
- **Ordem do TDD no e2e:** os testes de integração e unidade foram escritos e vistos vermelhos antes do código. O `login.spec.ts` foi escrito depois da implementação (precisa da tela pronta para descrever o DOM); a validação dele veio por mutação (abaixo).
- **Bug no meu teste, corrigido:** a varredura de `dist/client` lia o diretório ao declarar o `describe`, antes do build do `beforeAll`, e por isso a primeira mutação do B1 passou despercebida. Agora lê dentro de cada teste. Foi o exemplo prático de por que toda mutação precisa ser rodada.

## Achados que importam para os próximos planos

1. **Limite do B4 (decisão a registrar):** `getClaims()` aceita o access token de uma sessão já revogada até ele vencer (medido: depois do `signOut`, `getClaims` aceita o token, e `getUser` o recusa). O logout garante revogar o refresh token. Cookie roubado e reenviado depois do logout ainda abre páginas por até 15 min, e o PostgREST também aceita o JWT nesse prazo. É o que o 900 s limita. Teste `LIMITE CONHECIDO` documenta isso; se um dia o middleware passar a consultar o Auth a cada requisição, o teste avisa. Fechar de vez custa uma ida ao Auth por requisição: decisão do Lukas.
2. **CSP estrita x ilhas Svelte (alerta para o 03-07):** confirmado no build com uma ilha `client:load`: o Astro emite `<script>` e `<style>` inline (`astro-island`), e a CSP atual (`script-src 'self'`, `style-src 'self'`) os bloqueia, então a ilha não hidrata. Antes da 1ª ilha: `security.csp` do Astro (hashes) ou hashes em `cabecalhos.ts`, com teste. O Turnstile do 03-04 também pede `script-src` e `frame-src` da Cloudflare.
3. **A CSP é uma segunda barreira do B1:** mutação com script externo fazendo `fetch` ao Supabase deixou o e2e verde (o navegador bloqueou antes de enviar, `connect-src 'self'`); só ficou vermelho com a CSP relaxada também. O e2e vigia o caso em que alguém afrouxa as duas.
4. **O Astro desacopla o `astro preview` sob agente de IA** e o Vite preview só aceita hosts locais (o teste do `Secure` usa `app.localhost`).

## Testes

| Suíte | Antes | Depois |
|-------|-------|--------|
| pgTAP | 27 arquivos / 800 | 27 / 800 |
| Vitest | 11 arquivos / 360 | 16 / 465 |
| Playwright | 1 arquivo / 30 | 1 / 54 (9 testes x 6 projetos) |

Novos: `sessao.test.ts` 39, `sem-supabase-no-navegador.test.ts` 8, `volta.test.ts` e `cabecalhos.test.ts` 34, `gerar-dev-vars.test.ts` 12, caso novo em `configuracao.test.ts`. `app-no-ar.test.ts` 7 (eram 5). `npm run licencas` OK; `npm audit --audit-level=high` 0 vulnerabilidades; gitleaks limpo nos 7 commits; varredura de caractere invisível sem saída.

Cada teste de segurança foi visto falhar pelo motivo certo antes do código (RED: 28 falhas por rota inexistente, módulo ausente, `jwt_expiry` 3600) e depois validado por mutação.

## Mutações (furo aberto de propósito, teste vermelho, desfeito)

| # | Mutação | Resultado |
|---|---------|-----------|
| M1 | `getClaims` trocado por `getSession` (confia no cookie) | vermelho: 2 (claims adulteradas, JWT com assinatura falsa) |
| M2 | logout sem `signOut` (só apaga cookie) | vermelho: 2 (refresh token antigo aceito; cookie guardado renova) |
| M3 | `origemPermitida` sempre true | vermelho: 6 (Origin alheia, "null", sem Origin, cross-site, JSON, logout) |
| M4 | `?volta=` devolvido sem validar | vermelho: 21 (unidade + login com volta externa) |
| M5 | cookie sem HttpOnly | vermelho: 2 |
| M6 | cookie nunca Secure | vermelho: 2 |
| M7 | `/` vira rota pública | vermelho: 7 |
| M8 | CSP com `unsafe-eval` | vermelho: 2 |
| M9 | CSP sem `frame-ancestors` | vermelho: 2 |
| M10 | GET `/sair` faz logout | vermelho: 1 |
| M11 | `signOut` global | **verde na 1ª versão do teste** (não detectada); corrigi o teste (renova a sessão do outro aparelho com access token vencido) e a mutação ficou vermelha: 1 |
| M12 | sem `Cache-Control: no-store` | vermelho: 1 |
| M13 | mensagem de login diferente por tipo de erro | vermelho: 2 |
| M14 | conferência de origem ignora JSON | vermelho: 2 |
| B1-a | ilha Svelte com `createBrowserClient` e a URL da API | vermelho: 3 (src, URL/chaves em dist/client, createBrowserClient em dist/client); a 1ª versão do teste deixou passar parte (bug de ordem de leitura, corrigido) |
| B1-b | script externo com `fetch` ao Supabase + `connect-src *` | e2e vermelho; só com `connect-src 'self'` fica verde (a CSP bloqueia) |
| B4 | `jwt_expiry` em 3600 | vermelho antes da mudança (esperado 900, recebido 3600) |

Tudo desfeito com cópia de arquivo (nenhuma mutação em banco; o stack local só foi reiniciado e recebeu `db reset` uma vez após o stop/start).

## Conceitos para estudar

- **Cookie:** `HttpOnly` (o JavaScript da página não lê, então XSS não rouba a sessão), `SameSite=Lax` (não vai em POST vindo de outro site), `Secure` (só por HTTPS; desligado só no localhost) e `Path=/`.
- **JWT, `exp` e `iat`:** o access token é um texto assinado com validade (`exp`), emitido em `iat`; 900 s = `exp - iat`. Quem confere só olha assinatura e validade, por isso ele vale depois do logout até vencer.
- **Refresh token:** credencial longa que troca por um access token novo; no logout é revogada no Auth. Com rotação, cada troca gera um novo.
- **`getClaims` x `getSession`:** `getClaims` verifica a assinatura do JWT; `getSession` só lê o cookie e não prova nada. Nunca autorizar com `getSession` no servidor.
- **Middleware:** código que roda antes de toda página; centraliza regra para nenhuma tela esquecer (porta, CSRF, cabeçalhos).
- **CSRF e cabeçalho `Origin`:** outro site faz o navegador da dona enviar um POST com o cookie dela. Defesa: `SameSite=Lax` e conferir `Origin`/`Sec-Fetch-Site`; sem os dois, recusar.
- **Redirect aberto:** `?volta=https://site-mau` usa o domínio confiável para levar a vítima a outro site; `//x`, `/\x` e tabulação escondida são truques para driblar filtros ingênuos. Defesa: allowlist de caminho interno.
- **CSP:** lista do que a página pode carregar. `script-src 'self'` barra `<script>` injetado; `connect-src 'self'` impede o navegador de falar com o Supabase; `frame-ancestors 'none'` impede ser embutida em iframe (clickjacking); `form-action 'self'` impede formulário injetado de enviar a senha para fora; `base-uri 'none'` e `object-src 'none'` fecham brechas menores.
- **Outros cabeçalhos:** `nosniff` (o navegador não adivinha tipo de arquivo), `Referrer-Policy` (só o domínio sai em links), `Permissions-Policy` (desliga câmera, microfone etc.), `X-Frame-Options` (versão antiga do frame-ancestors), COOP (isola a janela), HSTS (só HTTPS por 1 ano, só em produção), `Cache-Control: no-store` (o "voltar" não mostra página de quem saiu).
- **Mutation testing:** abrir o furo de propósito e ver o teste ficar vermelho; a M11 e o bug de ordem do B1 mostram teste que parecia bom e não era.

## Pendente

- **APP-05 não foi marcado como concluído:** a parte de código (navegador nunca fala com o Supabase) está provada, mas o requisito inclui o checklist de deploy que chama `/pg/query` e `/pg/tables` na nuvem sem chave (03-09).
- CI verde no push da branch (o job `app` agora sobe o Supabase local): só com pedido do Lukas.
- A nuvem precisa do mesmo `jwt_expiry = 900` (checklist do 03-09; o painel pode não aceitar valor tão baixo em todos os planos: conferir).
- CSP x ilhas (alerta 2) e o limite do B4 (alerta 1) para o Lukas decidir/registrar no DECISOES.
