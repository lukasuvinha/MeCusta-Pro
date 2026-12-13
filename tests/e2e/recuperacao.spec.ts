// E2E de "Esqueci minha senha" (Fase 3, plano 03-05), nos 6 projetos do Playwright: 390 / 768 / 1366 px x claro / escuro.
//
// O que só o navegador mostra: o fluxo inteiro como a dona o faria (pedir o link, abrir o e-mail, escolher a senha, entrar
// com ela); o widget do Turnstile funcionando na tela nova sob a CSP; o cookie da sessão criado pelo link ser HttpOnly de
// verdade (o JavaScript da página não o enxerga); o navegador não falar com ninguém além do próprio app depois do link
// (B1); o layout (rótulos, alvo de toque >= 44 px, foco visível, sem rolagem horizontal) nos dois temas.
// As regras de servidor (mesma resposta com e sem conta, link de uso único, tipo do link, zerar contador, outras sessões)
// estão em tests/integracao/recuperacao-senha.test.ts.
//
// O e-mail é lido do Mailpit (caixa falsa do Supabase local) pelo destinatário ÚNICO do teste. Cada teste cria a sua dona
// descartável e tem IP próprio (base.ts). Senhas aleatórias só em memória (<= 72 bytes). Precisa de rede até a Cloudflare
// (widget do Turnstile).
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Page } from '@playwright/test';
import { expect, test } from './base';
import { apagarEmailsPara, clienteAdmin, esperarEmailsPara, limpar, primeiroLinkDoEmail, sqlLocal } from '../integracao/ambiente';

const tokens = JSON.parse(readFileSync('Claude-Outputs/design-system/tokens.json', 'utf8'));
const hexParaRgb = (hex: string): string => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
const cor = (nome: string, tema: 'light' | 'dark'): string =>
  hexParaRgb(tokens.color.tokens.find((t: { name: string }) => t.name === nome).value[tema]);
const temaDe = (info: { project: { use: { colorScheme?: string | null } } }) => (info.project.use.colorScheme ?? 'light') as 'light' | 'dark';

const admin = clienteAdmin();
const criadas: { id: string; email: string }[] = [];

