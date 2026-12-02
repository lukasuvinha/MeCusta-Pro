# 007 — Preparação do repositório para ser público

> Data: 2026-12-02 · Branch: `chore/gsd` · Tarefa intermediária, fora do roadmap.
> **Sem push, sem force push, visibilidade não alterada, sem `db push`, sem deploy, sem sudo.**
> Este relatório é público: nenhum valor sensível aparece aqui, só categorias, contagens e marcadores.

## 0. Resumo

| Etapa | Resultado |
|---|---|
| 0. Backup | clone espelho `../MeCusta-Pro-backup-2026-12-02.git` criado, `fsck` OK, clone de teste a partir dele OK |
| 1. Varredura | **nenhum segredo real** (nenhum CRÍTICO de segredo); nenhum IPv6 global, IP público, localização, provedor, telefone; sensível: **nome real da cliente e do negócio**; inofensivos: IPs de LAN/Tailscale, IPv6 privado, interface, hostname (só no histórico) |
| 2. Estado atual | nome da cliente → marcadores (commit `1f5354f`). IPs/hostname já tinham saído em `13995a9`. Seed: dados de exemplo, mantido. Suíte 193/193 |
| 3. Histórico | `git filter-repo` em todos os commits e branches; varredura depois: **gitleaks 0, valores reais 0, cliente 0, objetos soltos 0** |
| 4. Prevenção | `.gitleaks.toml` (allowlist por valor exato), hook `pre-commit` testado (barrou token falso), `.gitignore` conferido, "Armadilhas conhecidas" no `CLAUDE.md` |
| Credenciais a revogar | **nenhuma** (§7) |
| Recomendação | **opção B**: repositório público NOVO com o histórico limpo; o atual fica privado e arquivado (§9) |

Commits desta tarefa (na `chore/gsd`, depois da reescrita):
1. `1f5354f` — nome real da cliente e do negócio trocado por marcadores
2. `29b5f62` — referências a hashes atualizadas após a limpeza
3. `8b29639` — prevenção: gitleaks + hook de pre-commit + `.gitignore`
4. este relatório + `CLAUDE.md` (Armadilhas) + README + DECISOES/STATUS/STATE

## 1. Etapa 0 — Backup

```bash
git clone --mirror MeCusta-Pro MeCusta-Pro-backup-2026-12-02.git   # em ~/Projetos, fora do projeto
```
Um clone **espelho** (`--mirror`) copia tudo do `.git`: todas as branches, as refs remotas e os objetos. Não é uma cópia
de trabalho; é o banco do git inteiro. Conferi:
- `git fsck --full`: sem erro (só um "dangling blob", objeto solto inofensivo);
- refs: `main`, `chore/gsd` e as refs remotas antigas, 9 commits;
- um `git clone` **a partir do backup** abriu com o último commit e os arquivos → o backup restaura.

**O backup contém o histórico ANTIGO, com os dados sensíveis.** Ele fica só na sua máquina; nunca envie para o GitHub.
Quando você tiver publicado e conferido, pode apagá-lo (apagar é com você).

## 2. Ferramentas instaladas (sem sudo, em `~/.local/bin`)

| Ferramenta | Versão | Origem e verificação |
|---|---|---|
| gitleaks | 8.30.1 | release oficial `gitleaks/gitleaks`; **checksum SHA-256 oficial conferido (OK)** |
| git-filter-repo | 2.47.0 | release oficial `newren/git-filter-repo` (é um único script Python). O release **não publica checksum**; anotei o SHA-256 do pacote baixado: `4662cbe5918196a9f1b5b3e1211a32e61cff1812419c21df4f47c5439f09e902` |

O pedido era `pip install --user`, mas **este Python não tem pip** (o Linux Mint vem sem). O script oficial do release é
exatamente o que o pip instalaria. Para remover: `rm ~/.local/bin/gitleaks ~/.local/bin/git-filter-repo`.

## 3. Etapa 1 — Varredura (só leitura)

**Escopo:** todos os commits de todas as refs (`main`, `chore/gsd` e as refs remotas antigas `origin/*`), as mensagens e os
autores dos commits, os arquivos atuais versionados e os novos. Não há tags.

