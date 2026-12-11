// Troca de senha pela REDE de verdade (Fase 3.1, plano 05): F13 e F12 da auditoria 019.
//
// F13: qualquer sessão trocava a senha sem digitar a atual. Quem rouba uma sessão (cookie copiado de um aparelho
// esquecido aberto) trocava a senha e tomava a conta. Agora:
//   - a TELA pede a senha atual, salvo para a sessão nascida do link de recuperação há menos de 15 min;
//   - o AUTH também exige (`require_current_password = true`), mesmo chamado direto, sem passar pela tela. É essa a camada
//     que segura um atacante com o token na mão; a tela é conforto.
// F12: senha fácil (lista local) e senha VAZADA (k-anonimato, aqui contra um servidor falso local) são recusadas.
//
// Isolamento: e-mails e IPs aleatórios, senhas aleatórias só em memória, servidor falso de senhas vazadas na 4388.
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashDoEmail } from '../../src/lib/seguranca/hash';
import {
  TOKEN_CAPTCHA_DE_TESTE,
  apagarEmailsPara,
  clienteAdmin,
  clienteAnon,
  esperarEmailsPara,
  limpar,
  loginDeTeste,
  primeiroLinkDoEmail,
  statusLocal,
} from './ambiente';
import { lerDevVar, subirApp, type AppNoAr } from './app';
import { subirHibpFalso, type HibpFalso } from './servidor-hibp-falso';

const PORTA = 4387; // 4388 servidor falso de senhas vazadas, 4389 mfa-cookie-adulterado ... 4400 Playwright
const admin = clienteAdmin();
const VAZADA = 'uma frase que vazou em outro site';

let app: AppNoAr;
let hibp: HibpFalso;
let segredo = '';
const idsDeUsuarias: string[] = [];
const emailsUsados: string[] = [];
let limpador: ReturnType<typeof clienteAnon>;

const hex4 = () => randomBytes(2).toString('hex');
const ipNovo = () => `2001:db8:${hex4()}:${hex4()}::${hex4()}`;
const novaSenha = () => `${randomBytes(18).toString('base64url')} frase`; // aleatória, nunca "comum"

type Jarro = Map<string, string>;

function guardarCookies(jarro: Jarro, r: Response): void {
  for (const linha of r.headers.getSetCookie()) {
    const [par, ...atributos] = linha.split(';').map((p) => p.trim());
    const i = par.indexOf('=');
    const nome = par.slice(0, i);
    const valor = par.slice(i + 1);
    const apagado = valor === '' || atributos.some((a) => /^max-age=0$/i.test(a) || /^expires=.*1970/i.test(a));
    if (apagado) jarro.delete(nome);
    else jarro.set(nome, valor);
  }
}

async function pedir(caminho: string, o: { metodo?: 'GET' | 'POST'; jarro?: Jarro; corpo?: Record<string, string> } = {}): Promise<Response> {
  const metodo = o.metodo ?? 'GET';
  const cabecalhos: Record<string, string> = { 'cf-connecting-ip': ipNovo() };
  if (o.jarro && o.jarro.size > 0) cabecalhos.cookie = [...o.jarro].map(([n, v]) => `${n}=${v}`).join('; ');
  if (metodo !== 'GET') cabecalhos.origin = app.base;
  let corpo: string | undefined;
  if (o.corpo) {
    cabecalhos['content-type'] = 'application/x-www-form-urlencoded';
    corpo = new URLSearchParams(o.corpo).toString();
  }
  const r = await fetch(`${app.base}${caminho}`, { method: metodo, headers: cabecalhos, body: corpo, redirect: 'manual' });
  if (o.jarro) guardarCookies(o.jarro, r);
  return r;
}

const alerta = (html: string) => /<p[^>]*role="alert"[^>]*>\s*([\s\S]*?)\s*<\/p>/.exec(html)?.[1] ?? null;
const aviso = (html: string) => /<p[^>]*role="status"[^>]*>\s*([\s\S]*?)\s*<\/p>/.exec(html)?.[1] ?? null;

