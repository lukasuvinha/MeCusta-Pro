# 008 — Publicação do histórico limpo no GitHub (force push)

> Data: 2026-12-02 · Repositório: `lukasuvinha/MeCusta-Pro` · Branch: `main`
> Autorização especial desta tarefa: adicionar o remote, force push da `main` com `--force-with-lease` e apagar branches
> remotas antigas. **Não feito:** apagar o repositório, mudar a visibilidade (continua **privado**), `db push`, deploy, sudo.

## 0. Resumo

| Etapa | Resultado |
|---|---|
| 0. Pré-requisitos | `gh` 2.46.0 autenticado como `lukasuvinha` (token clássico, ver §7); remote `origin` adicionado; fetch: 2 branches remotas, ambas com histórico antigo, 0 tags |
| 1. Conferência local | árvore limpa na `main`; gitleaks na `main`: 0; valores reais na `main` e nos arquivos: 0; `chore/gsd` mesclada e apagada localmente |
| Extra (pedido) | mensagem de um commit generalizada antes do push, para não apontar o que foi limpo; árvore idêntica, hashes novos daquele commit em diante |
| 2. Documentos | `66abd64` (CLAUDE.md + espelho, DECISOES, STATUS, STATE) e `e11a9e2` (hashes no 007); suíte 193 PASS |
| 3. Envio | `main` enviada com force push (lease conferido); `chore/gsd` remota apagada; **no GitHub só existe a `main`, em `e11a9e2`**, igual à local; `fetch --prune` + `gc`: histórico antigo fora do disco; descrição e 6 tópicos aplicados |
| Licença | **não escolhida** (§6) |

## 1. Etapa 0 — Pré-requisitos

1. **Autenticação.** O primeiro login usou um token *fine-grained* que não incluía este repositório. O GitHub respondeu
   404 na API e 403 no `git ls-remote` ("Write access to repository not granted"). O 403 provou que o repo existia e
   que o problema era permissão. Com o token clássico, `gh repo view` respondeu: privado, branch padrão `main`, sem PRs.
2. **Remote e fetch.**
   ```bash
   git remote add origin https://github.com/lukasuvinha/MeCusta-Pro.git
   git fetch origin --tags
   ```
   | Ref remota | Commit | Histórico | Por quê |
   |---|---|---|---|
   | `origin/main` | `0c63c02` | **antigo** | não contém a `main` limpa; 5 commits que ela não tem |
   | `origin/chore/gsd` | `e96308f` | **antigo** | idem; 8 commits fora da `main` limpa |
   | tags | — | — | nenhuma |

   Como a `main` limpa **não descende** da `main` remota (são duas histórias diferentes, com hashes diferentes), um push
   normal seria recusado ("non-fast-forward"). Por isso o envio precisa ser forçado.

## 2. Etapa 1 — Conferência final (local)

| Verificação | Resultado |
|---|---|
| `git status` / branch | limpo, na `main` |
| gitleaks antes do fetch (`--log-opts="--all"`, 14 commits) | no leaks found |
| gitleaks depois do fetch, só na `main` (`--log-opts="main"`, sem as refs antigas de `origin/*`) | no leaks found |
| valores do arquivo de substituições + hostname, em todos os commits da `main` (conteúdo, autor, mensagens) e nos arquivos atuais | **0 / 0** (16 padrões) |
| `.claude/`, backups e pasta de limpeza fora do repositório | `.claude/` ignorada; 0 arquivos versionados com esses caminhos |
| `chore/gsd` local | `git log main..chore/gsd` = 0 commits (inteira na `main`) → `git branch -d` (o `-d` minúsculo se recusa a apagar branch não mesclada) |

**Nota sobre a 1ª contagem (4 "ocorrências"):** duas regras do arquivo de substituições não procuram valores reais. Elas
só ajustam a concordância de uma frase que já continha o marcador. A contagem final ignora essas duas regras e dá 0.

### Mensagem de commit generalizada (pedido seu, antes do push)

A mensagem do commit de troca por marcadores descrevia o que tinha sido trocado. Como nada estava publicado ainda, era o
momento barato de corrigir:
- backup novo: `~/Projetos/MeCusta-Pro-backup-2026-12-02-antes-msg.git`;
- `git filter-repo --force --replace-message <arquivo>`: só mensagens; a **árvore final saiu idêntica** (mesmo hash de árvore);
- os hashes daquele commit em diante mudaram (o seu merge virou `076325b`); as referências no 007 foram atualizadas em `e11a9e2`.

## 3. Etapa 2 — Documentos (commit antes do push)

- `CLAUDE.md` + espelho (conferidos com `cmp`), mudança nº 19: "Repositório" passou de "preparado para ser público" para
  **público; `git push` só com pedido explícito; nada sensível em arquivo versionado, só marcadores**. Motivo: estado novo
  do repositório.
