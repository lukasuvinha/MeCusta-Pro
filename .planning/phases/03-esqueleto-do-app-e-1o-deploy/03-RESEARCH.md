# Phase 3: Esqueleto do app + 1º deploy - Research

**Pesquisado:** 2026-12-04 · **Confiança:** média-alta (versões conferidas no npm; comportamento do Astro 7 a confirmar no 1º build)

## Versões (npm, 2026-12-04)

| Pacote | Versão | Licença | Uso |
|---|---|---|---|
| `astro` | 7.4.14 | MIT | SSR, compilador Rust, Vite 8 |
| `@astrojs/cloudflare` | 14.4.10 | MIT | adaptador (peer: `astro ^7.4`, `wrangler ^4.125`) |
| `@astrojs/svelte` / `svelte` | 9.1.6 / 5.60.2 | MIT | ilhas |
| `@supabase/ssr` | 0.12.7 | MIT | cliente de servidor com cookies (peer: `supabase-js ^2.114`; o projeto tem 2.120.0) |
| `wrangler` | 4.171.0 | MIT OR Apache-2.0 | deploy, `.dev.vars` |
| `@playwright/test` | 1.65.2 | Apache-2.0 | e2e e capturas |
| `@axe-core/playwright` | 4.14.1 | MPL-2.0 | contraste e acessibilidade automáticos |
| `@fontsource/outfit`, `@fontsource/roboto` | 5.3.0 | **OFL-1.1** | fontes hospedadas (Q7) |
| `@lucide/svelte` | 1.87.0 | ISC | ícones (o README cita `lucide-svelte`, que está congelado em 1.0.1; o pacote mantido é `@lucide/svelte`) |

**Instalação de teste** (pasta temporária, fora do repo): 344 pacotes; `npm audit` sem vulnerabilidades; `npm run licencas`
reprova só os dois `@fontsource` (OFL-1.1). Tudo o mais passa na allowlist atual.

## Astro 7 + Cloudflare 14 (o que muda em relação ao que se lê em tutoriais antigos)

- `Astro.locals.runtime` **não existe mais**. Variáveis e segredos: `import { env } from 'cloudflare:workers'` (ou `astro:env`).
  Valores locais em `.dev.vars` (no `.gitignore` pelo padrão `.env*`? **Não**: `.dev.vars` precisa entrar no `.gitignore`).
- `astro dev` e `astro preview` rodam no **workerd** (o mesmo runtime da nuvem), não no Node: o ambiente local fica fiel.
- `wrangler.jsonc` com `"main": "@astrojs/cloudflare/entrypoints/server"`; Cloudflare Pages não é mais suportado (só Workers).
- Sessões do Astro usam KV por padrão: `session: false` (a sessão é a do Supabase em cookie).
- Astro 7: compilador Rust mais estrito (tag sem fechar quebra o build; `<div>` dentro de `<p>` não é mais corrigido),
  `compressHTML: 'jsx'` (espaço entre elementos inline pode sumir), `src/fetch.ts` reservado.
- A confirmar no 1º build: `security.checkOrigin` (CSRF) ligado por padrão em rotas SSR e o suporte a CSP (`security.csp`).

## Supabase SSR

- `createServerClient(url, chave, { cookies: { getAll, setAll }, cookieOptions })` com `parseCookieHeader`; `setAll` grava
  com `Astro.cookies.set` e repassa os cabeçalhos de cache que a biblioteca manda.
- **Proteger página com `getClaims()`** (confere a assinatura do JWT e renova a sessão perto de expirar). `getSession()` não
  serve para autorizar no servidor.
- O exemplo oficial grava o cookie **sem** `httpOnly` (para o cliente do navegador ler). Como aqui o navegador nunca fala com o
  Supabase (B1), passamos `cookieOptions: { httpOnly: true, secure, sameSite: 'lax', path: '/' }`.
- `signOut()` revoga o refresh token no Auth; o access token continua válido até expirar (por isso o B4: 15 min).

## Proteção de login: o furo que o plano precisa fechar (Q1)

- A chave anon é pública e a URL do Supabase Cloud também. Quem quiser chama `POST /auth/v1/token?grant_type=password`
  direto, sem passar pelo Worker. Contadores e CAPTCHA **só no SSR** não pegam esse caminho.
