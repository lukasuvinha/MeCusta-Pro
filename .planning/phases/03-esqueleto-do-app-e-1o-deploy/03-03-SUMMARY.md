---
phase: 03-esqueleto-do-app-e-1o-deploy
plan: 03
subsystem: banco-contador-de-login
tags: [postgres, security-definer, rpc, janela-deslizante, hmac, pgtap, vitest, mutacao, b2]
status: complete

requires:
  - phase: 03-02
    provides: sessão no servidor (cliente supabase por requisição, getClaims) e helper de integração
  - phase: 02-06
    provides: schema `interno` (fora da API) e o modelo de função SECURITY DEFINER
provides:
  - tabela interno.tentativa_login (hash HMAC de e-mail e de IP, nunca texto), RLS ligado sem policy, sem grant
  - public.login_situacao(p_email_hash, p_ip_hash) -> { desafio, espera_segundos } (anon e authenticated)
  - public.login_registrar_falha(p_email_hash, p_ip_hash) -> void; grava 2 linhas e apaga o de mais de 24 h (anon e authenticated)
  - public.login_registrar_sucesso(p_email_hash) -> void; zera só o e-mail, exige sessão (só authenticated)
  - exceção NOMEADA por assinatura exata nos meta-testes do 71 (as 3 são as únicas RPCs SECURITY DEFINER de public)
affects: [03-04, 03-05, 03-09]

actuals:
  tokens: 36000
  tasks: 2
  commits: 3
plan_head_before: 9f7b4b9
plan_head_after: d0794f7

tech-stack:
  added: []
  patterns:
    - "Janela deslizante: count(*) filter (where ...) sobre ocorrido_em > now() - interval '1 hour', uma passada para dois contadores"
    - "RPC pública com efeito limitado: SECURITY DEFINER + search_path vazio + revoke from public + grant só do necessário, validação de formato antes de tocar a tabela e CHECK na tabela como rede de segurança"
    - "Exceção de meta-teste por assinatura exata (regprocedure), nunca por prefixo de nome"
    - "Teste de camada de defesa confere a MENSAGEM do erro (mesmo código 42501 para 'sem EXECUTE' e 'função recusou')"

key-files:
  created:
    - supabase/migrations/20261205015232_tentativa_login.sql
    - supabase/tests/database/80_tentativa_login.test.sql
    - supabase/tests/database/81_tentativa_login_ataques.test.sql
    - tests/integracao/tentativa-login.test.ts
  modified:
    - supabase/tests/database/71_grants.test.sql
    - CLAUDE.md
    - Claude-Outputs/CLAUDE.md

key-decisions:
  - "As 3 funções ficam em `public` (o PostgREST só serve public) e a tabela em `interno`; nenhuma mudança em config.toml (a Q2 do 017 já previa o desenho, e o `[api] schemas` continua só com `public`)"
  - "login_situacao devolve o que FALTA esperar (atraso menos o tempo desde a última falha, arredondado para cima), não o atraso inteiro"
  - "Sucesso zera só as linhas 'email', mesmo que o hash recebido seja de um IP (o filtro por chave_tipo é a proteção do contador de IP)"
  - "Escada da espera: n = nº de falhas do e-mail na janela; n <= 5 -> 0; n >= 6 -> min(600, 30 * 2^(n-6)) = 30, 60, 120, 240, 480, 600"

requirements-completed: []
---

# 03-03: contador de falhas de login no banco (B2)

Executado por executor do GSD, sequencial, sem worktree, na branch `fase-3/esqueleto-do-app`. Só o banco: nenhuma tela mudou.
O servidor (03-04) é quem vai chamar estas funções; este plano entrega a porta e prova que ela não abre para mais nada.

## O que foi feito

| Tarefa | Commits | Resultado |
|--------|---------|-----------|
| 1. Tabela e funções (ataques primeiro) | `a94c800` | pgTAP 80 (34 testes, regra) e 81 (29, ataques) escritos e vistos VERMELHOS pelo motivo certo (`interno.tentativa_login` e `public.login_registrar_falha(text, text)` não existiam); migration `20261205015232_tentativa_login.sql` deixou os dois verdes; 71 ajustado (3 testes, mais 1 de controle) |
| 2. Mutações e integração pela API | `ef8ae80` | 12 mutações no banco + 3 na API; `tentativa-login.test.ts` (15 testes, Vitest contra o Supabase local); uma mutação passou verde (M6) e virou teste novo no 80 |
| Documentação | `d0794f7` | CLAUDE.md com a exceção nomeada das RPCs `login_*` e a armadilha do 42501 igual para duas camadas (espelho idêntico, `cmp`) |

