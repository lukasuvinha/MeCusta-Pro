import { defineConfig } from 'vitest/config';

// A1/A2 da auditoria 022 (Fase 3.1, plano 07): o teste de ponta a ponta "CAPTCHA recusado não conta". Só vale com o Auth
// reiniciado no segredo de teste da Cloudflare que SEMPRE RECUSA o token, por isso fica fora do `npm test` (vitest.config.ts)
// e roda por `npm run test:captcha-recusado` (local) ou pelo passo próprio do job `testes` no CI. Se rodar com o Auth
// normal, ele falha explicando o porquê (não pula em silêncio).
export default defineConfig({
  test: {
    include: ['tests/captcha-recusado/**/*.test.ts'],
    fileParallelism: false,
    testTimeout: 120_000,
    hookTimeout: 240_000,
  },
});
