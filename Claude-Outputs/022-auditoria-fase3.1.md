# 022: auditoria "aja como atacante" da Fase 3.1 (correções da 019)

> Data: 2026-12-11 · Branch `fase-3/esqueleto-do-app` em `9514504` · **AGUARDA A SUA VALIDAÇÃO.**
> **Nada foi corrigido.** Nenhum código, migration ou configuração mudou por causa desta auditoria.
> Os scripts de ataque ficaram só no scratchpad, fora do repositório.
> No fim, o banco local foi recriado com `db reset` e conferido: 0 tentativas, 0 contas e 0 envios de alerta.
> O Auth voltou ao segredo de CAPTCHA normal (conferido).
> Alvo: o app (`astro preview` no `workerd`) + o Supabase local. **Nada na nuvem.**
> Marcadores: e-mails `@exemplo.test`, IPs de documentação `2001:db8::/32`. Nenhum dado real.

## 1. Resumo

- **8 itens: 1 ALTA, 2 MÉDIAS, 4 BAIXAS, 1 INFO.** Nenhuma CRÍTICA.
- **A regressão da 019 passou.** F1, F2, F3, F4, F8, F10, F12 e F13 se reproduzem do jeito antigo e agora dão o resultado
  certo (seção 4).
- **O que mais importa são A1 e A2: um efeito colateral da decisão P4 junto com o teto global.**
  - A reserva da tentativa acontece ANTES de o Auth conferir o CAPTCHA.
  - Um token falso (que a Cloudflare recusa) já conta como tentativa e grava 2 linhas.
  - Resultado:
    - o teto global de 20 000 linhas, feito para proteger o disco, vira um **botão de "desligar o login de todo mundo"**, que
      se aperta em ~4 min sem resolver CAPTCHA nenhum (A1);
    - travar a conta de uma dona (o F9) também deixou de exigir CAPTCHA (A2).
- **A3:** quem rouba uma sessão consegue adivinhar a senha atual por força bruta, a ~32 palpites por segundo, sem contador
  nenhum.
- **Pelo CLAUDE.md, a fase não fecha com ALTA aberta sem decisão sua explícita.**

## 2. Tabela de achados

| ID | Sev. | Ator | Achado (uma linha) | Correção proposta (não aplicada) |
|---|---|---|---|---|
| **A1** | **ALTA** | visitante anônimo | token de CAPTCHA falso reserva e grava 2 linhas; 10 200 POSTs em 241 s levaram ao teto global e a dona, com a senha certa, recebeu 503 | não contar `captcha_failed`: desfazer a reserva quando o Auth recusar o CAPTCHA; e repensar o que o teto fecha (ver seção 3) |
| A2 | MÉDIA | quem sabe o e-mail | o F9 (travar a dona fora) agora sai sem resolver CAPTCHA: 6 POSTs com token recusado = 429 para a conta | a mesma de A1 (desfazer a reserva no `captcha_failed`) |
| A3 | MÉDIA | quem rouba uma sessão | força bruta na senha atual: 40 palpites em 1,2 s, todos 400, nenhum bloqueio; a 41ª (certa) trocou | contar as falhas de senha atual no contador do e-mail + rate limit em `/redefinir-senha`; regra de WAF para `PUT /auth/v1/user` (03-09) |
| A4 | BAIXA | visitante | o alerta da hora pode ser "gasto" de propósito: o teto global no resto da hora sai sem e-mail, só no próximo evento depois da hora | sempre enviar o primeiro alerta de teto global da hora (fora do agrupamento) ou um envio agendado do resumo (cron, Q5) |
| A5 | BAIXA | quem rouba a sessão nascida da recuperação | a sessão `otp` continua trocando a senha sem a atual pelo Auth direto, mesmo depois da troca e do refresh: o prazo de 15 min é só da tela | ao trocar a senha pela recuperação, encerrar também a sessão atual e mandar entrar com a senha nova |
| A6 | BAIXA | dependência | `npm audit`: 6 moderadas de `css-what` 7.0.0 (via `svgo` 4.1.0, do Astro 7.4.14); a correção está no 8.1.0 | aguardar o `svgo`/Astro ou um `overrides` de `css-what` para 8.1.0 (versão maior: testar o build) |
| A7 | BAIXA | visitante | o Auth manda 2 e-mails de recuperação quando 2 pedidos da mesma conta chegam no mesmo instante (corrida no `max_frequency`) | aceitar (o limite por IP e o `email_sent` seguram) ou serializar pedidos por e-mail no Worker |
| A8 | INFO | n/a | balde `email:invalido` é um contador único; testes deixam estado global (alertas) que confunde conferência manual; piso precisa ser remedido na nuvem | registrar; nada obrigatório |

