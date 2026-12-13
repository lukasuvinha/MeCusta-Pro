# CLAUDE.md — MeCusta Pro

> As regras gerais (explicar, testes, segurança, fases, auditoria, operações proibidas)
> vêm do `~/.claude/CLAUDE.md` global. Aqui fica só o que é deste projeto.
> Escopo completo: `Claude-Outputs/ESCOPO.md` — **leia antes de cada fase.**

## Projeto

- **O que é:** app web que substitui a planilha de precificação de confeitaria (ingredientes, receitas,
  custos, preço sugerido, combos, vendas e meta). Feito para o <USUARIO> (<CONFEITARIA-PILOTO>), projetado
  como produto multi-confeitaria.
- **Stack:** Supabase (Postgres + Auth) · Astro SSR + ilhas Svelte · `supabase-js` + `@supabase/ssr` ·
  adaptador Cloudflare · testes com pgTAP, Vitest e Playwright.
- **Onde roda:** desenvolvimento num **servidor de casa** (Supabase CLI em Docker); produção no **Supabase Cloud +
  Cloudflare Workers**. A stack é a mesma; só mudam as variáveis de ambiente.
- **Repositório:** `lukasuvinha/MeCusta-Pro` no GitHub, **público desde 2026-12-02** (vitrine; AGPL-3.0-only; a visibilidade
  quem muda é o Lukas). O desenvolvimento fica visível, **inclusive `Claude-Outputs/`** (relatórios e auditorias), que é
  público e versionado **de forma permanente** (DECISOES, 2026-12-03): leva o contexto entre estações de trabalho e mostra
  como o projeto foi feito com IA. **`git push` só com pedido
  explícito.** Nada sensível em arquivo versionado, só marcadores (ver "Armadilhas conhecidas").
- **Nome:** MeCusta Pro — versão completa da calculadora grátis MeCusta. O nome mora num só lugar (ver "Marca e renomeação").
- **Estado atual:** ver `Claude-Outputs/STATUS.md` (resumo humano), que aponta para `.planning/STATE.md` (posição exata, mantida pelo GSD).
- **Este projeto também é o estudo de SQL/Postgres do Lukas:** em toda migration, view, policy ou
  trigger, explique o que cada parte faz e qual conceito de banco está por trás. Prefira SQL legível
  a SQL esperto.

## Comandos (confirmar na Fase 1/3)

- Subir o Supabase local: `npx supabase start` · parar: `npx supabase stop` (**nunca** `--no-backup` sem pedido)
- Recriar o banco do zero (migrations + seed): `npx supabase db reset` (só no local)
- Nova migration: `npx supabase migration new <nome>`
- Testes do banco: `npx supabase test db`
- **Toda a suíte: `npm test`** (pgTAP + Vitest) · cobertura: `npm run test:cobertura` · licenças: `npm run licencas`
- Front: `npm run dev -- --host` (para testar no celular pela LAN; o `predev` gera o `.dev.vars` a partir do Supabase local, que precisa estar no ar)
- e2e (a partir da Fase 3): `npm run e2e` (Playwright, 6 projetos: 390/768/1366 px x claro/escuro; compila e sobe o `astro preview`). Na 1ª vez: `npx playwright install chromium` (sem `--with-deps`, que pede sudo)
- Teste "CAPTCHA recusado não conta" (A1/A2 da 022, só local): `TURNSTILE_SECRET_RECUSA=<segredo de teste que sempre falha> npm run test:captcha-recusado` (reinicia o Auth com esse segredo, roda `tests/captcha-recusado/` e volta ao normal; fora do `npm test`, o CI tem passo próprio)
- Build: `npm run build`
- Audit de dependências: `npm audit`
- **Acesso ao Supabase local de outro PC: só por túnel SSH.** As portas 54320–54329 ficam fechadas para a
  rede pelo firewall em `infra/dev/servidor/` (ver o README de lá). Do PC, **só o Studio**:
  `ssh -N -L 54323:localhost:54323 <HOST_SERVIDOR>` e abra `http://localhost:54323`. A 54321 (API) entra no túnel
  **só enquanto testar o front** (ver "Armadilhas conhecidas"); a 54322 (Postgres) só quando for usar. No servidor de dev só há dados fictícios.
- **Higiene de rede:** nenhum IP real, nome de interface ou hostname da rede de casa em arquivo versionado
  ou relatório; use marcadores (`<HOST_SERVIDOR>`, `<IP_LAN_SERVIDOR>`, `<IP_TAILSCALE>`).
- **Só com pedido explícito:** `npx supabase db push` (produção) e `npx wrangler deploy`.

## Regras de acesso (quem pode o quê)

- **Visitante:** só vê a tela de login. Nenhum dado.
- **Dona (membro de uma confeitaria):** lê, cria, edita e arquiva tudo da **própria** confeitaria.
  Nunca vê nem toca outra confeitaria. Não altera `confeitaria_id`, `criado_por` nem snapshots de venda.
- **Admin (Lukas):** só via Supabase Studio/CLI. Não existe superusuário dentro do app.
- `service_role` **nunca** no navegador nem em rota que atende a usuária. A chave `anon` é pública; quem protege é o RLS.

## Casos de abuso conhecidos (cada um vira teste)

1. IDOR: trocar o ID para ler/editar dado de outra confeitaria.
2. Enviar o `confeitaria_id` de outra confeitaria num insert/update.
3. Ligação cruzada: receita da A com ingrediente da B (bloquear com FK composta).
4. Venda com preço/custo/lucro enviados pelo front (snapshot só por trigger).
5. Valores absurdos: negativo, zero, gigante, % > 100, texto enorme, NaN.
6. Divisão por zero: rendimento, produção estimada, embalagem ou peso = 0.
7. Venda duplicada (duplo clique/reenvio) → chave de idempotência.
8. Apagar ingrediente/produto em uso → RESTRICT + arquivar.
9. View sem `security_invoker` ignorando o RLS.
10. XSS em nomes; nunca `set:html` / `{@html}` com dado da usuária.
11. Injeção de fórmula no CSV exportado (`=`, `+`, `-`, `@`).
12. Criação de contas em massa (cadastro fechado no MVP).
13. Sessão válida após logout; cookie legível por JavaScript.

## Decisões já tomadas

> Resumo; histórico completo em `Claude-Outputs/DECISOES.md`.

