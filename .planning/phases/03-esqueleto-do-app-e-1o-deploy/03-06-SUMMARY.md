---
phase: 03-esqueleto-do-app-e-1o-deploy
plan: 06
subsystem: mfa-totp
tags: [mfa, totp, aal2, rls-restritiva, rfc-6238, contador-de-codigos, qr-seguro, mutacao, security-definer]
status: complete

requires:
  - phase: 03-05
    provides: recuperação de senha (/redefinir-senha), cartao-auth.css e o helper de testes com Mailpit
  - phase: 03-03
    provides: interno.tentativa_login e a escada de espera (B2)
  - phase: 03-04
    provides: proteção de login, CAPTCHA, CSP e tests/integracao/app.ts
provides:
  - "Banco: policy RESTRITIVA <tabela>_exige_aal2 em toda tabela de dados (10) e interno.aal_exigido(); quem tem fator TOTP verificado só acessa dado com aal2"
  - "Banco: tentativa_login aceita chave_tipo 'mfa'; public.mfa_situacao/mfa_registrar_falha/mfa_registrar_sucesso (sem parâmetro, chave por auth.uid())"
  - "/configuracoes/seguranca (ativar, 2º aparelho, remover) e /entrar/verificar (código de 6 dígitos) com a mesma escada de espera do login"
  - "Middleware: locals.nivel (aal do JWT conferido) e portão aal1 (só /entrar/verificar e /sair abrem), com confirmação ao vivo no Auth (sem laço)"
  - "src/lib/supabase/qr.ts (QR do Auth refeito como SVG próprio para <img>) e tests/integracao/totp.ts (gerador RFC 6238 dos testes)"
affects: [03-07, 03-08, 03-09]

actuals:
  tokens: 190000
  tasks: 2
  commits: 8
plan_head_before: 06d701acfa70fe0fd934f21c3d2709bcbb61ab0e
plan_head_after: 18734b37f133f641426ce129705e2a5b044c9669

tech-stack:
  added: []
  patterns:
    - "Policy restritiva (AND) por tabela + função SECURITY DEFINER que diz se a usuária tem fator verificado: o aal2 é exigido no banco, não na tela"
    - "Contador cuja chave nasce no banco (sha256 de 'mfa:' + auth.uid()), sem parâmetro: não há valor que o cliente informe para mexer no contador alheio"
    - "Dica barata (cookie) + confirmação ao vivo (Auth) antes de mandar para a tela do código: evita laço quando o fator some em outro aparelho"
    - "QR de terceiros nunca como HTML: gramática estreita, SVG novo, <img src=data:>"

key-files:
  created:
    - supabase/migrations/20261205130000_mfa_exige_aal2.sql
    - supabase/migrations/20261205140000_mfa_contador.sql
    - supabase/tests/database/84_mfa_aal2.test.sql
    - supabase/tests/database/85_mfa_contador.test.sql
    - src/lib/supabase/mfa.ts
    - src/lib/supabase/qr.ts
    - src/pages/entrar/verificar.astro
    - src/pages/configuracoes/seguranca.astro
    - tests/integracao/totp.ts
    - tests/integracao/mfa.test.ts
    - tests/unidade/totp.test.ts
    - tests/unidade/qr.test.ts
    - tests/e2e/mfa.spec.ts
    - Claude-Outputs/capturas/03-06/ (36 PNG)
  modified:
    - supabase/config.toml
    - supabase/tests/database/000-setup.sql
    - supabase/tests/database/71_grants.test.sql
    - supabase/tests/database/72_policies.test.sql
    - supabase/tests/database/77_*.sql
    - supabase/tests/database/81_*.sql
    - src/middleware.ts
    - src/env.d.ts
    - src/lib/seguranca/protecao-login.ts
    - src/lib/seguranca/volta.ts
    - src/pages/index.astro
    - src/styles/cartao-auth.css
    - tests/unidade/protecao-login.test.ts
    - tests/unidade/volta.test.ts
    - CLAUDE.md
    - Claude-Outputs/CLAUDE.md
    - Claude-Outputs/DECISOES.md

