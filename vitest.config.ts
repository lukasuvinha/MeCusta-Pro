import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Dois projetos: o padrão (tudo menos o que renderiza componente .astro) e o "astro" (Container API, ver o arquivo).
    projects: [
      {
        test: {
          name: 'padrao',
          include: ['tests/**/*.test.ts'],
          // O teste de XSS na saída roda no projeto "astro" (precisa compilar .astro); aqui ele ficaria sem o plugin.
          exclude: ['**/node_modules/**', 'tests/integracao/xss-saida.test.ts'],
          // Os testes de integração falam com o MESMO banco local: rodar arquivos em paralelo poderia
          // misturar dados entre eles. Um arquivo por vez; dentro do arquivo, ordem declarada.
          fileParallelism: false,
          testTimeout: 20_000,
          hookTimeout: 60_000,
        },
      },
      './vitest.astro.config.ts',
    ],
    coverage: {
      provider: 'v8',
      // Cobertura do CÓDIGO do projeto (scripts/ e, nas próximas fases, src/), não dos próprios testes.
      include: ['scripts/**/*.mjs', 'src/**/*.ts'],
      reporter: ['text', 'json-summary'],
    },
  },
});
