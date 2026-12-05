// E2E da proteção de login (Fase 3, plano 03-04), nos 6 projetos do Playwright (390/768/1366 px x claro/escuro).
//
// O que só o navegador mostra: o widget do Turnstile de verdade (script e iframe da Cloudflare) funcionando sob a CSP
// restrita da tela de entrada; o desafio aparecendo na 4ª falha; a espera e o link "Esqueci minha senha" depois da 6ª;
// e o layout (sem barra de rolagem horizontal, alvo de toque >= 44 px) com o widget visível em 390 px.
//
// Chave: a do ambiente é a de TESTE "sempre passa" da Cloudflare: o token chega sozinho (sem clique) e o Auth local, que
// usa o segredo de teste correspondente, aceita. O comportamento com a chave "força interação" (3x...FF, o widget pede
// um clique) NÃO é coberto aqui: exigiria subir o app com outra chave e clicar dentro do iframe da Cloudflare.
//
// Cada teste usa um IP próprio (base.ts) e um e-mail inexistente e aleatório: as falhas não atrapalham os outros testes
// que rodam em paralelo com a conta real do e2e. Precisa de rede até a Cloudflare.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { type Page } from '@playwright/test';
import { expect, test } from './base';

// O Turnstile monta o iframe dentro de um shadow root FECHADO: o Playwright não o alcança por seletor. O que dá para medir é
// a <div> que o contém (ela ganha altura quando o widget aparece) e a lista de frames da página.
const CONTAINER_DO_WIDGET = '.cf-turnstile';
const frameDoWidget = (page: Page) => page.frames().find((f) => f.url().startsWith('https://challenges.cloudflare.com'));

async function esperarToken(page: Page) {
  await expect(page.locator('input[name="cf-turnstile-response"]')).not.toHaveValue('', { timeout: 20_000 });
}

/** Uma tentativa de entrar com senha errada: espera o token e envia. */
async function errar(page: Page, email: string) {
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill('senha-errada-123');
  await esperarToken(page);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

/** Mensagens de CSP no console: a política restrita da tela de entrada tem que bastar para o widget inteiro. */
function vigiarCsp(page: Page): string[] {
  const violacoes: string[] = [];
  page.on('console', (m) => {
    if (/content security policy|violates the following/i.test(m.text())) violacoes.push(m.text());
  });
  return violacoes;
}

async function capturar(page: Page, nome: string, projeto: string, dir: string) {
  mkdirSync(dir, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(dir, `${nome}-${projeto}.png`), fullPage: true });
}

test.describe('proteção de login no navegador', () => {
  test('1ª visita: o widget roda em modo discreto (nenhum desafio visível), o token chega sozinho e a CSP não bloqueia nada', async ({ page }, info) => {
    const csp = vigiarCsp(page);
    await page.goto('/entrar');
    await esperarToken(page);
    await expect(page.getByText('Confirme que você não é um robô')).toHaveCount(0);
    // interaction-only: com a chave "sempre passa" o widget roda escondido e o container não ocupa espaço na tela.
    expect(frameDoWidget(page), 'o iframe da Cloudflare deveria ter carregado (a CSP libera o domínio)').toBeDefined();
    const caixa = await page.locator(CONTAINER_DO_WIDGET).boundingBox();
    expect(caixa === null || caixa.height < 5, 'o widget não pode aparecer na 1ª visita').toBe(true);
    expect(csp, 'a CSP da tela de entrada bloqueou algo do widget').toEqual([]);
    const { rolagem, janela } = await page.evaluate(() => ({ rolagem: document.documentElement.scrollWidth, janela: window.innerWidth }));
    expect(rolagem).toBeLessThanOrEqual(janela);
    await capturar(page, 'entrada-discreta', info.project.name, process.env.CAPTURAS_DIR ?? info.outputDir);
  });

  test('4ª falha: o desafio fica VISÍVEL e cabe na tela; 6ª: espera dita em linguagem simples e link "Esqueci minha senha"', async ({ page }, info) => {
    test.setTimeout(150_000);
    const csp = vigiarCsp(page);
    const dir = process.env.CAPTURAS_DIR ?? info.outputDir;
    const email = `ninguem-${Date.now()}-${Math.random().toString(36).slice(2)}@exemplo.test`;
    await page.goto('/entrar');

    for (let n = 1; n <= 3; n++) {
      await errar(page, email);
      await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');
      await expect(page.getByText('Confirme que você não é um robô')).toHaveCount(0);
    }

    await errar(page, email); // 4ª falha: a página que volta já traz o desafio
    await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');
    await expect(page.getByText('Confirme que você não é um robô para continuar.')).toBeVisible();
    await expect(page.locator(CONTAINER_DO_WIDGET)).toBeVisible();
    await expect.poll(async () => (await page.locator(CONTAINER_DO_WIDGET).boundingBox())?.height ?? 0, { timeout: 20_000 }).toBeGreaterThan(40);
    expect(frameDoWidget(page), 'o iframe do desafio visível').toBeDefined();
    const caixa = await page.locator(CONTAINER_DO_WIDGET).boundingBox();
    expect(caixa?.width ?? 0, 'o widget cabe na largura da tela').toBeLessThanOrEqual(page.viewportSize()?.width ?? 0);
    const { rolagem, janela } = await page.evaluate(() => ({ rolagem: document.documentElement.scrollWidth, janela: window.innerWidth }));
    expect(rolagem, 'o widget visível não pode gerar barra de rolagem horizontal').toBeLessThanOrEqual(janela);
    await esperarToken(page);
    await capturar(page, 'entrada-desafio', info.project.name, dir);

    await errar(page, email); // 5ª: ainda sem espera
    await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');
    await errar(page, email); // 6ª: começa a espera
    const alerta = page.getByRole('alert');
    await expect(alerta).toContainText('E-mail ou senha incorretos.');
    await expect(alerta).toContainText(/tente de novo em \d+ s\./);
    const esqueci = page.getByRole('link', { name: 'Esqueci minha senha' });
    await expect(esqueci).toBeVisible();
    expect((await esqueci.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    await esperarToken(page); // a captura mostra o widget já resolvido
    await capturar(page, 'entrada-espera', info.project.name, dir);

    await errar(page, email); // 7ª, durante a espera: o servidor nem tenta
    await expect(page.getByRole('alert')).toHaveText(/^Por segurança, tente de novo em \d+ s\.$/);
    expect(csp, 'a CSP bloqueou algo durante o fluxo').toEqual([]);
  });
});