async function criarUsuaria(): Promise<{ id: string; email: string; senha: string }> {
  const email = `troca-${randomUUID()}@exemplo.test`;
  const senha = novaSenha();
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idsDeUsuarias.push(criada.data.user.id);
  emailsUsados.push(email);
  return { id: criada.data.user.id, email, senha };
}

/** Sessão COMUM: login por senha pela tela de entrada (o caso do F13). */
async function sessaoComum(email: string, senha: string): Promise<Jarro> {
  const jarro: Jarro = new Map();
  const r = await pedir('/entrar', { metodo: 'POST', jarro, corpo: { email, senha, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE } });
  expect(r.status, 'login pela tela').toBe(303);
  return jarro;
}

/** Sessão de RECUPERAÇÃO: pede o link, lê o e-mail no Mailpit e segue o link. */
async function sessaoDeRecuperacao(email: string): Promise<Jarro> {
  const r = await pedir('/esqueci-a-senha', { metodo: 'POST', corpo: { email, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE } });
  expect(r.status).toBe(200);
  const [mensagem] = await esperarEmailsPara(email);
  const u = new URL(primeiroLinkDoEmail(mensagem));
  const jarro: Jarro = new Map();
  const seguir = await pedir(`${u.pathname}${u.search}`, { jarro });
  expect(seguir.headers.get('location')).toBe('/redefinir-senha');
  return jarro;
}

const trocar = (jarro: Jarro, corpo: Record<string, string>) => pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo });

/** A senha vale? Login direto no Auth (com o token de CAPTCHA de teste). */
async function senhaVale(email: string, senha: string): Promise<boolean> {
  const r = await loginDeTeste(clienteAnon(), email, senha);
  return !r.error;
}

beforeAll(async () => {
  segredo = lerDevVar('LOGIN_HMAC_SEGREDO');
  hibp = await subirHibpFalso([VAZADA]);
  const dela = await criarUsuaria();
  limpador = clienteAnon();
  const login = await loginDeTeste(limpador, dela.email, dela.senha);
  if (login.error) throw login.error;
  app = await subirApp(PORTA);
  // A tela usa o servidor falso: o .dev.vars aponta para ele (gerar-dev-vars, SENHA_VAZADA_URL_LOCAL).
  expect(lerDevVar('SENHA_VAZADA_URL')).toBe('http://127.0.0.1:4388/range');
}, 240_000);

afterAll(async () => {
  app?.parar();
  await hibp?.parar();
  const passos: Parameters<typeof limpar>[0] = [];
  for (const email of emailsUsados) {
    passos.push(['e-mails do teste', () => apagarEmailsPara(email).then(() => ({ error: null }))]);
    if (limpador) passos.push(['contador do e-mail de teste', async () => limpador.rpc('login_registrar_sucesso', { p_email_hash: await hashDoEmail(segredo, email) })]);
  }
  for (const id of idsDeUsuarias) passos.push(['usuária de teste', () => admin.auth.admin.deleteUser(id)]);
  await limpar(passos);
});