key-decisions:
  - "O aal2 é exigido no banco por policy restritiva em toda tabela de dados; fator não confirmado não exige aal2"
  - "Contador de códigos errados no banco, chave por auth.uid(), funções sem parâmetro; mesma escada do login; sem Turnstile na tela do código"
  - "Até 2 aparelhos confirmados; sem recuperação automática (administrador remove o fator pelo Studio)"
  - "QR do Auth refeito como SVG próprio e entregue em <img src=data:>; nunca {@html}"
  - "Redefinir senha de conta com TOTP exige o código antes de gravar (o Auth recusa insufficient_aal)"

requirements-completed: [AUTH-08]
---

# Phase 3 Plan 06: MFA TOTP opcional (AUTH-08) Summary

MFA por app autenticador (TOTP, RFC 6238), opcional, com o aal2 exigido **no banco** por policy restritiva em toda tabela de dados; telas para ativar, adicionar um 2º aparelho, remover e digitar o código, com contador de códigos errados que usa a mesma escada de espera do login.

## Tarefa 1: aal2 no banco (commits `091a04e`, `3b4d5b5`, `2ebe2a7`)

- **Migration `mfa_exige_aal2`**: `interno.aal_exigido()` (SECURITY DEFINER, `search_path = ''`, só EXECUTE) devolve `aal2` se a usuária tem fator TOTP `verified`, senão `aal1`. Em cada uma das 10 tabelas de dados há `<tabela>_exige_aal2`, `as restrictive for all to authenticated`, que passa se o JWT traz `aal = aal2` OU a usuária não exige aal2. Restritiva significa AND com as demais policies: nenhuma policy permissiva futura a abre.
- **Meta-teste** (`72`) reprova tabela de dados sem a policy restritiva; `71` ganhou a exceção nomeada (assinatura exata) para as 3 funções `mfa_*` e para `interno.aal_exigido()`, com teste de controle.
- **Config**: `[auth.mfa.totp]` ligado (comentário D14) e `max_enrolled_factors = 3`; `supabase stop && start` feito. Gerador de código TOTP dos testes (`tests/integracao/totp.ts`, Web Crypto, sem dependência nova) conferido com os vetores da RFC 6238.
- **Migration `mfa_contador`**: `tentativa_login_tipo_check` passa a aceitar `'mfa'`; `interno.mfa_chave()` e `public.mfa_situacao()`, `mfa_registrar_falha()`, `mfa_registrar_sucesso()` (SECURITY DEFINER, sem parâmetro, `42501` "sessão exigida" sem `auth.uid()`, EXECUTE só para `authenticated`).
- **Ataques cobertos** (pgTAP `84` e `85`): Ana com fator verificado e aal1 lê 0 linhas e não escreve em nenhuma das 10 tabelas; com aal2 funciona; Bia sem fator em aal1 funciona; fator não confirmado não exige aal2; o isolamento entre confeitarias não afrouxou; contador de uma usuária não toca o de outra; anon não executa as funções.

## Tarefa 2: telas, middleware e app (commits `14eadb3`, `782cb7e`, `1010a23`, `7a29f14`)

