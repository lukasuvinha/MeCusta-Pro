// E2E da página de amostra (esqueleto da Fase 3), rodando nos 6 projetos do Playwright:
// 390 / 768 / 1366 px  x  claro / escuro. Cada teste vale para todos; o projeto diz o viewport e o esquema de cor.
//
// O que prova: o tema do SISTEMA (prefers-color-scheme) troca as cores pelos tokens; a página não vaza barra de
// rolagem horizontal em nenhuma largura; o teclado enxerga o foco; a marca vem de marca.ts.
import { readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { marca } from '../../src/config/marca';

const tokens = JSON.parse(readFileSync('Claude-Outputs/design-system/tokens.json', 'utf8'));
const hexParaRgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
const cor = (nome: string, tema: 'light' | 'dark'): string =>
  hexParaRgb(tokens.color.tokens.find((t: { name: string }) => t.name === nome).value[tema]);

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('mostra a marca (via marca.ts) e usa o fundo do tema ativo', async ({ page }, info) => {
  await expect(page).toHaveTitle(marca.nome);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(marca.nome);
  const tema = (info.project.use.colorScheme ?? 'light') as 'light' | 'dark';
  const fundo = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(fundo).toBe(cor('sf', tema));
  const texto = await page.evaluate(() => getComputedStyle(document.body).color);
  expect(texto).toBe(cor('on-sf', tema));
});

test('não há barra de rolagem horizontal em nenhuma largura', async ({ page }) => {
  const { rolagem, janela } = await page.evaluate(() => ({
    rolagem: document.documentElement.scrollWidth,
    janela: window.innerWidth,
  }));
  expect(rolagem).toBeLessThanOrEqual(janela);
});

test('a fonte de títulos e a de texto são as hospedadas (Outfit e Roboto carregam)', async ({ page }) => {
  await page.evaluate(() => document.fonts.ready);
  const carregadas = await page.evaluate(() =>
    [...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll('"', '')),
  );
  expect(carregadas).toContain('Outfit');
  expect(carregadas).toContain('Roboto');
});

test('foco por teclado aparece com anel de 2px na cor de ação, e o botão tem alvo de toque >= 44px', async ({ page }, info) => {
  const tema = (info.project.use.colorScheme ?? 'light') as 'light' | 'dark';
  const botao = page.getByRole('link', { name: 'Ação principal' });
  const caixa = await botao.boundingBox();
  expect(caixa?.height ?? 0).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Tab');
  await expect(botao).toBeFocused();
  const anel = await botao.evaluate((el) => {
    const s = getComputedStyle(el);
    return { cor: s.outlineColor, largura: s.outlineWidth, estilo: s.outlineStyle };
  });
  expect(anel).toEqual({ cor: cor('cta', tema), largura: '2px', estilo: 'solid' });
});

test('captura de tela da amostra (CAPTURAS_DIR define onde salvar)', async ({ page }, info) => {
  await page.evaluate(() => document.fonts.ready);
  const dir = process.env.CAPTURAS_DIR ?? info.outputDir;
  mkdirSync(dir, { recursive: true });
  await page.screenshot({ path: join(dir, `amostra-${info.project.name}.png`), fullPage: true });
});
