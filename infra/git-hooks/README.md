# Hooks de git do projeto

Um *hook* de git é um script que o próprio git roda em certos momentos. O `pre-commit` roda **antes** de cada
commit e, se terminar com erro, o commit não acontece.

**Hooks não são versionados:** o git só executa o que está em `.git/hooks/`, e essa pasta nunca vai para o
repositório (senão, clonar um repo executaria código de um estranho na sua máquina). Por isso o script fica aqui,
versionado, e cada clone instala uma vez.

## `pre-commit`: barra segredo antes do commit

Roda o [gitleaks](https://github.com/gitleaks/gitleaks) só no que está *staged* (o que vai entrar no commit),
com a configuração `.gitleaks.toml` da raiz (regras padrão + allowlist das chaves públicas do Supabase local).

### Instalar

1. gitleaks no PATH (sem sudo, em `~/.local/bin`). Baixe o release oficial e confira o checksum:
   ```bash
   V=8.30.1
   cd "$(mktemp -d)"
   curl -fsSLO https://github.com/gitleaks/gitleaks/releases/download/v$V/gitleaks_${V}_linux_x64.tar.gz
   curl -fsSLO https://github.com/gitleaks/gitleaks/releases/download/v$V/gitleaks_${V}_checksums.txt
   grep linux_x64.tar.gz gitleaks_${V}_checksums.txt | sha256sum -c -     # precisa dizer OK
   tar -xzf gitleaks_${V}_linux_x64.tar.gz gitleaks && install -m 0755 gitleaks ~/.local/bin/
   gitleaks version
   ```
2. Ligar o hook neste clone (link simbólico: atualizar o script no repo já atualiza o hook):
   ```bash
   ln -sf ../../infra/git-hooks/pre-commit .git/hooks/pre-commit
   ```

### Testar

```bash
printf 'token = "ghp_%s"\n' "$(head -c 27 /dev/urandom | base64 | tr -dc A-Za-z0-9 | head -c 36)" > teste-segredo.txt
git add teste-segredo.txt && git commit -m teste     # esperado: bloqueado
git restore --staged teste-segredo.txt && rm teste-segredo.txt
```

### Desligar

`rm .git/hooks/pre-commit`. Para pular uma única vez, conscientemente: `git commit --no-verify`.

## Camadas contra vazamento (defesa em profundidade)

1. `.gitignore` ignora `.env*` (exceto `.env.example`): o segredo nem fica disponível para o `git add`.
2. Este hook: se algo escapar do `.gitignore`, o commit é barrado na sua máquina.
3. No GitHub, *Secret scanning* + *Push protection* (ligados no repositório; conferido em 2026-12-03): barra o push mesmo
   se o hook não estiver instalado.
4. Se mesmo assim um segredo vazar: **revogue** no serviço de origem. Apagar do git não "desvaza".
