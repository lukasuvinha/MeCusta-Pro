---
phase: 03-esqueleto-do-app-e-1o-deploy
verified: 2026-12-05
scope: parte LOCAL da fase (planos 03-01 a 03-07 e a verificação do 03-08). Critérios 4 e 5 e parte dos 7, 8 e 9 dependem do 03-09 (nuvem).
status: partial
score: 9 de 11 critérios com a parte local comprovada; 2 deferidos ao 03-09 (4 e 5)
base: fase-3/esqueleto-do-app em 2976c28 (64 commits sobre a main)
---

# Fase 3: verificação (parte local)

> Escrita pelo executor do 03-08 depois de rodar tudo **do zero** no servidor de dev. Nada aqui foi inferido dos SUMMARY: cada número
> abaixo é de uma execução feita nesta verificação (em 2026-12-05). O que depende da nuvem, do CI ou de decisão do Lukas está
> marcado como `partial` ou `deferred`, nunca como `passed`.
> Marcadores de rede: nenhum IP, hostname ou e-mail real aparece neste arquivo.

## Como foi rodado (todos os comandos com o Node 24 do `nvm`)

| Passo | Comando | Resultado medido |
|---|---|---|
| 1 | `npm ci` | 335 pacotes, 0 vulnerabilidades; `npm ls @astrojs/compiler-rs` = 0.5.2 nas duas cópias ("overridden") |
| 2 | `npx supabase db reset` | 27 migrations aplicadas + seed, sem erro |
| 3 | `npm test` (1ª vez) | pgTAP `Files=33, Tests=1042, Result: PASS`; Vitest 35 arquivos, **890/890** |
| 4 | `npm test` (2ª vez, seguida) | pgTAP `Files=33, Tests=1042, PASS`; Vitest 35 arquivos, **890/890** (idempotente). Uma 3ª execução só do Vitest, em JSON, para contar por arquivo, deu 890/890 também |
| 5 | resíduos depois do `npm test` | `ingrediente_preco_correcao` = 0, `auth.users` = 0, `auth.mfa_factors` = 0, `membro` = 0 |
| 6 | `npm run build` | verde; `prebuild` imprime "OK: o compilador do Astro carrega e compila nesta CPU." (build **nativo** com o pino 0.5.2) |
| 7 | `npm run e2e` | `372 passed (10.8m)`, 0 falhas (por arquivo: acessibilidade 126, login 54, mfa 6, navegacao 72, protecao-login 12, recuperacao 24, tema 48, visual 30). O Turnstile depende de rede até a Cloudflare e dessa vez carregou |
| 8 | `npm run licencas` | "OK: todas dentro da allowlist (compatíveis com AGPL-3.0-only e com a dupla licença)" |
| 9 | `npm audit --audit-level=high` e `npm audit` | `found 0 vulnerabilities` nos dois |
| 10 | gitleaks 8.30.1, o mesmo comando do CI (`gitleaks git . --config .gitleaks.toml --redact --log-opts="--all"`) | 148 commits varridos, `no leaks found` |
| 11 | grep de caracteres invisíveis em `src tests scripts supabase CLAUDE.md Claude-Outputs/0*.md .planning` | só 2 linhas, ambas no `004-auditoria-fase1.md` (relatório antigo, já registrado como resíduo conhecido no `CONCERNS.md`); nada na Fase 3 |

O servidor de dev tem CPU sem BMI2: o build nativo só funciona por causa do pino do compilador (critério de saída em
`Claude-Outputs/DECISOES.md`, "Compilador do Astro fixado em 0.5.2").

## Critérios do ROADMAP

### 1. `tokens.css` gerado do `tokens.json`, claro e escuro, fontes hospedadas: **passed**

- `tests/unidade/gerar-tokens.test.ts` (compara o arquivo com a saída do gerador), `tests/unidade/contraste.test.ts` (pares AA nos dois
  temas), `tests/unidade/sem-valor-solto.test.ts` (varre `src/` atrás de hex, rgb, raio e fonte soltos).
- Fontes: `@fontsource/outfit` e `@fontsource/roboto` (OFL-1.1, Q7); `dist/client/_astro/` tem os `.woff2`/`.woff`; `app-no-ar.test.ts`
  confere que o HTML não chama Google Fonts. Commit `a7b8f27`.
- Resultado: Vitest 890/890 nas duas execuções.

### 2. Login e logout; sessão não sobrevive ao logout; cookie não legível por JavaScript: **passed (com o limite do B4 documentado)**

