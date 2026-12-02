# 002 — Fase 1 · T0: ambiente pós-topgrade, rede do Supabase local e proposta de firewall

> Data: 2026-12-01 · Status: **regra de firewall proposta, NÃO aplicada** — aguardando aprovação do Lukas.
> Etapa B (T1 em diante) só começa depois da regra aplicada e testada.

## 1. Versões depois do topgrade

| Item | Antes (Etapa A) | Agora | Mudou? |
|---|---|---|---|
| Docker | 29.9.2 | **29.10.1** | sim |
| Docker Compose | v5.6.1 | **v5.8.1** | sim |
| Node | v22.22.1 | v22.22.1 | não |
| npm | 9.2.0 | 9.2.0 | não |
| Supabase CLI (projeto) | 3.2.0 | 3.2.0 (fixo no `package.json`) | não |

Docker: backend de firewall `iptables`, userland proxy ligado (`/usr/bin/docker-proxy`), cgroup v2.
UFW: ativo (não consegui ler as regras dele: precisa de sudo). `netfilter-persistent`: inativo.

## 2. Primeiro `supabase start`

Subiu com Postgres **17.12**, PostgREST, Auth (GoTrue), Kong (gateway da API), Studio, postgres-meta e Mailpit
(os serviços desligados no `config.toml` não subiram). Houve um "Rate exceeded" do registro de imagens da AWS
(public.ecr.aws) durante o download; o CLI tentou de novo e completou.

### Em quais interfaces as portas foram publicadas (`docker ps` + `ss -ltn`)

| Porta | Serviço | Publicada em |
|---|---|---|
| 54321 | API (Kong → PostgREST/Auth) | `0.0.0.0` e `[::]` |
| 54322 | Postgres (`postgres`/`postgres`) | `0.0.0.0` e `[::]` |
| 54323 | Studio | `0.0.0.0` e `[::]` |
| 54324 | Mailpit | `0.0.0.0` e `[::]` |

`0.0.0.0` / `[::]` = **todas as interfaces**: `<INTERFACE_LAN>` (LAN, <IP_LAN_SERVIDOR> e IPv6 `<IPV6_LAN_SERVIDOR>`),
`tailscale0` (<IP_TAILSCALE>) e `lo`. Ou seja, **hoje** qualquer máquina da LAN ou da tailnet alcança o
Postgres com a senha padrão e a API com a `service_role` padrão. Por isso nada de dado real no servidor.

### Por que o UFW não protege (conceito para estudar: caminho do pacote no netfilter)

```
Pacote da LAN para <IP_LAN_SERVIDOR>:54322
  │
  ├─ IPv4 ─► nat/PREROUTING: o Docker faz DNAT → 10.200.1.x:5432 (o container)
  │             │  o destino deixou de ser o host, então o pacote NÃO passa pela INPUT (onde o UFW filtra)
  │             ▼
  │          filter/FORWARD → DOCKER-USER (nossa) → DOCKER-FORWARD (regras do Docker) → container
  │
  └─ IPv6 ─► a rede do Supabase não tem IPv6 (ipv6=false), então não há DNAT:
                quem escuta [::]:54322 é o docker-proxy, um processo do host → passa pela INPUT
```

`DOCKER-USER` é a chain que o Docker reserva para o administrador: ele cria, consulta antes das regras dele
e nunca apaga o conteúdo. É o lugar certo para filtrar o que chega aos containers.

### Grants padrão (responde a D12)

As "default privileges" do schema `public` dão a `anon`, `authenticated` e `service_role` **todos** os
privilégios em toda tabela nova (`arwdDxtm` = insert, select, update, delete, truncate, references, trigger,
maintain). Consequências:
- Com RLS ligado e sem policy, `select` como `anon`/`authenticated` devolve **0 linhas** (não dá erro). Os testes vão checar isso.
- `TRUNCATE` **não passa pelo RLS**. Pela API (PostgREST) não há como chamar `TRUNCATE`, mas é privilégio
  sobrando → pendência da Fase 2 (registrada no DECISOES) e item da auditoria.

