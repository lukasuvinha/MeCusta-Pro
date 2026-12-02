# 006 — GSD: instalação, configuração e uso no MeCusta Pro

> Data: 2026-12-02 · Branch: `chore/gsd` (sem merge, sem push) · Pedido: commit da noite + decisões da Fase 2 + instalar o GSD.
> **Nada da Etapa C nem da Fase 2 foi executado.**

## 0. Resumo do dia

| Passo | Resultado |
|---|---|
| 1. Commit da noite | `1eed55d` na `main` (migrations, seed, testes, firewall, `CLAUDE.md`, `.gitignore`, `package*.json`). Relatórios 003/004/005, STATUS e a remoção de `Claude-Outputs/servidor/` **já estavam** nos seus commits `0c63c02` e `d63c695`. `acompanhamento-noite-claude.md` não existe no disco, então não havia o que excluir. Varredura de IP: 26 valores reais da máquina (IPs, interfaces, hostname) procurados em 41 arquivos; só o hostname aparecia, como nome do servidor nos documentos e na pasta de infra (ver §8; trocado por "servidor" em 2026-12-02). Suíte 193/193 antes do commit. |
| 2. Decisões da Fase 2 | `4858c3b` na `chore/gsd`: DECISOES + plano 005 atualizados (D4, D5, D9, D14 ajustadas; tarefas novas T4b e T5b; caso de abuso 15). |
| 3. GSD | `@opengsd/gsd-core` **1.24.0**, local, só Claude Code. Onboard feito: mapa do código, PROJECT, REQUIREMENTS, ROADMAP (fases 1–9 + 1.1), STATE, contexto da Fase 2 a partir do plano 005. |
| 4. Documentação | este arquivo + STATUS + DECISOES ("Processo e ferramentas") + `CLAUDE.md` (seção GSD). |
| 5. Commit | na `chore/gsd` (ver §7). |

Achado técnico útil do passo 2 (D9): o Supabase Auth local (GoTrue v2.198.0) recusa senha acima de **72 bytes**, com a mensagem
"Password cannot be longer than 72 characters". A conta é em bytes, não em letras: 36 "é" (72 bytes) passam e 37 "é" (74 bytes)
são recusados. Medi com usuárias fictícias e depois apaguei tudo com `db reset` (`auth.users` = 0).

## 1. O que é o GSD e o que muda no nosso fluxo

O **GSD** ("Git. Ship. Done.", antes "Get Shit Done") é um conjunto de **comandos, agentes e hooks para o Claude Code** que
organiza o desenvolvimento por fases com documentos em `.planning/`. Ele não é um programa que roda sozinho: são prompts
(arquivos `.md` em `.claude/commands/` e `.claude/agents/`) e uma ferramenta de linha de comando (`gsd-tools.cjs`) que lê e
escreve os arquivos de planejamento de forma determinística. Conceito por trás: **spec-driven development** (escreve-se a
especificação e o plano antes do código) e **context engineering** (cada agente recebe só o contexto de que precisa, para não
"esquecer" regras numa conversa longa).

| | Antes (até 2026-12-01) | Depois (com GSD) |
|---|---|---|
| Ciclo da fase | o mesmo (discutir → planejar → executar → verificar → auditar), conduzido "à mão" pelos seus prompts | conduzido por comandos: `/gsd-discuss-phase`, `/gsd-plan-phase`, `/gsd-execute-phase`, `/gsd-verify-work`, `/gsd-secure-phase` |
| Onde fica o plano | `Claude-Outputs/NNN-faseX-plano.md` | `.planning/phases/NN-nome/` (`CONTEXT`, `PLAN`, `SUMMARY`, `VERIFICATION`) **e** o relatório numerado continua |
| Roadmap e posição | `ROADMAP.md` e `STATUS.md`, atualizados por mim no fim da etapa | `.planning/ROADMAP.md` e `.planning/STATE.md`, atualizados pelo GSD a cada passo |
| Decisões | `DECISOES.md` | **continua** `DECISOES.md` (o GSD aponta para ele) |
| Regras | `CLAUDE.md` | **continua** `CLAUDE.md`, e ele **prevalece** sobre o GSD (seção nova "GSD (motor das fases)") |
| Commits | só com pedido | só com pedido: GSD configurado sem commit e sem tag automáticos |

O ganho principal é ter uma estrutura fixa e verificável por ferramenta: o `gsd-tools` sabe em que fase estamos, quais planos
têm resumo e qual verificação está pendente. Os relatórios numerados continuam sendo o seu material de estudo.

