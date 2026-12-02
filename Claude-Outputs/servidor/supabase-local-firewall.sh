#!/bin/sh
# Fecha as portas do Supabase local (54320-54329) para qualquer origem que não seja o próprio servidor.
# Uso: supabase-local-firewall.sh aplicar | remover | status
# Instalado em /usr/local/sbin e chamado pelo serviço systemd supabase-local-firewall.service.
set -eu

PORTAS="54320:54329"
TAG="supabase-local-so-localhost"   # comentário gravado em cada regra: identifica o que é nosso

# Caminho 1 (IPv4 vindo da LAN/Tailscale): o Docker faz DNAT (54322 do host -> 5432 do container) e o
# pacote atravessa FORWARD -> DOCKER-USER, que o Docker nunca apaga e consulta antes das regras dele.
# Depois do DNAT a porta de destino já é a do container (5432), por isso casamos pela porta
# ORIGINAL que o conntrack guardou (--ctorigdstport). Só afeta as portas 54320-54329.
R_DOCKER="-p tcp -m conntrack --ctdir ORIGINAL --ctorigdstport $PORTAS -m comment --comment $TAG -j DROP"

# Caminho 2 (IPv6, e reforço no IPv4): a rede do Supabase não tem IPv6, então quem atende [::]:5432x
# é o docker-proxy, um processo local; esse tráfego passa pela INPUT, não pela DOCKER-USER.
# "! -i lo" deixa passar o que vem do próprio host (CLI, testes, túnel SSH).
R_INPUT="-p tcp --dport $PORTAS ! -i lo -m comment --comment $TAG -j DROP"

garantir() { # garante a regra no topo da chain, sem duplicar (idempotente)
  cmd=$1; chain=$2; shift 2
  $cmd -C "$chain" "$@" 2>/dev/null || $cmd -I "$chain" 1 "$@"
}
retirar() { # remove todas as cópias da regra
  cmd=$1; chain=$2; shift 2
  while $cmd -C "$chain" "$@" 2>/dev/null; do $cmd -D "$chain" "$@"; done
}

case "${1:-}" in
  aplicar)
    iptables -n -L DOCKER-USER >/dev/null 2>&1 || { echo "chain DOCKER-USER não existe (Docker rodando?)" >&2; exit 1; }
    garantir iptables  DOCKER-USER $R_DOCKER
    garantir iptables  INPUT       $R_INPUT
    garantir ip6tables INPUT       $R_INPUT
    ;;
  remover)
    retirar iptables  DOCKER-USER $R_DOCKER || true
    retirar iptables  INPUT       $R_INPUT  || true
    retirar ip6tables INPUT       $R_INPUT  || true
    ;;
  status)
    for c in "iptables DOCKER-USER" "iptables INPUT" "ip6tables INPUT"; do
      set -- $c; echo "== $1 $2"; $1 -n -v -L "$2" --line-numbers | grep -E "num|$TAG" || true
    done
    ;;
  *) echo "uso: $0 aplicar|remover|status" >&2; exit 2 ;;
esac
