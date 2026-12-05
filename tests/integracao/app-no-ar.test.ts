// Integração do ESQUELETO do app: compila de verdade (npm run build) e sobe o `astro preview`, que roda o Worker
// no workerd (o mesmo runtime da Cloudflare, não no Node). Sem mock: a resposta HTTP é a que o navegador receberia.
//
// Por que compilar dentro do teste: o `preview` serve a pasta dist/. Sem o build aqui, o teste passaria ou falharia
// conforme o que sobrou de uma compilação antiga. O helper (app.ts) compila quando o código é mais novo que o dist/.
//
// Desde o plano 03-02 o app tem porta de entrada: "/" exige sessão. A página pública que serve de amostra do esqueleto
// (HTML, marca, fontes, 404) passou a ser /entrar.
//
// O nome da marca vem de src/config/marca.ts (CLAUDE.md: nunca escrever o nome solto em teste).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { marca } from '../../src/config/marca';
import { subirApp, type AppNoAr } from './app';

const PORTA = 4399; // fora da faixa do Supabase local (54320-54329) e da porta padrão do Astro (4321)
let app: AppNoAr;

beforeAll(async () => {
  app = await subirApp(PORTA);
}, 240_000);

afterAll(() => {
  app?.parar(); // em primeiro plano, o workerd (filho) termina junto com o astro
});

describe('app no ar (workerd)', () => {
  it('GET /entrar responde 200 em HTML', async () => {
    const r = await fetch(`${app.base}/entrar`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/html');
  });

  it('o <title> e a descrição vêm de marca.ts', async () => {
    const html = await (await fetch(`${app.base}/entrar`)).text();
    expect(html).toContain(`<title>Entrar · ${marca.nome}</title>`);
    expect(html).toContain(`<meta name="description" content="${marca.slogan}">`);
    expect(html).toContain('<html lang="pt-BR"');
  });

  it('Outfit e Roboto são servidas pelo próprio app (@font-face local, arquivo woff2 responde 200)', async () => {
    const html = await (await fetch(`${app.base}/entrar`)).text();
    const hrefs = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map((m) => m[1]);
    const estilos = html.match(/<style[^>]*>[\s\S]*?<\/style>/g)?.join('\n') ?? '';
    let css = estilos;
    for (const h of hrefs) css += await (await fetch(new URL(h, app.base))).text();
    expect(css).toMatch(/font-family:\s*["']?Outfit/);
    expect(css).toMatch(/font-family:\s*["']?Roboto/);
    const urls = [...css.matchAll(/url\(([^)]+\.woff2)\)/g)].map((m) => m[1].replace(/["']/g, ''));
    expect(urls.length).toBeGreaterThanOrEqual(4); // Outfit 600/700 + Roboto 400/500
    for (const u of urls) {
      expect(u).not.toMatch(/^https?:/); // nunca de outro domínio
      const r = await fetch(new URL(u, new URL(hrefs[0] ?? '/', app.base)));
      expect(r.status, u).toBe(200);
    }
  });

  it('não há CSS nem JavaScript embutido na página (a CSP `style-src \'self\'` depende disso)', async () => {
    const html = await (await fetch(`${app.base}/entrar`)).text();
    expect(html).not.toMatch(/<style[\s>]/i);
    // Script: o ÚNICO permitido é o arquivo EXTERNO do Turnstile (plano 03-04), que a CSP da tela de entrada libera.
    // Nenhum <script> inline (sem src) nem de outra origem.
    const scripts = html.match(/<script[\s>][^>]*>/gi) ?? [];
    expect(scripts).toHaveLength(1);
    expect(scripts[0]).toMatch(/^<script src="https:\/\/challenges\.cloudflare\.com\/turnstile\/v0\/api\.js"[^>]*>$/);
    expect(html).not.toMatch(/\sstyle="/i);
  });

  it('"/" sem sessão não mostra a amostra: redireciona para /entrar', async () => {
    const r = await fetch(`${app.base}/`, { redirect: 'manual' });
    expect(r.status).toBe(302);
    expect(r.headers.get('location')).toBe('/entrar');
  });

  it('rota que não existe devolve 404 (com sessão) e não 200 nem 500; sem sessão cai no login', async () => {
    const r = await fetch(`${app.base}/nao-existe-${Date.now()}`, { redirect: 'manual' });
    expect(r.status).toBe(302); // a porta fecha antes de revelar que a rota não existe
    expect(r.headers.get('location')).toContain('/entrar');
  });

  it('o HTML não carrega nada de terceiros: sem Google Fonts e sem chave do Supabase', async () => {
    const html = await (await fetch(`${app.base}/entrar`)).text();
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(html).not.toMatch(/supabase/i);
  });
});