describe('F13: sessão COMUM precisa da senha atual', () => {
  it('a tela mostra o campo "Senha atual" para a sessão comum', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const html = await (await pedir('/redefinir-senha', { jarro })).text();
    expect(html).toContain('<label for="senha_atual">Senha atual</label>');
    expect(html).toContain('autocomplete="current-password"');
  });

  it('sem a senha atual: 400 e a senha NÃO muda (reproduz o F13)', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const nova = novaSenha();
    const r = await trocar(jarro, { senha: nova, confirmacao: nova });
    expect(r.status).toBe(400);
    expect(alerta(await r.text())).toBe('Digite a sua senha atual para trocar por uma nova.');
    expect(await senhaVale(email, senha)).toBe(true);
    expect(await senhaVale(email, nova)).toBe(false);
  });

  it('com a senha atual ERRADA: 400 "Senha atual incorreta." e a senha NÃO muda', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const nova = novaSenha();
    const r = await trocar(jarro, { senha_atual: `${senha}x`, senha: nova, confirmacao: nova });
    expect(r.status).toBe(400);
    expect(alerta(await r.text())).toBe('Senha atual incorreta.');
    expect(await senhaVale(email, senha)).toBe(true);
  });

  it('com a senha atual CERTA: troca', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const nova = novaSenha();
    const r = await trocar(jarro, { senha_atual: senha, senha: nova, confirmacao: nova });
    expect(r.status).toBe(200);
    expect(aviso(await r.text())).toMatch(/^Senha alterada\./);
    expect(await senhaVale(email, nova)).toBe(true);
    expect(await senhaVale(email, senha)).toBe(false);
  });

  it('ATAQUE: o Auth direto (PUT /auth/v1/user só com a nova senha, token de sessão comum) recusa; a senha não muda', async () => {
    const { email, senha } = await criarUsuaria();
    const cliente = clienteAnon();
    const login = await loginDeTeste(cliente, email, senha);
    expect(login.error).toBeNull();
    const token = login.data.session?.access_token ?? '';
    const { API_URL, ANON_KEY } = statusLocal();
    const r = await fetch(`${API_URL}/auth/v1/user`, {
      method: 'PUT',
      headers: { apikey: ANON_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ password: novaSenha() }),
    });
    expect(r.status, await r.clone().text()).toBeGreaterThanOrEqual(400);
    expect(r.status).toBeLessThan(500);
    expect(await senhaVale(email, senha)).toBe(true);
  });
});

describe('F13: sessão do link de recuperação (esqueceu a senha) troca sem a atual', () => {
  it('a tela NÃO mostra "Senha atual" e a troca funciona só com a nova', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoDeRecuperacao(email);
    const html = await (await pedir('/redefinir-senha', { jarro })).text();
    expect(html).not.toContain('name="senha_atual"');
    const nova = novaSenha();
    const r = await trocar(jarro, { senha: nova, confirmacao: nova });
    expect(r.status).toBe(200);
    expect(await senhaVale(email, nova)).toBe(true);
    expect(await senhaVale(email, senha)).toBe(false);
  });
});

describe('F12: senha fácil e senha vazada', () => {
  it('senha da lista (123456789012) é recusada com a mensagem em português, sem consultar o serviço', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const antes = hibp.pedidos.length;
    const r = await trocar(jarro, { senha_atual: senha, senha: '123456789012', confirmacao: '123456789012' });
    expect(r.status).toBe(400);
    expect(alerta(await r.text())).toMatch(/fácil de adivinhar/);
    expect(hibp.pedidos.length).toBe(antes);
  });

  it('a parte local do e-mail dentro da senha é recusada', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const comEmail = `${email.split('@')[0]}!`;
    const r = await trocar(jarro, { senha_atual: senha, senha: comEmail, confirmacao: comEmail });
    expect(r.status).toBe(400);
    expect(alerta(await r.text())).toMatch(/fácil de adivinhar/);
  });

  it('senha VAZADA é recusada; ao serviço só foi o prefixo de 5 hex, com Add-Padding; a senha não muda', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const antes = hibp.pedidos.length;
    const r = await trocar(jarro, { senha_atual: senha, senha: VAZADA, confirmacao: VAZADA });
    expect(r.status).toBe(400);
    expect(alerta(await r.text())).toMatch(/vazamentos/);
    const hash = createHash('sha1').update(VAZADA).digest('hex').toUpperCase();
    expect(hibp.pedidos.slice(antes)).toEqual([`/range/${hash.slice(0, 5)}`]);
    expect(hibp.padding.at(-1)).toBe('true');
    expect(await senhaVale(email, senha)).toBe(true);
  });

  it('serviço fora do ar: a troca segue (só com a lista local)', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    await hibp.parar();
    try {
      const nova = novaSenha();
      const r = await trocar(jarro, { senha_atual: senha, senha: nova, confirmacao: nova });
      expect(r.status).toBe(200);
      expect(await senhaVale(email, nova)).toBe(true);
    } finally {
      hibp = await subirHibpFalso([VAZADA]);
    }
  });
});