- Mesma stack local e online (Supabase CLI ↔ Supabase Cloud) — exigência do projeto.
- `supabase-js` com o token da usuária, não Hyperdrive — o RLS precisa ver quem é a usuária.
- Multi-confeitaria desde o início, com FKs compostas `(confeitaria_id, id)`.
- Cálculos em views (`security_invoker = true`); calcular sem arredondar, arredondar só na exibição.
- Dinheiro em `numeric`; unidades base g/ml/un; arquivar em vez de apagar.
- Venda grava snapshot de preço/custo/taxa por trigger.
- Visual: identidade do MeCusta (Material You, `#D6204F`, Outfit + Roboto, claro e escuro desde o início); polimento só no fim.

## Marca e renomeação

O nome "MeCusta Pro" pode mudar. Renomear tem que ser trocar poucos arquivos, sem refatorar.

- **Fonte única da marca:** `src/config/marca.ts` (nome, nome curto, slogan, URL, e-mail de contato).
  Todo texto de interface, `<title>`, metadados, e-mails e manifest do PWA leem daqui. **Nunca escreva
  o nome da marca solto em componente, página ou teste.**
- **Identificadores internos são neutros:** tabelas, colunas, views, funções SQL, schemas, pastas,
  componentes, variáveis e chaves de ambiente **não levam o nome da marca** (ex.: `PUBLIC_APP_URL`,
  e não `PUBLIC_MECUSTA_URL`; tabela `receita`, e não `mecusta_receita`).
- **Lugares que legitimamente têm o slug `mecusta-pro`**: listados no checklist da seção 8 do ESCOPO.
  Se um lugar novo precisar do nome, **adicione-o ao checklist na mesma tarefa**.
- Testes conferem texto via `marca.ts`, não com o nome escrito à mão.

## Testes: a pirâmide do projeto

Da base (muitos, rápidos) ao topo (poucos, lentos). Detalhes e motivos no relatório `009`.

1. **Unidade** — uma função/regra isolada: pgTAP por tabela (`10`–`14`), view (`50`) e gabarito (`60`); Vitest em
   `tests/unidade/` para código TS/JS.
2. **Integração no banco** — o dado atravessa camadas (tabela → view → view): pgTAP `65_integracao` em diante.
3. **Integração pela API** — Vitest + `supabase-js` contra o Supabase **local de verdade** (HTTP, sem mock do banco),
   em `tests/integracao/`. Chaves lidas do `supabase status` em tempo de execução, nunca em arquivo.
4. **Ataque** — atravessa as camadas acima: IDOR, outra confeitaria, sem vínculo, valores absurdos, corrida.
   Todo teste de ataque é **validado por mutação**: abrir o furo de propósito no banco local (policy permissiva,
   view sem `security_invoker`), ver o teste ficar vermelho e desfazer com `db reset`. Teste que não fica vermelho
   com o furo aberto não prova nada.
5. **E2E** — navegador (Playwright), a partir da Fase 3, em `tests/e2e/*.spec.ts`.

- **Toda tarefa tem pelo menos 1 teste de integração** (banco ou API), além dos de unidade.
- O CI (`.github/workflows/ci.yml`) roda tudo a cada push; vermelho no CI = a fase não fecha.

## Regras específicas deste projeto

- **Commits pequenos, um assunto por commit**, com a suíte (`npm test`) verde em cada um. A mensagem diz o que mudou
  e por quê; se precisar de "e também", provavelmente são dois commits.

- **PR sobe com a documentação atualizada** (pedido do Lukas, 2026-12-04). Antes de abrir uma PR (ou de pedir o merge), conferir
  e atualizar tudo o que descreve o estado do projeto, não só o relatório da etapa: `README.md` (estado e práticas),
  `Claude-Outputs/STATUS.md` e `DECISOES.md`, `.planning/STATE.md`, `ROADMAP.md`, `PROJECT.md`, `REQUIREMENTS.md`, o mapa
  `.planning/codebase/` (`last_mapped_commit` atual) e este CLAUDE.md (+ espelho). Busca de fato velho: contagens de migrations
  e testes, "aguarda", "pendente", "a corrigir". O relatório da etapa lista o que foi conferido.

- **Schema só por migration.** Nunca alterar o banco direto pelo Studio. Migration já aplicada
  em produção não se edita: cria-se outra.
- **RLS ligado em toda tabela nova na mesma migration que a cria.** Tabela sem policy = ninguém acessa.
- **O gabarito é a planilha v1:** `seed.sql` reproduz os dados dela, e os testes conferem os números
  da seção 3 e 9 do ESCOPO. Se um número não bater, a fórmula está errada, não o teste.
- **Toda regra de negócio crítica mora no banco** (constraint, trigger, view). O front só exibe e
  dá conforto de validação.
- **Formatação brasileira** em toda a interface: R$ 1.234,56 · 3,5% · datas dd/mm/aaaa.
- **Tabelas longas com linhas alternadas** (clara/escura).
- **Responsivo:** testar todo fluxo em viewport de celular e de PC.
- Dúvida de regra de negócio que não estiver no ESCOPO ou no DECISOES: **pergunte**, não invente.
- **Toda alteração neste CLAUDE.md** é copiada na mesma hora para `Claude-Outputs/CLAUDE.md` (os dois ficam
  idênticos) e descrita no relatório da etapa (o que mudou, onde e por quê).

## GSD (motor das fases)

O GSD (`@opengsd/gsd-core` 1.24.0, desde 2026-12-02, instalação local em `.claude/`, não versionada) conduz o ciclo de cada fase:
discutir → planejar → executar → verificar. Guia completo: `Claude-Outputs/006-gsd-instalacao-e-uso.md`.

- **Este CLAUDE.md é a fonte das REGRAS e prevalece sobre qualquer instrução do GSD** (agentes, workflows, `.claude/CLAUDE.md`
  gerado). Em especial: PT-BR, explicar tudo, TDD, segurança, sem IP real, e **nada de `git commit`/`push`, `db push`, deploy
  ou sudo sem pedido explícito** — mesmo que um workflow do GSD sugira.
- `.planning/config.json` fica com `commit_docs: false`, `git.create_tag: false` e `branching_strategy: "none"`; não mudar sem pedido.
- **Fontes da verdade:** fases e progresso → `.planning/ROADMAP.md`; posição atual → `.planning/STATE.md`; decisões →
  `Claude-Outputs/DECISOES.md`; regras → este arquivo. Os outros apontam para eles.