Papéis: `postgres` **não é superusuário**, mas tem `BYPASSRLS` (é por isso que os testes pgTAP enxergam tudo);
`service_role` também tem `BYPASSRLS`; `anon` e `authenticated` não. Extensão `pgtap` 1.3.3 disponível, não instalada
(os testes fazem `create extension if not exists pgtap`).

## 3. Proposta de firewall (NÃO aplicada)

Arquivos prontos em `Claude-Outputs/servidor/`:
- `supabase-local-firewall.sh` — `aplicar` | `remover` | `status`. Idempotente (não duplica regra se rodar duas vezes).
- `supabase-local-firewall.service` — unidade systemd que reaplica no boot e quando o Docker reinicia.

### As regras

| Família / chain | Regra | Fecha o quê |
|---|---|---|
| IPv4 `DOCKER-USER` | `-p tcp -m conntrack --ctdir ORIGINAL --ctorigdstport 54320:54329 -j DROP` | LAN e Tailscale → containers do Supabase |
| IPv4 `INPUT` | `-p tcp --dport 54320:54329 ! -i lo -j DROP` | reforço: qualquer coisa que chegue ao docker-proxy por IPv4 |
| IPv6 `INPUT` | `-p tcp --dport 54320:54329 ! -i lo -j DROP` | IPv6 da LAN e da tailnet → docker-proxy |

Todas levam `-m comment --comment supabase-local-so-localhost` para ficar fácil achar e remover.

**Por que `--ctorigdstport` e não `--dport`:** na `DOCKER-USER` o DNAT já aconteceu e a porta de destino virou a
do container (5432, 8000, 3000…). Usar `--dport 5432` bloquearia a porta interna — e outros containers seus
(ex.: o `n8n-postgres`) também usam 5432 internamente. O conntrack lembra a porta **original** (54322), que é
exclusiva do Supabase. Assim a regra não encosta nos seus outros containers.

**Por que `DROP` e não `REJECT`:** quem varre a rede não recebe nem "porta fechada"; a conexão só expira.

**O que continua funcionando:** tudo que nasce no próprio servidor (CLI, `db reset`, `test db`, `psql` local,
túnel SSH), porque chega por `lo` → docker-proxy → container, sem passar pela `DOCKER-USER`. A comunicação entre
os containers do Supabase também, porque eles se falam pela rede interna nas portas internas.

**O que fica bloqueado, de propósito:** LAN (IPv4 e IPv6), Tailscale e containers de **outras** redes do Docker que
tentem usar a porta publicada do host (ex.: n8n chamando `<IP_LAN_SERVIDOR>:54321`). Se um dia precisar disso, abre-se
uma exceção explícita.

### Comandos (você roda; precisa de sudo)

**0. Antes: prove que está aberto** (do seu PC, outra máquina da LAN):
```bash
nc -vz -w 3 <IP_LAN_SERVIDOR> 54322                          # esperado HOJE: "succeeded"/"open"
nc -6 -vz -w 3 <IPV6_LAN_SERVIDOR> 54322   # IPv6, se o PC tiver IPv6 na LAN
```

**1. Instalar e aplicar** (no servidor, na raiz do projeto):
```bash
sudo install -m 0755 Claude-Outputs/servidor/supabase-local-firewall.sh /usr/local/sbin/
sudo install -m 0644 Claude-Outputs/servidor/supabase-local-firewall.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now supabase-local-firewall.service   # aplica agora e em todo boot
sudo /usr/local/sbin/supabase-local-firewall.sh status         # deve listar 3 regras com o comentário
```

**Persistência:** o `enable` liga o serviço no boot (`WantedBy=multi-user.target`), depois do Docker
(`After=docker.service`); o `PartOf=docker.service` faz o serviço reiniciar junto com o Docker e reaplicar.
Escolhi isso em vez de `iptables-persistent`/`netfilter-persistent` porque esses salvam **todas** as regras,
inclusive as que o Docker gera dinamicamente, e restaurá-las no boot conflita com o próprio Docker.