### O contrato que o 03-04 vai consumir

```text
anon:          rpc('login_situacao',       { p_email_hash, p_ip_hash })  -> { desafio: boolean, espera_segundos: number }  (objeto, não lista)
anon:          rpc('login_registrar_falha',{ p_email_hash, p_ip_hash })  -> null
authenticated: rpc('login_registrar_sucesso', { p_email_hash })          -> null   (só com o cliente que acabou de fazer login)
```

- Hash = 64 hexadecimais minúsculos (HMAC-SHA-256 do e-mail normalizado e do IP). Qualquer outra coisa (inclusive NULL e quebra de linha no fim) volta `22023` (HTTP 400) com mensagem fixa `hash em formato inválido`.
- `login_registrar_sucesso` com anon volta `42501` (HTTP 401) com `permission denied for function login_registrar_sucesso`; com papel authenticated mas sem sessão, `42501` com `sessão exigida`.
- `espera_segundos` é o que FALTA: o servidor mostra o número, não precisa de relógio próprio. A espera só cresce com falhas novas; durante a espera o servidor não deve tentar a senha (assim a conta não sobe sozinha).
- Só o e-mail é zerado no sucesso (decisão registrada acima). AUTH-06 ("login certo zera os contadores") só se cumpre quando o servidor chamar a função logo após o login certo.

## Desvios

- **[Rule 2] Exceção nos meta-testes do 71:** o plano já listava o `71_*` em `files_modified`. Os 3 testes "A8" proibiam qualquer função executável por anon e qualquer SECURITY DEFINER em `public`; foram abertos para as 3 assinaturas exatas (`regprocedure`), e um teste de controle novo afirma que elas são as ÚNICAS SECURITY DEFINER de `public` (sem ele, uma lista de exceção com nome errado passaria sem enxergar nada). `search_path` fixo continua exigido de toda SECURITY DEFINER, sem exceção.
- **[Rule 2] Duas coisas além do pedido, ambas dentro da tabela/função nova:** índice por `ocorrido_em` (a limpeza de 24 h varreria a tabela inteira a cada falha, pois o índice composto começa por tipo e hash) e uma auxiliar `interno.login_hash_valido` (uma regex em vez de três cópias); `login_situacao` é `stable` (só lê).
- **Teto à prova de estouro:** `least(n, 11)` antes do deslocamento de bits; sem ele, 5000 falhas fariam `1 << 4994` (a mutação M11 prova que o teste pega).
- **Registro do que o teste não pegou (M6):** `login_registrar_sucesso` sem o filtro `chave_tipo = 'email'` ficou VERDE. Os hashes de e-mail e de IP são diferentes, então apagar "por hash" parecia igual. O furo só aparece quando o hash de um IP é passado no lugar do e-mail (bug do servidor); virou teste no 80 e a mutação ficou vermelha. É o mesmo ensinamento da M11 do 03-02: mutação que ninguém roda é teste que ninguém vê falhar.
- **A V1 (API) ficou verde na 1ª versão do teste, o que revelou uma camada mascarando a outra:** com EXECUTE concedido a anon por engano, a função ainda recusa ("sessão exigida", 42501, HTTP 401), então a defesa de 2ª camada mascarou o furo da 1ª. O teste do Vitest passou a conferir a mensagem `permission denied for function`; a mutação ficou vermelha.
- Nenhum arquivo fora do plano mexido, além do CLAUDE.md (armadilha nova). `config.toml` não mudou (só a mutação V2, desfeita).

## Testes

| Suíte | Antes | Depois |
|-------|-------|--------|
| pgTAP | 27 arquivos / 800 | 29 / 864 (80: 34, 81: 29, 71: 24 -> 25) |
| Vitest | 16 arquivos / 465 | 17 / 480 (`tentativa-login.test.ts`: 15) |
| Playwright | 1 arquivo / 54 | 1 / 54 (rodado de novo, verde; este plano não toca o front) |

`npm test` verde. Depois dele, `select count(*) from public.ingrediente_preco_correcao` = 0. Varredura de caractere invisível sem saída. gitleaks limpo nos 3 commits. Sem dependência nova.

Os testes ficaram vermelhos pelo motivo certo antes da migration (objeto inexistente), e nenhum teste foi afrouxado para passar. Dois ajustes no meu próprio teste durante a escrita (plano de contagem do pgTAP e a contagem esperada de 5 linhas de IP no 81) foram erros de contagem do teste, não do banco.

## Mutações (furo aberto de propósito no banco local, teste vermelho, `db reset`)