## 2. Versão, comando e onde ficou cada arquivo

**Versão:** `@opengsd/gsd-core` **1.24.0** (a `latest` em 2026-12-02), licença MIT.

**Por que confiei neste pacote** (o seu CLAUDE.md global pede para desconfiar de nome parecido):
- O pacote mais conhecido era `get-shit-done-cc`. O repositório dele, `gsd-build/get-shit-done`, está **arquivado**, e o README
  diz "GSD Has Moved", apontando para `https://github.com/open-gsd/gsd-core`, que é exatamente o `repository` do `@opengsd/gsd-core` no npm.
- ~21 mil downloads/semana (mais que o antigo), ~12 mil estrelas, 50 versões desde 30/05/2026, sem script `preinstall`/`postinstall`.
- Baixei o tarball com `npm pack` **antes** de rodar e conferi o hash: `sha512-g3YWTXwqeI+6RfPpjEmteQke74LCDjtDG33bcatNcFeQBcjNRaxdQl+T6MBQ+/gbaSnEf+HvpUSkJHcCFOxSjw==`, igual ao publicado.
- Rodei primeiro `--dry-run`: nenhum resto do GSD antigo para limpar.

**Comando usado** (versão fixa em vez de `@latest`, para o resultado ser reproduzível; hoje são a mesma versão):
```bash
npx -y @opengsd/gsd-core@1.24.0 --claude --local
```
`--claude` instala só para o Claude Code, sem perguntar o runtime, e `--local` instala só neste projeto. O `</dev/null` que usei
garante que nenhuma pergunta ficasse pendurada. Ele avisou `EBADENGINE`: o pacote pede Node ≥ 24 e npm ≥ 10, e o servidor tem
Node 22.22.1 e npm 9.2.0. Mesmo assim instalou e o `gsd-tools` funciona (ver §8).

**Arquivos criados** (git status depois: só `?? .claude/` e, depois do onboard, `?? .planning/`):

| Onde | O quê | Versionado? |
|---|---|---|
| `.claude/commands/gsd-*.md` | 72 comandos (`/gsd-...`) | não (`.gitignore`) |
| `.claude/agents/gsd-*.md` | 36 agentes (planner, executor, verifier, security-auditor…) | não |
| `.claude/gsd-core/` | workflows, templates, referências e `bin/gsd-tools.cjs` | não |
| `.claude/hooks/` | scripts dos hooks (§3) | não |
| `.claude/settings.local.json` | **registro dos hooks** + permissão para ler/editar `.planning/*` e `STATE.md` + `worktree.baseRef: "head"` | não (é o arquivo pessoal do Claude Code) |
| `.claude/scripts/`, `gsd-file-manifest.json`, `gsd-install-state.json`, `.gsd-profile` (`full`), `.gsd-staging/` | manifesto (para desinstalar/atualizar), estado da instalação | não |
| `.planning/` | **nosso planejamento no formato do GSD** (§4) | **sim** |

Total de `.claude/`: 879 arquivos, 18 MB.

**Fora do repositório:**
- `~/.claude/settings.json` e `~/.claude/CLAUDE.md` (globais): **iguais** aos de antes (comparados com cópia feita antes da instalação).
- `~/.npm/_npx/…/@opengsd/gsd-core`: cache do `npx` (download do pacote; normal em todo `npx`).
- `~/.cache/gsd/`: cache do aviso de atualização. O instalador apagou o arquivo antigo dele, e o hook de atualização recria a pasta ao abrir uma sessão.
- Procurei com `find $HOME -newer <marcador>` tudo que mudou desde o início da instalação. Fora o cache do npm, só apareceram
  arquivos de serviços seus que rodam sozinhos (beszel, uptime-kuma, sillytavern), sem relação com o GSD.

**`CLAUDE.md`, `settings` e `.gitignore`:** o instalador **não tocou** em nenhum deles. Ele mesmo avisou que pulou a statusline
"para não sobrescrever configurações do perfil". As mudanças nesses arquivos foram **minhas** e estão em §7.

## 3. Hooks: o que cada um executa

Um **hook** é um comando que o Claude Code roda sozinho em certos momentos: no início da sessão (`SessionStart`), antes ou
depois de uma ferramenta (`PreToolUse`/`PostToolUse`), ao parar (`Stop`) e assim por diante. Ele pode só observar, avisar o
modelo ou **bloquear** a ação. Os do GSD ficaram em `.claude/settings.local.json`, portanto só valem neste projeto e nesta máquina.
Todos rodam `node .claude/hooks/<arquivo>` (ou `bash`), com o caminho resolvido pelo `$CLAUDE_PROJECT_DIR`.
São **19 registros de hook** em `settings.local.json`, apontando para **16 scripts diferentes** (o `gsd-context-monitor.js`
aparece 4 vezes: PostToolUse, SubagentStop, Stop e PreCompact). A tabela agrupa por script.

