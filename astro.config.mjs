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

  // CSRF (Cross-Site Request Forgery): outro site faz o navegador da dona enviar um POST ao app. A conferência é do
  // NOSSO middleware (src/middleware.ts, lib/seguranca/origem.ts): vale para qualquer content-type (a do Astro só olha
  // formulários) e a recusa 403 também leva os cabeçalhos de segurança (a do Astro responde antes do middleware, sem eles).
  // Por isso a embutida fica desligada: uma só conferência, testada em tests/integracao/sessao.test.ts.
  security: {
    checkOrigin: false,
    // CSP com hash para as ilhas Svelte (plano 03-07): o Astro calcula, no build, o SHA-256 dos <script> e <style> inline
    // que ele mesmo escreve para hidratar uma ilha e os devolve no cabeçalho Content-Security-Policy. O middleware lê só
    // esses hashes e os junta à política do app (src/lib/seguranca/cabecalhos.ts), que segue sem 'unsafe-inline'.
    csp: true,
  },

  build: {
    // 'never': todo CSS vai para arquivo .css e nenhum <style> inline entra na página. É o que permite a CSP com
    // `style-src 'self'` (sem 'unsafe-inline'): um <style> injetado por um XSS fica sem efeito.
    inlineStylesheets: 'never',
  },
});
