# Phase 3: Esqueleto do app + 1º deploy - Context

**Gathered:** 2026-12-04
**Status:** Plano escrito, **aguardando aprovação do Lukas** (nada executado; decisões "a confirmar" na tabela abaixo)

<domain>
## Phase Boundary

Primeira fase com front. Entrega:

- **App Astro SSR + ilhas Svelte** no adaptador Cloudflare, com `src/config/marca.ts` como fonte única da marca.
- **`src/styles/tokens.css` gerado de `Claude-Outputs/design-system/tokens.json`** (claro/escuro) e fontes hospedadas no app.
- **MFA TOTP opcional** (pedido do Lukas, 2026-12-04), com `aal2` exigido no banco por policy restritiva.
- **Login e logout** com Supabase Auth, sessão só no servidor (cookie HttpOnly), `jwt_expiry = 900` com renovação no SSR.
- **Proteção de login (B2)**: contadores por e-mail e por IP, Turnstile, atraso com teto, "Esqueci minha senha", aviso à dona.
- **Navegação de 4 destinos** (Início, Vendas, Cardápio, Cadastros) com páginas vazias, testada em 390 e 1366 px, claro e escuro.
- **1º deploy** (Cloudflare Workers + Supabase Cloud), com checklist (A11, grants, C2, B1). `db push` e `wrangler deploy` só com
  pedido explícito do Lukas.

**Fora desta fase:** telas de cadastro (Fase 4), qualquer dado de negócio na tela além do nome da confeitaria, passkey
(fase 3.1, Q10), PWA (Fase 8), animações elaboradas (Fase 9).

</domain>

<decisions>
## Implementation Decisions

### Travadas (DECISOES.md e ROADMAP, critérios 1–10 da Fase 3)
- **L1 (B1):** o navegador nunca fala com a API do Supabase. Todo acesso passa pelo SSR. Checklist de deploy: `/pg/query` e
  `/pg/tables` na nuvem, sem chave, respondem 401 ou 404.
- **L2 (B2):** contadores por e-mail **e** por IP, janela deslizante, no Postgres, controlados no SSR; Turnstile a partir de 4
  falhas; atraso progressivo com teto de 10 min, nunca bloqueio permanente; "Esqueci minha senha" sempre funciona; e-mail de
  aviso à dona no limite; login certo zera; rate limit da Cloudflare + limites nativos do Auth; teste de logins errados na
  nuvem só com pedido. Recuperação de senha e SMTP entram nesta fase.
- **L3 (B4):** `jwt_expiry = 900` com renovação da sessão no servidor.
- **L4 (C2, A11, grants):** antes do 1º `db push`: locale/encoding da nuvem conferidos (só leitura), roteiro
  `infra/producao/conferir-grants-nuvem.sql`, nunca `--include-seed`.
- **L5 (A13):** nenhum `set:html`/`{@html}` com dado da usuária; teste com `<script>alert(1)</script>` e `=HYPERLINK("http://x")`.
- **L6 (visual):** regras 1–7 do `design-system/README.md`; fontes via `@fontsource` (nunca Google Fonts); ícones Lucide.
- **L7 (processo):** planejar e parar. Sem executar, commitar, dar push ou abrir PR sem pedido.

### A confirmar (propostas deste plano; detalhes e motivo no `Claude-Outputs/017-fase3-plano.md`, seção 3)