| # | Mutação | Resultado |
|---|---------|-----------|
| M1a | `grant select` da tabela para anon | vermelho: 81 (meta do schema interno) |
| M1b | `grant usage` no schema + `select` da tabela para anon | vermelho: 81 (8 testes: meta, leitura, escrita, truncate), 79 (meta do schema interno) |
| M2 | `login_registrar_falha` sem `security definer` | vermelho: 80 (3: definer, anon registra, linha gravada), 71 (controle das únicas definer) |
| M3 | teto de 600 trocado por 6000 | vermelho: 80 (escada na 11ª; teto com 5000 falhas) |
| M4 | tirar o filtro da janela de 1 h | vermelho: 80 (61 min não zera; deslizante) |
| M5 | `login_registrar_sucesso` sem exigir `auth.uid()` | vermelho: 81 (2) |
| M6 | sucesso apaga por hash, sem filtro de tipo | **verde na 1ª versão**; teste novo no 80 e então vermelho (1) |
| M7 | sem a limpeza de 24 h | vermelho: 80 (1) |
| M8 | EXECUTE do sucesso para anon | vermelho: 80 (matriz de EXECUTE), 81 (anon não zera) |
| M9 | EXECUTE do sucesso para PUBLIC | vermelho: 80 (2: matriz e ACL de PUBLIC), 81 |
| M10 | `login_registrar_falha` sem validar o hash | vermelho: 81 (5: matriz de hashes ruins, mensagem, eco) |
| M11 | sem `least(n, 11)` (estouro) | vermelho: 80 (teto com 5000 falhas) |
| M12 | `login_situacao` sem `search_path` | vermelho: 01 (meta de search_path), 71, 80 |
| V1 | (API) EXECUTE do sucesso para anon | vermelho só depois de o teste conferir a mensagem (a função ainda recusava com o mesmo 42501/401) |
| V2 | (API) `[api] schemas = ["public", "interno"]` (com `stop`/`start`) | vermelho: 3 do Vitest (406 virou 401/403); `config.toml` restaurado com `git checkout` |
| V3 | (API) `login_registrar_falha` sem validação | vermelho: 6 do Vitest (hash inválido gravaria) |

Tudo desfeito com `db reset`; `config.toml` voltou ao commitado.

## Conceitos para estudar

- **Janela deslizante x contador por hora cheia.** Contar "as falhas dos últimos 60 min a partir de agora" faz cada falha sair da conta sozinha 60 min depois. Um contador que zera na virada da hora deixaria um robô esperar 59 min e ter o dobro de tentativas. Em SQL: `where ocorrido_em > now() - interval '1 hour'`. `count(*) filter (where chave_tipo = 'email')` conta só um subconjunto das linhas lidas, e dá dois totais numa passada só.
- **Índice composto e a ordem das colunas.** `(chave_tipo, chave_hash, ocorrido_em desc)`: igualdade primeiro, faixa por último. O índice é como uma lista telefônica ordenada por sobrenome e depois por nome: serve para achar "Silva, Ana", não para achar todos os "Ana". A consulta fixa tipo e hash e pede uma faixa de tempo, então a ordem certa deixa o Postgres ir direto ao pedaço. O segundo índice (só `ocorrido_em`) existe porque a limpeza não conhece tipo nem hash.
- **`SECURITY DEFINER` e `set search_path = ''`.** A função roda com os poderes do dono, não de quem chama: é o que deixa um visitante (que não tem acesso a nada) gravar uma falha. O perigo: se o `search_path` não for fixo, quem chama cria um objeto homônimo num schema dele e a função o executa com os poderes do dono. Caminho vazio obriga a escrever `interno.tentativa_login` e `auth.uid()` por inteiro: nada é resolvido por "o primeiro que aparecer". A mesma regra vale para toda função `SECURITY DEFINER` do projeto (71).
- **`revoke execute ... from public`.** Função nova nasce executável por PUBLIC (todos os papéis). A migration tira e concede só a `anon`/`authenticated` conforme o caso. O teste confere o catálogo (`aclexplode`, grantee 0), não só "anon não consegue".
- **RLS ligado sem policy = ninguém lê.** Com RLS ligado e nenhuma policy, a regra é negar. As funções do dono ignoram o RLS, então só elas enxergam a tabela. Aqui o RLS é a 3ª camada: antes dele, o schema `interno` sem USAGE e a tabela sem GRANT já barram.
- **Defesa em profundidade com o mesmo código de erro.** `42501` vale para "sem EXECUTE" e para "a função recusou": um teste que só confere o código não percebe a falta de uma camada. Por isso os testes conferem a mensagem.
- **HMAC e por que o segredo não fica no banco.** O servidor calcula `HMAC-SHA-256(segredo, e-mail)` e manda só o resultado. Sem o segredo, ninguém refaz o hash de um e-mail conhecido (um SHA-256 simples seria quebrado testando e-mails comuns). Se o segredo morasse no banco, quem lesse o banco leria o segredo. Preço desse desenho: o banco não consegue confirmar "este hash é do e-mail de quem está logado" (resíduo 1).
- **Limpeza por idade.** Dado que não serve mais não deve ficar guardado. A limpeza roda dentro da função de falha e não precisa de agendador.
- **`now()` congelado na transação.** Dentro de uma transação, `now()` vale o instante em que ela começou. Por isso o teste pgTAP "viaja no tempo" recuando `ocorrido_em` com UPDATE, e por isso cada chamada de RPC (uma transação própria) enxerga um relógio novo.
- **Mutation testing, de novo:** a M6 e a V1 mostram teste que parecia cobrir e não cobria.