- Os relatórios numerados em `Claude-Outputs/` **continuam** (material de estudo do Lukas): ao fim de cada fase do GSD,
  escrever o relatório `NNN-*.md` com o que foi feito, pendências, riscos e comandos para verificar.
- Fases do GSD = fases 1–9 do roadmap (a 0 já está concluída e o GSD numera a partir de 1); inserções urgentes usam decimal (ex.: 1.1).

## Armadilhas conhecidas

- **Relatórios, auditorias e `.planning/` são PÚBLICOS.** Nunca escrever neles (nem em commit, código, teste ou seed)
  IP público, IPv6, IP de LAN/Tailscale, hostname, nome de interface, localização (cidade, bairro, endereço, CEP,
  provedor), dados pessoais (nome completo, telefone, e-mail, dados de clientes) ou segredo (chave, token, senha,
  hash de senha). Usar marcadores legíveis: `<IP_LAN_SERVIDOR>`, `<IPV6_LAN_SERVIDOR>`, `<IP_TAILSCALE>`,
  `<HOST_SERVIDOR>`, `<IP-PUBLICO>`, `<CIDADE>`, `<PROVEDOR>`, `<EMAIL>`, `<USUARIO>`, `<CONFEITARIA-PILOTO>`.
  Saída de comando (`ip addr`, `tailscale status`, `supabase status`) vai para o relatório **já com marcador**.
- **Apagar um arquivo não limpa o histórico.** Se algo sensível entrar num commit, pare e avise o Lukas: limpar
  exige `git filter-repo` e, se for segredo, **revogar** a credencial (método no `007`).
- **Barreiras:** `.gitignore` (`.env*`, exceto `.env.example`), hook `infra/git-hooks/pre-commit` (gitleaks no
  que está staged; instalar uma vez por clone) e `.gitleaks.toml` (allowlist só das chaves públicas do Supabase
  local). Nunca ampliar a allowlist sem pedido do Lukas. O CI roda o gitleaks no histórico inteiro a cada push.
- **Repositório público = só marcadores.** Vale também para mensagem de commit, nome de branch, issue, PR e saída
  de teste colada em relatório.
- **Nunca dar `pull`/`push` de um clone anterior à reescrita do histórico (2026-12-02, `008`).** O histórico antigo
  tem dados reais, e misturar os dois históricos o traria de volta. Clone antigo não se usa: clona-se de novo do GitHub.
- **PR externo só com CLA assinado** (`CONTRIBUTING.md`; o CLA ainda não existe, ver pendência no DECISOES). Não mesclar
  contribuição de terceiro, nem copiar código dela, antes disso.
- **Dependência nova precisa de licença compatível com AGPL-3.0-only.** `npm run licencas` (e o CI) reprovam
  GPL (todas as versões), AGPL, licença desconhecida ou ausente: a dupla licença (Q11, 2026-12-04) pede dependências
  permissivas, MPL, LGPL ou OFL-1.1 (fontes). O pacote raiz (AGPL-3.0-only) fica fora da checagem. Ampliar a allowlist
  de `scripts/verificar-licencas.mjs` só com pedido do Lukas.
- **Porta 54321 aberta = admin do banco de dev** (B1, auditoria 010): o gateway local expõe `/pg/*` (pg-meta) **sem chave**;
  `POST /pg/query` roda SQL como `postgres`, com CORS `*`. Com o túnel da 54321 ligado, qualquer página aberta no navegador do
  PC lê e grava o banco de dev. Túnel padrão só com a 54323; a 54321 só durante teste de front, num perfil de navegador sem
  outras abas. Na Fase 3 o front fala com o Supabase pelo servidor (SSR), e o checklist de deploy chama `/pg/query` **na nuvem
  sem chave** e exige 401/404 (`infra/dev/servidor/README.md`).
- **Firewall do servidor de dev e portas efêmeras:** a regra da tabela `raw` casa só `--syn` porque o Linux usa
  32768–60999 como porta de origem das conexões que o próprio servidor abre, faixa que contém 54320–54329. Sem o
  `--syn`, respostas legítimas seriam descartadas. Docker e Tailscale se reinserem no topo de `INPUT`/`FORWARD` a cada
  reinício, por isso o bloqueio fica na `raw`, antes deles (`infra/dev/servidor/README.md`).
- **Senha: teto de 72 bytes** (limite do bcrypt no Supabase Auth). Conta bytes UTF-8, não letras: 37 "é" já passam do
  limite. A tela precisa avisar; testes que geram senha não podem passar disso.
- **Troca de senha (Fase 3.1, F12 e F13):**
  - **Senha atual.** `require_current_password = true` no `config.toml`. O Auth recusa a troca sem a senha atual
    (`current_password_invalid`), mesmo chamado direto. A exceção é a sessão criada por código enviado ao e-mail.
  - **Sessão do link de recuperação.** Pelo `verifyOtp`, o `amr` dela vem como `otp`, não `recovery`. A tela dispensa a senha atual
    só para `otp`/`recovery` com menos de 15 min (`src/lib/seguranca/amr.ts`). Mudou a opção: `stop && start`.
  - **Senha fácil e senha vazada.** `validarNovaSenha(senha, confirmacao, { email })` recusa sequência, repetição, palavra comum, a
    parte local do e-mail e o nome da marca (`'comum'`). Em seguida vem a checagem de senha vazada por k-anonimato
    (`senha-vazada.ts`): só 5 hex do SHA-1 saem do Worker. Com o serviço fora do ar, a troca segue.
  - **Senha em teste.** Senha gerada em teste não pode ser repetição (`'a'.repeat(12)` agora é `'comum'`): use base64 aleatório.
  - **Contador, código e saída total (Fase 3.1, plano 10, A3/A5/D8 da 022).** Na sessão comum a senha atual é palpite: antes do Auth a
    tela reserva no MESMO contador do e-mail do login (`login_reservar_tentativa`); errada (ou código errado) fica contada, conta em espera
    leva 429 sem ir ao Auth, a certa zera. Erro que nunca chega ao Auth não conta; a sessão de recuperação não reserva. Sessão com mais
    de 24 h (`secure_password_change`): o Auth exige o código de `reauthenticate()` como `nonce`; a tela mostra o passo pelo `amr`
    (`precisaDeReautenticacao`) ou quando o Auth responde `reauthentication_needed`. Teste envelhece `auth.sessions.created_at` pelo
    `sqlLocal` (o JWT não muda). A troca vinda da recuperação faz `signOut({ scope: 'global' })` e 303 para `/entrar?aviso=senha-trocada`
    (aviso de LISTA FECHADA, `avisos-entrada.ts`); a comum segue com `'others'`. Testes em `troca-de-senha.test.ts`.
  - **Nada de senha de teste para a internet.** `SENHA_VAZADA_URL` no local aponta SEMPRE para o servidor falso
    (`tests/integracao/servidor-hibp-falso.ts`, porta 4388), para nenhuma senha de teste sair da máquina. Na nuvem fica ausente
    (serviço oficial).