**Ferramentas:**
- **gitleaks** no histórico (`gitleaks git . --log-opts="--all"`) e na pasta (`gitleaks dir .`);
- **varredura própria** (script em Python no scratchpad, fora do repo) sobre cada linha adicionada em `git log --all -p`,
  sobre as mensagens/autores e sobre os arquivos atuais. Procura IPv4/IPv6 e classifica as faixas, além de localização,
  provedores, telefone, e-mail, padrões de segredo e nomes. **Imprime os achados mascarados**;
- **cruzamento com os valores reais da máquina:** os IPs, interfaces, MACs e hostname (69 valores) lidos do sistema e
  procurados no histórico, contando só as ocorrências, sem exibir o valor.

### 3.1 Achados

| Categoria | Achado | Onde | Classificação | Ação |
|---|---|---|---|---|
| a) IP | IPv4 de LAN (`192.168.x`), 14 ocorrências | histórico: relatório 002 no commit de 2026-12-01 "Documentação do Planejamento do Claude" (hoje `497e216`) | INOFENSIVO | **limpo mesmo assim** (sua decisão) → `<IP_LAN_SERVIDOR>` |
| a) IP | IPv4 do Tailscale (`100.64/10`), 4 ocorrências | idem | INOFENSIVO | limpo → `<IP_TAILSCALE>` |
| a) IP | IPv6 privado (ULA `fd..`), 1 completo e 1 parcial | idem | INOFENSIVO (não é global) | limpo → `<IPV6_LAN_SERVIDOR>` / `<IPV6_PRIVADO>` |
| a) IP | IPv6 global (`2xxx:`/`3xxx:`), IPv4 público | — | **não encontrado** | — |
| a) rede | nome da interface ethernet, 2 ocorrências | 002 antigo | INOFENSIVO | limpo → `<INTERFACE_LAN>` |
| a) rede | `tailscale0` | 002 antigo | INOFENSIVO (nome padrão do Tailscale, igual em toda máquina) | mantido |
| a) rede | hostname do servidor, 211 ocorrências, inclusive em 2 **caminhos** de pasta | quase todos os commits até `13995a9` | INOFENSIVO | limpo → "servidor"; pastas renomeadas |
| b) localização | cidade, bairro, endereço, CEP, provedor | — | **não encontrado** (os "CEP" achados são `00000-000`, `11111-111` e `54320-54329`, padrões de teste e faixa de portas) | — |
| c) pessoal | nome real da cliente e o nome do negócio dela, ~35 linhas | `CLAUDE.md`, ESCOPO, DECISOES, `.planning/`, relatórios 004/005; histórico desde o 1º commit | **SENSÍVEL** | → `<USUARIO>` e `<CONFEITARIA-PILOTO>` (atual e histórico) |
| c) pessoal | telefone | — | não encontrado | — |
| c) pessoal | e-mail pessoal e nome completo do autor | **metadados** dos commits (autor/committer), não arquivos | SENSÍVEL (baixo: é o dono do repo) | **mantido** (sua decisão) |
| c) pessoal | e-mails em arquivos | `admin@email.com` (exemplo comentado do `config.toml` padrão), `gsd-core@1.24.0` (nome de pacote, falso positivo), `noreply@anthropic.com` (coautor) | INOFENSIVO | mantido |
| c) dados da confeitaria | clientes, vendas, preços reais no seed/testes | seed é a "planilha v1" de **exemplo** (você confirmou); não há clientes nem vendas | INOFENSIVO | mantido |
| d) segredo | `.env` commitado, chaves privadas, tokens (GitHub, Cloudflare, Tailscale), JWT, hashes de senha | — | **não encontrado** (gitleaks: 0 no histórico) | — |
| d) segredo | `api_key`, `secret = `, `apikey` | `config.toml` padrão (`env(OPENAI_API_KEY)`, `secret = ""` comentado…) e o curl do `004-fase1-etapa-b` (usa a variável `$ANON`) | INOFENSIVO | mantido |
| d) segredo | "service_role" | só como **palavra** em texto e documentação | INOFENSIVO | mantido |
| d) segredo | 6 alertas do gitleaks na pasta | `.claude/gsd-file-manifest.json`: hashes de arquivos do GSD com nomes como `secrets.cjs`. Pasta ignorada, nunca commitada | INOFENSIVO (falso positivo) | — |
| e) auditoria | A1–A13 abertos | §6 | aberto, **não explorável hoje** (nada publicado) | não corrigido (pedido) |