**2. Testar do seu PC (deve falhar por timeout):**
```bash
nc -vz -w 3 <IP_LAN_SERVIDOR> 54322          # esperado: timed out
nc -vz -w 3 <IP_LAN_SERVIDOR> 54323          # Studio: timed out
nc -vz -w 3 <IP_TAILSCALE> 54322          # via Tailscale: timed out
nc -6 -vz -w 3 <IPV6_LAN_SERVIDOR> 54322   # IPv6: timed out
nc -vz -w 3 <IP_LAN_SERVIDOR> 5678           # CONTROLE: n8n continua "succeeded"
```
No servidor, os contadores provam que foi a nossa regra que barrou:
```bash
sudo /usr/local/sbin/supabase-local-firewall.sh status   # coluna "pkts" > 0 nas regras
npx supabase status                                      # o local continua funcionando
```

**3. Túnel SSH (do seu PC):**
```bash
ssh -N -L 54323:localhost:54323 -L 54321:localhost:54321 -L 54322:localhost:54322 servidor
# abra http://localhost:54323 no navegador do PC
```
Inclui a 54321 (API) porque o Studio está configurado com `api_url = http://127.0.0.1` e algumas telas podem
chamar a API pelo navegador; a 54322 é para DBeaver/psql. `-N` = só túnel, sem abrir shell. Ainda não testei
se o Studio funciona só com a 54323 — confirmo depois que a regra estiver aplicada.

**4. Desfazer:**
```bash
sudo systemctl disable --now supabase-local-firewall.service    # remove as regras na hora (ExecStop) e tira do boot
sudo rm /etc/systemd/system/supabase-local-firewall.service /usr/local/sbin/supabase-local-firewall.sh
sudo systemctl daemon-reload
```
Desfazer só por agora, sem desinstalar: `sudo /usr/local/sbin/supabase-local-firewall.sh remover`.

### Riscos / dúvidas
- `ufw reload` / `ufw enable` recria as chains do UFW; as regras de topo da `INPUT` normalmente ficam, mas se
  sumirem, `sudo systemctl restart supabase-local-firewall` reaplica. O caminho principal (IPv4 → `DOCKER-USER`)
  não é tocado pelo UFW.
- Se algum dia a Docker passar o backend para `nftables` (`Firewall Backend` no `docker info`), a `DOCKER-USER`
  muda de lugar e o script precisa ser revisto. Hoje é `iptables`.
- Se o Supabase local mudar de portas (`config.toml`), atualizar `PORTAS` no script.

## 4. Outros ajustes feitos neste passo
- `~/.claude/CLAUDE.md` global: `Claude outputs/` → `Claude-Outputs/` (6 ocorrências). Backup do original em
  `/tmp/claude-1000/-home-lukas-Projetos-MeCusta-Pro/9afeb765-e9a9-4d19-93e4-c6bebacfb7ce/scratchpad/global-CLAUDE.md.bak`
  (temporário; some no reboot).
- Branch renomeada: `master` → `main` (sem commits ainda).
- ESCOPO seção 3: exemplo corrigido para 2,07595… / 4,15190….
- Plano 3.2: 4,999 → 5,00. Plano D8 e a nota do `BYPASSRLS` atualizados.
- CLAUDE.md do projeto: instrução do túnel SSH na seção Comandos.
- DECISOES: 3 decisões de segurança + pendências (celular na Fase 3, grants na Fase 2).

## 5. Pendente
- Aplicar e testar a regra (você), depois eu confirmo o túnel/Studio e sigo para o T1.
- Pesquisa de boas práticas de pgTAP: faço no início do T1.

## Comandos para verificar sozinho
```bash
docker --version; docker compose version; node -v; npm -v
docker ps --filter name=mecusta-pro --format '{{.Names}}\t{{.Ports}}'
ss -ltn | grep 5432
git branch --show-current                       # main
grep -n "Claude-Outputs" ~/.claude/CLAUDE.md
sh -n Claude-Outputs/servidor/supabase-local-firewall.sh && echo ok
```
