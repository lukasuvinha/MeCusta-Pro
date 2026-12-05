// E2E do MFA TOTP no navegador (Fase 3, plano 03-06), nos 6 projetos do Playwright: 390 / 768 / 1366 px x claro / escuro.
//
// O que só o navegador mostra: a dona ativando o app autenticador pela tela de Segurança (o QR code vira imagem de verdade, sem
// que a CSP estrita bloqueie nada), entrando de novo com a senha e sendo levada à tela do código, o cookie da sessão seguir
// HttpOnly depois de subir para aal2, o layout (rótulos, alvo de toque >= 44 px, foco visível, sem rolagem horizontal, QR com
// fundo branco nos dois temas) e o teclado.
// As regras de servidor e de banco (aal1 sem dados, escada de espera, segundo aparelho, remoção, redefinir senha) estão em
// tests/integracao/mfa.test.ts e supabase/tests/database/84_*.sql e 85_*.sql.
//
// Quem faz o papel do aplicativo autenticador é o gerador de código dos testes (RFC 6238), alimentado com o segredo que a própria
// tela mostra. O segredo nunca é impresso nem gravado em arquivo. Senhas aleatórias só em memória.
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Page } from '@playwright/test';
import { expect, test } from './base';
import { clienteAdmin, limpar } from '../integracao/ambiente';
import { codigoTotp } from '../integracao/totp';

const A = '00000000-0000-0000-0000-00000000000a';
const tokens = JSON.parse(readFileSync('Claude-Outputs/design-system/tokens.json', 'utf8'));
const hexParaRgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
const cor = (nome: string, tema: 'light' | 'dark'): string =>
  hexParaRgb(tokens.color.tokens.find((t: { name: string }) => t.name === nome).value[tema]);
const temaDe = (info: { project: { use: { colorScheme?: string | null } } }) => (info.project.use.colorScheme ?? 'light') as 'light' | 'dark';

const admin = clienteAdmin();
const criadas: { id: string }[] = [];