- **Password Verification Attempt Hook** (o lugar certo para contar falhas dentro do Auth) existe só nos planos **Teams e
  Enterprise**. Fora de alcance.
- **CAPTCHA nativo do Auth** (`[auth.captcha]`, `provider = "turnstile"`): o Auth passa a exigir um token válido em login,
  cadastro e recuperação de senha, venha a chamada de onde vier. Está no plano Free. Um token do Turnstile vale **uma vez** e é
  conferido com o segredo **de um widget só**: o SSR não pode conferir o mesmo token antes de repassá-lo ao Auth.
  Por isso a proposta é um widget gerenciado com `appearance: 'interaction-only'` (só aparece quando a Cloudflare acha
  suspeito) em todo login, e o SSR **força** o desafio interativo a partir de 4 falhas (renderiza o widget visível e recusa o
  envio sem token).
- Limites nativos do Auth por IP (`sign_in_sign_ups`) não foram aplicados no local (auditoria 010). Na nuvem, conferir no
  painel; não confiar neles como barreira única.

## Rate limit da Cloudflare

- Regra de rate limit do WAF só vale numa **zona própria** (domínio). Em `*.workers.dev` não há WAF.
- **Binding de rate limit do Worker** (`ratelimits` no `wrangler.jsonc`, GA desde 2025-09): `env.LIMITE_LOGIN.limit({ key })`,
  períodos de 10 ou 60 s, funciona também no `astro dev` (simulado). Serve com ou sem domínio. Proposta: os dois, se houver
  domínio; só o binding, se não houver.

## E-mail

- Local: o Supabase CLI tem o Mailpit (`[local_smtp]`, hoje desligado pela D14). Religar com motivo. Ele também tem API HTTP
  de envio, que o adaptador de e-mail do app usa no local e no CI; na nuvem, o mesmo adaptador chama a API do provedor (Q5).
- Supabase Cloud sem SMTP próprio só manda e-mail para membros da organização (e com limite baixo): SMTP próprio é obrigatório.

## Turnstile em teste

- Chaves de teste públicas da Cloudflare: site `1x00000000000000000000AA` (sempre passa), `2x00000000000000000000AB` (sempre
  falha), `3x00000000000000000000FF` (força interação); segredos de teste correspondentes. Entram por variável de ambiente
  (`env(...)` no `config.toml`, `.dev.vars` local, `env:` no CI), nunca na allowlist do gitleaks.
- O Auth local confere o token chamando a Cloudflare: o CI precisa de rede (tem). Risco: teste instável se a Cloudflare cair.

## MFA e passkey (pedido de 2026-12-04)

- **TOTP:** `[auth.mfa.totp]` no `config.toml`; `mfa.enroll` devolve QR code (SVG em data URI) e segredo; `challenge` +
  `verify` elevam a sessão para `aal2`. O claim `aal` vai no JWT. Garantia no banco: policy `as restrictive` (a doc do
  Supabase traz o modelo "exigir aal2 de quem tem fator verificado", lendo `auth.mfa_factors`). Sem códigos de recuperação.
- **Passkey:** suportado mas **experimental** (`experimental: { passkey: true }` no supabase-js ≥ 2.105; `[auth.passkey]` e
  `[auth.webauthn]` com `rp_id` e até 10 `rp_origins`). **Trocar o `rp_id` inutiliza os passkeys cadastrados.** A cerimônia é
  start (Auth) → `navigator.credentials` (navegador) → verify (Auth); dá para o SSR fazer o start e o verify, a confirmar.

## Fontes

- [@astrojs/cloudflare](https://docs.astro.build/en/guides/integrations-guide/cloudflare/) ·
  [Upgrade to Astro v7](https://docs.astro.build/en/guides/upgrade-to/v7/) ·
  [Supabase: creating a client for SSR](https://supabase.com/docs/guides/auth/server-side/creating-a-client) ·
  [Supabase Auth Hooks (planos)](https://supabase.com/docs/guides/auth/auth-hooks) ·
  [Password Verification Hook](https://supabase.com/docs/guides/auth/auth-hooks/password-verification-hook) ·
  [Workers rate limit binding](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) ·
  [Supabase MFA](https://supabase.com/docs/guides/auth/auth-mfa) · [Supabase passkeys](https://supabase.com/docs/guides/auth/passkeys) ·
  [Brevo: limites do plano grátis](https://help.brevo.com/hc/en-us/articles/208580669)
