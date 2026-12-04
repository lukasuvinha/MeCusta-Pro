# 017 — Fase 3: Esqueleto do app + 1º deploy — plano

> Data: 2026-12-04 · Status: **AGUARDANDO APROVAÇÃO DO LUKAS**. Nada executado, nada commitado.
> Base: `main` em `5939462` (Fases 2 e 2.1 mescladas pela PR #2). Achados que entram aqui: **B1, B2, B4** (auditoria 010) e
> **C2** (auditoria 013), mais A11 e A13 (auditoria 004).
> Arquivos do GSD: `.planning/phases/03-esqueleto-do-app-e-1o-deploy/` (`03-CONTEXT.md`, `03-RESEARCH.md`, `03-01` a `03-09-PLAN.md`).

## 1. Objetivo

Sair de "banco testado sem tela" para "app no ar": a dona entra com e-mail e senha, vê a navegação de 4 destinos no visual do
MeCusta (celular e PC, claro e escuro) e sai. Tudo o que fala com o Supabase roda no servidor; o navegador só recebe HTML.
Telas de cadastro ficam para a Fase 4.

## 2. Como vai funcionar (visão geral)

```
navegador ── HTML e formulários ──►  Worker da Cloudflare (Astro SSR)
   (nunca fala com o Supabase)            │  cookie HttpOnly com a sessão da dona
                                          │  middleware: getClaims() confere a assinatura e renova o token de 15 min
                                          ▼
                              Supabase (Auth + PostgREST + Postgres com RLS)
```

**Conceitos novos para estudo:**

- **SSR e cookie HttpOnly.** O servidor monta a página. O cookie da sessão leva a marca `HttpOnly`, que impede o JavaScript da
  página de lê-lo: um XSS não consegue roubar a sessão.
- **Access token e refresh token.** O access token é um JWT que vale 15 min (B4); o refresh token troca por um novo sem pedir
  senha. No logout o Auth revoga o refresh token, mas o access token já emitido vale até expirar. Por isso 15 min, e não 1 h.
- **CSRF.** Outro site não pode mandar o navegador da dona fazer POST no app: o Astro confere o cabeçalho `Origin`.
- **Janela deslizante.** "Quantas falhas nos últimos 60 min, contando a partir de agora" (`count(*) filter (where ocorrido_em >
  now() - interval '1 hour')`), em vez de um contador que zera na virada da hora.
- **HMAC.** Um "hash com senha": o banco guarda `HMAC(segredo, e-mail)` e nunca o e-mail ou o IP em texto. Sem o segredo, quem
  ler a tabela não descobre de quem são as tentativas.

## 3. Decisões a confirmar

| # | Pergunta | Proposta | Por quê |
|---|---|---|---|
| **Q1** ✅ **decidida em 2026-12-04: CAPTCHA nativo do Auth sempre** | **A API do Auth é pública.** A chave anon e a URL do Supabase são públicas; quem quiser chama `/auth/v1/token` direto e pula toda a proteção do servidor. | **CAPTCHA nativo do Supabase Auth com Turnstile, ligado sempre**, em modo gerenciado (`interaction-only`: só aparece quando a Cloudflare acha suspeito). O servidor mantém os contadores e o atraso, e **força** o desafio visível a partir de 4 falhas. | É a única barreira que vale também para quem não passa pelo app. O hook de verificação de senha (contar falhas dentro do Auth) só existe no plano Team (US$ 599/mês). Muda a decisão B2 num ponto: o CAPTCHA passa a existir desde a 1ª tentativa, invisível na maioria das vezes. **Alternativa:** só no servidor, como decidido, aceitando que o caminho direto fica protegido só pelos limites nativos do Auth (que a auditoria 010 viu não funcionar no local). |
| Q2 | O servidor grava os contadores com a chave anon (antes do login não há sessão). | Funções `SECURITY DEFINER` executáveis por `anon`, que só somam falha e leem a situação; zerar só como `authenticated`. Nada de `service_role`. | O pior que um atacante faz chamando a função direto é somar falhas a um e-mail, o que ele já consegue errando a senha na tela; o teto de 10 min e o "Esqueci minha senha" limitam o estrago. |
| Q3 | E-mail e IP no banco | HMAC-SHA-256 com segredo do servidor; linhas com mais de 24 h apagadas | LGPD e repositório público: o banco não guarda quem tentou entrar. |
| Q4 | Números | Janela de 1 h. Desafio a partir de 4 falhas por e-mail ou 10 por IP. Atraso a partir da 6ª falha por e-mail: 30 s, 1 min, 2, 4, 8, teto 10 min. Aviso à dona ao chegar ao teto, no máximo 1 por 24 h. | Uma dona que erra 3 vezes não vê nada; um robô chega ao teto em ~11 tentativas por hora. |
| Q5 ⏸ | Provedor de e-mail (SMTP do Auth na nuvem + aviso à dona) | **Adiada para o 03-09 (2026-12-04)**: o Lukas escolhe e cria as contas com calma (explicação na seção 3.1). Recomendação: Brevo ou Resend com um **subdomínio só de envio** do domínio que já existe (ex.: `avisos.<DOMINIO>`), que não mexe no site da calculadora. No local, o Mailpit. | O SMTP padrão do Supabase Cloud só manda para membros da organização. |
| Q6 ⏸ | Domínio do app | **Adiada para o 03-09 (2026-12-04)**, com inclinação por `app.<DOMINIO>` (o domínio do MeCusta, para unificar site, cardápio e SaaS no futuro). O rate limit pelo binding do Worker vale em qualquer caso; a regra do WAF entra se for domínio próprio. | A regra do WAF só vale em zona própria; o binding funciona no workers.dev. Ver Q10: passkey fica presa ao domínio. |
| Q7 ✅ | Fontes `@fontsource` são **OFL-1.1** | **Aceita (2026-12-04)**: entra na allowlist. Não conflita com a AGPL nem com a dupla licença (seção 3.2). | Licença padrão de fontes; permite empacotar com software sob qualquer licença, inclusive proprietária. |
| Q8 | Playwright já na Fase 3 (o CLAUDE.md diz Fase 6) | Sim, com 390, **768** e 1366 px, claro e escuro | Os critérios 3 e 6 pedem navegador; o 768 cobre o trilho (600–1199). |
| Q10 ✅ | Passkey opcional (pedido de 2026-12-04) | **Decidido (2026-12-04): fase 3.1**, depois de definir o endereço final do app (seção 3.3). | O passkey fica amarrado ao domínio (`rp_id`): trocar de `workers.dev` para domínio próprio depois invalida todos os passkeys cadastrados. E a API do Supabase ainda é experimental. |
| Q11 ✅ | Allowlist de licenças e dupla licença | **Aprovada (2026-12-04)**: tirar GPL-3.0 e AGPL da allowlist de **dependências** (ficam MIT, BSD, Apache, ISC, MPL-2.0, LGPL, OFL...). | Uma dependência GPL/AGPL embutida no app impediria licenciar o MeCusta Pro como proprietário para um cliente. Hoje nenhuma está instalada. |
| Q9 | Tema | Sistema / claro / escuro, guardado em cookie e aplicado no servidor | Sem "piscar" claro antes do escuro. |

### 3.1 Q5 explicada: como funciona o e-mail do app

**Quais e-mails o app manda.** Dois tipos, os dois "transacionais" (um por evento, para uma pessoa; nada de marketing):
1. **E-mails do Supabase Auth:** link de "Esqueci minha senha" e, no futuro, convite de nova dona. Quem manda é o próprio Supabase.
2. **Aviso de tentativas de login** (B2): quem manda é o nosso servidor (o Worker).

**Por que precisa de um provedor.** O Supabase Cloud tem um SMTP de cortesia, mas ele só entrega para e-mails da equipe do
projeto e com limite de poucas mensagens por hora: serve para teste, não para a dona. Então contratamos um serviço de envio
(o "provedor"). O Supabase fala com ele por **SMTP** (usuário e senha do provedor, configurados no painel); o Worker fala com
ele pela **API HTTP** (uma chave em `wrangler secret put`). No local e no CI nada sai de verdade: tudo cai no **Mailpit**, a
caixa de e-mail falsa que o Supabase CLI já traz.

**Por que o domínio importa (entregabilidade).** Gmail e Outlook só confiam num e-mail se o domínio do remetente prova que
autorizou aquele envio. São 3 registros DNS:
- **SPF:** lista quais servidores podem mandar em nome do domínio.
- **DKIM:** o provedor assina cada e-mail; a chave pública fica no DNS e o Gmail confere a assinatura.
- **DMARC:** diz ao Gmail o que fazer com e-mail que falha nos dois de cima (entregar, spam ou recusar) e para onde mandar relatórios.

Sem isso o e-mail cai no spam ou é recusado. E **`*.workers.dev` não serve**: o DNS dele é da Cloudflare, você não pode criar
esses registros lá. Remetente `@gmail.com` por um provedor também não: o Gmail não assina por terceiros, e o e-mail chega como
suspeito ou nem chega.

**A saída sem mexer na calculadora: um subdomínio só de envio.** Com o domínio que você já tem, cria-se algo como
`avisos.<DOMINIO>` só para mandar e-mail. Os registros SPF/DKIM/DMARC ficam nesse subdomínio, não mexem no site da calculadora
(que continua no domínio principal) e não exigem que o app more no domínio. O remetente fica `nao-responda@avisos.<DOMINIO>`.
Isso também isola a reputação: se algum dia o app mandar algo que o Gmail não goste, o domínio principal não é afetado.

**O que você escolhe:**

| | Brevo | Resend |
|---|---|---|
| Plano grátis | 300 e-mails/dia (conferir na página deles) | cerca de 3.000/mês e 100/dia, 1 domínio (conferir) |
| SMTP para o Supabase | sim | sim |
| API para o Worker | sim | sim, bem simples |
| Sede / dados | França (UE, GDPR) | EUA |
| Pontos de atenção | painel cheio de marketing | o grátis é apertado por dia |

O volume do MeCusta Pro é minúsculo (uma recuperação de senha de vez em quando e avisos raros): **os dois sobram**. Minha
sugestão é o **Brevo** pelo limite diário maior e por guardar os dados na UE, mas qualquer um serve. O que você precisa fazer
quando chegar o plano 03-09 (deploy): criar a conta, adicionar o subdomínio e copiar 3 ou 4 registros DNS que o provedor mostra
para o DNS do domínio (onde ele estiver hoje). Os planos 03-01 a 03-08 não dependem disso: rodam com o Mailpit.

### 3.2 Q7 e a dupla licença

Você é o único autor e as contribuições futuras virão com CLA, então pode licenciar o **seu** código como quiser (AGPL para
todos, proprietária para um cliente). O que pode atrapalhar é código **de terceiros** que vai junto no app:
- **OFL-1.1 (fontes):** permite embutir e distribuir as fontes com qualquer software, inclusive proprietário. As únicas regras
  são não vender a fonte sozinha, manter o aviso de licença e não usar o nome original numa versão modificada da fonte. **Não
  conflita.**
- **MIT, BSD, ISC, Apache-2.0** (quase tudo, 300+ pacotes): permissivas, só pedem o aviso de copyright. **Não conflitam.**
- **MPL-2.0** (`lightningcss`, ferramenta de build; `axe-core`, só nos testes): a obrigação vale para os arquivos deles, não
  para o seu código, e nem vão no app publicado. **Não conflita.**
- **LGPL-3.0** (`sharp`/`libvips`, opcionais, usados só no build de imagens): não vão para o Worker. **Não conflita**.
- **GPL-3.0 e AGPL embutidas no app conflitariam**: obrigariam a versão do cliente a ser GPL/AGPL. Nenhuma está instalada hoje,
  mas a allowlist atual as aceitaria. Por isso a Q11.

Ao entregar uma versão proprietária, vale incluir a lista de licenças de terceiros (o `npm run licencas` já gera a base).

### 3.3 MFA TOTP e passkey

- **TOTP entra nesta fase (plano 03-06), opcional:** app autenticador (Google Authenticator, Aegis, 1Password...), com um 2º
  aparelho de reserva. A exigência mora **no banco** (policy restritiva por `aal2`), então senha roubada + API direta não lê nada
  de quem ativou. O Supabase não tem códigos de recuperação: se a dona perder os aparelhos, você remove o fator pelo Studio.
- **Passkey: possível, mas proponho uma fase 3.1 (Q10).** O Supabase já tem, mas como experimental. O passkey fica preso ao
  endereço do app (`rp_id`): cadastrado em `mecusta-pro.<conta>.workers.dev`, para de funcionar se o app mudar para um domínio
  próprio. Se você topar desde já pôr o app num subdomínio do seu domínio (ex.: `app.<DOMINIO>`, que não mexe na calculadora),
  o passkey pode entrar logo, e de quebra ganhamos o rate limit do WAF.

### 3.4 Pendências registradas (2026-12-04)

- **Q5 e Q6 ficam para o 03-09.** Os planos 03-01 a 03-08 rodam inteiros com o Mailpit e no `localhost`; nenhum depende de
  e-mail real nem de domínio. A execução **para antes de qualquer passo do 03-09 que dependa de e-mail ou domínio**.
- **Ajuste por causa da Q5:** o 03-05 cria só a interface de envio e o adaptador do Mailpit. O adaptador do provedor (cada um
  tem uma API diferente) passa para o 03-09, depois da escolha.
- **Sem e-mail configurado, a dona piloto (<USUARIO>) não usa o app em produção:** sem SMTP não há "Esqueci minha senha", e o
  B2 depende dele como saída de emergência. O 03-09 não libera o acesso dela antes disso.
- **Passkey na fase 3.1** (Q10), depois de fixar o domínio: o `rp_id` do passkey é o domínio do app.

## 4. Planos (todos em sequência, um banco só)

| Plano | O que entrega | Achados / requisitos |
|---|---|---|
| **03-01** | Astro 7 + Cloudflare 14 + Svelte 5 rodando no workerd; `marca.ts`; `tokens.css` **gerado** do `tokens.json` com teste de divergência e de contraste AA; fontes hospedadas; Playwright e job novo no CI | APP-01 |
| **03-02** | Sessão no servidor: cookie HttpOnly, middleware com `getClaims()`, `/entrar`, `/sair`, cabeçalhos de segurança, CSRF, redirect aberto; `jwt_expiry = 900`; teste que prova que nada do Supabase vai ao navegador | **B1**, **B4**, APP-02/05/06 |
| **03-03** | Migration `tentativa_login` no schema `interno` + 3 funções, com pgTAP de regra, de ataque e mutação | **B2** (AUTH-01/03/06) |
| **03-04** | Login com contadores, Turnstile, espera e rate limit do Worker; CAPTCHA nativo do Auth (Q1) com teste do caminho direto | **B2** (AUTH-02/07) |
| **03-05** | "Esqueci minha senha" e redefinição pelo servidor; Mailpit religado; aviso à dona | **B2** (AUTH-04/05) |
| **03-06** | **MFA TOTP opcional**: ativar/verificar, 2º aparelho, policy restritiva `aal2` no banco com meta-teste, falhas de código nos contadores | AUTH-08 (pedido de 2026-12-04) |
| **03-07** | Navegação de 4 destinos, páginas vazias, tema; capturas 390/768/1366 claro e escuro; axe AA; teclado; XSS na saída com os textos do A13 | APP-03, **A13** |
| **03-08** | Verificação completa local, relatório 018 e **auditoria de atacante 019** (para e mostra os achados) | — |
| **03-09** | Checklist de deploy e roteiros só de leitura; deploy guiado, passo a passo, com seu pedido em cada passo; documentação da PR | **C2**, **A11**, grants, **B1** na nuvem, APP-04 |

Cada tarefa segue o ciclo de sempre: teste do ataque ou da regra **antes** (vermelho pelo motivo certo), código, verde, mutação
quando for teste de segurança, `npm test` verde e um commit por assunto.

## 5. Casos de ataque novos (cada um vira teste)

1. Login direto na API do Auth sem token de CAPTCHA (Q1).
2. Somar falhas a um e-mail alheio pela função, zerar sem sessão, hash fora do formato ou gigante.
3. Reusar o cookie e o refresh token depois do logout.
4. POST de login vindo de outro site (CSRF) e `?volta=https://site-mau` (redirect aberto).
5. Ler o cookie por `document.cookie`; achar URL ou chave do Supabase no JavaScript do navegador.
6. Enumerar e-mails pela mensagem de erro do login ou do "Esqueci minha senha".
7. `X-Forwarded-For` forjado para fugir do contador por IP.
8. Senha certa + API direta com sessão `aal1` em conta com TOTP; código TOTP no chute; link de redefinição de senha sem o código.
9. `<script>alert(1)</script>` e `=HYPERLINK("http://x")` nas observações e em props (A13).

## 6. Checklist de deploy (resumo do 03-09)

Antes do 1º `db push`, tudo só leitura: **C2** (`datctype`/`datcollate`, `server_encoding = UTF8`,
`lower('PÃO D’ÁGUA') = 'pão d’água'`; em locale `C`, parar) e PARTE 1 dos grants. Depois: `db push` **sem** `--include-seed`
(A11), PARTE 2 dos grants, Auth da nuvem igual ao local, segredos por `wrangler secret put`, deploy. Depois do deploy: `/pg/query`
e `/pg/tables` sem chave dão 401 ou 404 (**B1**), cabeçalhos presentes, login e logout funcionando.
Cada passo marcado **[LUKAS]** (criar projeto, `db push`, segredos, deploy, DNS) só com seu pedido.

## 7. Riscos

- **Astro 7 é recente** (compilador Rust mais estrito, Vite 8). Mitigação: versões exatas no `package.json` e build no CI.
- **Turnstile no CI** depende da rede até a Cloudflare: teste pode falhar se ela cair. Mitigação: chaves de teste, e o erro
  aparece como "falha de rede", não como falha de segurança.
- **O que você precisa providenciar antes do 03-09:** contas no Supabase Cloud e na Cloudflare, provedor de e-mail e, se houver,
  o domínio. Os planos 03-01 a 03-08 não dependem disso.
- **Node 24 no servidor** (pendência antiga): o Astro 7 e o Wrangler 4 pedem Node recente; atualizar antes de executar.

## 8. Comandos para conferir este plano

```
git switch claude/project-thread-oqg4yt   # branch local, ainda sem commit
ls .planning/phases/03-esqueleto-do-app-e-1o-deploy/
```
