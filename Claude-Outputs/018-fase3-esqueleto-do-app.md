# 018 — Fase 3: esqueleto do app, login protegido, recuperação de senha, MFA e casca (parte local)

> Data: 2026-12-05 · Branch `fase-3/esqueleto-do-app` (64 commits sobre a `main`, base desta verificação em `2976c28`) ·
> Planos 03-01 a 03-07 executados; 03-08 (esta verificação + auditoria 019) entregue; **03-09 (nuvem) não começou**.
> Nada foi enviado ao GitHub e nada foi feito na nuvem. A verificação formal está em
> `.planning/phases/03-esqueleto-do-app-e-1o-deploy/03-VERIFICATION.md`; a auditoria de atacante é a `019-auditoria-fase3.md`.

## 1. Resumo

- **Pedido:** sair de "banco testado sem tela" para "app com login, proteção de login, recuperação de senha, MFA opcional e
  casca de navegação", tudo no servidor (o navegador nunca fala com o Supabase), com o visual do MeCusta.
- **Entregue (local):** Astro 7 SSR rodando no `workerd` (o mesmo motor da Cloudflare), sessão por cookie `HttpOnly`,
  contadores de falha de login no banco, CAPTCHA no Auth, recuperação de senha, TOTP com `aal2` exigido pelo banco,
  navegação adaptativa, tema claro/escuro e prova de XSS na saída.
- **Suíte medida hoje, do zero:** pgTAP **1042/1042**, Vitest **890/890** (duas execuções seguidas, as duas verdes),
  Playwright **372/372**, licenças OK, `npm audit` 0 vulnerabilidades, gitleaks limpo (148 commits).
- **Ficou de fora de propósito:** deploy, SMTP real e domínio (03-09, dependem das suas decisões Q5 e Q6 e de pedido seu).
- **Sem commit de código nesta etapa:** só documentação (esta, a verificação e a auditoria).

## 2. Seção do compilador (por que o build só funciona assim nesta máquina)

O Astro 7 usa um compilador escrito em Rust (`@astrojs/compiler-rs`), que vem como um binário nativo por plataforma. A versão
**0.5.3** foi compilada exigindo instruções de CPU modernas (BMI2/AVX2). O servidor de dev tem uma CPU antiga sem BMI2, e o
sistema operacional mata o processo com o sinal **SIGILL** ("instrução ilegal", código de saída 132 = 128 + 4).

O que foi decidido (por você, em 2026-12-04):
1. **Manter o Astro em 7.4.14**, porque ele corrige três alertas de segurança que valem para um app SSR com login
   (bypass de autorização no middleware, dois XSS). Descer o Astro para fugir do problema reabriria esses três.
2. **Fixar só o compilador em 0.5.2** com `overrides` no `package.json`. A 0.5.2 roda nativa em qualquer x86-64, então local,
   CI e produção usam o mesmo compilador. Conferido hoje: `npm ls @astrojs/compiler-rs` mostra 0.5.2 nas duas cópias
   ("overridden").
3. **`scripts/verificar-compilador.mjs`** roda no `predev` e no `prebuild`: carrega o binário num processo filho (porque SIGILL
   não é exceção de JavaScript, mata o processo inteiro) e avisa se ele morre ou se saiu a 0.5.4. Hoje o `prebuild` imprime
   "OK: o compilador do Astro carrega e compila nesta CPU".
4. **Plano B** guardado: `infra/dev/compilador-astro-wasm.sh` troca pelo compilador em WebAssembly (mais lento, sem exigir CPU).
   Só se a 0.5.2 deixar de servir. Precisa ser refeito depois de todo `npm install`.
5. **Condição de saída:** quando existir `@astrojs/compiler-binding` 0.5.4 ou maior que rode nesta CPU, remover o pino.
   Astro 6 foi descartado (não recebe as correções).

Registro: `Claude-Outputs/achado-2026-12-04-cpu-sem-avx2-astro.md` e `DECISOES.md` ("Compilador do Astro fixado em 0.5.2").
**Conceito:** binário nativo x JavaScript; o nível de instruções da CPU (x86-64 v1 a v4) é uma promessa que o binário faz.

