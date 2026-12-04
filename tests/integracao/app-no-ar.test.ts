// Integração do ESQUELETO do app: compila de verdade (npm run build) e sobe o `astro preview`, que roda o Worker
// no workerd (o mesmo runtime da Cloudflare, não no Node). Sem mock: a resposta HTTP é a que o navegador receberia.
//
// Por que compilar dentro do teste: o `preview` serve a pasta dist/. Sem o build aqui, o teste passaria ou falharia
// conforme o que sobrou de uma compilação antiga. Compilar custa alguns segundos e dá certeza.
//
// O nome da marca vem de src/config/marca.ts (CLAUDE.md: nunca escrever o nome solto em teste).
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { marca } from '../../src/config/marca';

const PORTA = 4399; // fora da faixa do Supabase local (54320-54329) e da porta padrão do Astro (4321)
const BASE = `http://127.0.0.1:${PORTA}`;
let servidor: ChildProcess | undefined;
let saida = '';

async function esperarNoAr(): Promise<void> {
  const limite = Date.now() + 40_000;
  while (Date.now() < limite) {
    try {
      const r = await fetch(`${BASE}/`);
      if (r.status > 0) return;
    } catch {
      /* ainda subindo */
    }
    await new Promise((ok) => setTimeout(ok, 300));
  }
  throw new Error(`astro preview não respondeu a tempo. Saída:\n${saida}`);
}

beforeAll(async () => {
  execFileSync('npm', ['run', 'build'], { stdio: 'pipe', timeout: 120_000 });
  // Node direto (e não `npx`): o npx é um processo intermediário, e matá-lo deixaria o astro e o workerd órfãos.
  // `--ignore-lock`: o Astro 7 detecta que roda sob um agente de IA e, por conta própria, joga o preview para segundo
  // plano (deixando o processo órfão e guardando um "lock" por projeto). Com a flag ele roda em primeiro plano, sem
  // lock: o comportamento é o mesmo na máquina do Lukas, no CI e aqui, e dois previews podem coexistir.
  servidor = spawn(process.execPath, ['node_modules/astro/bin/astro.mjs', 'preview', '--ignore-lock', '--host', '127.0.0.1', '--port', String(PORTA)], {
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  servidor.stdout?.on('data', (d) => (saida += d));
  servidor.stderr?.on('data', (d) => (saida += d));
  await esperarNoAr();
}, 180_000);

afterAll(() => {
  servidor?.kill('SIGTERM'); // em primeiro plano, o workerd (filho) termina junto com o astro
});

describe('app no ar (workerd)', () => {
  it('GET / responde 200 em HTML', async () => {
    const r = await fetch(`${BASE}/`);
    expect(r.status).toBe(200);
    expect(r.headers.get('content-type')).toContain('text/html');
  });

  it('o <title> e a descrição vêm de marca.ts', async () => {
    const html = await (await fetch(`${BASE}/`)).text();
    expect(html).toContain(`<title>${marca.nome}</title>`);
    expect(html).toContain(`<meta name="description" content="${marca.slogan}">`);
    expect(html).toContain('<html lang="pt-BR"');
  });

  it('Outfit e Roboto são servidas pelo próprio app (@font-face local, arquivo woff2 responde 200)', async () => {
    const html = await (await fetch(`${BASE}/`)).text();
    const hrefs = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map((m) => m[1]);
    const estilos = html.match(/<style[^>]*>[\s\S]*?<\/style>/g)?.join('\n') ?? '';
    let css = estilos;
    for (const h of hrefs) css += await (await fetch(new URL(h, BASE))).text();
    expect(css).toMatch(/font-family:\s*["']?Outfit/);
    expect(css).toMatch(/font-family:\s*["']?Roboto/);
    const urls = [...css.matchAll(/url\(([^)]+\.woff2)\)/g)].map((m) => m[1].replace(/["']/g, ''));
    expect(urls.length).toBeGreaterThanOrEqual(4); // Outfit 600/700 + Roboto 400/500
    for (const u of urls) {
      expect(u).not.toMatch(/^https?:/); // nunca de outro domínio
      const r = await fetch(new URL(u, new URL(hrefs[0] ?? '/', BASE)));
      expect(r.status, u).toBe(200);
    }
  });

  it('rota que não existe devolve 404, não 200 nem 500', async () => {
    const r = await fetch(`${BASE}/nao-existe-${Date.now()}`);
    expect(r.status).toBe(404);
  });

  it('o HTML não carrega nada de terceiros: sem Google Fonts e sem chave do Supabase', async () => {
    const html = await (await fetch(`${BASE}/`)).text();
    expect(html).not.toMatch(/fonts\.(googleapis|gstatic)\.com/);
    expect(html).not.toMatch(/supabase/i);
  });
});
