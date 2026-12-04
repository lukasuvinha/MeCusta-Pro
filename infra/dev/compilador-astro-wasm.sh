#!/usr/bin/env bash
# Contorno LOCAL para CPU sem AVX2/BMI2 (ex.: Intel Core i5-3230M, de 2012).
#
# Problema: o compilador do Astro 7 é escrito em Rust e o binário nativo para Linux x64 usa instruções AVX2/BMI2. Em CPU
# sem elas o processo morre com "Illegal instruction" (SIGILL, código 132) já no `astro build`. O mesmo pacote traz uma
# versão WebAssembly (WASI), mais lenta mas que roda em qualquer CPU, só que o `npm` instala a nativa por padrão.
#
# O que faz: se o binário nativo não carrega, baixa a versão WASI (a MESMA versão e o MESMO hash do package-lock.json),
# copia para node_modules e põe a nativa de lado. Só mexe em node_modules (não versionado): package.json e lock ficam
# intactos. Idempotente. REFAZER depois de todo `npm install`/`npm ci`, que reinstala a nativa.
# Em máquina com AVX2 (CI, notebooks recentes) não faz nada.
set -euo pipefail
cd "$(dirname "$0")/../.."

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
