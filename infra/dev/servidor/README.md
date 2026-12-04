# Firewall do Supabase local (servidor de desenvolvimento)

O Supabase CLI sobe o banco, a API e o Studio em Docker, com **senha e chaves padrão, iguais em toda
instalação**. O Docker publica essas portas em todas as interfaces (`0.0.0.0` e `[::]`) e as regras de
NAT dele passam por cima do UFW. Sem esta regra, qualquer máquina da rede local ou da tailnet consegue
abrir o Postgres com a senha padrão e a API com a chave `service_role` padrão.

Esta pasta fecha as portas **54320–54329** (todas as do Supabase local) para qualquer origem que não
seja o próprio servidor. O acesso de outro computador passa a ser só por túnel SSH.

| Arquivo | O que é |
|---|---|
| `supabase-local-firewall.sh` | Script `aplicar` / `remover` / `status`. Idempotente: rodar duas vezes não duplica regra. |
| `supabase-local-firewall.service` | Unidade systemd: aplica no boot, depois do Docker, e reaplica quando o Docker reinicia. |

Marcadores usados abaixo (troque pelos valores da sua rede; não os grave no repositório):
`<HOST_SERVIDOR>` (nome SSH do servidor), `<IP_LAN_SERVIDOR>`, `<IPV6_LAN_SERVIDOR>`, `<IP_TAILSCALE>`, `<IPV6_TAILSCALE>`.

## Como funciona

```
pacote chegando para <IP_LAN_SERVIDOR>:54322
  │
  ▼
raw/PREROUTING ──► CAMADA 1: SYN novo para 54320-54329, não vindo de lo → DROP   (IPv4 e IPv6)
  │
  ▼
nat/PREROUTING (DNAT do Docker: 54322 → container:5432)
  │
  ├─ destino é container ─► filter/FORWARD ─► DOCKER-USER ─► CAMADA 2: porta original 5432x → DROP (IPv4)
  └─ destino é o host ────► filter/INPUT (UFW, docker-proxy do IPv6)
```

- **Camada 1, tabela `raw`:** é a primeira tabela que o pacote atravessa, antes do NAT e antes das chains
  `INPUT`/`FORWARD`, onde Docker e Tailscale se inserem na posição 1 a cada reinício. Um `ACCEPT` dado
  nessas chains não desfaz um `DROP` que já aconteceu na `raw`, então a ordem criada por outros programas
  não importa.
- **`--syn`:** casa só o pacote que abre uma conexão TCP. O Linux usa as portas 32768–60999 como porta de
  origem das conexões que o próprio servidor abre, e essa faixa contém 54320–54329. As respostas a essas
  conexões chegam com `ACK` e passam. Sem o `--syn`, elas seriam descartadas de vez em quando.
- **`! -i lo`:** o que nasce no próprio servidor (Supabase CLI, `supabase test db`, `psql` local, túnel SSH)
  entra pela loopback e passa.
- **Camada 2, `DOCKER-USER`:** é o lugar que a documentação do Docker reserva para regras do administrador.
  Ali o DNAT já trocou a porta (54322 → 5432), então a regra casa pela porta **original**, que o conntrack
  guarda (`--ctorigdstport`). Casar por `--dport 5432` bloquearia outros containers que usam 5432 por dentro.
- **`DROP` e não `REJECT`:** quem varre a rede não recebe nem "porta fechada"; a tentativa só expira.

**O que fica bloqueado de propósito:** rede local (IPv4 e IPv6), tailnet e containers de **outras** redes
Docker que tentem usar a porta publicada no IP do host. Se precisar liberar algum, crie uma exceção explícita.

## Instalar

> **Caminho mudou em 2026-12-02:** esta pasta se chamava `infra/dev/<nome antigo do servidor>/` e virou `infra/dev/servidor/`.
> O serviço já instalado **não precisa de nada**: o systemd roda as cópias em `/usr/local/sbin/` e
> `/etc/systemd/system/`, não os arquivos do repositório. Só reinstale (comandos abaixo, já com o caminho novo) se
> o script ou a unit mudarem. Depois de reinstalar, rode `daemon-reload` e `restart` do serviço e confira com `status`.

Na raiz do repositório, no servidor:

```bash
sudo install -m 0755 infra/dev/servidor/supabase-local-firewall.sh /usr/local/sbin/
sudo install -m 0644 infra/dev/servidor/supabase-local-firewall.service /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now supabase-local-firewall.service
sudo /usr/local/sbin/supabase-local-firewall.sh status
```

**Persistência:** `enable` liga o serviço no boot (`WantedBy=multi-user.target`) depois do Docker
(`After=docker.service`). Com `PartOf=docker.service`, quando o Docker reinicia, o serviço reinicia junto e
reaplica as regras. Não use `iptables-persistent`: ele salva também as regras dinâmicas do Docker, e
restaurá-las no boot conflita com o próprio Docker.

## Testar

1. **Antes de instalar**, de outra máquina da rede, com o Supabase rodando (`npx supabase start`), confirme que está aberto:
   ```bash
   nc -vz -w 3 <IP_LAN_SERVIDOR> 54322      # esperado: succeeded / open
   ```
