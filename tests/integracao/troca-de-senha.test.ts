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
  linhasDoContador,
  loginDeTeste,
  primeiroLinkDoEmail,
  sqlLocal,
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
    expect(html).not.toContain('name="codigo"'); // nem o código: o link do e-mail já provou o acesso ao e-mail
    const nova = novaSenha();
    const r = await trocar(jarro, { senha: nova, confirmacao: nova });
    expect(r.status).toBe(303); // A5 (plano 10): sai de todas as sessões e manda entrar de novo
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

// -------------------------------------------------------------------------------------------------------------------
// Plano 03.1-10 (A3, A5 e D8 da auditoria 022)
// -------------------------------------------------------------------------------------------------------------------

const nomesDeSessao = (jarro: Jarro) => [...jarro.keys()].filter((n) => /^sb-.+-auth-token(\.\d+)?$/.test(n)).sort();

/** A sessão que o navegador carrega (o cookie decodificado). Só o teste a lê; nunca é impressa. */
function lerSessao(jarro: Jarro): { access_token: string; refresh_token: string } {
  const bruto = nomesDeSessao(jarro).map((n) => jarro.get(n)).join('');
  expect(bruto.startsWith('base64-'), 'formato do cookie da sessão').toBe(true);
  return JSON.parse(Buffer.from(bruto.slice('base64-'.length), 'base64url').toString('utf8'));
}

/** Linhas de e-mail no contador de tentativas (as mesmas do login) para este endereço. */
const linhasDoEmail = async (email: string) => linhasDoContador([await hashDoEmail(segredo, email)], 'email');

/**
 * Envelhece as sessões da usuária para 25 h atrás, direto no banco LOCAL (sqlLocal só fala com o localhost). É o campo
 * que o Auth lê para decidir se pede o código de reautenticação (`secure_password_change`, sessão com mais de 24 h);
 * medido no Auth local em 2026-12-13 antes de escrever estes testes. O JWT continua dizendo "login agora" (o `amr` não
 * muda), então estes testes provam o caminho em que a TELA não sabia e o Auth avisou.
 */
function envelhecerSessoes(idDaUsuaria: string): void {
  expect(idDaUsuaria).toMatch(/^[0-9a-f-]{36}$/);
  sqlLocal(`update auth.sessions set created_at = now() - interval '25 hours' where user_id = '${idDaUsuaria}'`);
}

/** O código de 6 dígitos do e-mail de reautenticação mais novo para este endereço. */
async function codigoDoEmail(email: string, quantidade: number): Promise<string> {
  const mensagens = await esperarEmailsPara(email, { quantidade });
  const codigo = /\b(\d{6})\b/.exec(`${mensagens[0].texto}\n${mensagens[0].html}`)?.[1];
  expect(codigo, 'código no e-mail de reautenticação').toBeTruthy();
  return codigo as string;
}