- `DECISOES.md`: publicar no mesmo repositório por force push; commits anteriores à reescrita podem continuar acessíveis
  pelo hash no GitHub, **risco avaliado e aceito pelo Lukas**. A redação é propositalmente genérica (pedido seu).
- 007, 006, STATUS, STATE, CONCERNS: texto genérico sobre o que foi limpo, sem dizer o quê nem onde.
- Suíte: `db reset` + `test db` → 193 PASS.

## 4. Etapa 3 — Envio

### 4.1 Force push com lease

```bash
git push --force-with-lease=main:0c63c02… origin main
#  + 0c63c02...e11a9e2 main -> main (forced update)
```

**O que é um force push.** Um push normal só **acrescenta** commits no fim da história remota. O force push **substitui** a
história: a branch remota passa a apontar para os seus commits, e os antigos deixam de fazer parte dela.

**Por que `--force-with-lease` e não `--force`.** O `--force` sobrescreve qualquer coisa que estiver lá. O `--with-lease`
funciona como um "só se ninguém mexeu": eu disse ao GitHub "substitua a `main` **somente se ela ainda estiver em
`0c63c02`**", o valor que vi no fetch. Se alguém tivesse enviado um commit nesse intervalo, o push seria recusado em vez de
apagar esse trabalho. Passei o valor esperado explicitamente (`main:<hash>`), a forma mais segura.

**O que o force push muda e o que não muda.**
- Muda: quem clonar ou abrir o repositório vê só o histórico limpo; a `main` tem só commits limpos.
- **Não muda:** os commits antigos não são apagados do servidor na hora. O GitHub os guarda por um tempo e eles podem
  continuar acessíveis pela URL `/commit/<hash>` para quem tiver o hash (risco aceito, ver DECISOES). Quem já tinha um clone
  antigo continua com a cópia antiga.
- Num outro computador com clone antigo, **não** dê `git pull`. Isso tentaria juntar as duas histórias. Apague e clone de novo (§8).

### 4.2 Branches e tags remotas

Lista antes de apagar: `refs/heads/chore/gsd` (`e96308f`, histórico antigo). Tags: nenhuma.
```bash
git push origin --delete chore/gsd      #  - [deleted] chore/gsd
```

### 4.3 Conferência no GitHub

| Verificação | Resultado |
|---|---|
| `git ls-remote origin` | só `HEAD` e `refs/heads/main`, os dois em `e11a9e2` |
| `gh api …/branches` | `main e11a9e2` (uma só) |
| `gh api …/tags` | 0 |
| último commit no GitHub (`gh api …/commits/main`) | `e11a9e2`, igual à `main` local |
| visibilidade | **PRIVATE** (não alterada) |

### 4.4 Limpeza do disco local

O fetch da Etapa 0 tinha trazido de volta os commits antigos (nas refs `origin/*`). Para tirá-los:
```bash
git fetch --prune origin                          # remove refs remotas que não existem mais
git reflog expire --expire=now --all              # esquece o "histórico de onde as branches estiveram"
git gc --prune=now                                # apaga os objetos que nada mais alcança
```
Prova: `git cat-file -e 0c63c02` e `e96308f` → **não existem mais**; `git fsck --unreachable --no-reflogs` → 0; gitleaks
em todas as refs (já com `origin/main`) → no leaks found. A `main` local acompanha a `origin/main` (`git branch -u`).

### 4.5 Descrição e tópicos

- Descrição: "Precificação, vendas e metas para confeitarias. Supabase (Postgres + RLS), Astro SSR, testes pgTAP;
  desenvolvido com Claude Code e GSD, com segurança desde o início."
- Tópicos: `supabase`, `postgres`, `pgtap`, `astro`, `claude-code`, `gsd`.

## 5. Estado das proteções do GitHub

`security_and_analysis` não aparece na API. Em repositório **privado** de conta pessoal, Secret scanning e Push protection
exigem o GitHub Advanced Security (pago). Num repositório **público**, os dois são gratuitos, então só dá para ligá-los
**depois** de mudar a visibilidade (checklist §8).

## 6. Licença (não escolhida — decisão sua)

Sem arquivo de licença, o padrão legal é "todos os direitos reservados", mesmo com o código público.

| Opção | O que permite | Para um projeto que pode virar produto |
|---|---|---|
| **MIT** | qualquer um usa, copia, modifica e vende, até em produto fechado; só precisa manter o aviso de copyright | máxima vitrine e reuso; em troca, um concorrente pode pegar o código, hospedar e vender sem devolver nada |
| **AGPL-3.0** | qualquer um usa e modifica, mas quem oferecer o software **como serviço pela rede** precisa publicar o código-fonte das modificações com a mesma licença | protege contra quem quer hospedar uma cópia fechada; é a licença comum de SaaS "open core". Você, como dono, pode vender licenças comerciais à parte (licença dupla), desde que tenha os direitos de todo o código |
| **Sem licença** | ninguém tem permissão para usar, copiar ou modificar; podem só **ver** (e fazer fork dentro do GitHub, pelos Termos de Serviço) | mantém todas as opções em aberto e dá para escolher depois; em troca, desencoraja contribuições e parece menos "open source" |