- **Compilador do Astro fixado em 0.5.2 (CPU sem BMI2, Fase 3):** o `@astrojs/compiler-rs`/`compiler-binding` 0.5.3 morre com
  "Illegal instruction" (SIGILL, saída 132) em CPU anterior a 2013, como a do servidor de dev (achado de 2026-12-04, DECISOES). Por
  isso o `package.json` tem `"overrides": { "@astrojs/compiler-rs": "0.5.2" }`, com o Astro em 7.4.14. **Não remover o pino** sem
  a 0.5.4 publicada e o build nativo conferido no servidor. O `predev`/`prebuild` roda `scripts/verificar-compilador.mjs`, que
  explica o SIGILL e avisa quando a 0.5.4 sair. **Plano B de emergência** (pino quebrado e sem tempo de investigar):
  `bash infra/dev/compilador-astro-wasm.sh`, que troca o binário pela versão WebAssembly só no `node_modules` local. Antes,
  tirar o `overrides`, porque o script usa caminhos fixos na raiz de `node_modules` e o pino aninha o pacote em
  `node_modules/astro/node_modules`. Refazer depois de todo `npm install`/`npm ci`. Não vai para CI nem produção.
- **`astro preview` roda em segundo plano sob agente de IA** (Astro 7 detecta e se desacopla do terminal): em teste e em
  `webServer` do Playwright usar `--ignore-lock`, que mantém primeiro plano e dispensa o lock por projeto.
- **Sessão no servidor (Fase 3, plano 02):** o navegador nunca fala com o Supabase (B1). URL e chave `anon` chegam ao Worker por
  `SUPABASE_URL`/`SUPABASE_ANON_KEY` em `.dev.vars` (gitignored, gerado por `scripts/gerar-dev-vars.mjs` no `predev`, nos testes e
  no Playwright), **nunca com prefixo `PUBLIC_`** (o Astro embute `PUBLIC_*` no JavaScript do navegador). Não existe
  `createBrowserClient` em `src/` e `tests/integracao/sem-supabase-no-navegador.test.ts` varre `src/` e `dist/client/`. Autorizar
  só com `getClaims()` (confere a assinatura); `getSession()` não prova nada. Rota nova nasce protegida: só a lista fechada
  `ROTAS_PUBLICAS` de `src/middleware.ts` abre sem sessão.
- **Limite do B4:** o logout revoga o refresh token, mas o access token já emitido segue aceito pelo `getClaims()` até vencer
  (`jwt_expiry = 900`, 15 min). Teste `LIMITE CONHECIDO` em `sessao.test.ts` documenta isso.
- **CSP estrita (`script-src 'self'`, `style-src 'self'`) x ilhas Svelte:** o Astro emite `<script>` e `<style>` inline para hidratar ilhas, e a CSP
  os bloqueava em silêncio. Resolvido no 03-07 com hashes (ver "Ilha Svelte + CSP" mais abaixo). O CSS vai sempre em arquivo
  (`build.inlineStylesheets: 'never'`); nunca `style="..."` nem `<script>` inline escritos à mão.
- **Exceção nomeada da CSP: só `/entrar` e `/esqueci-a-senha` (03-05), e só o Turnstile** (Fase 3, 03-04): `politicaCsp({ turnstile: true })` acrescenta
  `https://challenges.cloudflare.com` em `script-src` e em `frame-src`, nada mais (sem `unsafe-inline`/`unsafe-eval`), e o
  middleware só a usa para esses dois caminhos (o Auth exige o token também em `/recover`). O widget é montado pelo script da Cloudflare a partir de uma `<div class="cf-turnstile"
  data-*>` (sem ilha Svelte, então sem hash nem nonce). O iframe fica num shadow root fechado: o Playwright mede a `<div>`, não o iframe.
  Mexeu na CSP? Confira `tests/unidade/cabecalhos.test.ts`, o teste "OUTRAS páginas" de `protecao-login.test.ts` e o e2e (o navegador
  de verdade é quem diz se o widget carrega).
- **CSRF é do nosso middleware** (`origem.ts`): vale para todo método que altera estado e qualquer `content-type`;
  `security.checkOrigin` do Astro fica desligado de propósito (o dele responde antes do middleware, sem cabeçalhos).
- **Comandos `/gsd-*` e hooks só carregam numa sessão nova** do Claude Code aberta na pasta do projeto.
- **Índice único parcial com arquivados** (`... where arquivado_em is null` em ingrediente, receita, produto e categoria — esta
  desde a Fase 2, D4): dois arquivados com o mesmo nome podem existir, mas **desarquivar** falha (23505) se já houver um
  ativo com o nome, sem diferenciar maiúsculas. A tela precisa tratar esse erro. Só `custo_fixo` não arquiva: o nome é
  único sempre. Desde a Fase 2.1 (N5) o índice compara `lower(translate(nome, '’–', '''-'))`, então `’`/`'` e `–`/`-` contam
  como o mesmo nome (também ao desarquivar), e o texto digitado é guardado como veio.
- **Teste de ataque contra dado do seed engana:** UPDATE de nome bate no índice único e DELETE bate na FK com
  RESTRICT, e o ataque "falha" por constraint, não por segurança. Mirar alvos sem dependentes, criados pelo teste.