describe('A3 da 022: senha atual errada pela tela CONTA no contador do e-mail (o mesmo do login)', () => {
  it('ATAQUE: 6 senhas atuais erradas e a 7ª (mesmo a CERTA) leva 429 com espera, sem chamar o Auth; o /entrar também fica em espera', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const nova = novaSenha();
    for (let i = 1; i <= 6; i++) {
      const r = await trocar(jarro, { senha_atual: `${senha}-errada-${i}`, senha: nova, confirmacao: nova });
      expect(r.status, `tentativa ${i}`).toBe(400);
      expect(alerta(await r.text())).toBe('Senha atual incorreta.');
    }
    expect(await linhasDoEmail(email)).toBe(6);
    const setima = await trocar(jarro, { senha_atual: senha, senha: nova, confirmacao: nova });
    expect(setima.status).toBe(429);
    expect(Number(setima.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(alerta(await setima.text())).toMatch(/^Por segurança, tente de novo em /);
    expect(await senhaVale(email, senha)).toBe(true); // a senha certa na 7ª nem foi ao Auth
    expect(await senhaVale(email, nova)).toBe(false);
    expect(await linhasDoEmail(email)).toBe(6); // em espera nada é gravado
    const entrada = await pedir('/entrar', { metodo: 'POST', corpo: { email, senha, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE } });
    expect(entrada.status).toBe(429);
  }, 60_000);

  it('a troca certa zera o contador (2 erradas e depois a certa: 0 linhas de e-mail)', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const nova = novaSenha();
    for (let i = 0; i < 2; i++) await trocar(jarro, { senha_atual: `${senha}x${i}`, senha: nova, confirmacao: nova });
    expect(await linhasDoEmail(email)).toBe(2);
    const r = await trocar(jarro, { senha_atual: senha, senha: nova, confirmacao: nova });
    expect(r.status).toBe(200);
    expect(await linhasDoEmail(email)).toBe(0);
  });

  it('erro que nunca chega ao Auth (senha fraca, confirmação diferente, sem a atual) NÃO conta', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoComum(email, senha);
    const nova = novaSenha();
    expect((await trocar(jarro, { senha_atual: 'qualquer', senha: '123456789012', confirmacao: '123456789012' })).status).toBe(400);
    expect((await trocar(jarro, { senha_atual: 'qualquer', senha: nova, confirmacao: `${nova}x` })).status).toBe(400);
    expect((await trocar(jarro, { senha: nova, confirmacao: nova })).status).toBe(400);
    expect(await linhasDoEmail(email)).toBe(0);
  });

  it('a sessão de RECUPERAÇÃO não passa pelo contador (não pede a senha atual): erro do Auth não grava linha', async () => {
    const { email, senha } = await criarUsuaria();
    const jarro = await sessaoDeRecuperacao(email);
    const r = await trocar(jarro, { senha, confirmacao: senha }); // igual à atual: o Auth recusa
    expect(r.status).toBe(400);
    expect(alerta(await r.text())).toBe('A nova senha precisa ser diferente da atual.');
    expect(await linhasDoEmail(email)).toBe(0);
  });
});

describe('D8 da 022: sessão com mais de 24 h troca a senha com o código enviado ao e-mail', () => {
  it('sem o código: 400 explicando, a tela passa a mostrar o botão de enviar e o campo do código; a senha não muda', async () => {
    const u = await criarUsuaria();
    const jarro = await sessaoComum(u.email, u.senha);
    envelhecerSessoes(u.id);
    const nova = novaSenha();
    const r = await trocar(jarro, { senha_atual: u.senha, senha: nova, confirmacao: nova });
    expect(r.status).toBe(400);
    const html = await r.text();
    expect(alerta(html)).toMatch(/código/);
    expect(html).toContain('name="acao" value="enviar-codigo"');
    expect(html).toContain('<label for="codigo">');
    expect(html).toContain('autocomplete="one-time-code"');
    expect(html).not.toContain(nova.slice(0, 20)); // a senha digitada não volta no HTML: a dona digita de novo
    expect(await senhaVale(u.email, u.senha)).toBe(true);
  });

  it('ponta a ponta: pede o código, lê no e-mail, troca com o código certo (vai ao Auth como nonce)', async () => {
    const u = await criarUsuaria();
    const jarro = await sessaoComum(u.email, u.senha);
    envelhecerSessoes(u.id);
    const pedido = await trocar(jarro, { acao: 'enviar-codigo' });
    expect(pedido.status).toBe(200);
    const htmlDoPedido = await pedido.text();
    expect(aviso(htmlDoPedido)).toMatch(/Enviamos um código/);
    expect(htmlDoPedido).toContain('<label for="codigo">');
    const codigo = await codigoDoEmail(u.email, 1);
    const nova = novaSenha();
    const r = await trocar(jarro, { senha_atual: u.senha, codigo, senha: nova, confirmacao: nova });
    expect(r.status, alerta(await r.clone().text()) ?? '').toBe(200);
    expect(aviso(await r.text())).toMatch(/^Senha alterada\./);
    expect(await senhaVale(u.email, nova)).toBe(true);
    expect(await linhasDoEmail(u.email)).toBe(0);
  }, 60_000);

  it('ATAQUE: código ERRADO dá 400, CONTA no contador e a senha não muda', async () => {
    const u = await criarUsuaria();
    const jarro = await sessaoComum(u.email, u.senha);
    envelhecerSessoes(u.id);
    expect((await trocar(jarro, { acao: 'enviar-codigo' })).status).toBe(200);
    const certo = await codigoDoEmail(u.email, 1);
    const errado = certo === '000000' ? '111111' : '000000';
    const nova = novaSenha();
    const r = await trocar(jarro, { senha_atual: u.senha, codigo: errado, senha: nova, confirmacao: nova });
    expect(r.status).toBe(400);
    const html = await r.text();
    expect(alerta(html)).toMatch(/Código incorreto ou vencido/);
    expect(html).toContain('<label for="codigo">');
    expect(await linhasDoEmail(u.email)).toBe(1);
    expect(await senhaVale(u.email, u.senha)).toBe(true);
  }, 60_000);

  it.each([
    ['letras', 'abcdef'],
    ['5 dígitos', '12345'],
    ['gigante', '9'.repeat(5000)],
  ])('código mal formado (%s): 400, sem ir ao Auth e sem contar', async (_nome, codigo) => {
    const u = await criarUsuaria();
    const jarro = await sessaoComum(u.email, u.senha);
    envelhecerSessoes(u.id);
    const nova = novaSenha();
    const r = await trocar(jarro, { senha_atual: u.senha, codigo, senha: nova, confirmacao: nova });
    expect(r.status).toBe(400);
    expect(alerta(await r.text())).toMatch(/6 números/);
    expect(await linhasDoEmail(u.email)).toBe(0);
  });
});