## 3. O que cada plano entregou

| Plano | Entregou | Decisões e desvios que valem a pena saber |
|---|---|---|
| **03-01** esqueleto | Astro 7.4.14 + `@astrojs/cloudflare` 14.4.10 + Svelte 5; `src/config/marca.ts` (fonte única da marca); `tokens.css` **gerado** de `tokens.json`; contraste AA testado nos dois temas; fontes Outfit e Roboto hospedadas; allowlist de licenças com OFL-1.1 e sem GPL/AGPL; Playwright com 6 projetos (390/768/1366 x claro/escuro); job do app no CI | Tarefa inserida: o compilador (seção 2). `--ignore-lock` no `astro preview` (o Astro 7 se desacopla do terminal sob agente de IA). O Chromium precisou de `sudo npx playwright install-deps` que **você** rodou |
| **03-02** sessão | Cliente Supabase por requisição, cookie `HttpOnly` + `SameSite=Lax` (+ `Secure` fora do localhost); middleware com `getClaims()` (confere a assinatura do JWT); rotas protegidas por lista fechada; CSRF por `Origin`/`Sec-Fetch-Site`; `?volta=` por allowlist; CSP e demais cabeçalhos; `jwt_expiry = 900`; prova do B1 (nada do Supabase no navegador) | CSRF próprio em vez do `checkOrigin` do Astro (o dele responde antes do middleware, sem cabeçalhos, e ignora JSON). Logout com `scope: local`. **Limite B4 aceito:** o access token vale até 15 min depois do logout |
| **03-03** contador no banco | `interno.tentativa_login` + 3 RPCs `login_*` `SECURITY DEFINER` (janela deslizante de 1 h, escada de espera 30 s a 10 min, nunca bloqueio permanente, hashes HMAC); pgTAP 80 e 81 | A mutação M6 passou verde e virou teste novo; a camada 2 chegou a mascarar o furo da camada 1 (o teste passou a conferir a mensagem). Resíduos 1 a 7 documentados |
| **03-04** proteção de login | CAPTCHA nativo do Auth sempre ligado (Q1); `/entrar` reescrita: rate limit do Worker (20/min por IP) → `login_situacao` → Turnstile → Auth → `login_registrar_falha` antes de responder; HMAC; IP só de `CF-Connecting-IP`; falha fechada | Widget "implícito" do Turnstile: sem ilha e **sem hash na CSP** (um domínio a mais em `script-src` e `frame-src`). A chave "força interação" não foi usada. Resíduos 1 a 10 |
| **03-05** recuperação e avisos | `/esqueci-a-senha` (resposta idêntica com e sem conta), `/auth/confirmar` (`token_hash` + `verifyOtp` no servidor, uso único), `/redefinir-senha`; avisos: alerta ao administrador no teto e aviso à dona depois de um login certo; Mailpit como caixa falsa | **Mudança autorizada (opção B):** o aviso à dona no teto virou aviso no login certo, porque "avisar só se a conta existir" seria um oráculo de existência. Descobertas: o Auth lê o template do e-mail inteiro como template Go (até comentário HTML) e o guarda em cache. AUTH-05 diverge do texto |
| **03-06** MFA | TOTP opcional; policy **restritiva** `<tabela>_exige_aal2` nas 10 tabelas de dados, via `interno.aal_exigido()`; contador de códigos errados (`mfa_*`); telas `/entrar/verificar` e `/configuracoes/seguranca`; QR regenerado por nós como SVG | O Auth aceita o mesmo código TOTP mais de uma vez na janela e o caminho direto à API não passa pelo nosso contador (resíduos). Bug corrigido: 302 em GET, 303 só depois de POST |
| **03-07** casca | Barra inferior (< 600 px), trilho (600 a 1199) e menu lateral (>= 1200) lendo uma lista única; páginas com estado vazio; tema claro/escuro/sistema por cookie escrito no servidor; 1ª ilha Svelte sob CSP estrita **com hashes** (`security.csp` do Astro, só os `sha256-` entram); axe, teclado, capturas; XSS na saída em 4 camadas | Pacote de ícones do RESEARCH (`@lucide/svelte`), não o do README. `/configuracoes/seguranca` ficou fora da navegação (resíduo). Baseline visual do CI só depois do 1º push (decisão sua) |