## 3. Achados em detalhe

### A1: ALTA: o teto global vira um botão de "desligar o login", sem CAPTCHA

**Por que acontece**

1. Em `src/pages/entrar.astro`, com um token de CAPTCHA "bem formado", o fluxo chama `login_reservar_tentativa` ANTES do Auth.
2. A reserva grava 2 linhas (e-mail e IP).
3. Quem confere o token com a Cloudflare é o Auth, depois.
4. Se o Auth recusa (`captcha_failed`), a tentativa fica contada. É a escolha "conservadora" do P4, que diz: "erro que não é de
   senha também conta".
5. O teto (`interno.login_teto_atingido()`) soma TODAS as linhas da última hora, de qualquer origem.

**Como reproduzir**

O Auth local foi reiniciado com o segredo de teste da Cloudflare que **sempre recusa**. Foi passado só por variável de ambiente:
`TURNSTILE_SECRET_AUTH=<segredo-de-teste-que-sempre-falha> npx supabase start`. Depois:

```bash
# 8 POSTs com token falso, mesmo e-mail, IPs diferentes
for i in $(seq 8); do curl -s -o /dev/null -w "%{http_code} " -X POST "$APP/entrar" -H "origin: $APP" \
  -H "cf-connecting-ip: 2001:db8:$RANDOM:$i::1" --data-urlencode "email=$E" --data-urlencode "senha=qualquer-coisa-123" \
  --data-urlencode "cf-turnstile-response=token-falso-que-a-cloudflare-recusa"; done
# 400 400 400 400 400 400 429 429   (linhas: 497 -> 509, ou seja +2 por reserva)

# a enxurrada: 10 200 POSTs, 150 em paralelo, IP e e-mail aleatórios em cada um, token falso
seq 10200 | xargs -P150 -I{} sh -c 'curl ... -H "cf-connecting-ip: 2001:db8:<aleatório>:<aleatório>::1" \
  --data-urlencode "email=x<aleatório>@exemplo.test" ... --data-urlencode "cf-turnstile-response=token-falso"'
#   9747 400
#    453 503
# segundos=241  linhas(1h) antes=509 depois=20003

# a dona, com a senha CERTA, logo depois:
# dona com a senha certa: 503   "Não foi possível entrar agora. Tente de novo em instantes."
```

**Impacto**

- O login de TODAS as confeitarias fica fora do ar. Linhas de IP vivem 1 h; para manter o teto, basta repetir ~10 000 POSTs por
  hora.
- Nenhum CAPTCHA precisa ser resolvido: o token é recusado pela Cloudflare, mas a tentativa já contou.
- **O limite de 20 POSTs/min por IP não segura.**
  - Ele conta por /64 em IPv6. 10 000 POSTs por hora pedem ~9 prefixos /64, e qualquer servidor alugado costuma vir com um /48
    (65 536 prefixos /64).
  - Na nuvem, o binding de rate limit da Cloudflare ainda conta por data center (não verificado aqui).
- **Antes da 3.1 isto não existia:**
  - sem teto, o problema era o disco enchendo (F1);
  - sem reserva antes do Auth, token falso não contava.

**Correção proposta (decisão sua, porque mexe no P4 e no P2)**

1. **Desfazer a reserva quando o Auth responder `captcha_failed`.** Seria uma função
   `login_desfazer_reserva(email, ip, reserva, prova)` que apaga só as 2 linhas daquela reserva.
   - Assim, só conta quem passou pelo CAPTCHA de verdade.
   - A trava contra a corrida (F2) continua, porque a reserva segue acontecendo antes do Auth.
   - Teste a escrever primeiro: com o segredo que sempre recusa, 8 POSTs = 8 x 400 e 0 linhas.
2. **Repensar o que o teto fecha.** Hoje ele fecha o login.
   - Alternativa: no teto, parar de GRAVAR e deixar o login seguir só com o Turnstile e os limites do Auth. Isso protege o disco
     sem virar negação de serviço, mas durante o teto não há escada.
   - Outra opção: um teto separado para "linhas vindas de quem passou no CAPTCHA".
3. **Opcional:** conferir o token no Worker (`siteverify`) antes de reservar.
   - Não é simples: o token do Turnstile é de uso único, e o Auth o confere de novo.
   - Só vale com um token próprio do Worker, separado do que vai ao Auth.

### A2: MÉDIA: travar a conta de alguém (F9) não exige mais CAPTCHA