async function criarDona(): Promise<{ id: string; email: string; senha: string }> {
  const email = `e2e-rec-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url');
  const r = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (r.error || !r.data.user) throw r.error ?? new Error('dona não criada');
  criadas.push({ id: r.data.user.id, email });
  return { id: r.data.user.id, email, senha };
}

test.afterEach(async () => {
  const passos: Parameters<typeof limpar>[0] = [];
  for (const { id, email } of criadas.splice(0)) {
    passos.push(['e-mails do teste', () => apagarEmailsPara(email).then(() => ({ error: null }))]);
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

test.describe('esqueci minha senha no navegador', () => {
  test('a tela tem rótulo, alvos de 44 px, foco visível, usa o tema e não vaza rolagem; depois de enviar, só a mensagem genérica', async ({ page }, info) => {
    const csp = vigiarCsp(page);
    const dir = process.env.CAPTURAS_DIR ?? info.outputDir;
    const tema = temaDe(info);
    const { email } = await criarDona();
    await page.goto('/esqueci-a-senha');
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Esqueci minha senha');
    const fundo = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(fundo).toBe(cor('sf', tema));
    await conferirControle(page, page.getByLabel('E-mail'), tema, 'campo de e-mail');
    await conferirControle(page, page.getByRole('button', { name: 'Enviar o link' }), tema, 'botão');
    await conferirControle(page, page.getByRole('link', { name: 'Voltar para a entrada' }), tema, 'link de volta');
    await semRolagemHorizontal(page);
    await capturar(page, 'esqueci-formulario', info.project.name, dir);

    await page.getByLabel('E-mail').fill(email);
    await esperarToken(page);
    await page.getByRole('button', { name: 'Enviar o link' }).click();
    await expect(page.getByRole('status')).toContainText('Se o e-mail estiver cadastrado');
    await expect(page.getByLabel('E-mail')).toHaveCount(0); // o formulário some; o e-mail digitado não volta na página
    await expect(page.locator('body')).not.toContainText(email);
    await semRolagemHorizontal(page);
    await capturar(page, 'esqueci-enviado', info.project.name, dir);
    expect(csp, 'a CSP bloqueou algo do widget na tela nova').toEqual([]);
    expect(await esperarEmailsPara(email)).toHaveLength(1);
  });

  test('a tela de entrada leva até aqui: depois de uma falha, o link "Esqueci minha senha" abre /esqueci-a-senha', async ({ page }) => {
    await page.goto('/entrar');
    await page.getByLabel('E-mail').fill(`ninguem-${randomUUID()}@exemplo.test`);
    await page.getByLabel('Senha').fill('senha-errada-123');
    await esperarToken(page);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await page.getByRole('link', { name: 'Esqueci minha senha' }).click();
    await expect(page).toHaveURL(/\/esqueci-a-senha$/);
  });

  test('link vencido ou já usado: volta para a tela com o aviso em linguagem simples', async ({ page }, info) => {
    await page.goto(`/auth/confirmar?token_hash=${'a'.repeat(56)}&type=recovery`);
    await expect(page).toHaveURL(/\/esqueci-a-senha\?erro=link$/);
    await expect(page.getByRole('alert')).toContainText('Esse link não vale mais');
    await capturar(page, 'esqueci-link-invalido', info.project.name, process.env.CAPTURAS_DIR ?? info.outputDir);
  });
});

test.describe('redefinir a senha no navegador', () => {
  test('ponta a ponta: pede o link, abre o e-mail, escolhe a senha (com os avisos), e entra com a nova', async ({ page, context, baseURL }, info) => {
    test.setTimeout(120_000);
    const dir = process.env.CAPTURAS_DIR ?? info.outputDir;
    const tema = temaDe(info);
    const { email, senha } = await criarDona();

    // 1. pede o link
    await page.goto('/esqueci-a-senha');
    await page.getByLabel('E-mail').fill(email);
    await esperarToken(page);
    await page.getByRole('button', { name: 'Enviar o link' }).click();
    await expect(page.getByRole('status')).toBeVisible();

    // 2. "abre o e-mail" (o Mailpit) e clica no link: o e-mail traz o endereço do config.toml; no teste, só o caminho vale.
    const [mensagem] = await esperarEmailsPara(email);
    const link = new URL(primeiroLinkDoEmail(mensagem));
    const csp = vigiarCsp(page);
    const origemDoApp = new URL(baseURL ?? 'http://127.0.0.1').origin;
    const pedidosAlheios: string[] = [];
    page.on('request', (r) => {
      if (!r.url().startsWith(origemDoApp) && !r.url().startsWith('data:')) pedidosAlheios.push(r.url());
    });
    await page.goto(`${link.pathname}${link.search}`);
    await expect(page).toHaveURL(/\/redefinir-senha$/);

    // 3. o cookie da sessão é HttpOnly de verdade; a URL final não guarda o token
    expect(page.url()).not.toContain('token');
    const sessao = (await context.cookies()).filter((c) => /^sb-.+-auth-token/.test(c.name));
    expect(sessao.length).toBeGreaterThan(0);
    for (const c of sessao) expect(c.httpOnly, `cookie ${c.name.slice(0, 6)}...`).toBe(true);
    expect(await page.evaluate(() => document.cookie)).not.toMatch(/sb-/);

    // 4. a tela: rótulos, aviso do teto de 72 bytes, alvos, foco, tema, sem rolagem
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Escolha a nova senha');
    await expect(page.getByText('72 bytes')).toBeVisible();
    const fundo = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    expect(fundo).toBe(cor('sf', tema));
    // Sessão do link de recuperação recente: sem o campo "Senha atual" (quem esqueceu não tem como digitá-la; Fase 3.1, F13).
    await expect(page.getByLabel('Senha atual')).toHaveCount(0);
    await conferirControle(page, page.getByLabel('Nova senha', { exact: true }), tema, 'campo da nova senha');
    await conferirControle(page, page.getByLabel('Repita a nova senha'), tema, 'campo de confirmação');
    await conferirControle(page, page.getByRole('button', { name: 'Salvar a nova senha' }), tema, 'botão');
    await semRolagemHorizontal(page);
    await capturar(page, 'redefinir-formulario', info.project.name, dir);

    // 5. senha curta: mensagem clara, nada muda
    await page.getByLabel('Nova senha', { exact: true }).fill('curta123');
    await page.getByLabel('Repita a nova senha').fill('curta123');
    await page.getByRole('button', { name: 'Salvar a nova senha' }).click();
    await expect(page.getByRole('alert')).toContainText('pelo menos 12 caracteres');
    await expect(page.getByLabel('Nova senha', { exact: true })).toHaveValue(''); // a senha digitada não volta no campo
    await capturar(page, 'redefinir-erro', info.project.name, dir);

    // 6. senha boa
    const nova = randomBytes(18).toString('base64url');
    await page.getByLabel('Nova senha', { exact: true }).fill(nova);
    await page.getByLabel('Repita a nova senha').fill(nova);
    await page.getByRole('button', { name: 'Salvar a nova senha' }).click();
    // Plano 03.1-10 (A5): a troca vinda do link encerra TODAS as sessões e volta para /entrar com o aviso.
    await expect(page).toHaveURL(/\/entrar\?aviso=senha-trocada$/);
    await expect(page.getByRole('status')).toContainText('Entre com a nova senha');
    await semRolagemHorizontal(page);
    await capturar(page, 'redefinir-sucesso', info.project.name, dir);

    // B1: depois do link, o navegador só falou com o próprio app; e a CSP estrita não bloqueou nada. Desde o plano 03.1-10
    // a troca termina em /entrar, que carrega o Turnstile (a exceção nomeada da CSP, só challenges.cloudflare.com): é o
    // único endereço de fora aceito, e só ele.
    const foraDoTurnstile = pedidosAlheios.filter((u) => !u.startsWith('https://challenges.cloudflare.com/'));
    expect(foraDoTurnstile, 'o navegador pediu algo fora do app (e fora do Turnstile)').toEqual([]);
    expect(csp, 'a CSP bloqueou algo').toEqual([]);

    // 7. depois da recuperação, entra de novo, sem limpar cookies: a sessão do link já acabou (se não tivesse acabado, a
    // porta mandaria para "/" e não haveria formulário aqui)
    await expect(page.getByLabel('E-mail')).toHaveCount(1);
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Senha').fill(nova);
    await esperarToken(page);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/$/);
    expect(senha).not.toBe(nova);
  });
});

test.describe('trocar a senha estando dentro (Fase 3.1, F13)', () => {
  test('sessão comum: a tela pede a senha atual; errada recusa, certa troca', async ({ page }, info) => {
    test.setTimeout(120_000);
    const dir = process.env.CAPTURAS_DIR ?? info.outputDir;
    const tema = temaDe(info);
    const { email, senha } = await criarDona();
    await page.goto('/entrar');
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Senha').fill(senha);
    await esperarToken(page);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto('/redefinir-senha');
    const atual = page.getByLabel('Senha atual');
    await expect(atual).toHaveCount(1);
    await expect(atual).toHaveAttribute('autocomplete', 'current-password');
    await conferirControle(page, atual, tema, 'campo da senha atual');
    await semRolagemHorizontal(page);
    await capturar(page, 'trocar-com-senha-atual', info.project.name, dir);

    const nova = `${randomBytes(18).toString('base64url')} frase`;
    await atual.fill(`${senha}x`);
    await page.getByLabel('Nova senha', { exact: true }).fill(nova);
    await page.getByLabel('Repita a nova senha').fill(nova);
    await page.getByRole('button', { name: 'Salvar a nova senha' }).click();
    await expect(page.getByRole('alert')).toHaveText('Senha atual incorreta.');
    await capturar(page, 'trocar-senha-atual-errada', info.project.name, dir);

    await page.getByLabel('Senha atual').fill(senha);
    await page.getByLabel('Nova senha', { exact: true }).fill(nova);
    await page.getByLabel('Repita a nova senha').fill(nova);
    await page.getByRole('button', { name: 'Salvar a nova senha' }).click();
    await expect(page.getByRole('status')).toContainText('Senha alterada');
  });
});

test.describe('trocar a senha com sessão antiga (Fase 3.1, plano 10, D8 da 022)', () => {
  test('sessão de mais de 24 h: o Auth pede o código, ela pede no e-mail, digita e troca', async ({ page }, info) => {
    test.setTimeout(120_000);
    const dir = process.env.CAPTURAS_DIR ?? info.outputDir;
    const tema = temaDe(info);
    const { id, email, senha } = await criarDona();
    await page.goto('/entrar');
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Senha').fill(senha);
    await esperarToken(page);
    await page.getByRole('button', { name: 'Entrar' }).click();
    await expect(page).toHaveURL(/\/$/);
    // Envelhece a sessão no banco LOCAL (o campo que o Auth lê). O JWT não muda, então a tela só descobre pelo Auth.
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    sqlLocal(`update auth.sessions set created_at = now() - interval '25 hours' where user_id = '${id}'`);

    await page.goto('/redefinir-senha');
    const nova = `${randomBytes(18).toString('base64url')} frase`;
    await page.getByLabel('Senha atual').fill(senha);
    await page.getByLabel('Nova senha', { exact: true }).fill(nova);
    await page.getByLabel('Repita a nova senha').fill(nova);
    await page.getByRole('button', { name: 'Salvar a nova senha' }).click();
    await expect(page.getByRole('alert')).toContainText('código');
    const enviar = page.getByRole('button', { name: 'Enviar código ao meu e-mail' });
    await conferirControle(page, enviar, tema, 'botão de enviar o código');
    await semRolagemHorizontal(page);
    await capturar(page, 'trocar-pede-codigo', info.project.name, dir);

    await enviar.click();
    await expect(page.getByRole('status')).toContainText('Enviamos um código');
    const [mensagem] = await esperarEmailsPara(email);
    const codigo = /\b(\d{6})\b/.exec(`${mensagem.texto}\n${mensagem.html}`)?.[1] ?? '';
    expect(codigo).toMatch(/^\d{6}$/);
    const campo = page.getByLabel('Código enviado ao e-mail');
    await expect(campo).toHaveAttribute('autocomplete', 'one-time-code');
    await conferirControle(page, campo, tema, 'campo do código');
    await capturar(page, 'trocar-com-codigo', info.project.name, dir);

    await page.getByLabel('Senha atual').fill(senha);
    await campo.fill(codigo);
    await page.getByLabel('Nova senha', { exact: true }).fill(nova);
    await page.getByLabel('Repita a nova senha').fill(nova);
    await page.getByRole('button', { name: 'Salvar a nova senha' }).click();
    await expect(page.getByRole('status')).toContainText('Senha alterada');
  });
});