Capturas do Início em 390 px (celular) e 1366 px (PC), nos dois temas. As outras telas e larguras estão nas pastas.

| Início | Claro | Escuro |
|---|---|---|
| 390 px | ![Início, 390 claro](capturas/fase3/inicio-390-claro.png) | ![Início, 390 escuro](capturas/fase3/inicio-390-escuro.png) |
| 1366 px | ![Início, 1366 claro](capturas/fase3/inicio-1366-claro.png) | ![Início, 1366 escuro](capturas/fase3/inicio-1366-escuro.png) |

Outras telas, uma combinação de cada:

| Tela | Claro, 390 px | Escuro, 1366 px |
|---|---|---|
| Configurações | ![Configurações, 390 claro](capturas/fase3/configuracoes-390-claro.png) | ![Configurações, 1366 escuro](capturas/fase3/configuracoes-1366-escuro.png) |
| Entrar (03-04: desafio) | ![Entrar com desafio, 390 claro](capturas/03-04/entrada-desafio-390-claro.png) | ![Entrar com espera, 1366 escuro](capturas/03-04/entrada-espera-1366-escuro.png) |
| Esqueci a senha (03-05) | ![Esqueci a senha, 390 claro](capturas/03-05/esqueci-formulario-390-claro.png) | ![Redefinir senha, 1366 escuro](capturas/03-05/redefinir-formulario-1366-escuro.png) |
| MFA (03-06) | ![Código TOTP, 390 claro](capturas/03-06/verificar-formulario-390-claro.png) | ![Segurança com QR, 1366 escuro](capturas/03-06/seguranca-qr-1366-escuro.png) |

Pastas completas: `capturas/03-01`, `03-02`, `03-04`, `03-05`, `03-06` e `fase3` (5 páginas x 3 larguras x 2 temas = 30).

## 4. Testes: números MEDIDOS agora (2026-12-05, do zero)

Sequência rodada: `npm ci` → `npx supabase db reset` → `npm test` (duas vezes) → `npm run build` → `npm run e2e` → `npm run licencas` →
`npm audit` → gitleaks → grep de invisíveis. Tudo com o Node 24 do `nvm`.

| Suíte | Resultado medido |
|---|---|
| pgTAP (`npx supabase test db`) | `Files=33, Tests=1042, Result: PASS` (1ª e 2ª execução) |
| Vitest | 35 arquivos, **890/890** (3 execuções: duas dentro do `npm test` e uma em JSON para contar por arquivo) |
| Playwright | **372 passed** (10,8 min), 0 falhas, 6 projetos |
| `npm run build` | verde, build nativo com o pino 0.5.2 |
| `npm run licencas` | OK |
| `npm audit` (e `--audit-level=high`) | 0 vulnerabilidades |
| gitleaks 8.30.1 (comando do CI, `--all`) | 148 commits, nenhum vazamento |
| Invisíveis (grep da armadilha WR-01) | nada na Fase 3 (2 linhas antigas no `004-auditoria-fase1.md`, já conhecidas) |
| Resíduos no banco depois do `npm test` | `ingrediente_preco_correcao` 0, `auth.users` 0, `auth.mfa_factors` 0, `membro` 0 |

Por plano (arquivos de teste que cada um criou; contagens de execução medidas hoje, exceto onde marcado):

