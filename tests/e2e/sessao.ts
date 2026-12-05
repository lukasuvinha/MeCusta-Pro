// Ajudantes de sessão para os specs do Playwright que precisam da dona logada (navegação, visual, acessibilidade).
// Os specs mais antigos (login, mfa) têm cópias próprias destes ajudantes; juntar tudo aqui fica para uma limpeza futura.
import { readFileSync } from 'node:fs';
import { type Page } from '@playwright/test';
import { expect } from './base';

const tokens = JSON.parse(readFileSync('Claude-Outputs/design-system/tokens.json', 'utf8'));
const hexParaRgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};

/** Cor de um token do design system (tokens.json) no tema pedido, no formato que o navegador devolve (rgb). */
export const corDoToken = (nome: string, tema: 'light' | 'dark'): string =>
  hexParaRgb(tokens.color.tokens.find((t: { name: string }) => t.name === nome).value[tema]);

export const temaDe = (info: { project: { use: { colorScheme?: string | null } } }) =>
  (info.project.use.colorScheme ?? 'light') as 'light' | 'dark';

/** Entra com a dona descartável criada em preparar.ts (espera o token do Turnstile de teste antes de enviar). */
export async function entrar(page: Page, destino = '/') {
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(process.env.E2E_EMAIL ?? '');
  await page.getByLabel('Senha').fill(process.env.E2E_SENHA ?? '');
  await expect(page.locator('input[name="cf-turnstile-response"]')).not.toHaveValue('', { timeout: 20_000 });
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page).toHaveURL(/\/$/);
  // Espera a página (e o CSS dela) terminar de carregar: antes disso, o "visível" do Playwright pode ver as 3 navegações.
  await page.waitForLoadState('load');
  if (destino !== '/') await page.goto(destino);
}

/** Mensagens de CSP no console: se algo do app (CSS, fonte, script de ilha) for bloqueado, aparece aqui. */
export function vigiarCsp(page: Page): string[] {
  const violacoes: string[] = [];
  page.on('console', (m) => {
    if (/content security policy|violates the following/i.test(m.text())) violacoes.push(m.text());
  });
  return violacoes;
}

/** Espera as fontes carregarem: sem isso a captura sai com a fonte reserva e muda de pixel a cada rodada. */
export async function esperarFontes(page: Page) {
  await page.evaluate(() => document.fonts.ready);
}