| Momento | Quando | Hook | O que faz | Tipo |
|---|---|---|---|---|
| SessionStart | toda sessão | `gsd-check-update.js` (+ `-worker.js`) | em segundo plano, roda `npm view @opengsd/gsd-core version` (limite 15 s) e grava o resultado em `~/.cache/gsd/`. **Só avisa**, não instala | **rede** (npm registry) |
| SessionStart | toda sessão | `gsd-path-export.js` | acrescenta uma linha `export PATH=…/.claude/gsd-core/bin:$PATH` no arquivo de ambiente que o Claude Code entrega à sessão (`$CLAUDE_ENV_FILE`), para o comando `gsd_run` existir nos blocos Bash | ambiente da sessão |
| SessionStart | toda sessão | `gsd-session-state.sh` | mostraria o começo do `STATE.md`; **desligado** (`hooks.community: false`) | opt-in |
| PreToolUse | Write/Edit | `gsd-prompt-guard.js` | procura padrões de *prompt injection* no que vai ser escrito em `.planning/`; só **avisa** | proteção |
| PreToolUse | Write/Edit | `gsd-read-guard.js` | lembra o modelo de ler o arquivo antes de editar; só **avisa** | proteção |
| PreToolUse | Bash/Edit/Write | `gsd-workflow-guard.js` | avisaria em edição fora de um comando do GSD; **desligado** (`hooks.workflow_guard: false`), porque contraria o nosso fluxo | opt-in |
| PreToolUse | Write/Edit | `gsd-worktree-path-guard.js` | **bloqueia** escrita com caminho absoluto fora do worktree quando um agente roda isolado | proteção |
| PreToolUse | Agent | `gsd-agent-isolation-guard.js` | garante que o agente executor receba o modo de isolamento correto | proteção |
| PreToolUse | Write | `gsd-write-guard.js` | **bloqueia** sobrescrever `ROADMAP.md`/`STATE.md` com uma versão muito menor (perda acidental) | proteção |
| PreToolUse | Read/Grep/Bash | `gsd-secret-read-guard.js` | **bloqueia** ler `.env`, `.env.*` e `.secrets` pelo Read, pelo Grep ou pelo Bash (`cat .env`…) | proteção, **boa para nós** |
| PreToolUse | Bash | `gsd-validate-commit.sh` | exigiria mensagem de commit no formato *Conventional Commits*; **desligado** (`hooks.community: false`) | opt-in |
| PostToolUse | Bash/Edit/Write/Agent | `gsd-context-monitor.js` | avisa o modelo quando o contexto da conversa está quase cheio | aviso |
| PostToolUse | Read | `gsd-read-injection-scanner.js` | procura padrões de *prompt injection* no conteúdo lido (regex; não entende contexto) e só **avisa** | proteção |
| PostToolUse | Bash | `gsd-graphify-update.sh` | reconstruiria um "grafo de conhecimento"; **desligado** (`graphify.auto_update: false`) | opt-in |
| PostToolUse | Write/Edit | `gsd-phase-boundary.sh` | lembrete ao editar `.planning/` fora do fluxo; **desligado** (`hooks.community: false`) | opt-in |
| SubagentStop, Stop, PreCompact | fim de agente, fim de resposta, compactação | `gsd-context-monitor.js` | igual ao de cima | aviso |
| FileChanged | `config.json` | `gsd-config-reload.js` | se `.planning/config.json` mudar no meio da sessão, injeta o resumo da nova configuração | aviso |

### Avaliação de segurança da instalação

- **Rede:** só um hook acessa a rede, o de atualização (`npm view`, que lê o registro do npm e não envia dados do projeto).
  Nenhum hook manda código, `.planning/` ou segredos para fora.
- **Escrita fora do projeto:** só `~/.cache/gsd/` (cache de versão) e o arquivo de ambiente da sessão. Nada em `~/.claude/` global,
  nada no sistema, sem sudo.
- **Poder de bloquear:** os hooks que bloqueiam são todos protetores (segredos, sobrescrita de roadmap, caminho fora do worktree).
- **Superfície nova:** os hooks rodam `node` com o código de `.claude/hooks/`, então quem conseguir alterar esses arquivos
  executa código a cada sessão. Mitigação: a pasta é local, não vem do git (ninguém altera por pull) e o manifesto
  `gsd-file-manifest.json` permite conferir os arquivos.
