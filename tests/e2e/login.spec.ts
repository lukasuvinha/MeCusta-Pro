// E2E da entrada e da sessão (Fase 3, plano 02), nos 6 projetos do Playwright: 390 / 768 / 1366 px x claro / escuro.
//
// O que só o navegador mostra (a pirâmide do projeto reserva o E2E para isso): o cookie é HttpOnly de verdade (o
// JavaScript da página não o enxerga), o navegador não faz NENHUMA requisição ao Supabase (B1), a CSP não bloqueia o
// CSS nem as fontes do próprio app, o foco aparece no teclado, o layout cabe em 390 px e a tela troca de tema.
// As regras de servidor (CSRF, redirect aberto, revogação do refresh token) estão em tests/integracao/sessao.test.ts.
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Page } from '@playwright/test';
import { expect, test } from './base';
import { marca } from '../../src/config/marca';
import { statusLocal } from '../integracao/ambiente';

const tokens = JSON.parse(readFileSync('Claude-Outputs/design-system/tokens.json', 'utf8'));
const hexParaRgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
const cor = (nome: string, tema: 'light' | 'dark'): string =>
  hexParaRgb(tokens.color.tokens.find((t: { name: string }) => t.name === nome).value[tema]);
const temaDe = (info: { project: { use: { colorScheme?: string | null } } }) =>
  (info.project.use.colorScheme ?? 'light') as 'light' | 'dark';

const email = () => process.env.E2E_EMAIL ?? '';
const senha = () => process.env.E2E_SENHA ?? '';
const confeitaria = () => process.env.E2E_CONFEITARIA ?? '';

/**
 * Espera o widget do Turnstile entregar o token (campo `cf-turnstile-response`). Com a chave de teste "sempre passa" ele
 * chega sozinho em 1 ou 2 segundos; sem esperar, o envio sairia sem token e o servidor o recusaria (de propósito).
 */
async function esperarToken(page: Page) {
  await expect(page.locator('input[name="cf-turnstile-response"]')).not.toHaveValue('', { timeout: 20_000 });
}