**Não houve CRÍTICO de segredo real**, então a tarefa seguiu sem parar para revogação.

## 4. Etapa 2 — Estado atual

- **Nome real → marcadores** (commit `1f5354f`, 9 arquivos). As regras preservam a gramática:
  nome do negócio → `<CONFEITARIA-PILOTO>`; "da `<nome>`" → "do `<USUARIO>`"; "a `<nome>`" → "o `<USUARIO>`"; o resto → `<USUARIO>`;
  "usa sozinha"/"consegue, sozinha" → "sem ajuda". Exemplo: "Feito para o `<USUARIO>` (`<CONFEITARIA-PILOTO>`)".
- **IPs e hostname:** já estavam fora dos arquivos atuais desde `13995a9` (sessão anterior). A varredura confirmou: 0.
- **Seed:** mantido. O gabarito continua o mesmo, e a suíte deu 193/193 em cada commit.
- **`CLAUDE.md`** mudou (Repositório, Armadilhas conhecidas, título da estrutura); o espelho foi conferido com `cmp`. Ver §10.

## 5. Etapa 3 — Histórico

### 5.1 O comando

```bash
git filter-repo --force \
  --replace-text    ~/Projetos/MeCusta-Pro-limpeza-2026-12-02/substituicoes.txt \
  --replace-message ~/Projetos/MeCusta-Pro-limpeza-2026-12-02/substituicoes.txt \
  --path-rename "infra/dev/<HOST_ANTIGO>/:infra/dev/servidor/" \
  --path-rename "Claude-Outputs/<HOST_ANTIGO>/:Claude-Outputs/servidor/"
```

- `--replace-text`: troca texto **dentro dos arquivos** de todos os commits.
- `--replace-message`: o mesmo nas **mensagens** dos commits (uma delas citava o hostname).
- `--path-rename`: o `--replace-text` não muda **nomes de arquivo**; duas pastas antigas tinham o hostname no caminho.
- `--invert-paths` **não foi necessário**: nenhum arquivo inteiro deveria sair (não há `.env`, chave, dump nem planilha no
  histórico; conferido com `git log --all --name-only`).
- `--force`: o filter-repo só roda sem ele num clone "fresco". É uma trava para não reescrever sem backup; o backup existe.

**Ensaio antes:** rodei o mesmo comando num clone fresco no scratchpad e varri o resultado. A árvore final da `chore/gsd`
saiu **idêntica** à de antes (mesmo hash de árvore `05f89a3`), prova de que só o passado mudou. Só depois rodei no repo real,
e os hashes saíram iguais aos do ensaio (a reescrita é determinística).

### 5.2 Onde ficaram os arquivos com valores reais (FORA do repositório)

`~/Projetos/MeCusta-Pro-limpeza-2026-12-02/` (pasta `700`, arquivos `600`):
- `substituicoes.txt`: as regras de troca, **com os valores reais**. Não copie para o repo;
- `commit-map-antigo-novo.txt` e `mapa-curto.txt`: hash antigo → hash novo de cada commit.

### 5.3 Prova da varredura limpa (histórico novo)

| Verificação | Resultado |
|---|---|
| `gitleaks git . --log-opts="--all"` (com e sem `.gitleaks.toml`) | **no leaks found** |
| 69 valores reais da máquina em **todos os objetos** do `.git` (`git cat-file --batch-all-objects`, inclusive soltos) | **0**, exceto `tailscale0` (1, mantido de propósito) |
| nome da cliente e do negócio em todos os objetos | **0** |
| caminhos com o hostname (`git log --all --name-only`) | **0** |
| objetos soltos (`git fsck --unreachable --no-reflogs`) / reflog | **0 / 0**: os commits antigos não existem mais neste `.git` |
| varredura própria (histórico + atual) | só os inofensivos da tabela §3.1 |
| suíte do banco | 193/193 |

### 5.4 Efeitos colaterais (esperados)

- **Todos os hashes mudaram.** Atualizei as referências em relatórios e `.planning/` (16 arquivos, commit `29b5f62`),
  inclusive o carimbo de 40 caracteres do mapa do GSD. O GSD continua `healthy`.