- **Comandos que conflitam com as suas regras: não usar** sem pedido explícito.
  - `/gsd-ship` e `/gsd-pr-branch`: fazem push e abrem PR.
  - `/gsd-autonomous`: executa fases em sequência sem parar.
  - `/gsd-undo`: reverte commits.
  - `/gsd-update`: instala uma versão nova, ver §6.

  O `CLAUDE.md` agora diz que as regras dele prevalecem sobre qualquer workflow do GSD.
- **Dependências do pacote:** `ws` e `@anthropic-ai/claude-agent-sdk`. Só entram no cache do `npx`, não no `package.json` do projeto,
  e por isso o nosso `npm audit` não muda.
- **Veredito:** aceitável para um repositório privado de desenvolvimento. O risco principal é o de toda ferramenta de terceiros
  que executa código local, e ele está documentado e reversível (§6).

## 4. Mapa: qual arquivo é fonte de quê

| Assunto | **Fonte da verdade** | Quem aponta para ela |
|---|---|---|
| Regras (segurança, TDD, PT-BR, proibições, rede) | `CLAUDE.md` (raiz) | espelho `Claude-Outputs/CLAUDE.md` (cópia idêntica); `.planning/PROJECT.md` (Constraints); `.planning/codebase/CONVENTIONS.md` |
| Escopo do produto | `Claude-Outputs/ESCOPO.md` | `.planning/PROJECT.md` (resumo) e `REQUIREMENTS.md` (IDs) |
| Decisões | `Claude-Outputs/DECISOES.md` | `PROJECT.md` (Key Decisions, só as principais), `STATE.md` (Decisions), `phases/*/NN-CONTEXT.md` |
| Fases e progresso | `.planning/ROADMAP.md` | `Claude-Outputs/ROADMAP.md` (apontador; conteúdo antigo comentado) |
| Posição atual / próximo passo | `.planning/STATE.md` | `Claude-Outputs/STATUS.md` (resumo humano para o Claude do chat) |
| Requisitos com ID | `.planning/REQUIREMENTS.md` | `ROADMAP.md` (campo Requirements de cada fase) |
| Mapa do código | `.planning/codebase/*.md` (7 arquivos) | — |
| Plano de uma fase | `.planning/phases/NN-nome/NN-CONTEXT.md` + `NN-MM-PLAN.md` | relatório numerado em `Claude-Outputs/` |
| Relato de uma fase (material de estudo) | `Claude-Outputs/NNN-*.md` (relatório, auditoria, aprendizado) | `NN-MM-SUMMARY.md` do GSD |
| Configuração do GSD | `.planning/config.json` | — |
| Visual | `Claude-Outputs/design-system/` | `CLAUDE.md` (seção Visual) |

**Como a importação foi feita:**
- **Fase 1:** já executada antes do GSD. Ganhou `01-01-PLAN.md` e `01-01-SUMMARY.md`, curtos e só apontando para os nossos 001/002/004.
  Também ganhou `01-VERIFICATION.md` com status **`human_needed`**: os 7 critérios automáticos estão OK, falta a sua validação da
  auditoria. Por isso o GSD mostra a Fase 1 como "Needs Review", que é o estado real.
- **Fase 1.1 (nova):** a Etapa C, correções da auditoria 004. Entrou como fase decimal, o jeito do GSD de inserir trabalho urgente
  entre duas fases. O escopo depende da sua validação, já que vários achados já têm correção planejada na Fase 2.
- **Fase 2:** `02-CONTEXT.md` traz todas as decisões D1–D16 como **travadas**, os IDs do plano 005, as referências obrigatórias
  (005, DECISOES, auditoria) e o que ficou para depois. É a entrada do `/gsd-plan-phase 2`.
- **Fase 0:** o parser do GSD começa na Fase 1 e ignora a 0. Ela ficou no `ROADMAP.md` só como registro (concluída).

**Como fiz o onboard** (desvio do caminho padrão, e por quê):
- O Claude Code só carrega `.claude/commands` e `.claude/agents` quando a sessão começa. Como instalei no meio da sessão, `/gsd-onboard`
  não existia para mim (`Unknown skill`). Por isso segui o fluxo lendo os próprios arquivos do GSD (`workflows/onboard.md`
  → `map-codebase.md`) e usando o `gsd-tools` para as partes determinísticas.
  - `init onboard`: calcula o próximo passo.
  - `stamp-codebase-map`: carimba o commit-base do mapa.
  - `roadmap analyze`, `validate consistency` e `validate health`: conferem os artefatos.