- **Prova:** a primeira parte da reprodução do A1. 6 POSTs com token recusado deram 6 x 400; o 7º e o 8º já foram 429 (conta em
  espera).
- **Escalada:** 11 POSTs na hora mantêm a espera de 10 min e também disparam o alerta "conta no teto" ao administrador (ver A4).
- **Impacto:** é o F9 da 019, que você aceitou, mas mais barato. Antes, cada falha exigia um token válido (de uso único na
  nuvem); agora não exige nada.
- **Atenuante que continua:** a recuperação de senha destrava.
- **Correção:** a mesma do A1, item 1.

### A3: MÉDIA: força bruta na senha atual com uma sessão roubada

**Como reproduzir:** login por senha, 40 `PUT /auth/v1/user` com `current_password` errado (10 em paralelo) e depois o certo:

```text
40 x 400 em 1 244 ms
41ª, com a senha atual CERTA: 200
```

**Impacto**

- O F13 fez a troca exigir a senha atual, o que é certo. Mas quem tem a sessão (cookie ou token roubado) ganhou um "oráculo":
  pode testar senhas sem contador, sem CAPTCHA, sem o limite por IP do Worker e sem o piso.
  - Pelo Auth direto, a ~32 palpites por segundo.
  - Pela tela `/redefinir-senha`, também sem limite.
- Com um access token (15 min), são ~29 000 palpites. Com o refresh token, até o logout.
- Acertar a senha dá ao invasor:
  - posse permanente da conta;
  - a senha para tentar em outros sites.

**Correção**

1. Na tela: reservar uma tentativa no contador do e-mail (o mesmo do login) antes de chamar `updateUser`. Senha atual errada
   conta como falha e entra na escada de espera.
2. Limite por IP (o binding `LIMITE_LOGIN`) no POST de `/redefinir-senha`.
3. O caminho direto ao Auth só se fecha fora do app: uma regra de WAF para `PUT /auth/v1/user` no domínio da API, no 03-09 (com o
   F5 e a Q6).
4. Testes primeiro: 7 senhas atuais erradas pela tela dão 429 na 7ª; e o mesmo e-mail fica em espera também em `/entrar`.

### A4: BAIXA: o alerta de teto global pode chegar uma hora atrasado

**Como aconteceu**

1. O teste de integração "teto global" (2ª rodada do `npm test`) registrou um evento de teto e um envio às 13:18.
2. Durante o ataque do A1 (~13:39), o teto foi atingido de novo.
3. Pela regra "teto global no máximo 1 evento por hora", **nenhum evento nem e-mail** saiu.
4. O log do Worker registrou 454 vezes "TETO GLOBAL", mas a caixa do administrador não recebeu nada.

**Cenário de ataque**

1. 11 POSTs falsos num e-mail qualquer geram o alerta de conta e gastam o e-mail da hora (é o A2).
2. Em seguida, o ataque do A1 derruba o login.
3. O evento de teto fica anotado, mas o e-mail só sai no próximo evento depois da hora.
4. Não há envio agendado: o resumo espera um evento.

**Correção:** o primeiro alerta de teto global sai sempre, fora do limite de 1 por hora (é o evento mais grave). Ou um envio
agendado do resumo, que depende do provedor de e-mail (Q5) e de um cron.

### A5: BAIXA: a sessão nascida da recuperação fica isenta da senha atual para sempre

**Prova:** script no scratchpad, recuperação pelo `verifyOtp`:

```text
1ª troca sem a atual: ok
amr depois do refresh: ["otp"]
2ª troca sem a atual (depois do refresh): ok
```

**Impacto**

- Depois de trocar a senha pelo link, a dona segue usando aquela mesma sessão.
- O `amr` dela é `otp` enquanto a sessão viver.
- Se essa sessão for roubada dias depois, o invasor troca a senha pelo Auth direto sem saber a atual: o F13 volta para essa
  sessão.
- O plano já listava como resíduo que "o prazo de 15 min é só da tela". O que é novo aqui: a sessão continua isenta mesmo depois
  da troca e do refresh.

**Correção:** depois de trocar a senha vindo da recuperação, encerrar também a sessão atual (`signOut` local) e mandar a dona
entrar com a senha nova. A sessão do dia a dia passa a ser de senha (`amr` `password`).

### A6: BAIXA: `npm audit` com 6 moderadas (`css-what`)

- **Cadeia:** `astro@7.4.14` traz `svgo@4.1.0`, que traz `css-select@6.0.0`, que traz `css-what@7.0.0`.
- **Os alertas:**
  - GHSA-4x64-245j-54h4: injeção de CSS ao reescrever seletores;
  - GHSA-2xp8-p559-r942 e GHSA-9j36-46c5-8qff: estouro de pilha com seletores aninhados.