| Plano | pgTAP | Vitest (arquivo: testes) | Playwright (arquivo: testes) |
|---|---|---|---|
| 03-01 | (nenhum novo) | `app-no-ar` 7, `verificar-compilador` 4 + 30 (unidade), `gerar-tokens` 11, `contraste` 64, `sem-valor-solto` 62 | amostra (depois removida, absorvida pelo `login`) |
| 03-02 | (nenhum novo) | `sessao` 40, `sem-supabase-no-navegador` 8, `volta` 28, `cabecalhos` 22, `gerar-dev-vars` 21, `configuracao` 17 | `login` 54 |
| 03-03 | 80: 34, 81: 29, 71: 26 (ampliado) | `tentativa-login` 15 | (nenhum) |
| 03-04 | (nenhum) | `auth-direto` 6, `protecao-login` 17 (integração) + 10 (unidade), `hash` 12, `ip` 10 | `protecao-login` 12 |
| 03-05 | 82: 33, 83: 26 | `recuperacao-senha` 37, `aviso-login` 16 (integração) + 18 (unidade), `enviar` 11, `email-marca` 5, `senha` 10, `limpar` 5 | `recuperacao` 24 |
| 03-06 | 84: 70, 85: 45, 72: 20 (ampliado) | `mfa` 35, `totp` 17, `qr` 23 | `mfa` 6 |
| 03-07 | (nenhum) | `ilhas-csp-tema` 17, `xss-saida` 67, `destinos` 20, `tema` 19 | `navegacao` 72, `tema` 48, `acessibilidade` 126, `visual` 30 |

Observações honestas:
- A soma dos arquivos acima não dá 890 porque alguns testes de planos anteriores (`acesso-logado`, `acesso-sem-vinculo`, etc.)
  também existem; o total de 890 e os 35 arquivos são o que o JSON do Vitest relatou.
- O SUMMARY do 03-02 diz 39 para `sessao.test.ts`; o JSON diz **40**. Diferença de contagem do SUMMARY, não da suíte.
- Falha inicial do TDD: cada plano registrou o vermelho pelo motivo certo (objeto inexistente, módulo ausente, `jwt_expiry` 3600).
  Exceções confessadas nos SUMMARY: o teste de integração da tela do 03-04 e o e2e de navegação do 03-07 foram escritos depois
  do código (o 03-04 provou o vermelho trocando a tela pela versão antiga; o do 03-07 não registrou o vermelho).
- Mutações: o 03-02 rodou 17, o 03-03 rodou 15, o 03-04 rodou 16, o 03-05 rodou 9 de integração, entre outras. Três mutantes
  sobreviveram à primeira versão do teste (M11 do 03-02, M6 do 03-03, a camada mascarada do 03-03) e cada um virou teste novo.

## 5. Critérios do ROADMAP (resumo; detalhes no `03-VERIFICATION.md`)

| # | Critério | Estado |
|---|---|---|
| 1 | tokens gerados, claro e escuro, fontes hospedadas | passou |
| 2 | login/logout, sessão não sobrevive, cookie não legível por JS | passou (limite B4 medido de novo: seção 6) |
| 3 | layout responsivo, 390 e 1366, claro e escuro | passou (baseline de pixel só no CI, depois do 1º push) |
| 4 | deploy na Cloudflare | **adiado ao 03-09** |
| 5 | checklist de deploy (A11, grants, C2) | **adiado ao 03-09** |
| 6 | sem `set:html` com dado da usuária; XSS | passou |
| 7 | B1: navegador nunca fala com o Supabase | local passou; `/pg/query` na nuvem é do 03-09 |
| 8 | B2: proteção de login | local passou; AUTH-02 espera o 1º CI e AUTH-07 a nuvem |
| 9 | recuperação de senha e SMTP | local passou; SMTP real no 03-09 |
| 10 | B4: `jwt_expiry = 900` | passou (local) |
| 11 | MFA com `aal2` no banco | passou (local) |

## 6. Decisões tomadas e dúvidas

Decidi sozinho, por serem verificação e não projeto:
- Contei os testes pelo relatório JSON do Vitest, não pelo `vitest list` (que dá 445 porque não expande testes parametrizados).
- Registrei como divergência (e não corrigi) o texto velho da tabela "Traceability" do `REQUIREMENTS.md`.