- **Mapa do código:** usei o modo **sequencial**, previsto pelo próprio workflow para quando o agente `gsd-codebase-mapper` não está
  disponível. Ele também evita 4 subagentes para 7 migrations.
- **PROJECT/REQUIREMENTS/ROADMAP/STATE:** não rodei o `/gsd-new-project`, que é uma rodada longa de perguntas, pesquisa e um roadmap
  gerado do zero. As respostas já existem no ESCOPO, no DECISOES, no ROADMAP 0–9 e no plano 005, e você pediu para usar as nossas
  fases. Escrevi os quatro arquivos com os templates oficiais do GSD.
- **Resultado final das ferramentas:** `init onboard` → `ready`; `validate health` → `healthy`; `validate consistency` → `passed`;
  `progress` → Fase 1 "Needs Review", 1.1 e 2 "Pending".
- **Não gerei `.claude/CLAUDE.md`.** O `new-project` gera esse arquivo, e a prévia (feita num arquivo temporário) trazia a regra "não
  edite fora de um comando do GSD" e repetia o Stack e o Projeto. O nosso `CLAUDE.md` já cobre isso. Se algum comando do GSD gerar
  esse arquivo no futuro, ele fica fora do git e o `CLAUDE.md` da raiz prevalece.

## 5. Comandos do dia a dia (com exemplo no MeCusta Pro)

> Use numa **sessão nova** do Claude Code aberta na pasta do projeto (só assim os `/gsd-*` aparecem). Fora do Claude Code,
> o equivalente de leitura é `node .claude/gsd-core/bin/gsd-tools.cjs <comando>`.

| Comando | Para quê | Exemplo aqui |
|---|---|---|
| `/gsd-progress` | onde estamos e qual o próximo passo | ver que a Fase 1 está "Needs Review" e a 1.1 é a próxima |
| `/gsd-discuss-phase N` | discutir a fase: dúvidas, decisões, casos de abuso; grava `NN-CONTEXT.md` | `/gsd-discuss-phase 1.1` depois de você validar a auditoria: decidir quais achados entram |
| `/gsd-plan-phase N` | gera os planos (`NN-MM-PLAN.md`), com pesquisa e checagem do plano | `/gsd-plan-phase 2`: usa o `02-CONTEXT.md` (plano 005) e quebra T1–T9 + T4b + T5b em planos |
| `/gsd-execute-phase N` | executa os planos, um de cada vez, e grava `SUMMARY` | `/gsd-execute-phase 2`, com `db reset` + `test db` ao fim de cada plano (regra do CLAUDE.md) |
| `/gsd-verify-work N` | confere os critérios de sucesso da fase e grava `VERIFICATION` | conferir os 15 casos de abuso da Fase 2 |
| `/gsd-secure-phase N` | auditoria de segurança da fase (agente `gsd-security-auditor`) | auditoria "aja como atacante" da Fase 2, salva também como `Claude-Outputs/NNN-auditoria-fase2.md` |
| `/gsd-quick "<tarefa>"` | tarefa pequena fora de fase, com plano curto | "atualizar as seções 4 e 7 do ESCOPO para o design system" |
| `/gsd-debug` | investigar um bug | um teste pgTAP que passou a falhar |
| `/gsd-map-codebase` | refazer o mapa do código | depois da Fase 2 (as tabelas mudam) |
| `/gsd-health` | conferir se `.planning/` está consistente | antes de começar uma fase |
| `/gsd-pause-work` · `/gsd-resume-work` | salvar e retomar onde parou | fim do dia no meio da Fase 2 |
| `/gsd-help` | lista os comandos | — |

**Fluxo de uma fase no nosso jeito:**
1. `/gsd-discuss-phase N`
2. `/gsd-plan-phase N`
3. você aprova o plano
4. `/gsd-execute-phase N`
5. `/gsd-verify-work N`
6. `/gsd-secure-phase N`
7. relatório numerado em `Claude-Outputs/` + STATUS
8. commit **só quando você pedir**

## 6. Como atualizar, desativar e desinstalar

**Atualizar** (é instalação nova; faça numa branch e revise o `git status`, como hoje):
```bash
npm view @opengsd/gsd-core version dist.integrity          # ver a versão nova e o hash
npx -y @opengsd/gsd-core@<versao> --claude --local --dry-run  # prévia da limpeza
npx -y @opengsd/gsd-core@<versao> --claude --local            # reinstala por cima, respeitando o perfil "full"
```
(`/gsd-update` faz o mesmo de dentro do Claude Code.) Depois, confira se `.planning/config.json` continua com
`commit_docs: false` e rode `node .claude/gsd-core/bin/gsd-tools.cjs validate health`.

