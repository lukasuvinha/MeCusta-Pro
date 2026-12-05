---
phase: 03-esqueleto-do-app-e-1o-deploy
plan: 05
subsystem: recuperacao-de-senha-e-avisos-de-login
tags: [recuperacao-de-senha, mailpit, token-hash, anti-enumeracao, avisos-de-login, security-definer, mutacao, b1, b2]
status: complete

requires:
  - phase: 03-04
    provides: proteção de login (contador por e-mail e IP, CAPTCHA, espera, rate limit) e o helper tests/integracao/app.ts
  - phase: 03-03
    provides: interno.tentativa_login e as 3 RPCs login_*
provides:
  - "Recuperação de senha de ponta a ponta: /esqueci-a-senha (mesma resposta com e sem conta), /auth/confirmar (token_hash + verifyOtp no servidor) e /redefinir-senha (protegida; zera o contador e encerra as outras sessões)"
  - "Mailpit ligado no Supabase local ([local_smtp]) e template de e-mail de recuperação com link para o NOSSO servidor (nunca o link do Auth com a sessão no #)"
  - "interno.aviso_login + login_alerta_admin_devido (anon+authenticated) e login_aviso_dona_devido (só authenticated): decidem os avisos sem nunca consultar se a conta existe"
  - "src/lib/email/enviar.ts (interface EnviadorDeEmail + adaptador do Mailpit) e aviso-login.ts (mascararEmail, textos, tentarEnviar)"
  - "Alerta imediato ao administrador no teto de tentativas (ADMIN_ALERT_EMAIL) e aviso à dona depois de login certo"
affects: [03-06, 03-07, 03-08, 03-09]

actuals:
  tokens: 150000
  tasks: 2
  commits: 9
plan_head_before: 631c9739aaf50bc92574e04103b5ea762fca9e01
plan_head_after: 80dd1a14ed4cc1696069f64aa5a2babbb1edf038

tech-stack:
  added: []
  patterns:
    - "Link de e-mail com token_hash para o nosso servidor + verifyOtp no servidor: a sessão nunca passa pelo # da URL (B1)"
    - "Resposta ao visitante idêntica com e sem conta; qualquer 4xx do Auth é engolido onde ele só ocorre para conta existente"
    - "Função chamável com a chave anon (pública) nunca responde 'esta conta existe?': o destinatário do aviso é fixo (administrador) ou a existência já foi provada (login certo)"
    - "Marca de 'aviso enviado' gravada ANTES do envio, com lock consultivo por hash (no máximo 1 por 24 h)"
    - "Interface de envio de e-mail com adaptador trocável (Mailpit local; provedor real no 03-09)"

key-files:
  created:
    - supabase/templates/recuperacao.html
    - supabase/migrations/20261205120000_aviso_login.sql
    - supabase/tests/database/82_aviso_login.test.sql
    - supabase/tests/database/83_aviso_login_ataques.test.sql
    - src/pages/esqueci-a-senha.astro
    - src/pages/auth/confirmar.ts
    - src/pages/redefinir-senha.astro
    - src/styles/cartao-auth.css
    - src/lib/seguranca/senha.ts
    - src/lib/seguranca/recuperacao.ts
    - src/lib/email/enviar.ts
    - src/lib/email/aviso-login.ts
    - tests/unidade/senha.test.ts
    - tests/unidade/email-marca.test.ts
    - tests/unidade/enviar.test.ts
    - tests/unidade/aviso-login.test.ts
    - tests/integracao/recuperacao-senha.test.ts
    - tests/integracao/aviso-login.test.ts
    - tests/e2e/recuperacao.spec.ts
    - Claude-Outputs/capturas/03-05/ (36 PNG)
  modified:
    - supabase/config.toml
    - supabase/tests/database/71_grants.test.sql
    - src/pages/entrar.astro
    - src/middleware.ts
    - src/lib/seguranca/protecao-login.ts
    - src/env.d.ts
    - scripts/gerar-dev-vars.mjs
    - .env.example
    - tests/integracao/ambiente.ts
    - tests/integracao/configuracao.test.ts
    - tests/unidade/gerar-dev-vars.test.ts
    - tests/unidade/protecao-login.test.ts
    - CLAUDE.md
    - Claude-Outputs/CLAUDE.md
    - Claude-Outputs/ESCOPO.md
    - Claude-Outputs/DECISOES.md