- **A correção existe:** `css-what` 8.1.0, publicado em 2026-12-02. O `npm audit fix` sugere voltar ao Astro 5, o que quebra o
  projeto.
- **Exposição:**
  - o `svgo` só processa SVG do próprio projeto no build;
  - `src/` não importa nenhum SVG;
  - nenhum dado da usuária passa por ele.
- **CI:** reprova só high/critical, então segue verde.
- **Correção:** esperar a atualização do `svgo`/Astro, ou um `overrides` de `css-what` para 8.1.0. É versão maior; precisa do
  build e do e2e verdes.

### A7: BAIXA: o Auth manda 2 e-mails de recuperação a pedidos simultâneos

- **Prova:** achado ao estabilizar o teste "pedir de novo logo em seguida" (`recuperacao-senha.test.ts`, SUMMARY do 03.1-04):
  - 2 pedidos da mesma conta no mesmo instante geraram 2 e-mails;
  - com 300 ms de intervalo, 1 só.
- **Causa:** corrida dentro do Auth. Os dois leem "nada enviado" antes de gravar.
- **Impacto:** dobra a cota de e-mail que um visitante gasta por conta. Os limites que seguram:
  - 20 POSTs/min por IP;
  - `email_sent` do Auth na nuvem.
- **Correção:** aceitar, ou o Worker serializar os pedidos por e-mail com uma trava curta.

### A8: INFO

- **O balde `email:invalido` é um contador único.** Na reprodução do F3 ele já estava em espera por causa dos testes. Só afeta
  e-mails fora de ASCII, que não conseguem entrar de qualquer jeito.
- **Os testes deixam estado global** (envio de alerta e evento de teto da última hora) que muda o comportamento de uma conferência
  manual feita logo depois (foi o que escondeu o A4 por alguns minutos). Um `db reset` limpa.
- **O piso de 800 ms segurou localmente**, com o máximo medido em 1 019 ms. Na nuvem, o `/esqueci-a-senha` de conta que existe
  passa pelo SMTP real: remedir no 03-09, como já está no checklist.

## 4. Regressão da 019

| 019 | Antes (019) | Agora (comando da 019, refeito) | Situação |
|---|---|---|---|
| F1 | 2 000/2 000 chamadas anônimas aceitas, +4 000 linhas | 200 chamadas sem prova: 200 x 404, 0 linhas novas; com prova falsa: 401 "origem não comprovada" | corrigido (ver A1: o teto é a nova superfície) |
| F2 | 40 x 401 simultâneos | 6 x 401 e 34 x 429 | corrigido |
| F3 | 8 variantes x 6 = 48 x 401 | 7 x 401 e 41 x 429 (6 da variante ASCII + 1 do balde, que já estava em espera) | corrigido |
| F4 | `/entrar` 181 x 71 ms; `/esqueci-a-senha` 62 x 49 ms | `/entrar` 907 x 912 ms; `/esqueci-a-senha` 899 x 921 ms | corrigido localmente; remedir na nuvem |
| F5 | `/auth/v1/otp` direto | não mexido | aberto, 03-09 (WAF, Q6) |
| F6 | TOTP direto sem contador | não mexido | aberto, 03-09 |
| F7 | portas de dev | com você | aberto, conferência sua |
| F8 | 6 contas = 6 e-mails | 6 contas = 1 e-mail; resumo "e mais 5" (testes `88` e `aviso-login`) | corrigido (ver A4) |
| F9 | trava a dona por 10 min | igual, e agora sem CAPTCHA | aceito, **piorou** (A2) |
| F10 | cookie adulterado = 200 | 303 para o código; sem `user` = 303 (antes, 500) | corrigido |
| F11 | B4, cookie de 400 dias | não mexido | aceito |
| F12 | as 4 senhas aceitas | pela tela: 400 "fácil de adivinhar"; pelo Auth direto sem a atual: 400 | corrigido no app; o Auth direto com a senha atual ainda aceita senha fraca (resíduo do plano) |
| F13 | troca sem a senha atual | tela e Auth direto: 400 sem a atual | corrigido (ver A3 e A5) |
| F14 | caminho direto ao Auth | não mexido | aberto, 03-09 |
| F15 | INFO | igual | INFO |

## 5. O que foi testado e NÃO deu achado

