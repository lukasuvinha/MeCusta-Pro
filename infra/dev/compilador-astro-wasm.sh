#!/usr/bin/env bash
# PLANO B DE EMERGÊNCIA (desde 2026-12-04, DECISOES): o caminho normal é o pino do compilador em 0.5.2 no package.json
# ("overrides"), que roda nativo em CPU sem BMI2. Este script NÃO está ligado a nenhum `npm run`: use só se o pino quebrar
# e não houver tempo de investigar. Diagnóstico: Claude-Outputs/achado-2026-12-04-cpu-sem-avx2-astro.md.
#
# Como ligar: 1) tirar o bloco "overrides" do package.json; 2) `npm install`; 3) `bash infra/dev/compilador-astro-wasm.sh`.
# O passo 1 é obrigatório: com o pino, o npm aninha o compilador em node_modules/astro/node_modules, e este script usa
# caminhos fixos na raiz de node_modules (por isso ele se recusa a rodar com o pino presente).
#
# Problema que resolve: o binário nativo 0.5.3 do compilador do Astro 7 (Rust) usa instruções BMI2. Em CPU anterior a 2013
# o processo morre com "Illegal instruction" (SIGILL, código 132) já no `astro build`. O mesmo pacote tem uma versão
# WebAssembly (WASI), mais lenta mas que roda em qualquer CPU; o npm instala a nativa por padrão.
#
# O que faz: se o binário nativo não carrega, baixa a versão WASI (a MESMA versão e o MESMO hash do package-lock.json),
# copia para node_modules e põe a nativa de lado. Só mexe em node_modules (não versionado). Idempotente. REFAZER depois de
# todo `npm install`/`npm ci`, que reinstala a nativa. Só para a máquina local: nunca no CI nem em produção.
set -euo pipefail
cd "$(dirname "$0")/../.."

if node -e "process.exit(require('./package.json').overrides ? 0 : 1)"; then
  echo "ERRO: o package.json tem \"overrides\" (pino do compilador). Tire o pino e rode npm install antes (ver o cabeçalho)." >&2
  exit 1
fi

if ( node -e "require('@astrojs/compiler-binding')" >/dev/null 2>&1 ) 2>/dev/null; then
  echo "Compilador do Astro carrega normalmente: nada a fazer."
  exit 0
fi

versao=$(node -p "require('./node_modules/@astrojs/compiler-binding/package.json').version")
esperado=$(node -p "require('./package-lock.json').packages['node_modules/@astrojs/compiler-binding-wasm32-wasi'].integrity")
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

(cd "$tmp" && npm init -y >/dev/null && npm install --cpu=wasm32 --force --ignore-scripts "@astrojs/compiler-binding-wasm32-wasi@${versao}" >/dev/null)

# Confere o hash do que veio com o do package-lock (mesma garantia do `npm ci`).
obtido=$(node -p "require('${tmp}/package-lock.json').packages['node_modules/@astrojs/compiler-binding-wasm32-wasi'].integrity")
[ "$obtido" = "$esperado" ] || { echo "ERRO: hash do pacote WASI difere do package-lock.json" >&2; exit 1; }

for d in @astrojs/compiler-binding-wasm32-wasi @emnapi @napi-rs @tybys; do
  mkdir -p "node_modules/$(dirname "$d")"
  rm -rf "node_modules/$d"
  cp -r "$tmp/node_modules/$d" "node_modules/$d"
done
mkdir -p node_modules/.nativo-fora
rm -rf node_modules/.nativo-fora/compiler-binding-linux-x64-gnu
mv node_modules/@astrojs/compiler-binding-linux-x64-gnu node_modules/.nativo-fora/

node -e "require('@astrojs/compiler-binding')" 2>/dev/null && echo "OK: compilador do Astro rodando pela versão WebAssembly." \
  || { echo "ERRO: o compilador ainda não carrega." >&2; exit 1; }