key-decisions:
  - "Aviso de tentativas: opção B do Lukas (2026-12-05). Aviso à dona só depois de login certo; no teto (11 falhas/h) o alerta vai ao administrador, exista a conta ou não"
  - "Link de recuperação com token_hash para /auth/confirmar, não o ConfirmationURL do Auth"
  - "/esqueci-a-senha engole todo 4xx do Auth e responde sempre igual (o 429 de frequência só ocorre para conta existente)"
  - "A marca de 'já avisei' é gravada antes do envio; sem destinatário ou enviador nem a marca é gravada"
  - "O alerta é conferido sempre que a resposta é 'espera' (responderComEspera), não só na falha que cruza o teto"
  - ".dev.vars local ganha ADMIN_ALERT_EMAIL fictício (@example.com) e MAILPIT_URL; e-mail real só por variável de ambiente"

requirements-completed: []
requirements-not-marked:
  - "AUTH-04: o SMTP real é do 03-09 (aqui só o Mailpit local)"
  - "AUTH-05: o texto é 'ao atingir o limite, e-mail de aviso à dona'; a decisão B avisa a dona só no login certo e, no limite, avisa o administrador. Diverge do texto; o Lukas decide se reescreve o requisito"

duration: "~10 h de relógio, incluindo a pausa à espera da decisão do Lukas sobre a Tarefa 2"
completed: 2026-12-05
---

# Phase 3 Plan 05: Recuperação de senha e avisos de tentativas de login Summary

**Recuperação de senha pelo nosso servidor (`token_hash` + `verifyOtp`, sem sessão no `#`), resposta idêntica com e sem conta, e avisos de login (alerta ao administrador no teto, aviso à dona depois de login certo) sem nenhuma função que revele se uma conta existe.**

## Tarefa 1: recuperação de senha (commits `bdcd23f`, `2483608`, `a9539cd`)

- `[local_smtp]` (Mailpit) ligado e `site_url` local; template `recuperacao.html` com o link `{{ .SiteURL }}/auth/confirmar?token_hash=...&type=recovery`.
- `/esqueci-a-senha`: mesma resposta (status e HTML) para conta que existe, que não existe, e-mail lixo e 429 do Auth; Turnstile; rate limit por IP; funciona durante a espera do login.
- `/auth/confirmar` (só GET): `verifyOtp` no servidor, só `type=recovery`, destino fixo, link de uso único.
- `/redefinir-senha`: protegida; mínimo de 12 caracteres e teto de 72 bytes; ao trocar, zera o contador do e-mail e chama `signOut({ scope: 'others' })`.

## Tarefa 2: avisos de tentativas de login (commits `f720cfd`, `574dc4a`, `f82e3d4`, `fa2bb5a`, `80dd1a1`)

Desenho decidido pelo Lukas (opção B, registrada em `Claude-Outputs/DECISOES.md`). O plano original dizia "avisar a dona ao chegar ao teto, só se a conta existir". Como o servidor só tem a chave `anon` (pública), qualquer função que respondesse "esta conta existe?" serviria a qualquer visitante para listar contas.

- **Banco** (`20261205120000_aviso_login.sql`): tabela `interno.aviso_login` (RLS sem policy, sem grant, CHECK do tipo e do formato do hash) e duas RPCs `SECURITY DEFINER` com `search_path` vazio e lock consultivo por hash. `login_alerta_admin_devido(hash)` devolve `true` uma vez por e-mail e por 24 h quando há 11 ou mais falhas na última hora; `login_aviso_dona_devido(hash)` (só `authenticated`, exige sessão) devolve N falhas das últimas 24 h, uma vez por 24 h. Nenhuma lê `auth.users`; o pgTAP 83 vigia isso.
- **App**: `src/lib/email/enviar.ts` (interface e adaptador do Mailpit, só endereço local, tempo limite de 3 s, recusa quebra de linha em destinatário e assunto) e `aviso-login.ts` (`mascararEmail`, textos, `tentarEnviar` que nunca lança e não registra o destinatário). Em `entrar.astro`, o alerta é decidido em `responderComEspera`, o único caminho que responde "espera"; o aviso à dona sai depois do login certo e antes de `registrarSucesso`.
- **Ambiente**: `ADMIN_ALERT_EMAIL` e `MAILPIT_URL` no `.dev.vars` gerado (e-mail fictício `@example.com` por padrão); `.env.example` com os campos vazios; tipos em `env.d.ts`.
- **Ataque obrigatório** (`tests/integracao/aviso-login.test.ts`, bloco "SEM ENUMERAÇÃO"): status, corpo, cabeçalhos, cookies e `Retry-After` iguais com e sem conta no teto (senha errada e senha certa), na 6ª falha e no pedido de recuperação; e iguais entre o pedido que gerou o alerta e o seguinte.