- `tests/integracao/sessao.test.ts` (40 testes na execução, medidos pelo relatório JSON do Vitest; o SUMMARY do 03-02 dizia 39 e a lista estática do `vitest list` dá menos, porque há testes parametrizados):
  cookie `HttpOnly` + `SameSite=Lax` + `Path=/` + `Secure` fora do localhost, logout revoga o refresh token, `GET /sair` não sai, CSRF, redirect aberto.
- `tests/e2e/login.spec.ts` (6 projetos): login e logout de verdade no navegador; `document.cookie` não vê a sessão.
- **Limite medido e aceito (DECISOES, 2026-12-04):** o access token já emitido segue aceito até vencer (15 min); o teste `LIMITE CONHECIDO` documenta. A auditoria 019 reavalia.

### 3. Layout responsivo (barra < 600, trilho 600-1199, menu >= 1200), 390 e 1366, claro e escuro: **passed**

- `tests/e2e/navegacao.spec.ts`, `acessibilidade.spec.ts` (axe WCAG 2 A/AA, teclado, alvos de 44 px) e `visual.spec.ts` (captura nos 6 projetos).
- Capturas em `Claude-Outputs/capturas/fase3/` (30 PNG: 5 páginas x 3 larguras x 2 temas).
- **Ressalva:** a comparação de pixel só liga no CI e só depois de existir baseline gerada no runner (decisão do Lukas, 2026-12-04). Hoje o CI só captura e sobe o artefato. Isso é `partial` para a regressão visual automática, não para o critério.

### 4. Deploy na Cloudflare apontando para o Supabase Cloud: **deferred (03-09)**

Nada foi feito na nuvem. `db push` e `wrangler deploy` só com pedido explícito. Depende de Q5 (provedor de e-mail) e Q6 (domínio).

### 5. Checklist de deploy (A11, grants, C2): **deferred (03-09)**

O roteiro de grants (`infra/producao/conferir-grants-nuvem.sql`) já existe da Fase 2, e o SUMMARY 03-03 lembra de incluir as funções `login_*` e `mfa_*` como exceção esperada. O checklist em si e a conferência (C2: `datctype`, `server_encoding`, `lower('PÃO D’ÁGUA')`) são do 03-09.

### 6. Nada de `set:html`/`{@html}` com dado da usuária; teste com `<script>alert(1)</script>` e `=HYPERLINK("http://x")`: **passed**