/** Preenche e envia o formulário de entrada (esperando o token do CAPTCHA antes de clicar). */
async function preencherEEnviar(page: Page, emailDigitado: string, senhaDigitada: string) {
  await page.getByLabel('E-mail').fill(emailDigitado);
  await page.getByLabel('Senha').fill(senhaDigitada);
  await esperarToken(page);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function entrar(page: Page) {
  await page.goto('/entrar');
  await preencherEEnviar(page, email(), senha());
  await expect(page).toHaveURL(/\/$/);
}

/** Mensagens de CSP no console do navegador: se o CSS, a fonte ou um script do app fosse bloqueado, aparece aqui. */
function vigiarCsp(page: Page): string[] {
  const violacoes: string[] = [];
  page.on('console', (m) => {
    if (/content security policy|violates the following/i.test(m.text())) violacoes.push(m.text());
  });
  return violacoes;
}

test.describe('tela de entrada', () => {
  test('mostra a marca (via marca.ts), usa o fundo e o texto do tema ativo e carrega Outfit e Roboto', async ({ page }, info) => {
    const csp = vigiarCsp(page);
    await page.goto('/entrar');
    await expect(page).toHaveTitle(`Entrar · ${marca.nome}`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(marca.nome);
    const tema = temaDe(info);
    const { fundo, texto } = await page.evaluate(() => ({
      fundo: getComputedStyle(document.body).backgroundColor,
      texto: getComputedStyle(document.body).color,
    }));
    expect(fundo).toBe(cor('sf', tema));
    expect(texto).toBe(cor('on-sf', tema));
    await page.evaluate(() => document.fonts.ready);
    const carregadas = await page.evaluate(() =>
      [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('"', '')),
    );
    expect(carregadas).toContain('Outfit');
    expect(carregadas).toContain('Roboto');
    expect(csp, 'a CSP bloqueou algo do próprio app').toEqual([]);
  });

  test('não vaza barra de rolagem horizontal em nenhuma largura', async ({ page }) => {
    await page.goto('/entrar');
    const { rolagem, janela } = await page.evaluate(() => ({
      rolagem: document.documentElement.scrollWidth,
      janela: window.innerWidth,
    }));
    expect(rolagem).toBeLessThanOrEqual(janela);
  });

  test('todo campo tem rótulo, alvo de toque >= 44px e foco visível por teclado (anel de 2px na cor de ação)', async ({ page }, info) => {
    await page.goto('/entrar');
    const tema = temaDe(info);
    for (const nome of ['E-mail', 'Senha']) {
      const campo = page.getByLabel(nome); // getByLabel só acha se o <label for> estiver ligado ao <input>
      const caixa = await campo.boundingBox();
      expect(caixa?.height ?? 0, `altura do campo ${nome}`).toBeGreaterThanOrEqual(44);
    }
    const botao = page.getByRole('button', { name: 'Entrar' });
    expect((await botao.boundingBox())?.height ?? 0).toBeGreaterThanOrEqual(44);
    for (const alvo of [page.getByLabel('E-mail'), page.getByLabel('Senha'), botao]) {
      await page.keyboard.press('Tab');
      await expect(alvo).toBeFocused();
      const anel = await alvo.evaluate((el) => {
        const s = getComputedStyle(el);
        return { cor: s.outlineColor, largura: s.outlineWidth, estilo: s.outlineStyle };
      });
      expect(anel).toEqual({ cor: cor('cta', tema), largura: '2px', estilo: 'solid' });
    }
  });

  test('senha errada: mensagem genérica no lugar, nenhum cookie de sessão, senha não volta no campo', async ({ page, context }) => {
    await page.goto('/entrar');
    // E-mail que não existe: os 6 projetos rodam juntos e dividem a conta do e2e; falhas na conta real somariam no mesmo
    // contador de e-mail e travariam o login dos outros. A resposta é idêntica (sem enumeração), então o teste vale igual.
    await preencherEEnviar(page, `ninguem-${Date.now()}-${Math.random().toString(36).slice(2)}@exemplo.test`, `${senha()}x`);
    await expect(page.getByRole('alert')).toHaveText('E-mail ou senha incorretos.');
    await expect(page).toHaveURL(/\/entrar$/);
    await expect(page.getByLabel('Senha')).toHaveValue('');
    expect((await context.cookies()).filter((c) => c.name.startsWith('sb-'))).toEqual([]);
  });
});

test.describe('sessão', () => {
  test('sem sessão, uma página interna manda para /entrar e, depois do login, volta para ela', async ({ page }) => {
    await page.goto('/vendas');
    await expect(page).toHaveURL(/\/entrar\?volta=%2Fvendas$/);
    await preencherEEnviar(page, email(), senha());
    await expect(page).toHaveURL(/\/vendas$/);
  });

  test('login certo: abre "/" com o nome da confeitaria e o cookie é HttpOnly (o JavaScript da página não o vê)', async ({
    page,
    context,
  }) => {
    const csp = vigiarCsp(page);
    await entrar(page);
    // Desde o 03-07 o nome da confeitaria fica na barra do topo (banner); o <h1> da página é o título da página ("Início").
    await expect(page.getByRole('banner')).toContainText(confeitaria());
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Início');
    // O Playwright enxerga o cookie por fora do JavaScript da página; os atributos têm que ser os do plano.
    const sessao = (await context.cookies()).filter((c) => /^sb-.+-auth-token/.test(c.name));
    expect(sessao.length).toBeGreaterThan(0);
    for (const c of sessao) {
      expect(c.httpOnly).toBe(true);
      expect(c.sameSite).toBe('Lax');
    }
    // E o JavaScript da página, de dentro, não enxerga nenhum.
    const doJs = await page.evaluate(() => document.cookie);
    expect(doJs).not.toMatch(/sb-/);
    expect(csp).toEqual([]);
  });

  test('B1: o navegador não faz nenhuma requisição ao Supabase e só fala com o próprio app (entrar, ver, sair)', async ({ page, baseURL }) => {
    const apiDoSupabase = new URL(statusLocal().API_URL).origin;
    const origemDoApp = new URL(baseURL ?? '').origin;
    const requisicoes: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith('data:')) requisicoes.push(r.url());
    });
    await entrar(page);
    await page.evaluate(() => document.fonts.ready);
    await page.goto('/configuracoes'); // "Sair" mora em Configurações (03-07)
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/entrar$/);

    expect(requisicoes.length).toBeGreaterThan(0);
    expect(requisicoes.filter((u) => u.startsWith(apiDoSupabase))).toEqual([]);
    // A ÚNICA origem externa permitida é a do CAPTCHA (tela de entrada, plano 03-04): a mesma que a CSP libera.
    expect(
      requisicoes.filter((u) => ![origemDoApp, 'https://challenges.cloudflare.com'].includes(new URL(u).origin)),
      'requisição para fora do app e da Cloudflare',
    ).toEqual([]);
  });

  test('logout: apaga o cookie e as páginas voltam a pedir login (inclusive pelo botão "voltar")', async ({ page, context }) => {
    await entrar(page);
    await page.goto('/configuracoes'); // "Sair" mora em Configurações (03-07)
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/entrar$/);
    expect((await context.cookies()).filter((c) => /^sb-.+-auth-token/.test(c.name))).toEqual([]);
    await page.goBack(); // a página "/" tem Cache-Control: no-store, então o navegador pergunta ao servidor de novo
    await expect(page).toHaveURL(/\/entrar/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/entrar$/);
  });
});

test.describe('capturas', () => {
  test('captura de tela de /entrar e da página inicial (CAPTURAS_DIR define onde salvar)', async ({ page }, info) => {
    const dir = process.env.CAPTURAS_DIR ?? info.outputDir;
    mkdirSync(dir, { recursive: true });
    await page.goto('/entrar');
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(dir, `entrar-${info.project.name}.png`), fullPage: true });
    await entrar(page);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(dir, `inicio-${info.project.name}.png`), fullPage: true });
  });
});
