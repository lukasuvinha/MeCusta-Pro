import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Os testes de integração falam com o MESMO banco local: rodar arquivos em paralelo poderia
    // misturar dados entre eles. Um arquivo por vez; dentro do arquivo, ordem declarada.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
    coverage: {
      provider: 'v8',
      // Cobertura do CÓDIGO do projeto (scripts/ e, nas próximas fases, src/), não dos próprios testes.
      include: ['scripts/**/*.mjs', 'src/**/*.ts'],
      reporter: ['text', 'json-summary'],
    },
  },
});