Para pensar: a vitrine é do **método** (relatórios, testes, auditoria) e o produto é o app. "Sem licença" agora e decidir
quando o produto tiver forma é uma escolha comum. AGPL é o caminho se você quiser abrir o código e ainda proteger o SaaS.

## 7. Riscos e pendências

- **Token clássico com escopos demais.** O token em uso tem **todos** os escopos (inclusive `delete_repo`, `admin:org`,
  `admin:enterprise`). Para o dia a dia bastam `repo`, `read:org` e `workflow`. Sugestão: gerar outro com só esses escopos e
  **com data de expiração**, fazer `gh auth login --with-token`, e depois **deletar** o atual em Settings → Developer settings
  → Tokens (classic).
- **`~/.git-credentials`** (modo `store`) ainda guarda um token antigo em texto puro. O git agora usa o `gh` para o
  github.com. Identifique esse token no GitHub, revogue, e então rode `git config --global --unset credential.helper` e
  `rm ~/.git-credentials`.
- **Commits antigos em cache no GitHub:** risco aceito (DECISOES). Se mudar de ideia, abra um chamado no GitHub Support
  pedindo a remoção de dados em cache do repositório.
- **Backups locais** (`…-backup-2026-12-02.git`, `…-backup-2026-12-02-antes-msg.git`) e a pasta
  `MeCusta-Pro-limpeza-2026-12-02/` contêm o histórico antigo e os valores reais. Apague quando estiver seguro (é com você).
- **Hook de pre-commit** só existe neste clone; no PC, instale (§8).
- **Não verifiquei:** o que o GitHub ainda guarda dos commits antigos (não há API para isso).
- **Forks:** `gh api repos/lukasuvinha/MeCusta-Pro/forks` → **0** (verificado).

## 8. Checklist para deixar público (à mão)

1. GitHub → repositório → **Settings → General → Danger Zone → Change visibility → Make public**. Confirme digitando o nome.
2. **Settings → Code security** (ou "Security & analysis"):
   - **Secret scanning** → Enable;
   - **Push protection** → Enable (barra no próprio GitHub um push com segredo, mesmo sem o hook local).
3. Opcional, mesma página: **Dependabot alerts** → Enable (avisa de dependência com vulnerabilidade conhecida).
4. Conferir como visitante (aba anônima): Code, Commits (só os limpos) e Branches (só `main`). Na busca do repositório,
   procure `192.168`, `fd7` e o hostname antigo do servidor; esperado: nada.
5. Opcional: Settings → Emails → "Keep my email address private" e "Block command line pushes that expose my email"
   (vale para commits futuros; os atuais mantêm o gmail, decisão sua).
6. Licença: decidir (§6). Se escolher uma, o GitHub tem *Add file → Create new file → `LICENSE` → Choose a license template*.

## 9. Clonar no PC

```bash
git clone https://github.com/lukasuvinha/MeCusta-Pro.git
cd MeCusta-Pro
nvm install && nvm use                         # usa o Node 24 do .nvmrc (se usar nvm)
npm install
ln -sf ../../infra/git-hooks/pre-commit .git/hooks/pre-commit   # hook de segredos (precisa do gitleaks no PATH)
```
Se o PC já tiver um clone **antigo** deste repositório: **não** faça `git pull`. Apague a pasta (ou renomeie para
`MeCusta-Pro-antigo` e apague depois) e clone de novo. O clone antigo tem a história anterior à reescrita, e um pull tentaria
misturar as duas.

## 10. Comandos para você verificar sozinho

```bash
cd ~/Projetos/MeCusta-Pro
git status -sb                                   # ## main...origin/main (sem "ahead"/"behind")
git ls-remote origin                             # só HEAD e refs/heads/main, mesmo hash
git log --oneline -3
gh repo view lukasuvinha/MeCusta-Pro --json visibility,description,repositoryTopics
gh api repos/lukasuvinha/MeCusta-Pro/branches --jq '.[].name'     # main
gh api repos/lukasuvinha/MeCusta-Pro/forks --jq length            # 0
gitleaks git . --log-opts="--all" --redact                        # no leaks found
git log --all -p | grep -ci "$(hostname)"                         # 0
git fsck --unreachable --no-reflogs | wc -l                       # 0
npx supabase db reset && npx supabase test db                     # 193, PASS
```