- **`src/lib/supabase/mfa.ts`**: `listarFatores`, `precisaDoSegundoFator` (dica do cookie + confirmação ao vivo), `normalizarCodigo` (6 dígitos ASCII; só espaço comum é descartado; `"12345\n6"` é recusado), `verificarCodigo` (challenge + verify em cada aparelho), `iniciarAtivacao`, `registrarFalhaDeCodigo`.
- **Middleware**: `locals.nivel` vem do claim `aal` do JWT já conferido por `getClaims`; com sessão aal1 e fator verificado, só `/entrar/verificar` e `/sair` abrem (lista fechada `ROTAS_COM_AAL1`); o resto redireciona com `?volta=` seguro. `/entrar/verificar` entra em `SEM_VOLTA`.
- **`/entrar/verificar`**: código malformado = 400 sem chamar o Auth e sem contar; espera ativa = 429 sem chamar o Auth (nem para o código certo); falha gravada ANTES de responder; sucesso zera o contador; 303 depois do POST.
- **`/configuracoes/seguranca`**: ações em lista fechada (`iniciar`, `confirmar`, `cancelar`, `remover`); `remover` só aceita UUID que seja de um aparelho confirmado desta dona (conferido contra a lista ao vivo); remover exige aal2 (a tela só abre em aal2 e o Auth também recusa em aal1); máximo de 2 aparelhos. QR + segredo aparecem uma vez, só para a dona logada; o segredo nunca vai a log.
- **QR**: `qr.ts` lê o SVG do Auth com gramática estreita (limites de tamanho e de lado) e gera um SVG novo (fundo branco + um caminho preto) em `<img src="data:image/svg+xml;base64,...">`. Nada de `{@html}`/`set:html`. A CSP já tinha `img-src 'self' data:`: nenhuma exceção nova.
- **Redefinir senha de conta com TOTP**: o link do e-mail cria sessão aal1; o middleware leva ao código antes de `/redefinir-senha`, e o teste prova que sem o código a senha não é gravada.
- **UI**: só tokens, `<label>`, foco visível, alvos de 44 px, marca via `marca.ts`; link "Segurança da conta" no início. Capturas em `Claude-Outputs/capturas/03-06/` (390/768/1366, claro e escuro).

## Testes (final do plano)

| Suíte | Início do plano | Fim |
|---|---|---|
| pgTAP | 923 | 1042 (84: 70, 85: 45; 71 e 72 ampliados) |
| Vitest | 28 arquivos / 658 | 31 arquivos / 742 (mfa.test.ts: 35; totp, qr, protecao-login e volta ampliados) |
| Playwright | 90 | 96 (mfa.spec.ts: 1 fluxo x 6 projetos) |

`npm test` verde duas vezes seguidas (pgTAP 1042 e Vitest 742 nas duas); `npm run e2e` verde (96); `npm run licencas` OK; `npm audit --audit-level=high` com 0 vulnerabilidades; grep de caractere invisível vazio; gitleaks limpo nos commits; depois de tudo `auth.mfa_factors` tem 0 linhas e `tentativa_login` não tem linhas `mfa`.

## Mutações (todas desfeitas)

- **Banco (feitas nas Tarefas 1 e 2 do banco; desfeitas no `db reset`; só a mutação abaixo foi relistada aqui, as demais constam no histórico da execução e não foram reconferidas ao escrever este resumo)**: A mutação "remover só a policy de `ingrediente`" **sobreviveu** no começo porque a restritiva da `membro` cobria (a `membro` entra em toda subconsulta de RLS); o bloco 3b do `84` (derruba `membro_exige_aal2` dentro da transação) corrigiu e agora fica vermelho.
- **QR (`qr.ts`)**: limites de lado e de tamanho eram mutantes sobreviventes; foram acrescentados testes (lado 5000; SVG válido com mais de 1 MB) e ficaram vermelhos.
- **App (integração, 35 testes; base verde, mutante vermelho)**: A1 sem o portão (4 vermelhos); A2 `/` aberta em aal1 (2); A3 nível sempre aal2 (12); A4 sem respeitar a espera (3); A5 falha não registrada (2); A6 aceita `\s` no código (1); A7 sem confirmar o fator ao vivo, gera laço (1); A8 `iniciar` não limpa pendentes (1); A9 `remover` sem conferir o dono (1); A10 sem limite de aparelhos (1).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Redirecionamentos de `/entrar/verificar` com status errado**
- **Found during:** Tarefa 2 (primeira execução do teste de integração)
- **Issue:** quem já estava em aal2, ou sem fator, recebia 303 num GET; o contrato (e o resto do app) usa 302 em GET e 303 só depois de POST.
- **Fix:** `statusDoRedirecionamento` por método.
- **Files modified:** `src/pages/entrar/verificar.astro`
- **Commit:** `1010a23`