## Resíduos para a auditoria da Fase 3 (documentados, não são bugs)

1. **Dona logada zera o contador de qualquer hash que conheça** (caracterizado no 81). O banco não consegue conferir de quem é o hash, pois o segredo do HMAC fica no servidor. Calcular o hash de outro e-mail exige esse segredo.
2. **Inundação por anon:** qualquer visitante com a chave anon (pública) chama `login_registrar_falha` com hashes aleatórios e faz a tabela crescer (2 linhas por chamada, até a limpeza de 24 h). Não consegue mirar um e-mail real sem o segredo. Defesa em camadas fora do banco: regra de rate limit da Cloudflare e binding do Worker (03-04 e 03-09). **Não testado aqui:** volume real e custo.
3. **Atraso imposto à vítima:** quem sabe o e-mail de uma dona e erra a senha dela na tela soma falhas e a obriga a esperar até 600 s por hora (nunca bloqueio permanente). Limites: "Esqueci minha senha" sempre funciona (03-05), Turnstile e o teto de 10 min. Inerente a qualquer atraso por conta.
4. **Corrida entre `login_situacao` e `login_registrar_falha`:** requisições simultâneas podem todas passar na leitura antes de alguma gravar, excedendo o limite por concorrência. Fechar exigiria trava no banco (advisory lock) ou serialização no servidor; adiado para o 03-04, que deve registrar a falha ANTES de responder e tratar a rajada.
5. **O IP vem do servidor:** se o 03-04 hasheasse um IP forjável (cabeçalho que o cliente controla) em vez do `CF-Connecting-IP` da Cloudflare, o contador de IP seria contornável. O banco não tem como saber; é requisito do 03-04 e teste dele.
6. **Resíduo no banco local do Vitest:** o `afterAll` zera os e-mails pela função de sucesso; as linhas de IP (25 após uma execução) ficam até a limpeza de 24 h ou o próximo `db reset`, pois a API não alcança `interno`. Hashes aleatórios por execução evitam colisão.
7. **Não verificado:** comportamento sob carga e com a tabela grande (o índice foi escolhido por raciocínio e por teste de comportamento, não por `EXPLAIN` com milhões de linhas); a mesma migration na nuvem (grants nos default privileges do Supabase Cloud: o roteiro `conferir-grants-nuvem.sql` do 03-09 precisa incluir as 3 funções como exceção esperada).

## Pendente

- **Nenhum requisito marcado como concluído:** AUTH-01 (contadores "controlados no servidor") e AUTH-06 (login certo zera) dependem do 03-04, que ainda não chama as funções; AUTH-03 (atraso com teto) só se cumpre quando o servidor o aplica. O banco já tem a regra e a prova.
- 03-04: chamar as 3 funções, HMAC com `LOGIN_HMAC_SEGREDO` (variável de ambiente, nunca no banco), IP da Cloudflare, registrar a falha antes de responder, Turnstile, CSP (alerta do 03-02).
- 03-09: incluir `login_*` na conferência de grants da nuvem; aplicar a migration só com pedido do Lukas (`db push` proibido sem pedido).
- Relatório numerado `NNN-*.md` da Fase 3: fica para o fim da fase.

## Self-Check: PASSED

- Arquivos: `supabase/migrations/20261205015232_tentativa_login.sql`, `supabase/tests/database/80_tentativa_login.test.sql`, `81_tentativa_login_ataques.test.sql`, `tests/integracao/tentativa-login.test.ts` existem.
- Commits `a94c800`, `ef8ae80`, `d0794f7` são ancestrais de HEAD.
- `npm test` (pgTAP 864 e Vitest 480) e `npm run e2e` (54) verdes; `ingrediente_preco_correcao` = 0.