## Testes (final do plano)

| Suíte | Início do plano | Fim |
|---|---|---|
| pgTAP | 864 | 923 (82: 33, 83: 26; 71 atualizado) |
| Vitest | 22 arquivos / 543 | 28 arquivos / 658 |
| Playwright | 66 | 90 |

`npm test` verde duas vezes seguidas; e2e verde (90); `npm run licencas` OK; `npm audit` com 0 vulnerabilidades; grep de caractere invisível vazio; gitleaks limpo em todos os commits.

## Mutações da Tarefa 2 (todas desfeitas)

- **Banco** (`db reset` a cada uma): teto 10 em vez de 11; sem conferir a marca do administrador; contar linhas de qualquer tipo (IP) como falha de e-mail; EXECUTE da função da dona para `anon`; dona sem exigir sessão; função como SECURITY INVOKER; dona sem filtro de 24 h; sem limpeza de marcas velhas; alerta sem validar o hash; SELECT da tabela para `anon`; dona devolvendo 1 em vez de N. Todas vermelhas (11 mutações; a mensagem do commit `f720cfd` diz 12 por engano).
- **Unidade**: 10 mutações em `mascararEmail`, `tentarEnviar` e no adaptador (nome de 1 letra, domínio sem sanitizar, sem limite de tamanho, qualquer 1º caractere, log com destinatário, NaN, host externo, sem tempo limite, assunto com quebra de linha, erro copiando a resposta). Todas vermelhas.
- **Integração** (`entrar.astro`, recompilando): vazar no cabeçalho ou no texto quando o alerta sai; e-mail inteiro no alerta; sem checar a marca; oráculo de existência na espera (a senha certa muda um cabeçalho); aviso à dona também no teto (opção A); aviso depois de zerar o contador; aviso para o texto digitado em vez da conta; aviso mesmo sem falhas. Todas vermelhas.
- **Sobrevivente corrigido:** o aviso para o texto digitado (I8) passou na 1ª versão do teste, porque o login certo era feito com o e-mail já em minúsculas. O teste passou a fazer o login certo com maiúsculas e espaços, e a mutação ficou vermelha.

## Descobertas (Tarefa 1, já relatadas ao orquestrador)

1. O Auth lê o template de e-mail inteiro como template Go, comentário HTML incluso: `{{ ... }}` num comentário quebra o template e o Auth cai calado no e-mail padrão. `email-marca.test.ts` proíbe.
2. O Auth guarda o template em cache: mudou o `.html`, precisa de `supabase stop` e `start`.
3. O 429 de frequência do Auth (`over_email_send_rate_limit`) só ocorre para conta que existe (medido); a tela engole esse e qualquer 4xx.
4. `email_sent = 2` do `config.toml` não vale no local (o CLI põe um valor enorme sem SMTP próprio). Na nuvem vale e é global do projeto: quem tiver tokens de CAPTCHA poderia esgotar a cota e travar a recuperação. Fica para o 03-09 (AUTH-07).
5. Qualquer sessão (login recente) abre `/redefinir-senha` e troca a senha sem a atual: o Auth só exige "login recente". Uma tela futura de "trocar senha" deve pedir a senha atual.

Também: o GoTrue 2.198 já revoga as outras sessões ao trocar a senha; o `signOut({ scope: 'others' })` ficou como defesa explícita, e o teste prova o comportamento, mas não distingue a nossa chamada.

## Resíduos para a auditoria