- `tests/integracao/xss-saida.test.ts` (projeto Vitest "astro", Container API + Chromium sem CSP + varredura do código por `set:html`, `{@html}`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function`). Mutação M4 do 03-07 (`set:html` no nome) ficou vermelha.
- Contexto: hoje o único dado da usuária na tela é o nome da confeitaria (o `nome_curto` recusa `<`); o texto longo (`observacoes`) ainda não é exibido (Fase 4).

### 7. (B1) O navegador nunca fala com o Supabase; `/pg/query` e `/pg/tables` na nuvem dão 401/404: **partial**

- Local, `passed`: `tests/integracao/sem-supabase-no-navegador.test.ts` (8 testes: varre `src/`, `dist/client/` e o HTML servido por URL, chave e `createBrowserClient`) e o e2e confere que o navegador só fala com o próprio app. Conferido de novo nesta verificação: nenhuma das chaves do `.dev.vars`/Supabase aparece em `dist/client`.
- `deferred (03-09)`: o checklist na nuvem. APP-05 fica aberto por isso.

### 8. (B2) Proteção de login: **partial**

- Local, `passed`: contadores por e-mail e IP em janela deslizante (pgTAP 80 e 81; `tentativa-login.test.ts`), HMAC (`hash.test.ts`), IP só de `CF-Connecting-IP` (`ip.test.ts`), tela com espera, desafio, rate limit do Worker e falha fechada (`protecao-login.test.ts` com 17 testes pela rede; `protecao-login.spec.ts` no navegador com o widget real), CAPTCHA nativo do Auth (`auth-direto.test.ts`), alerta ao administrador e aviso à dona (pgTAP 82 e 83; `aviso-login.test.ts` com o teste "SEM ENUMERAÇÃO").
- `partial`: **AUTH-02** (Turnstile com chaves de teste "no local e no CI") só se cumpre depois do 1º CI verde, e o push só sai com pedido do Lukas. **AUTH-07**: o binding do Worker está pronto, a regra do WAF (só em domínio próprio, Q6) e os limites nativos do Auth na nuvem são do 03-09. O teste de logins errados na nuvem só com pedido do Lukas.

### 9. (B2) Recuperação de senha e SMTP: **partial**

- Local, `passed`: `recuperacao-senha.test.ts` (28), `recuperacao.spec.ts`, `email-marca.test.ts`: link com `token_hash` para `/auth/confirmar`, resposta idêntica com e sem conta, redefinição com `signOut({ scope: 'others' })`, Mailpit como caixa falsa.
- `deferred (03-09)`: SMTP real e o adaptador do provedor (Q5). Sem e-mail, a dona piloto não usa o app em produção. **AUTH-04** fica aberto por isso.

### 10. (B4) `jwt_expiry = 900` com renovação no servidor; token de antes do logout para de valer em até 15 min: **passed (local)**

- `tests/integracao/configuracao.test.ts` (`exp - iat = 900`, `expires_in = 900`) e `sessao.test.ts`. A nuvem precisa do mesmo valor (checklist do 03-09; o painel pode não aceitar 900 em todos os planos).

### 11. MFA TOTP opcional; `aal2` exigido no banco por policy restritiva: **passed (local)**

- pgTAP `84_mfa_aal2` (policy restritiva em cada uma das 10 tabelas de dados, com a trava da `membro` derrubada dentro da transação), `85_mfa_contador`, meta-teste `72` (reprova tabela nova sem a policy), `tests/integracao/mfa.test.ts` (35), `tests/e2e/mfa.spec.ts`, `totp.test.ts` (vetores da RFC 6238) e `qr.test.ts`.
- Não testado na nuvem. A auditoria 019 ataca o caminho direto à API do Auth (aal1 x aal2).

## Requisitos (estado REAL em 2026-12-05)

| Requisito | Estado | Observação |
|---|---|---|
| APP-01 | cumprido | critério 1 |
| APP-02 | cumprido (local) | critério 2; limite do B4 documentado |
| APP-03 | cumprido | critério 3 |
| APP-04 | **aberto** | deploy, só no 03-09 e só com pedido |
| APP-05 | **parcial** | código provado; falta o checklist de `/pg/query` na nuvem (03-09) |
| APP-06 | cumprido (local) | `jwt_expiry = 900`; conferir na nuvem |
| AUTH-01 | cumprido | contadores por e-mail e IP |
| AUTH-02 | **aguarda o 1º CI verde** | a parte local está provada |
| AUTH-03 | cumprido | escada 30 s a 10 min, nunca bloqueio permanente |
| AUTH-04 | **parcial** | recuperação local pronta; SMTP real no 03-09 |
| AUTH-05 | cumprido (local) | texto ajustado pela decisão de 2026-12-05; o e-mail real depende do 03-09 |
| AUTH-06 | cumprido | login certo zera o contador do e-mail |
| AUTH-07 | **aberto** | WAF e limites do Auth na nuvem: 03-09 |
| AUTH-08 | cumprido (local) | passkey é a fase 3.1 |

## Divergências encontradas entre documentos e estado real

1. `.planning/REQUIREMENTS.md`, tabela "Traceability": ainda diz `Pending` para `APP-01 … APP-06` e `AUTH-01 … AUTH-07`, e a linha não cita `AUTH-08`, enquanto as caixas de seleção da mesma página já estão marcadas. É texto velho, sem efeito no código. Atualizar no fechamento da fase (03-09), junto com a documentação da PR.
2. `.planning/ROADMAP.md` diz "7/9 plans executed" e a lista marca 03-08 e 03-09 como abertos: correto hoje.
3. Os totais dos SUMMARY do 03-07 (pgTAP 1042, Vitest 890, Playwright 372) **batem** com o que foi medido agora para pgTAP e Vitest (o número do Playwright está na linha 7 da tabela acima).
4. O commit `2976c28` (depois do 03-07) corrigiu o teste do rate limit para não depender do alinhamento da janela fixa de 60 s do limitador; é o flake que o SUMMARY do 03-07 citou. Nenhum SUMMARY o menciona como plano concluído, porque pertence ao 03-04.

## Pendências da fase

- 03-09 inteiro (depende de Q5 e Q6 e de pedido explícito do Lukas para `db push` e `wrangler deploy`).
- 1º push, CI verde, e depois a baseline visual do CI (`npx playwright test visual --update-snapshots` no runner).
- Auditoria 019 (entregue junto, aguardando a validação do Lukas): nenhuma correção foi aplicada.