| # | Pergunta | Proposta |
|---|---|---|
| Q1 (**decidida 2026-12-04: opção recomendada**) | **A API do Auth é pública** (a chave anon é pública): um atacante chama `/auth/v1/token` direto e pula toda a proteção do SSR. Como fechar? | **CAPTCHA nativo do Supabase Auth com Turnstile ligado sempre** (modo gerenciado, quase sempre invisível); o SSR mantém os contadores, o atraso e o desafio interativo a partir de 4 falhas. O hook de verificação de senha resolveria no banco, mas só existe no plano Team. |
| Q2 | Como o SSR grava os contadores, se ele usa a chave anon antes do login? | Funções `SECURITY DEFINER` executáveis por `anon`, com efeito limitado (só somar falha e ler a situação; zerar só como `authenticated`, para o próprio e-mail). Nada de `service_role`. |
| Q3 | Guardar e-mail e IP como? | **HMAC-SHA-256 com segredo do servidor** (`LOGIN_HMAC_SEGREDO`); o banco só vê hashes. Linhas com mais de 24 h são apagadas. |
| Q4 | Números da janela e do atraso | Janela deslizante de 1 h. Desafio interativo do Turnstile a partir de 4 falhas por e-mail **ou** 10 por IP. Atraso a partir da 6ª falha por e-mail: 30 s, dobrando, teto 10 min. Aviso à dona ao chegar ao teto, no máximo 1 por 24 h. |
| Q5 (**adiada para o 03-09**) | Provedor de e-mail transacional (SMTP do Auth na nuvem + aviso à dona) | Lukas escolhe (ex.: Resend ou Brevo). Exige domínio verificado. No local, Mailpit (SMTP do Auth e API de envio). |
| Q6 (**adiada para o 03-09; inclinação: `app.<DOMINIO>`**) | Domínio próprio no 1º deploy? | Recomendo sim, se houver: e-mail precisa de domínio verificado e a regra de rate limit do WAF só vale em zona própria. Sem domínio: `*.workers.dev` + binding de rate limit do Worker. |
| Q7 (**aceita 2026-12-04**) | Fontes `@fontsource` são **OFL-1.1**, fora da allowlist de licenças | Incluir `OFL-1.1` na allowlist (licença de fonte, compatível para empacotar com software AGPL). Só com pedido do Lukas (CLAUDE.md). |
| Q8 | Playwright entra já na Fase 3 (o CLAUDE.md diz Fase 6) | Sim: os critérios 3 e 6 pedem teste visual e de navegador. Viewports 390, 768 e 1366 (o 768 cobre o trilho), claro e escuro. CLAUDE.md atualizado na mesma tarefa. |
| Q10 (**decidida: fase 3.1**) | Passkey opcional (pedido de 2026-12-04) | Fase 3.1, depois de fixar o endereço do app (`rp_id`); API experimental no Supabase. |
| Q11 (**aprovada 2026-12-04**) | Allowlist e dupla licença | Tirar GPL-3.0/AGPL da allowlist de dependências. |
| Q9 | Tema | Três opções (sistema, claro, escuro) guardadas em cookie, aplicadas no SSR (sem piscar). |

### Claude's Discretion
- `session: false` no adaptador (a sessão é a do Supabase em cookie; não precisa de KV).
- Nomes de arquivos, rotas (`/entrar`, `/sair`, `/esqueci-a-senha`, `/redefinir-senha`, `/`, `/vendas`, `/cardapio`, `/cadastros`).
- Cabeçalhos de segurança no middleware (CSP, `frame-ancestors 'none'`, `Referrer-Policy`, `Permissions-Policy`, HSTS na nuvem).

</decisions>

<specifics>
## Specific Ideas

- Casos de ataque novos da fase (viram teste): login direto na API do Auth sem token de CAPTCHA; zerar contador de outro e-mail;
  inflar contador com hash inválido ou texto enorme; reusar cookie depois do logout; refresh token depois do logout; POST de login
  com `Origin` de outro site (CSRF); cookie lido por `document.cookie`; chave/URL do Supabase no JavaScript enviado ao navegador;
  XSS no nome da confeitaria e nas observações; redirect aberto (`/entrar?volta=https://x`); enumeração de e-mail pela mensagem de
  erro ou pelo tempo de resposta do "Esqueci minha senha".
- O nome da confeitaria na barra do topo é o primeiro dado da usuária na tela: é por ele que passa o teste de XSS de saída.

</specifics>

<deferred>
## Deferred Ideas

- Passkey opcional (fase 3.1, Q10).
- Repetir o teste de logins errados na nuvem (só com pedido do Lukas).
- Proteção da `main` e Dependabot (decisão do Lukas, fora do código).

</deferred>