describe('A5 da 022: a troca vinda da RECUPERAÇÃO encerra TODAS as sessões, inclusive a própria', () => {
  it('ATAQUE: 303 para /entrar?aviso=senha-trocada; o refresh da sessão de recuperação e o do outro aparelho morrem, e o PUT direto com o token dela é recusado', async () => {
    const { email, senha } = await criarUsuaria();
    const outroAparelho = clienteAnon();
    expect((await loginDeTeste(outroAparelho, email, senha)).error).toBeNull();
    const jarro = await sessaoDeRecuperacao(email);
    const antiga = lerSessao(jarro);
    const nova = novaSenha();
    const r = await trocar(jarro, { senha: nova, confirmacao: nova });
    expect(r.status).toBe(303);
    expect(r.headers.get('location')).toBe('/entrar?aviso=senha-trocada');
    expect(nomesDeSessao(jarro)).toEqual([]); // os cookies da sessão foram apagados
    expect(await senhaVale(email, nova)).toBe(true);

    expect((await outroAparelho.auth.refreshSession()).error).not.toBeNull();
    const { API_URL, ANON_KEY } = statusLocal();
    const renovar = await fetch(`${API_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: { apikey: ANON_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({ refresh_token: antiga.refresh_token }),
    });
    expect(renovar.status).toBeGreaterThanOrEqual(400);
    // A reprodução do A5: com 'others', a sessão de recuperação seguia viva e trocava a senha DE NOVO sem a atual.
    const outraTroca = await fetch(`${API_URL}/auth/v1/user`, {
      method: 'PUT',
      headers: { apikey: ANON_KEY, authorization: `Bearer ${antiga.access_token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ password: novaSenha() }),
    });
    expect([401, 403]).toContain(outraTroca.status);
    expect(await senhaVale(email, nova)).toBe(true);

    const tela = await pedir('/redefinir-senha', { jarro });
    expect(tela.status).toBe(302); // sem sessão: a porta manda para /entrar
  }, 60_000);

  it('/entrar mostra o aviso da lista fechada; texto fora da lista não aparece nem é copiado para o HTML', async () => {
    const certo = await pedir('/entrar?aviso=senha-trocada');
    expect(certo.status).toBe(200);
    expect(aviso(await certo.text())).toMatch(/Entre com a nova senha/);
    const sujo = await pedir(`/entrar?aviso=${encodeURIComponent('<b>senha-trocada</b>')}`);
    const html = await sujo.text();
    expect(aviso(html)).toBeNull();
    expect(html).not.toContain('<b>senha-trocada');
  });

  it('a troca da sessão COMUM continua encerrando só as OUTRAS (a atual segue)', async () => {
    const { email, senha } = await criarUsuaria();
    const outroAparelho = clienteAnon();
    expect((await loginDeTeste(outroAparelho, email, senha)).error).toBeNull();
    const jarro = await sessaoComum(email, senha);
    const nova = novaSenha();
    expect((await trocar(jarro, { senha_atual: senha, senha: nova, confirmacao: nova })).status).toBe(200);
    expect((await outroAparelho.auth.refreshSession()).error).not.toBeNull();
    expect((await pedir('/redefinir-senha', { jarro })).status).toBe(200);
  });
});
