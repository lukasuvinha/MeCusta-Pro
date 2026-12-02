#!/bin/sh
# Fecha as portas do Supabase local (54320-54329) para qualquer origem que não seja o próprio host.
# Uso: supabase-local-firewall.sh aplicar | remover | status
# Instalado em /usr/local/sbin e chamado pelo serviço systemd supabase-local-firewall.service.
# Versão 2 (2026-12-01). Documentação: README.md nesta pasta.
set -eu

PORTAS="54320:54329"
TAG="supabase-local-so-localhost"   # comentário gravado em cada regra: identifica o que é nosso

# Camada 1 (principal) — tabela raw, chain PREROUTING, IPv4 e IPv6.
# A raw é a primeira tabela que o pacote atravessa ao chegar: antes do DNAT do Docker e antes das
# chains da tabela filter (INPUT/FORWARD), onde Docker e Tailscale inserem regras na posição 1.
# Um ACCEPT na filter não "pula" um DROP na raw, porque a raw já rodou. Por isso a ordem que outros
# programas criam nas outras tabelas não importa.
#   --syn      : só o pacote que ABRE uma conexão TCP (SYN sem ACK). Respostas a conexões que o próprio
#                host abriu (que podem usar 5432x como porta efêmera de origem) chegam com ACK e passam.
#   ! -i lo    : o que nasce no próprio host (CLI, testes, túnel SSH) entra pela loopback e passa.
R_RAW="-p tcp --syn --dport $PORTAS ! -i lo -m comment --comment $TAG -j DROP"

# Camada 2 (reforço, IPv4) — chain DOCKER-USER, recomendada pela documentação do Docker.
# Ali o DNAT já aconteceu (54322 -> 5432 do container), então casamos pela porta ORIGINAL guardada
# no conntrack. Se a camada 1 for removida por engano, esta ainda protege o caminho IPv4 até os containers.
R_DOCKER="-p tcp -m conntrack --ctdir ORIGINAL --ctorigdstport $PORTAS -m comment --comment $TAG -j DROP"

garantir() { # garante a regra no topo da chain, sem duplicar (idempotente)
  cmd=$1; tabela=$2; chain=$3; shift 3
  $cmd -t "$tabela" -C "$chain" "$@" 2>/dev/null || $cmd -t "$tabela" -I "$chain" 1 "$@"
}
retirar() { # remove todas as cópias da regra
  cmd=$1; tabela=$2; chain=$3; shift 3
  while $cmd -t "$tabela" -C "$chain" "$@" 2>/dev/null; do $cmd -t "$tabela" -D "$chain" "$@"; done
}

case "${1:-}" in
  aplicar)
    iptables -n -L DOCKER-USER >/dev/null 2>&1 || { echo "chain DOCKER-USER não existe (Docker rodando?)" >&2; exit 1; }
    garantir iptables  raw    PREROUTING  $R_RAW
    garantir ip6tables raw    PREROUTING  $R_RAW
    garantir iptables  filter DOCKER-USER $R_DOCKER
    ;;
  remover)
    retirar iptables  raw    PREROUTING  $R_RAW    || true
    retirar ip6tables raw    PREROUTING  $R_RAW    || true
    retirar iptables  filter DOCKER-USER $R_DOCKER || true
    ;;
  status)
    # Mostra nossas regras com contadores (pkts > 0 = pacotes barrados) e a ordem das chains
    # INPUT/FORWARD, útil para ver onde Docker e Tailscale se inseriram.
    for c in "iptables raw PREROUTING" "ip6tables raw PREROUTING" "iptables filter DOCKER-USER"; do
      set -- $c; echo "== $1 -t $2 $3"; $1 -t "$2" -n -v -L "$3" --line-numbers | grep -E "^num|$TAG" || echo "   (nenhuma regra nossa)"
    done
    for c in "iptables INPUT" "iptables FORWARD" "ip6tables INPUT" "ip6tables FORWARD"; do
      set -- $c; echo "== ordem: $1 $2"; $1 -S "$2" | grep -- '-j ' | head -5
    done
    ;;
  *) echo "uso: $0 aplicar|remover|status" >&2; exit 2 ;;
esac