2. **Depois de instalar**, da mesma máquina, todos devem dar *timed out*:
   ```bash
   nc -vz -w 3 <IP_LAN_SERVIDOR> 54322
   nc -vz -w 3 <IP_LAN_SERVIDOR> 54323
   nc -6 -vz -w 3 <IPV6_LAN_SERVIDOR> 54322
   nc -vz -w 3 <IP_TAILSCALE> 54322
   nc -6 -vz -w 3 <IPV6_TAILSCALE> 54322
   nc -vz -w 3 <IP_LAN_SERVIDOR> <PORTA_DE_OUTRO_CONTAINER>   # CONTROLE: deve continuar abrindo
   ```
3. No servidor, a coluna `pkts` das regras precisa ter aumentado, e o Supabase precisa continuar funcionando localmente:
   ```bash
   sudo /usr/local/sbin/supabase-local-firewall.sh status
   npx supabase status && npx supabase test db
   ```
4. **Resistência à Tailscale:** `sudo systemctl restart tailscaled`, rode o `status` de novo (as regras da `raw`
   continuam lá, e a seção "ordem" mostra a Tailscale na frente de `INPUT`/`FORWARD`) e repita os testes da tailnet do passo 2.
5. **Resistência ao Docker:** `sudo systemctl restart docker`, depois o `status`: as 3 regras devem estar presentes.

## Acessar o Studio de outro computador (túnel SSH)

**Padrão: túnel só com a 54323 (Studio).** O Studio fala com o banco por dentro da rede do Docker, então não
precisa de mais nada:

```bash
ssh -N -L 54323:localhost:54323 <HOST_SERVIDOR>
```

Abra `http://localhost:54323` no navegador. `-N` = só túnel, sem shell. O tráfego vai cifrado pelo SSH e chega
ao servidor pela loopback, que a regra libera.

### Porta 54321 aberta = admin do banco de dev

A 54321 é o gateway da API local (Kong). Além do PostgREST, ele expõe a rota `/pg/*` do **pg-meta** (o serviço que
o Studio usa) **sem exigir chave nenhuma**: `POST /pg/query` executa SQL como `postgres` (lê tudo, ignora o RLS,
escreve nas tabelas), e a resposta vem com CORS `*`. As chaves locais (`anon`, `service_role`) também são as padrão,
iguais em toda instalação. Consequência: **enquanto o túnel com a 54321 estiver ligado no seu PC, qualquer página
aberta no navegador desse PC consegue ler e gravar o banco de dev** (achado B1 da auditoria `Claude-Outputs/010-auditoria-fase2.md`).

Regras (decisão do Lukas, 2026-12-03, `Claude-Outputs/DECISOES.md`):

- A 54321 só entra no túnel **enquanto estiver testando o front**, e sai assim que o teste acabar.
- Nesse período, usar um perfil de navegador sem outras abas nem extensões.
- A 54322 (Postgres direto, para DBeaver/psql) segue a mesma ideia: só quando for usar.
- A partir da Fase 3 o front fala com o Supabase **pelo servidor** (Astro SSR); o navegador não precisa da 54321.

```bash
# só durante um teste de front, e por pouco tempo:
ssh -N -L 54323:localhost:54323 -L 54321:localhost:54321 <HOST_SERVIDOR>
```

Para conferir o risco você mesmo (somente leitura, no servidor ou com o túnel da 54321 ligado):

```bash
curl -s -X POST http://127.0.0.1:54321/pg/query -H 'Content-Type: application/json' \
  -d '{"query":"select current_user"}'          # hoje responde [{"current_user":"postgres"}]
```

**Única barreira para a rede:** o firewall desta pasta. O CLI do Supabase publica 54321–54323 em todas as interfaces
e o `config.toml` não oferece opção de publicar só em loopback. Se o firewall cair, a API (e o pg-meta) fica aberta
para a LAN e a tailnet. Por isso, depois de qualquer reinício do Docker ou do servidor, rode o `status` (seção "Testar").

## Desfazer

```bash
sudo systemctl disable --now supabase-local-firewall.service   # ExecStop remove as regras na hora
sudo rm /etc/systemd/system/supabase-local-firewall.service /usr/local/sbin/supabase-local-firewall.sh
sudo systemctl daemon-reload
```

Para desligar só por agora, sem desinstalar: `sudo /usr/local/sbin/supabase-local-firewall.sh remover`.

## Limites conhecidos

- Se o Docker mudar o backend de firewall para `nftables` (`docker info | grep -i firewall`), a `DOCKER-USER`
  deixa de existir e o `aplicar` para com erro **antes** de mexer em qualquer regra. Nesse caso o script precisa ser revisto.
- Se as portas do Supabase local mudarem em `supabase/config.toml`, atualize `PORTAS` no script.
- Só TCP. O Supabase local não publica portas UDP.
- O firewall protege contra a **rede**, não contra o **seu próprio navegador**: o túnel SSH entrega a porta na
  loopback do seu PC, onde qualquer página aberta a alcança. Daí a regra "54321 só ao testar o front" acima.