- **O remote `origin` foi removido** pelo filter-repo, junto com as refs `origin/*`. É uma proteção da ferramenta: impede
  um `git push` distraído do histórico novo por cima do antigo. Para publicar, você adiciona um remote de propósito (§10).
- **Relatórios antigos, dentro do histórico, citam hashes antigos** (o 006 de ontem, por exemplo). No repo novo (opção B)
  esses hashes não existem e não levam a lugar nenhum. Num force push (opção A), eles apontam para os commits antigos
  que o GitHub ainda guarda. Ver §9.

## 6. Achados de auditoria ainda abertos (004) — não corrigidos

Conferido no banco local depois do `db reset` (migrations atuais) e no `config.toml`. **Nenhum está exposto hoje:** não existe
produção, não há deploy, e o Supabase local tem portas fechadas e só dados fictícios.

| ID | Severidade | Estado hoje (verificado) | Correção prevista | Corrigir antes de abrir? |
|---|---|---|---|---|
| A1 | ALTA | aberto: `anon`/`authenticated` têm `TRUNCATE` nas 12 relações | Fase 2 (D7, grants mínimos) | não precisa |
| A2 | ALTA | aberto: `anon` tem SELECT/INSERT/UPDATE/DELETE em tudo (hoje barrado só porque não há policy) | Fase 2 (D7) | não precisa |
| A3 | CRÍTICA (design) | tabela `membro` ainda não existe | Fase 2 | não se aplica ainda |
| A4 | ALTA (design) | sem policies; `enable_signup = true` no `config.toml` | Fase 2 (D8 `enable_signup = false`) | não precisa |
| A5 | MÉDIA | aberto: preço editável sem registro de correções | Fase 2 (D5, T5b) | não precisa |
| A6 | MÉDIA | aberto: `authenticated` pode escrever `id`/`criado_em`/`vigente_desde` (34 permissões de coluna) | Fase 2 (D7) | não precisa |
| A7 | MÉDIA | aberto: `MAINTAIN` em 8 tabelas | Fase 2 (D7) | não precisa |
| A8 | MÉDIA (design) | ainda não há funções `SECURITY DEFINER` | Fase 2 | não se aplica ainda |
| A9 | BAIXA | aberto: sem normalização NFC | Fase 2 (D13) | não precisa |
| A10 | BAIXA | aberto (oráculo de UUID) | Fase 2 | não precisa |
| A11 | BAIXA | aberto: seed com UUID fixo | Fase 3 (deploy sem seed) | não precisa |
| A12 | BAIXA | observar | — | não precisa |
| A13 | INFO | aceito por desenho (escapar na saída) | Fases 3+ e 8 | não precisa |

Também abertos no `config.toml`: senha mínima 6 (D9 → 12) e GraphQL ligado (D14 → desligar). Fase 2.

**Recomendação:** abrir **sem** corrigir antes. Publicar a auditoria de um código que não roda em lugar nenhum não dá a
ninguém um alvo; e mostrar "achamos, priorizamos, corrigimos com teste" é exatamente o que a vitrine quer exibir.
A condição que importa é outra: **nenhum deploy (Fase 3) antes de a Fase 2 fechar** com a auditoria aprovada.

## 7. Credenciais a revogar ou trocar

**Nenhuma.** Não há segredo real em nenhum commit nem nos arquivos atuais. As chaves que aparecem em documentos ou na saída
do Supabase local são as **padrão públicas do Supabase CLI**, iguais em toda instalação (conferi que as do servidor batem com
os valores públicos). Ainda não existe projeto no Supabase Cloud nem Worker na Cloudflare, então não há chave de produção.

Boa prática no momento da publicação, que não é revogação: confira em GitHub → Settings → Developer settings se não sobrou
algum token antigo sem uso, e no Tailscale, se há auth keys antigas. Isso não tem relação com este repositório.

## 8. Explicação simples

**Por que apagar um arquivo não limpa o histórico.** Cada commit é uma foto completa do projeto naquele momento. Apagar o
arquivo hoje cria uma foto **nova** sem ele; as fotos antigas continuam guardadas e qualquer um vê com `git show <commit>`.