- **Alertas em massa:** muitos e-mails diferentes chegando ao teto geram muitos alertas ao administrador (1 por e-mail a cada 24 h). Não há teto global; não foi decidido nem inventado.
- **Hash conhecido:** quem tem o hash de um e-mail com 11 falhas consome o alerta daquele e-mail, e uma dona logada lê o N de qualquer hash que conheça e consome o aviso dele (o banco não sabe de quem é o hash; mesmo resíduo do 03-03). Para ter o hash seria preciso o segredo do HMAC. Caracterizado no pgTAP 83.
- **Marca antes do envio:** se o envio falhar, aquele aviso se perde por 24 h (vai ao log).
- **Texto no alerta:** o domínio do e-mail digitado aparece (só letras, números, ponto e hífen) no corpo do alerta; um atacante escolhe até uns 250 caracteres ali, e a parte local aparece só com a 1ª letra.
- **Pré-03-09:** na nuvem não há enviador até o provedor entrar, então o alerta e o aviso à dona não saem (só log) e a recuperação de senha na nuvem depende do SMTP do 03-09.
- **Rajadas de 429:** cada pedido que cai na espera faz uma chamada extra ao banco (a função de alerta); o rate limit do Worker (20 por minuto por IP) limita isso.
- **Não testado:** o e-mail real num provedor de verdade (só Mailpit); o comportamento com o Mailpit fora do ar (coberto só pelo teste de unidade de `tentarEnviar`); concorrência real de duas requisições no teto (o lock consultivo está no desenho, mas o teste de corrida não foi escrito).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 1 - Bug] Caractere invisível escrito pela ferramenta no teste de mascaramento**
- **Found during:** Tarefa 2 (grep de invisíveis depois do commit `574dc4a`)
- **Issue:** a ferramenta de escrita converteu `o escape u200B (barra, u, 200B)` no caractere real (armadilha WR-01 do CLAUDE.md).
- **Fix:** voltou ao escape em texto; teste de 18 verdes.
- **Commit:** `f82e3d4`

**2. [Rule 1 - Bug] Template de e-mail ignorado pelo Auth** (Tarefa 1, descoberta 1): `{{ ... }}` dentro de comentário HTML; corrigido e coberto por teste de unidade.

### Mudança de plano autorizada

- **Aviso à dona no teto virou aviso no login certo, mais alerta ao administrador no teto** (opção B do Lukas, mensagem do coordenador de 2026-12-05). Motivo: um oráculo de existência de conta.
- **Ordem do TDD na Tarefa 2:** o pgTAP (82, 83) e os testes de unidade foram escritos antes do código e vistos vermelhos (módulos e função inexistentes); o teste de integração foi escrito depois do gancho em `entrar.astro`. Em compensação, as 9 mutações de integração provam que ele detecta cada falha, e uma delas (I8) o fez ser corrigido.
- **O alerta é conferido sempre que a resposta é "espera"**, não só na falha que cruza o teto, porque pela tela a 11ª falha só vem depois de 8 minutos de espera.

## Known Stubs

Nenhum stub de dado. Limitação deliberada: sem enviador configurado (nuvem antes do 03-09) o app registra no log e não envia.

## Threat Flags

| Flag | File | Description |
|------|------|-------------|
| threat_flag: email-egress | src/lib/email/enviar.ts | Primeira saída de e-mail iniciada pelo app (adaptador do Mailpit); só aceita endereço do próprio computador. O adaptador do provedor real do 03-09 precisa de revisão de destinatário e cabeçalhos |
| threat_flag: amplificacao-de-alerta | src/pages/entrar.astro | Cada e-mail diferente no teto gera um e-mail ao administrador (sem teto global) |

## Requisitos

- **AUTH-04: não marcado.** Falta o SMTP real (03-09).
- **AUTH-05: não marcado.** Texto: "Ao atingir o limite, e-mail de aviso à dona". Com a decisão B, no limite o aviso vai ao administrador, e a dona é avisada só no login certo seguinte. Diverge do texto; cabe ao Lukas reescrever o requisito ou reabrir a decisão.

## Self-Check: PASSED

Arquivos conferidos no disco, e os 9 commits do intervalo `631c973..80dd1a1` existem na branch. Os 9 incluem `bd28a70`, commit do coordenador (DECISOES); 8 são desta execução.