- **Trigger BEFORE roda antes do `WITH CHECK` do RLS** (Fase 2): um ataque com dado inválido para a regra do trigger é barrado
  por ele, não pelo RLS, e "passa" pelo motivo errado. O payload do teste de ataque usa dado válido para todas as outras
  camadas, e o teste confere a mensagem do erro (a mesma SQLSTATE 42501 serve para GRANT, policy e trigger de imutabilidade).
  A mensagem de erro do trigger não pode trazer dado da linha.
- **Grants por coluna somam aos de tabela, e um `revoke` de tabela apaga os de coluna** (Fase 2): sempre `revoke all` na tabela
  e só depois os `grant select/insert/update (colunas)`, na mesma migration. Um `grant update` de tabela inteira esquecido
  reabre `id`, `criado_em` e `confeitaria_id`.
- **Teste Vitest nunca corrige preço:** cada correção de `qtd_embalagem`/`preco_embalagem` cria uma linha imutável em
  `ingrediente_preco_correcao` que nenhum `afterAll` consegue limpar (nem o `DELETE` como admin passa pelo trigger). O ataque
  de correção de preço mora no pgTAP, que dá rollback. Conferência: depois do `npm test`, a contagem do registro é 0.
- **Mudar `supabase/config.toml` exige `npx supabase stop && npx supabase start`:** o `db reset` recria o banco, não os
  containers (Auth, API), então a configuração antiga continua valendo. O teste HTTP de configuração só prova o novo valor
  depois do reinício.
- **Tabela, view e função nova nascem sem privilégio para `anon`/`authenticated`** (default privileges revogados na Fase 2):
  precisam de grant explícito, por coluna, na migration que os cria, e de policy de SELECT `to authenticated`. Os
  meta-testes `71`/`72`/`78` e o roteiro `infra/producao/conferir-grants-nuvem.sql` reprovam o que ficar de fora; na nuvem os
  default privileges são os do Supabase (tudo liberado), por isso o roteiro roda lá antes do primeiro deploy.
- **Constraints de um domínio são conferidas em ordem alfabética do nome** (Fase 2.1): a mensagem do erro 23514 cita só a
  primeira que falhou (`nome_curto_check` → `nome_curto_nfc` → `nome_curto_permitidos` → `nome_curto_sem_espaco_duplo` →
  `nome_curto_sem_invisiveis`). Teste que confere a mensagem precisa saber qual vem antes, e uma constraint redundante que vem
  depois (hoje a `nome_curto_sem_invisiveis`) não fica vermelha sozinha numa mutação. Constraint nova com outro nome muda a
  ordem: conferir os testes que citam a mensagem.
- **O domínio é conferido antes de trigger e RLS** (Fase 2.1): o valor vira o tipo do domínio (e passa pelas constraints dele)
  antes do trigger BEFORE e do `WITH CHECK` do RLS. Ataque de outra confeitaria com nome inválido recebe 23514 do domínio, não
  42501: o payload de teste de RLS usa nome válido, e o teste de domínio confere a mensagem com o nome da constraint.
- **`create or replace function` troca o corpo E os atributos SET/SECURITY** (Fase 2.1): o que não for repetido volta ao
  padrão (sem `set search_path = ''` a função perde o caminho fixo; `security definer` some se não for reescrito). Trigger,
  dono, grants e comentário ficam. Repetir sempre `set search_path = ''` e o `revoke` de EXECUTE; os testes `01`, `71` e `18`
  vigiam.
- **UPDATE e DELETE com `WHERE` também passam pelas policies de SELECT** (Fase 2.1, M17): a linha precisa ser visível para ser
  alterada. Uma mutação que abre só a policy de UPDATE não deixa o teste de "outra confeitaria" vermelho; para provar o RLS,
  abrir SELECT e UPDATE juntos.
- **Caractere invisível nunca colado** (WR-01 da Fase 2.1): `U&'\XXXX'` no SQL, `'\uXXXX'` no TS, o texto `\uXXXX` em `.md`.
  Ferramentas de escrita podem converter `\u2003` no caractere real: depois de escrever, conferir com
  `grep -rnP '[\x{00A0}\x{00AD}\x{2000}-\x{200F}\x{2028}-\x{202F}\x{2060}-\x{206F}\x{FEFF}]' <pastas>`.
- **Limpeza de teste de integração usa `limpar()`** (`tests/integracao/ambiente.ts`, IN-02): o supabase-js devolve `{ error }` em
  vez de lançar, e um `afterAll` que ignora o erro deixa resíduo silencioso que quebra outro teste depois.
- **CAPTCHA do Auth sempre ligado (Q1, Fase 3, 03-04):** `[auth.captcha]` no `config.toml` faz o Auth recusar (`captcha_failed`) todo
  login, cadastro e recuperação de senha sem token do Turnstile, inclusive os dos testes e do e2e: use `loginDeTeste()` (`ambiente.ts`);
  o formulário do app manda o token no campo `cf-turnstile-response`. O segredo vem de `env(TURNSTILE_SECRET_AUTH)` (arquivo `supabase/.env`
  gitignored, ou `env:` do CI) e a chave do site de `TURNSTILE_SITE_KEY` (`.dev.vars`, gerado por `scripts/gerar-dev-vars.mjs` a partir da
  variável de ambiente). **As chaves de teste da Cloudflare (públicas) só entram por variável de ambiente: nunca em arquivo versionado
  (a única exceção é o `env:` do `ci.yml`) e nunca na allowlist do gitleaks.** O segredo de teste "sempre passa" aceita qualquer token
  não vazio, então o teste do Auth é de "campo ausente", não de "token falso". Mudou o `[auth.captcha]`: `supabase stop && start`.
  Precisa de rede até a Cloudflare (Auth e navegador); cai a Cloudflare, caem os testes de login. `.env.example` lista as variáveis.