**O que o `git filter-repo` faz.** Ele refaz o álbum: passa por cada commit, do primeiro ao último, aplica as regras
(trocar texto, renomear pasta, tirar arquivo) e grava um commit novo equivalente. No fim, as branches apontam para os
commits novos e os antigos são descartados deste `.git`.

**Por que os hashes mudam.** O hash de um commit é uma impressão digital (SHA-1) calculada sobre o conteúdo: arquivos,
mensagem, autor, data **e o hash do commit pai**. Mudar uma letra num arquivo muda o hash daquele commit, e como cada filho
inclui o hash do pai, todos os commits seguintes mudam em cascata. É essa corrente que torna o histórico do git difícil de
adulterar sem que se perceba.

**Por que segredo vazado se revoga em vez de só esconder.** Depois que um segredo saiu da sua máquina (push, print, cópia
de alguém, cache do GitHub, robôs que varrem o GitHub em segundos), não dá para saber quem já tem a cópia. Limpar o
histórico só impede **novas** leituras. Revogar faz a cópia que já vazou parar de funcionar. A ordem é sempre revogar
primeiro e limpar depois.

## 9. Recomendação de publicação

O GitHub guarda os commits antigos por um tempo **mesmo depois de um force push**: continuam acessíveis pela URL
`/commit/<hash>` para quem tiver o hash, e ficam presos em referências que você não controla (forks, pull requests,
caches). Só o suporte do GitHub remove de vez. Este repo **já tem no GitHub** commits antigos com IPs de LAN/Tailscale, o
hostname e o nome da cliente (as branches enviadas antes). E, dentro do próprio histórico limpo, relatórios antigos citam
esses hashes, o que funciona como um mapa até eles.

| | (A) force push neste repo e torná-lo público | (B) repo público NOVO; o atual fica privado e arquivado |
|---|---|---|
| Commits antigos | continuam acessíveis por hash no repo que vira **público** | ficam só no repo **privado**; no novo, nunca existiram |
| Hashes antigos citados no histórico | levam ao conteúdo antigo | não levam a nada |
| Limpeza completa | exige pedir ao suporte do GitHub para remover dados em cache | não precisa |
| Estrelas, issues, URL | mantém | URL nova (o repo ainda não tem público, então perde pouco) |
| Risco de erro | alto: um force push errado é difícil de desfazer | baixo: o antigo fica intacto como arquivo |
| Esforço | 1 push | criar o repo novo e fazer 1 push |

**Recomendação: (B).** O que existe no GitHub hoje é inofensivo pela sua própria classificação (LAN, Tailscale, hostname),
mas o nome da cliente é sensível, e (B) é a única opção que garante que nada antigo fique público sem depender do suporte.
O repo antigo vira o "cofre" privado, junto com o backup local.

Detalhe de nome: o repo novo pode se chamar `mecusta-pro` (minúsculo, como o ESCOPO prevê) se o antigo for renomeado antes,
por exemplo para `MeCusta-Pro-privado-arquivo`. O GitHub redireciona nomes antigos; renomeie o antigo **primeiro** para o
redirecionamento não apontar para o repo errado.

## 10. Checklist final (à mão, só quando você decidir)

**Opção B (recomendada):**
1. GitHub: renomear o repo atual (ex.: `MeCusta-Pro-privado-arquivo`), conferir que está **privado** e depois
   Settings → **Archive this repository**.
2. GitHub: criar o repo novo **vazio** (sem README, licença nem `.gitignore`), primeiro **privado** para conferir.
3. Na máquina:
   ```bash
   cd ~/Projetos/MeCusta-Pro
   git remote add origin https://github.com/<USUARIO_GITHUB>/<REPO_NOVO>.git
   git push -u origin main chore/gsd          # empurra só as duas branches limpas
   ```
   (Antes, decida se a `chore/gsd` entra na `main`: merge é com você.)
4. No repo novo, Settings → Code security: ligar **Secret scanning** e **Push protection**.
5. Conferir no navegador: Code (busque o nome da cliente, "192.168", "fd7" e o hostname antigo; esperado: nada), Commits e Branches.
6. Settings → General → **Change visibility → Public**.
7. Opcional: Settings → Emails → "Keep my email address private" + "Block command line pushes that expose my email".
   Seus commits atuais **mantêm o gmail** (sua decisão); isso só vale para os próximos.
