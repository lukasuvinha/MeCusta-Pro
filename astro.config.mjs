// Configuração do Astro: app renderizado no servidor (SSR) e publicado como Worker da Cloudflare.
import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';
import svelte from '@astrojs/svelte';

export default defineConfig({
  // 'server': toda página é montada a cada requisição, no Worker. A usuária está logada (cookie) e cada resposta
  // depende de quem ela é, então nada de página estática pré-gerada com dado de usuária.
  output: 'server',

  // Ilhas Svelte: o Astro entrega HTML pronto e só "hidrata" (liga o JavaScript) nos componentes Svelte que pedirem.
  integrations: [svelte()],

  adapter: cloudflare({
    // 'compile': imagens otimizadas na hora do build. Não usamos o binding de Imagens da Cloudflare
    // (seria mais um serviço para configurar e pagar sem necessidade nesta fase).
    imageService: 'compile',
  }),

  // Sessões do Astro guardam dados num KV da Cloudflare por padrão. Aqui a sessão da usuária é a do Supabase,
  // num cookie HttpOnly (Fase 3, plano 02): desligar evita criar um KV que ninguém usa.
  session: false,
});