**Desativar sem desinstalar:**
- Só os hooks: renomeie `.claude/settings.local.json` (ex.: `settings.local.json.off`) e abra uma sessão nova. Os comandos
  `/gsd-*` continuam, mas nada roda sozinho.
- Só o aviso de atualização (o único que usa a rede): apague as entradas `gsd-check-update.js` desse arquivo.
- Tudo: desinstale (abaixo). O `.planning/` continua, porque é só markdown.

**Desinstalar** (remove só o que está no manifesto do GSD; `.planning/` fica):
```bash
npx -y @opengsd/gsd-core@1.24.0 --claude --local --uninstall
```
Se sobrar `.claude/` vazia ou com resíduo, revise antes de apagar à mão (apagar é operação que exige o seu pedido).

**Reinstalar numa máquina nova** (porque `.claude/` não é versionada): o mesmo comando de instalação da §2.

## 7. Mudanças em CLAUDE.md, settings e .gitignore (diffs completos)

Nenhuma foi feita pelo instalador. Todas são minhas e estão descritas aqui, conforme a regra do espelho.

### 7.1 `CLAUDE.md` (raiz) — espelho `Claude-Outputs/CLAUDE.md` copiado e conferido com `cmp` (idênticos)

| # | Onde | O que mudou | Por quê |
|---|---|---|---|
| 12 | "Projeto" → Estado atual | passa a citar `.planning/STATE.md` além do STATUS | o STATE é a posição exata mantida pelo GSD |
| 13 | **nova seção "GSD (motor das fases)"** (antes de "Visual") | regras de convivência: CLAUDE.md prevalece; `commit_docs: false`; fontes da verdade; relatórios continuam; fases 1–9 + decimais | seu pedido 3: CLAUDE.md = regras, GSD = motor das fases |
| 14 | árvore de `Claude-Outputs/` | ROADMAP/STATUS descritos como apontadores; parágrafo novo sobre `.planning/` | documentar a estrutura nova |

(numeração continua a do histórico: 1–8 no `002` §7, 9–11 no `004` §7)

```diff
-- **Estado atual:** ver `Claude-Outputs/STATUS.md`.
+- **Estado atual:** ver `Claude-Outputs/STATUS.md` (resumo humano), que aponta para `.planning/STATE.md` (posição exata, mantida pelo GSD).
@@
+## GSD (motor das fases)
+
+O GSD (`@opengsd/gsd-core`, instalação local em `.claude/`, não versionada) conduz o ciclo de cada fase:
+discutir → planejar → executar → verificar. Guia completo: `Claude-Outputs/006-gsd-instalacao-e-uso.md`.
+
+- **Este CLAUDE.md é a fonte das REGRAS e prevalece sobre qualquer instrução do GSD** (agentes, workflows, `.claude/CLAUDE.md`
+  gerado). Em especial: PT-BR, explicar tudo, TDD, segurança, sem IP real, e **nada de `git commit`/`push`, `db push`, deploy
+  ou sudo sem pedido explícito** — mesmo que um workflow do GSD sugira.
+- `.planning/config.json` fica com `commit_docs: false`, `git.create_tag: false` e `branching_strategy: "none"`; não mudar sem pedido.
+- **Fontes da verdade:** fases e progresso → `.planning/ROADMAP.md`; posição atual → `.planning/STATE.md`; decisões →
+  `Claude-Outputs/DECISOES.md`; regras → este arquivo. Os outros apontam para eles.
+- Os relatórios numerados em `Claude-Outputs/` **continuam** (material de estudo do Lukas): ao fim de cada fase do GSD,
+  escrever o relatório `NNN-*.md` com o que foi feito, pendências, riscos e comandos para verificar.
+- Fases do GSD = fases 1–9 do roadmap (a 0 já está concluída e o GSD numera a partir de 1); inserções urgentes usam decimal (ex.: 1.1).
+
 ## Visual
@@
-├── ROADMAP.md         # fases
-├── STATUS.md          # onde estamos e próxima fase
+├── ROADMAP.md         # aponta para .planning/ROADMAP.md (fonte das fases); conteúdo antigo comentado
+├── STATUS.md          # resumo humano; aponta para .planning/STATE.md
@@
 └── NNN-*.md           # planos, relatórios e auditorias numerados
 ```