- **Prova de origem:**
  - prova nula, vazia, curta, gigante (10 000 caracteres) ou em maiúsculas é recusada antes de olhar o formato (pgTAP `86`);
  - a mensagem é genérica ("origem não comprovada") e não diz o que estava errado;
  - nada da prova vai a log (varredura de `console.*` nos arquivos de login).
- **Segredo ausente no Vault:** tudo recusado (falha fechada, pgTAP `86`).
- **Reserva:**
  - o sucesso só apaga a linha de IP da PRÓPRIA reserva, com o hash certo e menos de 5 min (pgTAP `87`);
  - outra pessoa não consegue apagar a de ninguém, porque os hashes são HMAC com segredo do servidor.
- **Piso:**
  - nenhum caminho esquecido: o único `return` antes de `comTempoMinimo` é o redirect do login certo;
  - o 403 de CSRF sai antes da página e não depende da conta.
- **`mfa_pendente`:**
  - só `authenticated`, sem parâmetro, sobre a própria usuária;
  - fator não verificado não conta;
  - o cookie não decide mais nada (pgTAP `89`, `mfa-cookie-adulterado`).
- **Senha vazada:**
  - ao serviço vão só 5 hex, com `Add-Padding`;
  - URL que não é http(s) é recusada;
  - no local, nunca sai da máquina;
  - fora do ar, a troca segue (testes).
- **Senha atual:**
  - a tela e o Auth direto recusam sem ela;
  - a mensagem de erro não diz nada além de "Senha atual incorreta.".
- **Alertas:** o conteúdo segue mascarado e sem enumeração (teste "SEM ENUMERAÇÃO").

## 6. O que NÃO consegui testar

- **Nuvem:**
  - o Turnstile real (tokens de uso único);
  - os limites do Auth para `PUT /auth/v1/user`;
  - o rate limit da Cloudflare por data center;
  - o p99 do Auth e do SMTP reais contra o piso;
  - o serviço oficial de senhas vazadas.
- **O caminho de erro do `mfa_pendente`** (503): nenhum teste força o banco a falhar.
- **A ausência de piso no login certo:** lida no código, não medida.

## 7. Perguntas para você

1. **A1/A2:** posso desfazer a reserva quando o Auth responder `captcha_failed`? Isso muda o P4 ("erro que não é de senha também
   conta") só para o CAPTCHA.
2. **A1:** no teto global, o que você prefere?
   - (a) fechar o login, como hoje;
   - (b) parar de gravar e deixar o login seguir só com o Turnstile e os limites do Auth;
   - (c) um teto separado para tentativas que passaram no CAPTCHA.
3. **A3:** contar a senha atual errada no mesmo contador do login, e pôr o rate limit em `/redefinir-senha`, agora (numa 3.2?) ou
   no 03-09 junto com o WAF?
4. **A4 e A5:** corrigir junto com A1 a A3, ou registrar como resíduo?
5. **A6:** `overrides` de `css-what` agora, ou esperar o Astro?

## 8. Estado deixado pela auditoria

- **Auth:** reiniciado de volta com o segredo de CAPTCHA normal. Conferido: o segredo que sempre recusa não está mais no container.
- **Banco:** `db reset` depois dos ataques. Conferido: 0 linhas em `interno.tentativa_login`, 0 em `auth.users` e 0 em
  `interno.alerta_admin_envio`.
- **Repositório:** nenhum arquivo mudou por causa dos ataques. Os scripts estão no scratchpad.

## 9. Conceitos para estudar

- **"Fail closed" x "fail open":** fechar na dúvida protege, mas um fechamento que o atacante consegue acionar vira negação de
  serviço.
- **Ordem das verificações:** o que é barato e não depende do atacante (o CAPTCHA) precisa valer antes do que custa caro (gravar).
- **Oráculo:** qualquer lugar que responde "certo/errado" para um segredo precisa de limite de tentativas, não só o login.
- **Estado global em testes:** um teste que deixa marca global muda o resultado do próximo, inclusive o de quem confere à mão.

## 10. Comandos para você conferir sozinho

```bash
cd ~/Projetos/MeCusta-Pro; export PATH="$HOME/.nvm/versions/node/v24.23.0/bin:$PATH"
git status --short && git log --oneline -3
docker exec supabase_db_mecusta-pro psql -U postgres -tAc "select count(*) from interno.tentativa_login"   # 0
docker inspect supabase_auth_mecusta-pro --format '{{range .Config.Env}}{{println .}}{{end}}' | grep -c CAPTCHA_ENABLED=true   # 1
# A1 em pequena escala: o código que reserva antes do Auth
grep -n "reservarTentativa\|captcha_failed" src/pages/entrar.astro
npm audit                                                                                                    # A6
```
