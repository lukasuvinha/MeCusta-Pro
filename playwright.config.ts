// Playwright: testes de navegador (E2E). A pirâmide do projeto (CLAUDE.md) coloca o E2E no topo: poucos e lentos.
//
// 6 projetos = 3 larguras x 2 temas. As larguras seguem os pontos de quebra do design system:
//   390  = celular (barra inferior)       768 = trilho lateral (600-1199)       1366 = PC (menu lateral aberto)
// O tema é simulado com `colorScheme`, que muda o `prefers-color-scheme` do navegador (é o que tokens.css lê).
import { defineConfig } from '@playwright/test';

const PORTA = 4400; // diferente da 4399 do teste de integração do Vitest, para os dois poderem rodar juntos
const larguras = [
  { nome: '390', largura: 390, altura: 844 },
  { nome: '768', largura: 768, altura: 1024 },
  { nome: '1366', largura: 1366, altura: 768 },
] as const;
const temas = [
  { nome: 'claro', esquema: 'light' },
  { nome: 'escuro', esquema: 'dark' },
] as const;

export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: '**/*.spec.ts', // .spec.ts é do Playwright; os .test.ts são do Vitest
  fullyParallel: true,
  forbidOnly: !!process.env.CI, // um test.only esquecido não pode passar no CI
  retries: 0, // teste instável é bug a investigar, não a repetir
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  outputDir: 'test-results',
  // Cria a dona descartável no Supabase local (ver tests/e2e/preparar.ts) e a apaga no fim.
  globalSetup: './tests/e2e/preparar.ts',
  use: {
    baseURL: `http://127.0.0.1:${PORTA}`,
    trace: 'off', // trace grava página e rede inteiras (pode conter dado de teste); só liga com pedido
    screenshot: 'off',
    video: 'off',
    locale: 'pt-BR',
  },
  projects: larguras.flatMap((l) =>
    temas.map((t) => ({
      name: `${l.nome}-${t.nome}`,
      use: { browserName: 'chromium' as const, viewport: { width: l.largura, height: l.altura }, colorScheme: t.esquema },
    })),
  ),
  webServer: {
    // `--ignore-lock` mantém o preview em primeiro plano (o Playwright precisa do processo vivo): ver app-no-ar.test.ts.
    // Compila e serve no workerd, o mesmo runtime da nuvem (não o servidor de desenvolvimento).
    // `gerar-dev-vars` copia a URL e a chave `anon` do Supabase local para o `.dev.vars` (gitignored), de onde o Worker as lê.
    command: `node scripts/gerar-dev-vars.mjs && npm run build && node node_modules/astro/bin/astro.mjs preview --ignore-lock --host 127.0.0.1 --port ${PORTA}`,
    url: `http://127.0.0.1:${PORTA}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