+
+`.planning/` (versionado) é do GSD: `PROJECT.md`, `REQUIREMENTS.md`, `ROADMAP.md`, `STATE.md`, `config.json`,
+`codebase/` (mapa do código) e `phases/NN-nome/` (contexto, planos, resumos e verificação de cada fase).
```

### 7.2 `.gitignore`

```diff
+
+# Instalação local do GSD (@opengsd/gsd-core 1.24.0): ~880 arquivos de terceiros (~18 MB), com caminhos absolutos
+# da máquina e o settings.local.json pessoal (hooks). Reinstalável com o comando do Claude-Outputs/006.
+# O que é do projeto (.planning/) é versionado. Decisão a confirmar com o Lukas (DECISOES, 2026-12-02).
+.claude/
```

### 7.3 Settings

- `~/.claude/settings.json` (global): **sem mudança**.
- `.claude/settings.local.json` (projeto, novo, fora do git): criado pelo instalador com os hooks da §3, `permissions.allow`
  para `Read/Edit(.planning/*)` e `Read/Edit(STATE.md)`, e `worktree.baseRef: "head"`.
- `.planning/config.json` (novo, versionado), escrito por mim **antes** de qualquer fluxo do GSD:
  - `commit_docs: false`, `git.create_tag: false`, `branching_strategy: "none"`: sem commit e sem tag automáticos;
  - `response_language: "pt-BR"`;
  - `hooks.workflow_guard` e `hooks.community` em `false`, assim como `graphify.auto_update` e `capabilities.auto_update`;
  - `workflow.security_enforcement: true` com `security_block_on: "high"`: o GSD bloqueia o fechamento de fase com achado ALTO,
    igual à nossa regra;
  - `nyquist_validation: true` (checagem de cobertura de testes no plano);
  - `ai_integration_phase: false` (o app não tem IA).

## 8. Riscos, dúvidas e pendências

**Para você decidir:**
1. **`.claude/` fora do git?** Esta é a minha proposta, pelos motivos da §7.2. A alternativa é versionar e ter a instalação idêntica
   em qualquer clone, ao custo de 18 MB de terceiros e caminhos absolutos no repositório.
2. **Node 24 / npm 10.** O GSD declara esses mínimos, e hoje tudo que usei funcionou no Node 22 / npm 9.2. Atualizar o Node é mexer
   no sistema, então não fiz. Se algum comando falhar, essa é a primeira suspeita.
3. **D4:** `categoria` sem DELETE (escolhido por segurança).
4. **D5:** FK `RESTRICT` no registro de correções.
5. **Hostname:** o nome antigo do servidor (pasta de infra e documentos) era igual ao hostname real. **Resolvido em 2026-12-02:** virou "servidor" em todo arquivo versionado, pasta `infra/dev/servidor/`. Os 25 outros
   valores reais (IPs v4/v6, interfaces) não aparecem em lugar nenhum. O histórico antigo do git ainda tem o nome (pendência de abertura no DECISOES).

**Riscos:**
- Um comando do GSD sugerir commit, push ou PR. Mitigado por `commit_docs: false`, pela seção nova do `CLAUDE.md` e pela lista de
  comandos a não usar (§3). Continue revisando o `git status` depois de cada fase.
- Os comandos `/gsd-*` são prompts longos (perfil `full`, ~12 mil tokens só de descrições). Se pesar, dá para reinstalar com
  `--profile=standard` ou `--minimal`.
- Divergência entre `.planning/` e `Claude-Outputs/`. Mitigado pela tabela de fontes da verdade (§4) e pelos apontadores.

**Não verifiquei** (na primeira sessão) — **ambos verificados em 2026-12-02, sessão nova, ver §8.1:**
- [x] Os comandos `/gsd-*` dentro de uma sessão nova (nesta sessão eles não carregam). Teste: abra uma sessão nova e rode `/gsd-progress`.
- [x] Os hooks disparando de verdade numa sessão nova (`gsd-secret-read-guard` bloqueando `cat .env`, por exemplo).

### 8.1 Testes na sessão nova (2026-12-02)

**`/gsd-progress` e `/gsd-help`:** os dois carregaram e rodaram. O progress mostrou:

| Fase | Status no disco | Planos | Verificação |
|---|---|---|---|
| 1 Fundação do banco | executed | 1/1 | `human_needed` ("Needs Review") → próximo passo `/gsd-verify-work 01` |
| 1.1 Correções da auditoria 004 | empty | 0 | pendente |
| 2 Multi-confeitaria | discussed (tem `02-CONTEXT.md`) | 0 | pendente |
| 3–9 | sem pasta | 0 | pendente |

Bate com o esperado. Detalhe: a Fase 2 aparece como "discussed", e não só "pending", porque já tem o CONTEXT importado do plano 005.
A barra do `progress.bar` mostra "1/1 plans (100%)" porque conta só os planos que já existem, e por enquanto só existe o da Fase 1.

**Hook de segredos (`gsd-secret-read-guard.js`):** criei `supabase/.env.teste` com uma linha fictícia
(`TESTE_FICTICIO=...`, ignorado pelo `.gitignore` via `.env*`).
- `cat supabase/.env.teste` pelo Bash: **bloqueado** ("Secret read guard: Bash would read 'supabase/.env.teste', which matches a
  protected secret-file pattern…").
- Read no mesmo arquivo: **bloqueado** com a mesma mensagem.
- Arquivo de teste apagado em seguida e conferido (`ls` → inexistente).

Conceito: o hook roda **antes** da ferramenta (PreToolUse) e devolve erro, então o conteúdo nunca chega à conversa. É uma camada
a mais, não a única: o `.gitignore` continua impedindo o `.env` de ir para o git.

**Correções neste arquivo (erros que eu mesmo achei na revisão):**
1. Agentes: eram **36**, não 38 (§2).
2. Hooks: faltava dizer que são **19 registros** (16 scripts) (§3).
3. Referências de seção erradas: "ver §10" (não existe) → §7; "estão em §6" → §7; "reversível (§7)" → §6.
4. `STATE.md` dizia 0% no cabeçalho e 10% no corpo. O certo é **0% de fases concluídas**, porque a Fase 1 só conta como
   concluída depois da sua verificação; o corpo foi corrigido para 0%.

**Outras mudanças desta sessão** (decisões em `DECISOES.md`):

| # | Onde | O que mudou | Por quê |
|---|---|---|---|
| 15 | `CLAUDE.md` (+ espelho, conferido com `cmp`) → "Onde roda", "Acesso ao Supabase local", "Higiene de rede" | nome do servidor → "servidor de casa"/"servidor"; `infra/dev/servidor/`; marcadores `<HOST_SERVIDOR>`, `<IP_LAN_SERVIDOR>` | o repo será público e o nome era igual ao hostname real |
| — | pasta de infra antiga → `infra/dev/servidor/` (`git mv`, 3 arquivos) e todas as referências em `Claude-Outputs/`, `.planning/`, `supabase/config.toml` (só comentários) | troca de nome | idem; o serviço systemd instalado não muda (roda as cópias em `/usr/local/sbin/`) |
| — | `.nvmrc` (novo) = `24`; `package.json` e `package-lock.json` com `"engines": {"node": ">=24"}` | Node do projeto | alinhar com a Cloudflare Workers Builds (Node 24 por padrão) e com o GSD |
| — | `README.md` (novo) | apresentação do produto + "Como este projeto é desenvolvido" | vitrine para quando o repo abrir |

(O nome antigo continua só no histórico do git, que tem pendência de limpeza antes de abrir.)

**Pendências que continuam** (de antes): validar a auditoria 004; firewall (restart do Docker e túnel não testados); limpar
o histórico (`640ee11`) antes de abrir o repo; ESCOPO §4/§7 citando "tokens do cardápio".

## 9. Comandos para você verificar sozinho

```bash
cd ~/Projetos/MeCusta-Pro
git log --oneline --graph --all -6          # main = 1eed55d; chore/gsd = 4858c3b + commit do GSD
git status --short                          # limpo (a .claude/ é ignorada)
git check-ignore -v .claude/settings.local.json

# versão e identidade do GSD instalado
cat .claude/gsd-core/VERSION
node .claude/gsd-core/bin/gsd-tools.cjs runtime-identity --raw

# saúde e posição pelo próprio GSD
G=.claude/gsd-core/bin/gsd-tools.cjs
node $G validate health                     # "healthy"
node $G validate consistency                # "passed": true
node $G progress                            # Fase 1 "Needs Review"
node $G config-get commit_docs              # false

# hooks registrados (só neste projeto)
python3 -c 'import json;[print(e,h["command"].split("/")[-1]) for e,a in json.load(open(".claude/settings.local.json"))["hooks"].items() for g in a for h in g["hooks"]]'

# o global não mudou

# banco continua verde
npx supabase db reset && npx supabase test db   # Files=10, Tests=193, PASS

# numa SESSÃO NOVA do Claude Code nesta pasta:
#   /gsd-progress
#   /gsd-help
```
