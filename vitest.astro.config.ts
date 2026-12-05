// Projeto "astro" do Vitest: testes que RENDERIZAM componentes .astro com a Container API do Astro (tests/integracao/xss-saida.test.ts).
// Precisam do plugin do Astro para compilar os .astro dentro do Vitest, por isso têm configuração própria. Sem adaptador
// (`configFile: false`): a Container API só monta HTML, não precisa do Worker da Cloudflare.
import svelte from '@astrojs/svelte';
import { getViteConfig } from 'astro/config';

export default getViteConfig(
  {
    test: {
      name: 'astro',
      include: ['tests/integracao/xss-saida.test.ts'],
      fileParallelism: false,
      testTimeout: 30_000,
      hookTimeout: 60_000,
    },
  },
  { configFile: false, integrations: [svelte()], output: 'server' },
);