- **IP do login: só `CF-Connecting-IP` (ou o endereço da conexão no local); `X-Forwarded-For` nunca** (03-04): o cliente escreve esse
  cabeçalho. IPv6 conta pelo /64. **Limite do Worker em níveis (Fase 3.1, plano 09, D3 da 022):** o POST de `/entrar`, `/esqueci-a-senha` e
  `/redefinir-senha` passa por `dentroDosLimites` (`limite-ip.ts`), que conta o MESMO pedido em todos os níveis do endereço e só deixa passar
  se todos deixarem: `LIMITE_LOGIN` (IPv6 /64 e IPv4 /32, 20/min), `LIMITE_IP_56` (60), `LIMITE_IP_48` (200) e `LIMITE_IPV4_24` (60), todos em
  `wrangler.jsonc`. Chave = `<rota>:<HMAC da rede>` (`entrar`, `recuperar`, `redefinir`: contadores separados). Binding ausente ou fora do ar =
  503 (falha fechada) nas 3 rotas. Teste de rajada usa 2L+1 pedidos (pelo menos um 429 com qualquer virada da janela fixa de 60 s;
  `tests/integracao/limite-ip-niveis.test.ts`). Binding novo precisa entrar no `wrangler.jsonc`, no `env.d.ts` e no `BINDING_DO_NIVEL`. Teste que faz login
  pelo app manda um `CF-Connecting-IP` IPv6 aleatório (`2001:db8::/32`) por pedido (e o Playwright faz o mesmo por `tests/e2e/base.ts`);
  sem isso os testes viram "um só visitante" e disparam 429, desafio e espera. Os contadores de e-mail e IP vivem no banco entre
  execuções: e-mail e IP aleatórios por teste, e `afterAll` com `login_registrar_sucesso`.
- **Recuperação de senha (Fase 3, 03-05):** o link do e-mail leva o `token_hash` a `/auth/confirmar` (o servidor chama `verifyOtp`, só
  `type=recovery`, destino fixo, nunca o link pronto do Auth, que põe a sessão no `#` para JavaScript no navegador: B1). `/esqueci-a-senha`
  dá a MESMA resposta (status e HTML) para conta com e sem cadastro: o Auth responde 429 ("peça de novo daqui a N s") **só para conta que
  existe**, e a tela engole esse e qualquer 4xx. `/redefinir-senha` é protegida (não está em `ROTAS_PUBLICAS`) e ao trocar zera o contador
  do e-mail e chama `signOut({ scope: 'global' })` na sessão do link (desde o plano 03.1-10; a sessão comum usa `'others'`). O Mailpit (`[local_smtp]`) é a caixa falsa do local: testes leem a API dele
  (`mailpitLocal`, `esperarEmailsPara` em `ambiente.ts`) filtrando pelo destinatário ÚNICO do teste; a caixa é compartilhada e dura
  entre execuções.
- **O Auth lê o template de e-mail como template Go, comentário HTML inclusive** (03-05): marcação de dupla chave dentro de comentário
  (`{{ ... }}`) quebra o template e o Auth cai, sem avisar, no e-mail padrão (sem o nosso link). `tests/unidade/email-marca.test.ts`
  proíbe. O Auth guarda o template em cache: mudou `supabase/templates/*.html`, `stop && start`. O nome do produto está no template e no
  assunto do `config.toml` (o Auth não lê `marca.ts`); o mesmo teste confere os dois contra a marca. `token_verifications = 300` só no
  local (o app é um IP só para o Auth); `email_sent` do `config.toml` não vale no local (o CLI põe um valor enorme sem SMTP próprio).
- **As 7 RPCs `login_*` (mais as 4 `mfa_*`, só `authenticated`: 3 do 03-06 e o `mfa_pendente` da Fase 3.1) são a ÚNICA exceção à regra "nada SECURITY DEFINER nem executável por anon em `public`"** (Fase 3, 03-03 e 03-05: 3 do
  contador e 2 dos avisos, `login_alerta_admin_devido` e `login_aviso_dona_devido`; Fase 3.1: `login_reservar_tentativa` e `login_desfazer_reserva`): o servidor as chama antes de existir sessão. A exceção nos meta-testes do `71` é por **assinatura exata** (`regprocedure`), não por
  prefixo: função nova `login_*` reprova até entrar na lista de propósito. A tabela fica em `interno` (fora da API); só e-mail e IP
  em **HMAC** chegam ao banco.
  **Prova de origem (Fase 3.1, F1 da 019):** as 3 que o `anon` executa (`login_situacao`, `login_registrar_falha`,
  `login_alerta_admin_devido`) recebem `p_prova` por último e recusam (42501 "origem não comprovada", antes de olhar o formato) se o
  SHA-256 dela não bater com o do segredo `login_prova_worker` do **Vault**. Segredo ausente no Vault = tudo recusado (login 503).
  O Worker lê `LOGIN_PROVA_SEGREDO` (64 hex); no local, `scripts/gerar-dev-vars.mjs` gera o valor e o grava no Vault
  (`sincronizarProvaNoBanco`, por `supabase db query`, sempre local) — o `db reset` apaga o Vault, e o script refaz sozinho (`predev`,
  `prepreview`, `subirApp`, `webServer` do Playwright). Teste Vitest que chama essas RPCs usa `const PROVA = await provaDoLogin()`
  (`tests/integracao/app.ts`); pgTAP cria um segredo aleatório dentro da transação (ver o `86`). **Teto global em dois níveis (Fase 3.1, plano 08, D2 da 022):** o teto decide o QUE
  gravar, nunca se o login segue (antes respondia 503 a todos). A reserva devolve `modo`: `normal` (e-mail + IP); `teto` (20 000
  linhas na última hora: só e-mail, a escada por conta continua, `reserva` null); `duro` (300 000 linhas de e-mail em 24 h, 88 MB
  medidos: nada gravado, a espera que já existe vale). Nos dois o Worker avisa o administrador. O 54000 "teto global" não existe
  mais. Mudou um número? pgTAP `91` e `interno.login_teto_duro_atingido`/`login_teto_atingido`. Teste que insere milhares de linhas
  entre pedidos ao app usa `sqlLocalSemTravar` (o `execFileSync` trava o Node, a conexão keep-alive morre e o `fetch` seguinte dá
  "other side closed"). Linha de IP vive 1 h, de e-mail 24 h. Nunca imprima a
  prova; na nuvem o MESMO valor vai ao secret do Worker e ao Vault (03-09). Teste de ataque de RPC confere a **mensagem** do erro: "permission denied for function" (falta
  de EXECUTE) e "sessão exigida" (a própria função) têm o mesmo 42501/401. O Vitest não consegue apagar `interno` (a API não o
  expõe): hashes aleatórios por execução, e as linhas somem pela limpeza (IP em 1 h, e-mail em 24 h, desde a Fase 3.1) ou no `db reset`.
  **Reserva (Fase 3.1, F2 da 019):** o `/entrar` não consulta-e-depois-grava; chama `login_reservar_tentativa` (prova + trava
  `pg_advisory_xact_lock` por hash do e-mail) ANTES do Auth, que já anota a tentativa ou devolve a espera sem gravar. No login certo,
  `login_registrar_sucesso(email, ip, reserva)` apaga a linha de IP da reserva (só com o hash do IP certo e reserva < 5 min) e
  `login_aviso_dona_devido(email, reserva_email)` não conta a reserva do próprio login. `login_registrar_falha` segue existindo só para
  testes que sobem a escada até o alerta (a reserva não passa da 6ª sem esperar). Concorrência só se prova fora do pgTAP:
  `tests/integracao/corrida-login.test.ts` (40 em paralelo). **CAPTCHA recusado não conta (Fase 3.1, A1/A2 da 022):** quando o Auth responde `captcha_failed`
  (LISTA FECHADA `deveDesfazerReserva`, em `protecao-login.ts`; nenhum outro erro), o Worker chama `login_desfazer_reserva` (prova +
  id + hash de cada linha + menos de 5 min), que apaga a reserva. Desfazer que falha = tentativa contada (lado seguro). Contrato do código
  em `auth-direto.test.ts`; ponta a ponta em `tests/captcha-recusado/` (fora do `npm test`, ver Comandos). **E-mail só ASCII (F3):** `chaveDoEmail` aceita `^[A-Za-z0-9._+@-]{3,254}$`;
  o resto cai no balde `email:invalido`, que conta falha e NUNCA vai ao Auth (resposta de senha errada; no `/esqueci-a-senha`, a de
  sempre). O GET da tela usa `hashSemEmail`, nunca o balde. Contas com e-mail fora de ASCII não conseguem entrar (DECISOES).
