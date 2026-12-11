#!/usr/bin/env bash
# A1/A2 da auditoria 022 (Fase 3.1, plano 07): roda o teste "CAPTCHA recusado não conta" no LOCAL.
#
# O que faz: reinicia o Supabase local com o segredo de teste da Cloudflare que SEMPRE RECUSA o token (vem da variável
# TURNSTILE_SECRET_RECUSA, nunca de arquivo versionado), roda tests/captcha-recusado/ e, no fim (dando certo ou não),
# reinicia de novo com o segredo normal (o do supabase/.env, gitignored). Os dados do banco local ficam (stop sem
# --no-backup).
#
# Uso:  TURNSTILE_SECRET_RECUSA=<segredo de teste "sempre falha" da documentação do Turnstile> npm run test:captcha-recusado
set -euo pipefail

if [[ -z "${TURNSTILE_SECRET_RECUSA:-}" ]]; then
  echo "Defina TURNSTILE_SECRET_RECUSA com o segredo de TESTE da Cloudflare que sempre falha (documentação do Turnstile)." >&2
  exit 2
fi

voltar_ao_normal() {
  echo "== voltando o Auth ao segredo normal =="
  npx supabase stop >/dev/null
  # Sem a variável no ambiente, o `supabase start` lê o segredo normal do supabase/.env.
  env -u TURNSTILE_SECRET_AUTH npx supabase start >/dev/null
}
trap voltar_ao_normal EXIT

echo "== reiniciando o Auth com o segredo que sempre recusa =="
npx supabase stop >/dev/null
TURNSTILE_SECRET_AUTH="$TURNSTILE_SECRET_RECUSA" npx supabase start >/dev/null
npx vitest run --config vitest.captcha-recusado.config.ts
