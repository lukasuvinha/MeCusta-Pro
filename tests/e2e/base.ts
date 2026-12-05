// Base dos testes de navegador (Playwright): o `test` de todos os specs, com um IP próprio por teste.
//
// Por quê: o app limita 20 POSTs por minuto por IP e conta falhas por IP e por e-mail (plano 03-04). Os 6 projetos do
// Playwright rodam em paralelo e todos chegariam ao servidor vindos de 127.0.0.1: contariam como UM só visitante e um
// travaria o outro (429, desafio forçado, espera). Cada teste manda `CF-Connecting-IP` com um IPv6 de documentação
// (2001:db8::/32, RFC 3849) aleatório, como a Cloudflare faria na nuvem.
//
// O cabeçalho só vai nos pedidos para o PRÓPRIO app (`context.route` filtrado por origem): `extraHTTPHeaders` o mandaria
// também à Cloudflare (Turnstile), e um cabeçalho personalizado em pedido de outra origem dispara pré-verificação CORS.
import { randomBytes } from 'node:crypto';
import { test as base } from '@playwright/test';

export { expect } from '@playwright/test';

const hex4 = () => randomBytes(2).toString('hex');

export const test = base.extend<{ ipDoTeste: string }>({
  ipDoTeste: [
    async ({ context, baseURL }, usar) => {
      const ip = `2001:db8:${hex4()}:${hex4()}::${hex4()}`;
      const origem = new URL(baseURL ?? 'http://127.0.0.1').origin;
      await context.route(`${origem}/**`, (rota) => rota.continue({ headers: { ...rota.request().headers(), 'cf-connecting-ip': ip } }));
      await usar(ip);
    },
    { auto: true },
  ],
});