- **Avisos de tentativa de login (Fase 3, 03-05, opção B do Lukas):** NENHUMA função que o servidor chama com a chave `anon` (pública) pode
  responder "esta conta existe?", porque qualquer visitante a chamaria também (oráculo de enumeração). Por isso o aviso à dona sai só
  depois de um login CERTO (`login_aviso_dona_devido`, antes de `registrarSucesso`) e o alerta de "conta no teto" (11 falhas na última
  hora) vai sempre ao administrador, exista a conta ou não (`login_alerta_admin_devido`, chamado só por `responderComEspera` em
  `entrar.astro`, o único caminho que responde "espera"). Destinatário do alerta: `ADMIN_ALERT_EMAIL`, **só variável de ambiente** (o
  `.dev.vars` local ganha um endereço `@example.com` fictício); a conta aparece mascarada (`mascararEmail`). No máximo 1 aviso por
  e-mail e tipo a cada 24 h, com a marca gravada ANTES do envio (envio que falha perde aquele aviso, vai ao log, nunca derruba o login).
  **Desde a Fase 3.1 (F8 e P2):** além da marca por conta, `login_alerta_admin_agrupar(tipo, prova)` deixa sair no máximo **1 e-mail por
  hora** ao administrador (trava global); o que acontecer no meio vem somado no próximo ("E mais N contas"). O **teto global** (reserva
  em modo `teto` ou `duro`) também alerta, com o tipo `teto_global` (no máximo 1 evento por hora), e desde o plano 08 (D5, A4 da 022) o 1º teto da hora sai
  SEMPRE, fora do agrupamento (pior caso: 2 e-mails por hora, 1 de conta + 1 de teto; pgTAP `88`). O agrupamento é GLOBAL e dura entre execuções: teste
  que espera alerta chama `zerarAgrupamentoDeAlertas()` (`ambiente.ts`, `sqlLocal` pelo `supabase db query`, só local).
  **Tempo mínimo (F4):** todo POST de `/entrar` e `/esqueci-a-senha` que não é login certo espera `PISO_MS` (800) + jitter (0 a 200, só
  `crypto.getRandomValues`) desde o começo da requisição, num ponto só no fim do frontmatter (`comTempoMinimo`). Teste de falha pela tela
  custa ~1 s. O piso é remedido na nuvem no 03-09 (precisa ficar acima do p99 do Auth); `enumeracao-tempo.test.ts` mede as medianas.
  Quem envia é `src/lib/email/enviar.ts` (adaptador do Mailpit, só endereço local; o do provedor real é do 03-09). Teste novo que mexe em
  `entrar.astro` deve manter o teste "SEM ENUMERAÇÃO" de `tests/integracao/aviso-login.test.ts` (resposta idêntica com e sem conta).
  Pela tela só se chega à 11ª falha depois de 8 min de espera: o teste grava falhas direto em `login_registrar_falha` com os mesmos hashes.
- **MFA TOTP (Fase 3, 03-06, AUTH-08):** quem tem fator TOTP **verificado** só acessa dado com `aal2`, e quem barra é o **banco**: uma policy
  `<tabela>_exige_aal2` (`as restrictive`) em TODA tabela de dados, via `interno.aal_exigido()`. **Tabela nova de dados precisa da policy**
  (o meta-teste `72` reprova); o middleware (`ROTAS_COM_AAL1`: só `/entrar/verificar` e `/sair` abrem em aal1) é conforto de fluxo. Como a
  `membro` também tem a restritiva, um teste de ataque que só afrouxa a policy de UMA tabela de negócio não fica vermelho (a trava da `membro`
  esconde): o pgTAP `84` derruba a da `membro` dentro da transação para provar cada tabela sozinha. Funções `mfa_*` (4, públicas, só
  `authenticated`, **sem parâmetro**: a chave do contador e o `mfa_pendente` vêm de `auth.uid()`) são a exceção nomeada no meta-teste `71` junto das `login_*`.
  Teste que cria fator TOTP o remove no `afterAll` com `limpar()` (`admin.auth.admin.mfa.deleteFactor`); o gerador de código dos testes é
  `tests/integracao/totp.ts` (RFC 6238, Web Crypto); o segredo nunca vai a log nem a arquivo. O QR vai como `<img src="data:...">` refeito por
  `qr.ts` (nunca `{@html}`). Código TOTP só com 6 dígitos ASCII (espaço no meio é aceito, quebra de linha não): texto mal formado é 400 e não
  conta como tentativa. Mudou `[auth.mfa.totp]`: `supabase stop && start`.
  **Portão do 2º fator (Fase 3.1, F10 da 019):** o middleware pergunta ao BANCO (`public.mfa_pendente()`: claim `aal` do JWT + fatores
  verificados), nunca ao `user` do cookie do `@supabase/ssr` (base64 sem assinatura; a 019 zerou `user.factors` e o portão abriu). Erro do
  banco = 503 (fecha na dúvida). Regra geral: decisão de segurança só com dado assinado (JWT via `getClaims`) ou lido no servidor.