Dúvidas para você (a lista completa e as perguntas da auditoria estão na `019`):
1. **Achados da auditoria** (`019`): decidir quais viram correção antes do 03-09. Há 1 ALTA (inundação anônima do banco).
2. **AUTH-05:** reescrever o requisito para refletir a opção B, ou reabrir a decisão.
3. **Limite B4:** registrar no DECISOES que o access token vale até 15 min depois do logout, ou pagar uma ida ao Auth por requisição.
4. **Q5 (provedor de e-mail) e Q6 (domínio)** destravam o 03-09.

## 7. Riscos e pendências

- **Nada foi provado na nuvem.** Limites reais do Auth (`sign_in_sign_ups`, `token_verifications`, `email_sent`), `jwt_expiry = 900`,
  Turnstile com chave real e o SMTP só existem no 03-09. Localmente o limite `sign_in_sign_ups = 30` não barrou 64 logins diretos.
- **1º push e CI verde** dependem de você; só depois: baseline visual do CI e conferência do artefato `capturas-e2e`.
- **Documentação a atualizar antes da PR** (regra do CLAUDE.md): `README.md`, `.planning/PROJECT.md`, `REQUIREMENTS.md` (a tabela
  "Traceability" está velha), mapa `.planning/codebase/` e `ROADMAP.md`. Não foi feito aqui (só `STATE.md` e `STATUS.md`).
- **Teste de rede:** o e2e do Turnstile depende de chegar à Cloudflare; dessa vez carregou, mas já falhou uma vez por isso no 03-07.
- **Flake corrigido no `2976c28`:** o teste do rate limit passou a não depender do alinhamento da janela fixa de 60 s.

## 8. Conceitos para estudar (consolidado da fase)

1. **SSR e o runtime `workerd`:** o servidor monta a página; o mesmo motor da Cloudflare roda local.
2. **Cookie `HttpOnly` / `SameSite` / `Secure`:** o que cada atributo impede.
3. **JWT, `exp`, access x refresh token, `getClaims` x `getSession`:** por que o token vale depois do logout e o que 900 s limita.
4. **CSRF e `Origin`; redirect aberto:** allowlist de caminho interno.
5. **CSP:** `script-src 'self'`, hashes `sha256-` para as ilhas, `frame-ancestors`, `connect-src`; por que CSP é segunda barreira.
6. **Janela deslizante, HMAC e `SECURITY DEFINER` com `search_path` vazio:** o contador de login no banco sem guardar e-mail nem IP.
7. **Enumeração de contas** (resposta igual com e sem conta) e o canal lateral do **tempo de resposta** (veja a 019).
8. **RLS restritiva:** `as restrictive` faz AND com as outras policies; por isso o `aal2` no banco não é aberto por policy futura.
9. **TOTP (RFC 6238):** código de 6 dígitos que depende do relógio; por que o mesmo código pode valer duas vezes na janela.
10. **Mutation testing:** abrir o furo de propósito e ver o teste ficar vermelho (três mutantes sobreviveram nesta fase).
11. **Pirâmide de testes:** unidade, integração no banco, integração pela API, ataque, e2e.
12. **Níveis de CPU x86-64 e SIGILL:** por que um binário pode morrer numa máquina e funcionar noutra.

## 9. Comandos para você conferir sozinho

```bash
cd ~/Projetos/MeCusta-Pro
export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"
git status --short && git log --oneline -3
npm ci                      # 0 vulnerabilidades; depois: npm ls @astrojs/compiler-rs  (esperado 0.5.2)
npx supabase start          # se não estiver no ar
npx supabase db reset       # 27 migrations + seed
npm test                    # pgTAP 1042 + Vitest 890; rode duas vezes
npm run build               # prebuild deve imprimir "OK: o compilador do Astro carrega..."
npm run e2e                 # 372 testes, ~11 min (precisa de rede até a Cloudflare)
npm run licencas
npm audit --audit-level=high
gitleaks git . --config .gitleaks.toml --redact --log-opts="--all"
docker exec supabase_db_mecusta-pro psql -U postgres -tAc "select count(*) from public.ingrediente_preco_correcao"   # 0
```

Nada ficou sem commit de código. Os três arquivos desta etapa (esta, a verificação e a 019) são commitados à parte, com caminho
explícito. `git push` e PR continuam só com pedido seu.
