// E2E do tema e da primeira ilha Svelte (Fase 3, plano 03-07), nos 6 projetos.
//
// O que só o navegador prova: a ilha HIDRATA (o clique troca o tema; antes da correção da CSP, os <script>/<style> inline do
// Astro eram bloqueados e a ilha ficava morta), NENHUMA violação de CSP aparece no console, o cookie `tema` é gravado, a
// escolha sobrevive ao recarregar (o servidor já escreve o data-theme), a View Transition roda uma por vez e some com
// prefers-reduced-motion.
import { expect, test } from './base';
import { corDoToken, entrar, esperarFontes, temaDe, vigiarCsp } from './sessao';

const aplicado = (page: import('@playwright/test').Page) => page.evaluate(() => document.documentElement.getAttribute('data-theme'));
const fundo = (page: import('@playwright/test').Page) => page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.describe('tema (a ilha SeletorTema)', () => {
  test('a ilha hidrata: clicar em Escuro troca o tema na hora, grava o cookie e não gera violação de CSP', async ({ page, context }, info) => {
    const csp = vigiarCsp(page);
    await entrar(page, '/configuracoes');
    const ilha = page.locator('astro-island');
    await expect(ilha).toHaveCount(1);
    // "ssr" some do <astro-island> quando a hidratação termina: é a prova de que o JavaScript da ilha rodou.
    await expect(ilha).not.toHaveAttribute('ssr', /.*/);

    await page.getByRole('radio', { name: 'Escuro' }).check();
    await expect.poll(() => aplicado(page)).toBe('dark');
    expect(await fundo(page)).toBe(corDoToken('sf', 'dark'));
    const cookie = (await context.cookies()).find((c) => c.name === 'tema');
    expect(cookie?.value).toBe('escuro');
    expect(cookie?.sameSite).toBe('Lax');

    await page.getByRole('radio', { name: 'Claro' }).check();
    await expect.poll(() => aplicado(page)).toBe('light');
    await expect.poll(() => fundo(page)).toBe(corDoToken('sf', 'light'));

    await page.getByRole('radio', { name: 'Sistema' }).check();
    await expect.poll(() => aplicado(page)).toBeNull();
    expect((await context.cookies()).find((c) => c.name === 'tema')?.value).toBe('sistema');
    // "Sistema" volta a seguir o aparelho: o tema do projeto (colorScheme) manda de novo.
    await expect.poll(() => fundo(page)).toBe(corDoToken('sf', temaDe(info)));
    expect(csp, 'violação de CSP no console (a ilha ou o CSS foi bloqueado)').toEqual([]);
  });

  test('a escolha sobrevive ao recarregar e vale em todas as páginas: o servidor já escreve o data-theme (sem piscar)', async ({ page }) => {
    await entrar(page, '/configuracoes');
    await page.getByRole('radio', { name: 'Escuro' }).check();
    await expect.poll(() => aplicado(page)).toBe('dark');
    // O HTML cru que o servidor devolve já traz o atributo: nada de depender de JavaScript para acertar o tema.
    const bruto = await (await page.request.get('/vendas')).text();
    expect(bruto).toMatch(/<html[^>]*data-theme="dark"/);
    await page.goto('/vendas');
    expect(await aplicado(page)).toBe('dark');
    expect(await fundo(page)).toBe(corDoToken('sf', 'dark'));
    await page.goto('/configuracoes');
    await expect(page.getByRole('radio', { name: 'Escuro' })).toBeChecked();
  });

  test('o tema escolhido vale até na tela de entrada (sem sessão)', async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'tema', value: 'escuro', url: baseURL ?? '' }]);
    await page.goto('/entrar');
    expect(await aplicado(page)).toBe('dark');
    expect(await fundo(page)).toBe(corDoToken('sf', 'dark'));
  });

  test('cookie com valor hostil é ignorado: a página segue o sistema', async ({ page, context, baseURL }, info) => {
    await context.addCookies([{ name: 'tema', value: 'escuro"onload="alert(1)', url: baseURL ?? '' }]);
    await page.goto('/entrar');
    expect(await aplicado(page)).toBeNull();
    expect(await fundo(page)).toBe(corDoToken('sf', temaDe(info)));
  });

  test('teclado: as setas trocam a opção do seletor e o tema acompanha', async ({ page }) => {
    await entrar(page, '/configuracoes');
    await expect(page.locator('astro-island')).not.toHaveAttribute('ssr', /.*/);
    await page.getByRole('radio', { name: 'Sistema' }).focus();
    await page.keyboard.press('ArrowRight'); // Sistema -> Claro
    await expect(page.getByRole('radio', { name: 'Claro' })).toBeChecked();
    await expect.poll(() => aplicado(page)).toBe('light');
    await page.keyboard.press('ArrowRight'); // Claro -> Escuro
    await expect.poll(() => aplicado(page)).toBe('dark');
  });

  test('uma View Transition por vez: dois cliques seguidos não disparam duas transições ao mesmo tempo', async ({ page }) => {
    await entrar(page, '/configuracoes');
    await expect(page.locator('astro-island')).not.toHaveAttribute('ssr', /.*/);
    // Conta quantas transições começam e quantas estavam rodando quando a nova começou (o init script do Playwright não
    // passa pela CSP da página).
    await page.evaluate(() => {
      const w = window as unknown as { __vt: { iniciadas: number; sobrepostas: number; rodando: number } };
      w.__vt = { iniciadas: 0, sobrepostas: 0, rodando: 0 };
      const original = document.startViewTransition?.bind(document);
      if (!original) return;
      document.startViewTransition = ((cb: () => void) => {
        w.__vt.iniciadas++;
        if (w.__vt.rodando > 0) w.__vt.sobrepostas++;
        w.__vt.rodando++;
        const t = original(cb);
        t.finished.finally(() => w.__vt.rodando--);
        return t;
      }) as typeof document.startViewTransition;
    });
    await page.getByRole('radio', { name: 'Escuro' }).check();
    await page.getByRole('radio', { name: 'Claro' }).check(); // logo em seguida, com a primeira ainda rodando
    await expect.poll(() => aplicado(page)).toBe('light'); // o último clique vale, mesmo sem transição
    const vt = await page.evaluate(() => (window as unknown as { __vt: { sobrepostas: number } }).__vt);
    expect(vt.sobrepostas).toBe(0);
  });

  test('prefers-reduced-motion: a troca é imediata, sem View Transition', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await entrar(page, '/configuracoes');
    await expect(page.locator('astro-island')).not.toHaveAttribute('ssr', /.*/);
    await page.evaluate(() => {
      const w = window as unknown as { __vt: number };
      w.__vt = 0;
      const original = document.startViewTransition?.bind(document);
      if (original) document.startViewTransition = ((cb: () => void) => (w.__vt++, original(cb))) as typeof document.startViewTransition;
    });
    await page.getByRole('radio', { name: 'Escuro' }).check();
    await expect.poll(() => aplicado(page)).toBe('dark');
    expect(await page.evaluate(() => (window as unknown as { __vt: number }).__vt)).toBe(0);
  });

  test('a CSP continua sem unsafe-inline/unsafe-eval mesmo com a ilha (cabeçalho real da resposta)', async ({ page }) => {
    await entrar(page);
    const r = await page.request.get('/configuracoes');
    const csp = r.headers()['content-security-policy'] ?? '';
    expect(csp).not.toContain('unsafe-');
    expect(csp).toMatch(/script-src 'self' 'sha256-/);
    expect(csp).toMatch(/style-src 'self' 'sha256-/);
    await esperarFontes(page);
  });
});