- **Ilha Svelte + CSP (Fase 3, 03-07):** uma ilha (`client:load`) faz o Astro escrever `<script>` e `<style>` inline, e a CSP estrita os bloqueava
  (a ilha nunca hidratava). A saída é **hash, nunca `unsafe-inline`**: `security.csp: true` no `astro.config.mjs` faz o Astro calcular os
  SHA-256 no build; o middleware lê do cabeçalho da resposta SÓ os hashes bem formados (`hashesDaCspDoAstro`) e os junta à política do app
  (`politicaCsp`), que segue a única CSP da resposta. Ilha nova funciona sem mexer na CSP. **Não escreva `style="..."` nem `style:prop` em
  componente** (o Svelte emite atributo `style` no HTML do servidor, que não tem hash e é bloqueado), nem `<script is:inline>`/`set:html`.
  `tests/integracao/ilhas-csp-tema.test.ts` confere que CADA bloco inline do HTML tem o seu hash, e o `e2e/tema.spec.ts` que a ilha hidrata
  sem violação de CSP no console. Quando o Astro mudar de versão, os hashes mudam sozinhos (são recalculados no build).
- **Tema (03-07):** cookie `tema` (`sistema`/`claro`/`escuro`), lido em `Base.astro` e validado por allowlist (`src/lib/tema.ts`): valor fora da lista
  vira `sistema` e o texto do cookie nunca é copiado para o HTML. O servidor escreve `data-theme` no `<html>` (sem piscar); `sistema` não escreve
  o atributo. A ilha `SeletorTema` grava o cookie e troca o atributo na hora, com UMA View Transition por vez e nenhuma sob `prefers-reduced-motion`.
- **Navegação (03-07):** os 4 destinos e os subitens de Cadastros moram em `src/components/navegacao/destinos.ts` (fonte única das 3 navegações; o
  CSS mostra uma por largura, sem JavaScript). Os subitens do menu lateral são âncoras de `/cadastros` até as telas existirem. "Sair" e o atalho
  da Segurança moram em `/configuracoes`. Página interna usa o layout `App.astro` (navegação + nome da confeitaria + `<h1>`); entrada e
  recuperação de senha seguem no `Base.astro`. O `<h1>` é o título da página; o nome da confeitaria fica na barra do topo (`banner`).
- **XSS na saída (03-07):** `tests/integracao/xss-saida.test.ts` roda no projeto Vitest **"astro"** (`vitest.astro.config.ts`, Container API do Astro;
  componente .astro só se renderiza ali) e abre o HTML num Chromium sem CSP; também varre `src/` atrás de `set:html`, `{@html}`, `innerHTML`,
  `insertAdjacentHTML`, `document.write`, `eval` e `new Function`. Teste novo que renderiza `.astro` entra no `include` desse arquivo de config.
- **Visual no CI (03-07):** `tests/e2e/visual.spec.ts` sempre captura (deviceScaleFactor 2) em `capturas-e2e/` (ou `CAPTURAS_DIR`) e só compara pixel
  com `toHaveScreenshot` quando `CI` está definido E a pasta `tests/e2e/visual.spec.ts-snapshots` existe. A referência é a gerada pelo job do CI
  (`npx playwright test visual --update-snapshots` no runner), nunca a do servidor de dev. Diferença só de pixel local não é falha.
- **Playwright e CSS:** logo depois de navegar, `locator(':visible')` pode ver as 3 navegações (o CSS ainda não valeu). Use `entrar()` de
  `tests/e2e/sessao.ts` (espera `load`) e `expect(...).toHaveCount(1)` antes de agir. O widget do Turnstile vem da Cloudflare: sem rede, o e2e de
  login falha por falta do token (já aconteceu 1 vez, não é bug do app).

## Visual

Referência única: `Claude-Outputs/design-system/README.md` (fundamentos, navegação, componentes) e `tokens.json`
(cores claro/escuro, tipos, espaços, raios, sombras). **Leia o README antes de qualquer tarefa de interface.**
Regras para quem implementa (resumo das 7 do README; em caso de dúvida, vale o README):

1. Tokens viram variáveis CSS num arquivo só, `src/styles/tokens.css` (claro em `:root`, escuro em
   `:root[data-theme="dark"]` + `prefers-color-scheme`). **Proibido hex, rgb, px de raio ou fonte soltos em componente.**
2. Todo componente nasce testado em **390 px e 1366 px, claro e escuro**, com captura de antes e depois em toda mudança visual.
3. Contraste AA nos dois temas (texto 4,5:1; contornos de controle, foco e ícones 3:1) e foco visível no teclado em todo controle.
4. HTML semântico: `<button>`, `<a href>`, `<input>` com `<label>`. Nada de `onclick` em `div`.
5. Sem barra de rolagem vazando: só a área da lista rola, nunca a folha inteira nem a página atrás dela.
6. Nenhum dado da usuária com `set:html` ou `{@html}`.
7. Sem bibliotecas de UI prontas que tragam outro visual: componentes próprios em Svelte sobre estes tokens.

## Estrutura de `Claude-Outputs/` (versionado e público para sempre: ver "Armadilhas conhecidas")

```
Claude-Outputs/
├── CLAUDE.md          # espelho do CLAUDE.md da raiz (sempre idêntico)
├── ESCOPO.md          # escopo completo do projeto
├── ROADMAP.md         # aponta para .planning/ROADMAP.md (fonte das fases); conteúdo antigo comentado
├── STATUS.md          # resumo humano; aponta para .planning/STATE.md
├── DECISOES.md        # decisões com motivo e data + pendências
├── design-system/     # README.md + tokens.json: referência visual única
└── NNN-*.md           # planos, relatórios e auditorias numerados
```

`.planning/` (versionado) é do GSD: `PROJECT.md`, `REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`, `config.json`,
`codebase/` (mapa do código) e `phases/NN-nome/` (contexto, planos, resumos e verificação de cada fase).
