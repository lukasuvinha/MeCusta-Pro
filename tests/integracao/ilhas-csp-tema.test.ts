// Ilhas Svelte, CSP e tema pela REDE de verdade (Fase 3, plano 03-07): o app roda no workerd (`astro preview`) e o teste
// pede páginas como o navegador pediria. Sem mock.
//
// O que cada bloco prova:
//   1. CSP das ilhas: toda página tem script-src e style-src SEM 'unsafe-inline'/'unsafe-eval'/curinga; os hashes que o
//      Astro calculou aparecem; e CADA <script>/<style> inline do HTML tem o seu hash na política (se algum ficar de fora, o
//      navegador o bloqueia e a ilha não hidrata). A tela de entrada mantém o Turnstile SÓ nela;
//   2. tema no servidor: o cookie `tema` vira data-theme no <html> da própria resposta (nada de piscar), só com os valores
//      da lista; qualquer outro valor (inclusive tentativa de injeção) é tratado como "sistema" e NUNCA é refletido no HTML.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOKEN_CAPTCHA_DE_TESTE, clienteAdmin, limpar } from './ambiente';
import { subirApp, type AppNoAr } from './app';

const A = '00000000-0000-0000-0000-00000000000a';
const PORTA = 4392; // 4393 mfa, 4394 aviso-login ... 4400 Playwright
const admin = clienteAdmin();

let app: AppNoAr;
let idDona = '';
const email = `ilhas-${randomUUID()}@exemplo.test`;
const senha = randomBytes(18).toString('base64url');
let sessao = ''; // cabeçalho Cookie da dona logada

const ipNovo = () => `2001:db8:${randomBytes(2).toString('hex')}:${randomBytes(2).toString('hex')}::1`;

async function pedir(caminho: string, cookie = ''): Promise<Response> {
  return fetch(`${app.base}${caminho}`, { headers: { 'cf-connecting-ip': ipNovo(), ...(cookie ? { cookie } : {}) }, redirect: 'manual' });
}

beforeAll(async () => {
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idDona = criada.data.user.id;
  const vinculo = await admin.from('membro').insert({ confeitaria_id: A, user_id: idDona, papel: 'dona' });
  if (vinculo.error) throw vinculo.error;
  app = await subirApp(PORTA);
  // Login pelo formulário do app: guarda os cookies da sessão.
  const r = await fetch(`${app.base}/entrar`, {
    method: 'POST',
    headers: { 'cf-connecting-ip': ipNovo(), origin: app.base, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email, senha, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE }).toString(),
    redirect: 'manual',
  });
  expect(r.status).toBe(303);
  sessao = r.headers
    .getSetCookie()
    .map((l) => l.split(';')[0])
    .join('; ');
}, 240_000);

afterAll(async () => {
  app?.parar();
  await limpar([
    idDona ? ['vínculo da dona', () => admin.from('membro').delete().eq('user_id', idDona)] : null,
    idDona ? ['usuária', () => admin.auth.admin.deleteUser(idDona)] : null,
  ]);
});

const diretiva = (csp: string, nome: string): string[] =>
  (csp
    .split(';')
    .map((d) => d.trim().split(/\s+/))
    .find(([n]) => n === nome) ?? [nome]).slice(1);

/** Os <script> e <style> SEM src (inline) do HTML, com o conteúdo exato (é isso que o navegador "hasheia"). */
function blocosInline(html: string): { tipo: 'script' | 'style'; conteudo: string }[] {
  const achados: { tipo: 'script' | 'style'; conteudo: string }[] = [];
  for (const m of html.matchAll(/<(script|style)\b([^>]*)>([\s\S]*?)<\/\1>/gi)) {
    const atributos = m[2];
    if (m[1].toLowerCase() === 'script' && /\bsrc\s*=/.test(atributos)) continue; // script de arquivo: coberto por 'self'
    if (m[3].trim() === '') continue;
    achados.push({ tipo: m[1].toLowerCase() as 'script' | 'style', conteudo: m[3] });
  }
  return achados;
}
const hashDe = (conteudo: string) => `'sha256-${createHash('sha256').update(conteudo, 'utf8').digest('base64')}'`;