8. Depois de alguns dias, sem problemas: apagar o backup local e a pasta `MeCusta-Pro-limpeza-2026-12-02/`.

**Se escolher (A):** `git remote add origin <URL atual>`, `git push --force origin main chore/gsd`, apagar no GitHub as
branches remotas que não existem mais, abrir chamado no GitHub Support pedindo a remoção dos commits antigos em cache
(citando os hashes do `commit-map`), ligar Secret scanning e Push protection e só então mudar a visibilidade.

## 11. Mudanças no `CLAUDE.md` (+ espelho, conferido com `cmp`)

| # | Onde | O que mudou | Por quê |
|---|---|---|---|
| 16 | "Projeto" → Repositório | público com o desenvolvimento visível, inclusive `Claude-Outputs/`; aponta para este 007 | decisão de hoje; substitui "Claude-Outputs volta ao .gitignore" |
| 17 | nova seção **"Armadilhas conhecidas"** (antes de "Visual") | nada de IP, IPv6, hostname, interface, localização, dado pessoal ou segredo em arquivo público; lista de marcadores; apagar ≠ limpar histórico; barreiras (gitignore, hook, gitleaks) | pedido da etapa 4 |
| 18 | título da "Estrutura de `Claude-Outputs/`" | "versionado e público" | coerência com a 16 |
| — | `<CONFEITARIA-PILOTO>`/`<USUARIO>` em "O que é" | nome da cliente → marcador | etapa 2 |

## 12. Pendências, riscos e o que não verifiquei

- **Pendências (suas):** escolher A ou B e publicar (§10); decidir o merge `chore/gsd` → `main`; atualizar o Node para 24.
- **Risco: backup e pasta de limpeza** contêm os dados antigos e os valores reais. Ficam fora do repo; não os envie a lugar nenhum.
- **Risco: o hook só existe neste clone.** Num clone novo, instale de novo (`infra/git-hooks/README.md`). No GitHub, a Push
  protection cobre esse buraco.
- **Não verifiquei:**
  - o que o GitHub guarda hoje do repo privado (forks, PRs, caches): só dá para ver pela interface ou com o suporte;
  - se o seed tem algum dado real: não achei indício e você confirmou que é exemplo, mas não tenho a planilha original para comparar;
  - nomes de pessoas fora da lista que eu conhecia (o nome da cliente e o seu): a busca por "nome completo de pessoa real" não tem
    como ser exaustiva por regex. Li os contextos achados e não vi outros nomes;
  - a integridade do git-filter-repo por checksum oficial (não publicado; só registrei o hash).

## 13. Comandos para você verificar sozinho

```bash
cd ~/Projetos/MeCusta-Pro
git log --oneline --all | head -15                          # histórico novo (sem origin/*)
git remote -v                                               # vazio: o filter-repo removeu o origin
gitleaks git . --log-opts="--all" --redact                  # no leaks found
git log --all -p | grep -ci '<NOME_DA_CLIENTE>'             # 0 (troque pelo nome real)
git log --all --name-only --format= | sort -u | grep -c servidor   # pastas novas aparecem; o nome antigo, não
git fsck --unreachable --no-reflogs | wc -l                 # 0
cmp CLAUDE.md Claude-Outputs/CLAUDE.md && echo espelho-ok
npx supabase db reset && npx supabase test db               # Files=10, Tests=193, PASS
ls -l .git/hooks/pre-commit                                 # link para infra/git-hooks/pre-commit

# conferir o hostname antigo e os IPs com os SEUS valores (não ficam escritos aqui):
git log --all -p | grep -ci "$(hostname)"                   # 0
ip -o -4 addr | awk '{print $4}' | cut -d/ -f1 | grep -v ^127 | while read ip; do echo "$ip: $(git log --all -p | grep -cF "$ip")"; done   # todos 0

# backup e arquivos de limpeza (fora do repo)
git -C ~/Projetos/MeCusta-Pro-backup-2026-12-02.git log --all --oneline | wc -l   # 9 (histórico antigo)
ls -la ~/Projetos/MeCusta-Pro-limpeza-2026-12-02/
```