async function criarDona(): Promise<{ email: string; senha: string }> {
  const email = `e2e-mfa-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url');
  const r = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (r.error || !r.data.user) throw r.error ?? new Error('dona não criada');
  const vinculo = await admin.from('membro').insert({ confeitaria_id: A, user_id: r.data.user.id, papel: 'dona' });
  if (vinculo.error) throw vinculo.error;
  criadas.push({ id: r.data.user.id });
  return { email, senha };
}

test.afterEach(async () => {
  const passos: Parameters<typeof limpar>[0] = [];
  for (const { id } of criadas.splice(0)) {
    passos.push([
      'fatores TOTP da dona do teste',
      async () => {
        const lista = await admin.auth.admin.mfa.listFactors({ userId: id });
        for (const f of lista.data?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ userId: id, id: f.id });
        return { error: lista.error };
      },
    ]);
    passos.push(['vínculo da dona do teste', () => admin.from('membro').delete().eq('user_id', id)]);
    passos.push(['dona do teste', () => admin.auth.admin.deleteUser(id)]);
  }
  await limpar(passos);
});

async function esperarToken(page: Page) {
  await expect(page.locator('input[name="cf-turnstile-response"]')).not.toHaveValue('', { timeout: 20_000 });
}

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

/** Foco por teclado (anel de 2px na cor de ação) e alvo de toque de 44 px num controle. */
async function conferirControle(page: Page, alvo: ReturnType<Page['locator']>, tema: 'light' | 'dark', nome: string) {
  expect((await alvo.boundingBox())?.height ?? 0, `altura de ${nome}`).toBeGreaterThanOrEqual(44);
  await page.keyboard.press('Tab'); // entra no "modo teclado": só nele o navegador mostra o anel de foco
  await alvo.focus();
  const anel = await alvo.evaluate((el) => {
    const s = getComputedStyle(el);
    return { cor: s.outlineColor, largura: s.outlineWidth, estilo: s.outlineStyle };
  });
  expect(anel, `anel de foco de ${nome}`).toEqual({ cor: cor('cta', tema), largura: '2px', estilo: 'solid' });
}

async function semRolagemHorizontal(page: Page) {
  const { rolagem, janela } = await page.evaluate(() => ({ rolagem: document.documentElement.scrollWidth, janela: window.innerWidth }));
  expect(rolagem).toBeLessThanOrEqual(janela);
}

async function entrarComSenha(page: Page, email: string, senha: string) {
  await page.goto('/entrar');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(senha);
  await esperarToken(page);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

test.describe('MFA no navegador', () => {
  test('ponta a ponta: ativa pela tela de Segurança, sai, entra com a senha e digita o código', async ({ page, context }, info) => {
    test.setTimeout(120_000);
    const dir = process.env.CAPTURAS_DIR ?? info.outputDir;
    const tema = temaDe(info);
    const csp = vigiarCsp(page);
    const { email, senha } = await criarDona();

    // 1. entra só com a senha (ainda sem TOTP) e chega à tela de Segurança pelo atalho do início
    await entrarComSenha(page, email, senha);
    await expect(page).toHaveURL(/\/$/);
    await page.goto('/configuracoes'); // o atalho para a Segurança mora em Configurações (03-07)
    await page.getByRole('link', { name: 'Segurança da conta' }).click();
    await expect(page).toHaveURL(/\/configuracoes\/seguranca$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Segurança da conta');
    await expect(page.getByRole('heading', { level: 2, name: 'Estado: desligada' })).toBeVisible();
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(cor('sf', tema));
    const ativar = page.getByRole('button', { name: 'Ativar verificação em duas etapas' });
    await conferirControle(page, ativar, tema, 'botão ativar');
    await semRolagemHorizontal(page);
    await capturar(page, 'seguranca-desligada', info.project.name, dir);

    // 2. ativar: o QR vira imagem de verdade (decodificada, com tamanho) e o segredo aparece em texto
    await ativar.click();
    const qr = page.getByRole('img', { name: /QR code/ });
    await expect(qr).toBeVisible();
    expect(await qr.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0), 'o navegador decodificou o QR').toBe(true);
    expect(await qr.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/);
    // QR com fundo branco nos dois temas (leitor de QR lê preto sobre branco): o pixel do canto é branco.
    const canto = await qr.evaluate((img: HTMLImageElement) => {
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(img, 0, 0);
      return Array.from(ctx.getImageData(1, 1, 1, 1).data);
    });
    expect(canto).toEqual([255, 255, 255, 255]);
    const segredo = ((await page.locator('#segredo').textContent()) ?? '').replace(/\s/g, '');
    expect(segredo).toMatch(/^[A-Z2-7]{16,}$/);
    await semRolagemHorizontal(page);
    await capturar(page, 'seguranca-qr', info.project.name, dir);

    // 3. código errado: a tela explica, nada é ativado
    const certo = await codigoTotp(segredo);
    const validos = new Set([await codigoTotp(segredo, Date.now() - 30_000), certo, await codigoTotp(segredo, Date.now() + 30_000)]);
    const errado = ['000000', '000001'].find((c) => !validos.has(c))!;
    const campo = page.getByLabel('Código de 6 números');
    await conferirControle(page, campo, tema, 'campo do código');
    await campo.fill(errado);
    await page.getByRole('button', { name: 'Confirmar e ativar' }).click();
    await expect(page.getByRole('alert')).toContainText('Código incorreto');
    await expect(page.getByRole('heading', { level: 2, name: 'Estado: desligada' })).toBeVisible();
    await capturar(page, 'seguranca-codigo-errado', info.project.name, dir);

    // 4. código certo: ativa
    await page.getByLabel('Código de 6 números').fill(await codigoTotp(segredo));
    await page.getByRole('button', { name: 'Confirmar e ativar' }).click();
    await expect(page.getByRole('status')).toContainText('Verificação em duas etapas ativada');
    await expect(page.getByRole('heading', { level: 2, name: 'Estado: ligada' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Remover/ })).toBeVisible();
    await conferirControle(page, page.getByRole('button', { name: 'Adicionar aparelho de reserva' }), tema, 'botão do aparelho de reserva');
    await semRolagemHorizontal(page);
    await capturar(page, 'seguranca-ligada', info.project.name, dir);

    // 5. sai e entra só com a senha: cai na tela do código, e o resto do app não abre
    await page.goto('/configuracoes'); // "Sair" mora em Configurações (03-07)
    await page.getByRole('button', { name: 'Sair' }).click();
    await expect(page).toHaveURL(/\/entrar$/);
    await entrarComSenha(page, email, senha);
    await expect(page).toHaveURL(/\/entrar\/verificar$/);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Digite o código');
    await page.goto('/configuracoes/seguranca');
    await expect(page).toHaveURL(/\/entrar\/verificar\?volta=/);
    expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(cor('sf', tema));
    await conferirControle(page, page.getByLabel('Código de 6 números'), tema, 'campo do código (entrada)');
    await conferirControle(page, page.getByRole('button', { name: 'Confirmar' }), tema, 'botão confirmar');
    await conferirControle(page, page.getByRole('button', { name: 'Sair' }), tema, 'botão sair');
    await semRolagemHorizontal(page);
    await capturar(page, 'verificar-formulario', info.project.name, dir);

    // 6. código errado e depois o certo (por teclado: digitar e Enter), indo para onde a dona ia
    await page.getByLabel('Código de 6 números').fill(errado);
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toContainText('Código incorreto');
    await capturar(page, 'verificar-erro', info.project.name, dir);
    const proximo = await codigoTotp(segredo);
    await page.getByLabel('Código de 6 números').fill(`${proximo.slice(0, 3)} ${proximo.slice(3)}`);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/configuracoes\/seguranca$/);
    await expect(page.getByRole('heading', { level: 2, name: 'Estado: ligada' })).toBeVisible();

    // 7. o cookie da sessão (agora aal2) segue HttpOnly; nada do Supabase no JavaScript; a CSP estrita não bloqueou nada
    const sessao = (await context.cookies()).filter((c) => /^sb-.+-auth-token/.test(c.name));
    expect(sessao.length).toBeGreaterThan(0);
    for (const c of sessao) expect(c.httpOnly, `cookie ${c.name.slice(0, 6)}...`).toBe(true);
    expect(await page.evaluate(() => document.cookie)).not.toMatch(/sb-/);
    expect(await page.content()).not.toContain(segredo);
    expect(csp, 'a CSP bloqueou algo').toEqual([]);
  });
});