describe('CSP com hash (ilhas Svelte): continua sem unsafe-inline', () => {
  const paginas: [string, string][] = [
    ['/configuracoes (tem a ilha do tema)', '/configuracoes'],
    ['/ (sem ilha)', '/'],
    ['/entrar (Turnstile)', '/entrar'],
  ];

  it.each(paginas)('%s: script-src e style-src só com self, hashes (e o Turnstile na entrada), nunca unsafe-*', async (_n, caminho) => {
    const r = await pedir(caminho, caminho === '/entrar' ? '' : sessao);
    expect(r.status).toBe(200);
    const csp = r.headers.get('content-security-policy') ?? '';
    expect(csp).not.toContain('unsafe-');
    expect(csp).not.toMatch(/(^|[\s;])\*($|[\s;])/);
    const permitidosScript = diretiva(csp, 'script-src').filter((v) => !/^'sha256-[A-Za-z0-9+/]{43}='$/.test(v));
    expect(permitidosScript).toEqual(caminho === '/entrar' ? ["'self'", 'https://challenges.cloudflare.com'] : ["'self'"]);
    expect(diretiva(csp, 'style-src').filter((v) => !/^'sha256-/.test(v))).toEqual(["'self'"]);
    // As outras diretivas seguem iguais às de sempre.
    expect(diretiva(csp, 'default-src')).toEqual(["'none'"]);
    expect(diretiva(csp, 'connect-src')).toEqual(["'self'"]);
    expect(diretiva(csp, 'frame-ancestors')).toEqual(["'none'"]);
  });

  it('o Turnstile (script-src e frame-src da Cloudflare) fica SÓ na entrada e na recuperação: /configuracoes não o conhece', async () => {
    const csp = (await pedir('/configuracoes', sessao)).headers.get('content-security-policy') ?? '';
    expect(csp).not.toContain('cloudflare');
    expect((await pedir('/esqueci-a-senha')).headers.get('content-security-policy')).toContain('https://challenges.cloudflare.com');
  });

  it('a página com ilha traz hashes de script E de estilo na política', async () => {
    const csp = (await pedir('/configuracoes', sessao)).headers.get('content-security-policy') ?? '';
    expect(diretiva(csp, 'script-src').filter((v) => v.startsWith("'sha256-")).length).toBeGreaterThan(0);
    expect(diretiva(csp, 'style-src').filter((v) => v.startsWith("'sha256-")).length).toBeGreaterThan(0);
  });

  it('CADA <script> e <style> inline do HTML da página com ilha tem o seu hash na CSP (senão o navegador o bloqueia)', async () => {
    const r = await pedir('/configuracoes', sessao);
    const csp = r.headers.get('content-security-policy') ?? '';
    const html = await r.text();
    const blocos = blocosInline(html);
    expect(html).toContain('<astro-island'); // a ilha está na página (senão este teste não provaria nada)
    expect(blocos.length).toBeGreaterThan(0);
    for (const b of blocos) {
      expect(diretiva(csp, b.tipo === 'script' ? 'script-src' : 'style-src'), `${b.tipo} inline sem hash: ${b.conteudo.slice(0, 60)}`).toContain(hashDe(b.conteudo));
    }
  });

  it('um <script> inline QUALQUER (como o de um XSS) NÃO tem hash na política', async () => {
    const csp = (await pedir('/configuracoes', sessao)).headers.get('content-security-policy') ?? '';
    expect(diretiva(csp, 'script-src')).not.toContain(hashDe('alert(1)'));
    expect(diretiva(csp, 'style-src')).not.toContain(hashDe('body{display:none}'));
  });

  it('o redirecionamento e o 403 (respostas do próprio middleware, sem Astro) seguem com a política estritíssima', async () => {
    const redirecionou = await pedir('/vendas');
    expect(redirecionou.status).toBe(302);
    expect(diretiva(redirecionou.headers.get('content-security-policy') ?? '', 'script-src')).toEqual(["'self'"]);
  });
});

describe('tema: o cookie vira data-theme no <html> do servidor (sem piscar)', () => {
  const temaDoHtml = (html: string) => /<html[^>]*\sdata-theme="([^"]*)"/.exec(html)?.[1] ?? null;

  it.each([
    ['escuro', 'dark'],
    ['claro', 'light'],
  ])('tema=%s -> data-theme="%s", já na primeira resposta', async (valor, esperado) => {
    const html = await (await pedir('/configuracoes', `${sessao}; tema=${valor}`)).text();
    expect(temaDoHtml(html)).toBe(esperado);
  });

  it.each([['sem cookie', ''], ['sistema', '; tema=sistema'], ['valor fora da lista', '; tema=azul'], ['maiúsculas', '; tema=ESCURO']])(
    '%s: sem data-theme (o CSS segue o sistema)',
    async (_n, extra) => {
      const html = await (await pedir('/configuracoes', `${sessao}${extra}`)).text();
      expect(temaDoHtml(html)).toBeNull();
    },
  );

  it('a tela de entrada (sem sessão) também respeita o cookie', async () => {
    expect(temaDoHtml(await (await pedir('/entrar', 'tema=escuro')).text())).toBe('dark');
  });

  it('cookie hostil NUNCA é refletido no HTML (nem quebra o atributo, nem vira script)', async () => {
    const hostil = encodeURIComponent('escuro" onload="alert(1)');
    for (const valor of [hostil, '<script>alert(7)</script>', 'escuro"><img src=x onerror=alert(2)>']) {
      const html = await (await pedir('/configuracoes', `${sessao}; tema=${valor}`)).text();
      expect(html).not.toContain('onload="alert');
      expect(html).not.toContain('alert(7)');
      expect(html).not.toContain('onerror=alert');
      expect(temaDoHtml(html)).toBeNull();
    }
  });

  it('o seletor da ilha vem com a opção certa marcada no HTML do servidor', async () => {
    const html = await (await pedir('/configuracoes', `${sessao}; tema=escuro`)).text();
    expect(html).toMatch(/<input[^>]*value="escuro"[^>]*checked|<input[^>]*checked[^>]*value="escuro"/);
  });
});