**2. [Rule 2 - Missing critical] Mutante sobrevivente por causa da trava da `membro`**
- **Found during:** validação por mutação da Tarefa 1; corrigido no `84` (bloco 3b), ver "Mutações".

**3. [Rule 2 - Missing critical] Texto mal formado não pode virar chute**
- Código com quebra de linha, letras ou tamanho errado é recusado com 400 e NÃO conta como tentativa; cobre a mutação A6.

Nota sobre o autor dos commits: o pedido citava "Opus 5.5" nos trailers e o ambiente indicou "Sonnet 5.5"; os commits levam `Co-Authored-By: Claude Sonnet 5.5`.

## Known Stubs

Nenhum.

## Threat Flags

Nenhum novo além do que o plano já previa. Duas superfícies novas, ambas cobertas por teste: `/configuracoes/seguranca` e `/entrar/verificar` (rotas protegidas por sessão; a segunda é a única aberta em aal1) e o QR como `data:` em `<img>`.

## Resíduos para a auditoria

1. **Caminho direto à API do Auth** (`/factors/<id>/verify`) não passa pelo nosso contador; só vale o rate limit do Auth. Só o "MFA verification hook" (plano pago) deixaria o banco decidir esse caminho. O atacante precisa antes da senha e do CAPTCHA do login.
2. O Auth aceita o mesmo código TOTP mais de uma vez dentro da janela (sem proteção contra repetição).
3. Sem Turnstile na tela do código (o Worker não tem o segredo do Turnstile; o Auth só o confere no login). O freio é a espera.
4. A dica barata do middleware (`nextLevel` no cookie) pode estar velha; é confirmada ao vivo e, de qualquer forma, o banco barra. Se o Auth estiver fora do ar, o middleware não trava o app (o banco continua barrando os dados).
5. Sem recuperação automática: perdeu os aparelhos, o administrador remove o fator pelo Studio.
6. Fator "em ativação" (não confirmado) abandonado fica até a próxima ativação ou cancelamento; não exige aal2 e não dá acesso a nada.

## Conceitos para estudar

- **TOTP / RFC 6238**: HMAC-SHA1 sobre um contador de tempo (passo de 30 s), truncamento dinâmico e 6 dígitos. O segredo (base32) é compartilhado uma vez; depois cada lado calcula o código sozinho.
- **aal1 x aal2**: "authenticator assurance level" no JWT (`aal`). aal1 = só a senha; aal2 = senha + segundo fator. A sessão sobe de nível quando o `verify` do MFA dá certo.
- **Policy restritiva x permissiva**: permissivas somam com OR (basta uma liberar); restritivas somam com AND por cima (todas precisam liberar). Por isso o aal2 é restritiva.
- **Por que no banco**: a tela só conduz; quem garante é o RLS. Um cliente que fala direto com a API com um token aal1 continua sem ler nada.
- **SECURITY DEFINER com `search_path` vazio** e função sem parâmetro (a chave vem de `auth.uid()`): remove a classe de ataque "informar a chave de outro".
- **Mutation testing**: abrir o furo de propósito e ver o teste ficar vermelho; um teste que não fica vermelho não prova nada (o caso da `membro` mostrou isso).

## Pendente

- **Relatório numerado `NNN-*.md` da Fase 3** (e capturas, que já estão em `Claude-Outputs/capturas/03-06/`): fica para o fim da fase (03-08), como nos planos anteriores.
- Atualização de `README.md`, `STATUS.md` e mapa `.planning/codebase/` antes da PR da fase (regra do CLAUDE.md).
- Passkey: fase 3.1 (Q10).
- Teste real do MFA na nuvem: só no 03-09 (nada foi feito na nuvem aqui).

## Self-Check: PASSED

Arquivos criados conferidos com `[ -f ]`, 36 capturas presentes e os 8 commits do plano são ancestrais do HEAD.
