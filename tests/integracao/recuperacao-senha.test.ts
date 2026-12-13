// "Esqueci minha senha" pela REDE de verdade (Fase 3, plano 03-05, achado B2): o app roda no workerd (`astro preview`), o
// Auth do Supabase local manda o e-mail para o Mailpit (caixa falsa) e o teste lê o link de lá, como a dona faria.
//
// Por que a recuperação é a "saída de emergência" do B2: o login impõe espera (até 10 min) a quem erra a senha, inclusive a
// quem só foi VÍTIMA de um robô. A recuperação nunca pode ficar presa na mesma espera, senão a dona seria trancada.
//
// O que cada bloco prova:
//   - pedir a recuperação: a MESMA resposta (status e HTML idênticos) para conta que existe e que não existe, e só a que
//     existe recebe e-mail (sem enumeração de contas); o Auth responde 429 a um 2º pedido imediato SÓ para conta que existe,
//     e a tela esconde isso; o CAPTCHA continua exigido; funciona durante a espera do login;
//   - o link do e-mail leva o token_hash para o NOSSO servidor (nunca o link do Auth com a sessão no "#": B1);
//   - /auth/confirmar: link vale uma vez, só para o tipo "recovery", não segue `next=` externo, nunca dá 500;
//   - /redefinir-senha: exige sessão, regras da senha (12 caracteres, 72 bytes), troca de verdade, zera o contador do
//     e-mail e encerra as outras sessões;
//   - CSRF e rate limit nas duas rotas que alteram estado.
//
// Isolamento: e-mails e IPs aleatórios por teste (@exemplo.test, 2001:db8::/32); destinatário único para filtrar o Mailpit
// (a caixa é compartilhada); senhas aleatórias só em memória (sempre <= 72 bytes).
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { marca } from '../../src/config/marca';
import { hashDoEmail, hashDoIp } from '../../src/lib/seguranca/hash';
import {
  TOKEN_CAPTCHA_DE_TESTE,
  apagarEmailsPara,
  clienteAdmin,
  clienteAnon,
  emailsPara,
  esperarEmailsPara,
  limpar,
  loginDeTeste,
  primeiroLinkDoEmail,
  statusLocal,
} from './ambiente';
import { lerDevVar, subirApp, type AppNoAr, provaDoLogin } from './app';

// Prova de origem das RPCs login_* (Fase 3.1, F1): o teste chama as funções como o Worker, com o segredo do .dev.vars.
const PROVA = await provaDoLogin();

const PORTA = 4395; // 4399 app-no-ar, 4398 sessao, 4397 sem-supabase-no-navegador, 4396 protecao-login, 4400 Playwright
const admin = clienteAdmin();
const anon = clienteAnon();
const CAMPO_TOKEN = 'cf-turnstile-response';
const GENERICA = 'Se o e-mail estiver cadastrado, enviamos um link para criar uma nova senha.';

let app: AppNoAr;
let segredo = '';
const idsDeUsuarias: string[] = [];
const emailsUsados: string[] = [];
let limpador: ReturnType<typeof clienteAnon>;

// -------------------------------------------------------------------------------------------------------------------
// Ajudantes: um "navegador" mínimo (formulário, cookies) e a dona descartável
// -------------------------------------------------------------------------------------------------------------------

const hex4 = () => randomBytes(2).toString('hex');
const ipNovo = () => `2001:db8:${hex4()}:${hex4()}::${hex4()}`;
const novaSenha = () => randomBytes(18).toString('base64url'); // 24 caracteres, 24 bytes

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

interface Pedido {
  metodo?: 'GET' | 'POST';
  jarro?: Jarro;
  corpo?: Record<string, string>;
  origem?: string | null; // null = sem Origin; undefined = a do próprio app
  ip?: string;
}

async function pedir(caminho: string, o: Pedido = {}): Promise<Response> {
  const metodo = o.metodo ?? 'GET';
  const cabecalhos: Record<string, string> = { 'cf-connecting-ip': o.ip ?? ipNovo() };
  if (o.jarro && o.jarro.size > 0) cabecalhos.cookie = [...o.jarro].map(([n, v]) => `${n}=${v}`).join('; ');
  const origem = o.origem === undefined ? app.base : o.origem;
  if (metodo !== 'GET' && origem) cabecalhos.origin = origem;
  let corpo: string | undefined;
  if (o.corpo) {
    cabecalhos['content-type'] = 'application/x-www-form-urlencoded';
    corpo = new URLSearchParams(o.corpo).toString();
  }
  const r = await fetch(`${app.base}${caminho}`, { method: metodo, headers: cabecalhos, body: corpo, redirect: 'manual' });
  if (o.jarro) guardarCookies(o.jarro, r);
  return r;
}

const textoDoPapel = (html: string, papel: 'alert' | 'status') =>
  new RegExp(`<p[^>]*role="${papel}"[^>]*>\\s*([\\s\\S]*?)\\s*</p>`).exec(html)?.[1] ?? null;

interface RespostaDaTela {
  status: number;
  html: string;
  alerta: string | null;
  aviso: string | null;
  cabecalhos: Headers;
}

async function pedirRecuperacao(email: string, o: { token?: string | null; ip?: string; origem?: string | null } = {}): Promise<RespostaDaTela> {
  const corpo: Record<string, string> = { email };
  const token = o.token === undefined ? TOKEN_CAPTCHA_DE_TESTE : o.token;
  if (token !== null) corpo[CAMPO_TOKEN] = token;
  const r = await pedir('/esqueci-a-senha', { metodo: 'POST', corpo, ip: o.ip, origem: o.origem });
  const html = await r.text();
  return { status: r.status, html, alerta: textoDoPapel(html, 'alert'), aviso: textoDoPapel(html, 'status'), cabecalhos: r.headers };
}

async function criarUsuaria(): Promise<{ id: string; email: string; senha: string }> {
  const email = `rec-${randomUUID()}@exemplo.test`;
  const senha = novaSenha();
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idsDeUsuarias.push(criada.data.user.id);
  emailsUsados.push(email);
  return { id: criada.data.user.id, email, senha };
}

/** O endereço do link do e-mail, trocando a ORIGEM pela do app de teste (o e-mail traz o `site_url` do config.toml). */
function linkNoApp(link: string): string {
  const u = new URL(link);
  return `${u.pathname}${u.search}`;
}

/** Pede a recuperação, lê o e-mail no Mailpit e devolve o caminho do link (o que a dona clicaria). */
async function linkDeRecuperacao(email: string, quantidadeJaRecebida = 0): Promise<string> {
  const resposta = await pedirRecuperacao(email);
  expect(resposta.status).toBe(200);
  const recebidos = await esperarEmailsPara(email, { quantidade: quantidadeJaRecebida + 1 });
  return linkNoApp(primeiroLinkDoEmail(recebidos[0]));
}

/** Segue o link e devolve o jarro com a sessão da recuperação. */
async function entrarPeloLink(caminhoDoLink: string): Promise<{ jarro: Jarro; r: Response }> {
  const jarro: Jarro = new Map();
  const r = await pedir(caminhoDoLink, { jarro });
  return { jarro, r };
}

const temSessao = (jarro: Jarro) => [...jarro.keys()].some((n) => /^sb-.+-auth-token(\.\d+)?$/.test(n));
const localizacao = (r: Response) => r.headers.get('location');

beforeAll(async () => {
  segredo = lerDevVar('LOGIN_HMAC_SEGREDO');
  const dela = await criarUsuaria();
  limpador = clienteAnon();
  const login = await loginDeTeste(limpador, dela.email, dela.senha);
  if (login.error) throw login.error;
  app = await subirApp(PORTA);
}, 240_000);

afterAll(async () => {
  app?.parar();
  const passos: Parameters<typeof limpar>[0] = [];
  for (const email of emailsUsados) {
    passos.push(['e-mails do teste', () => apagarEmailsPara(email).then(() => ({ error: null }))]);
    if (limpador) passos.push(['contador do e-mail de teste', async () => limpador.rpc('login_registrar_sucesso', { p_email_hash: await hashDoEmail(segredo, email) })]);
  }
  for (const id of idsDeUsuarias) passos.push(['usuária de teste', () => admin.auth.admin.deleteUser(id)]);
  await limpar(passos);
});

// -------------------------------------------------------------------------------------------------------------------
// 1. O pedido
// -------------------------------------------------------------------------------------------------------------------

describe('/esqueci-a-senha: o pedido', () => {
  it('a tela é pública (200), tem o widget do Turnstile e só ela (e /entrar) abre a CSP para a Cloudflare', async () => {
    const r = await pedir('/esqueci-a-senha');
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain('class="cf-turnstile"');
    expect(r.headers.get('content-security-policy')).toContain('https://challenges.cloudflare.com');
    // O formulário avisa o que vai acontecer, sem prometer nada sobre a conta.
    expect(html).toContain('<label for="email">E-mail</label>');
  });

  it('conta que existe: 200, mensagem genérica e UM e-mail com o link do nosso servidor', async () => {
    const { email } = await criarUsuaria();
    const r = await pedirRecuperacao(email);
    expect(r.status).toBe(200);
    expect(r.aviso).toContain(GENERICA);
    const recebidos = await esperarEmailsPara(email);
    expect(recebidos).toHaveLength(1);
    expect(recebidos[0].para).toEqual([email]);
    expect(recebidos[0].assunto).toContain(marca.nome);
  });

  it('o link do e-mail leva o token_hash ao NOSSO servidor: nada de link do Auth, nada de "#" (B1)', async () => {
    const { email } = await criarUsuaria();
    await pedirRecuperacao(email);
    const [mensagem] = await esperarEmailsPara(email);
    const link = primeiroLinkDoEmail(mensagem);
    const url = new URL(link);
    expect(url.pathname).toBe('/auth/confirmar');
    expect(url.searchParams.get('type')).toBe('recovery');
    expect(url.searchParams.get('token_hash')).toMatch(/^[A-Za-z0-9_-]{16,}$/);
    expect(url.hash).toBe('');
    // O endereço do Supabase (API, Auth) nunca aparece no e-mail: o navegador não fala com ele.
    const { API_URL } = statusLocal();
    expect(mensagem.html).not.toContain(API_URL);
    expect(mensagem.html).not.toContain('/auth/v1/verify');
    expect(mensagem.texto).not.toContain('/auth/v1/verify');
  });

  it('o e-mail usa a marca de marca.ts, não leva o endereço da dona nem IP, e diz que dá para ignorar', async () => {
    const { email } = await criarUsuaria();
    const ip = ipNovo();
    await pedirRecuperacao(email, { ip });
    const [mensagem] = await esperarEmailsPara(email);
    expect(mensagem.html).toContain(marca.nome);
    expect(mensagem.html).not.toContain(email);
    expect(mensagem.texto).not.toContain(email);
    expect(mensagem.html).not.toContain(ip);
    expect(mensagem.texto).not.toContain(ip);
    expect(mensagem.texto.toLowerCase()).toContain('ignorar');
  });

  it('conta que NÃO existe: a MESMA resposta (status e HTML idênticos) e nenhum e-mail', async () => {
    const { email: existente } = await criarUsuaria();
    const inexistente = `ninguem-${randomUUID()}@exemplo.test`;
    emailsUsados.push(inexistente);
    const [da, db] = [await pedirRecuperacao(inexistente), await pedirRecuperacao(existente)];
    expect(da.status).toBe(200);
    expect(da.status).toBe(db.status);
    expect(da.html).toBe(db.html);
    // Controle positivo primeiro: quando o e-mail da conta que existe chegou, o do inexistente (se existisse) também.
    await esperarEmailsPara(existente);
    await new Promise((ok) => setTimeout(ok, 1500));
    expect(await emailsPara(inexistente)).toEqual([]);
  });

  it('pedir de novo logo em seguida: o Auth responde 429 só para conta que existe, e a tela esconde isso (mesma resposta)', async () => {
    const { email } = await criarUsuaria();
    // O 2º sai 300 ms depois do 1º, sem esperar a resposta. Desde o tempo mínimo da Fase 3.1 (F4) cada resposta leva ~1 s, e
    // um 2º pedido feito DEPOIS da 1ª resposta cairia fora do intervalo mínimo do Auth (max_frequency = 1 s). E os dois no
    // mesmo instante também não servem: o próprio Auth tem uma corrida (os dois leem "nada enviado" antes de gravar) e manda
    // 2 e-mails (anotado para a auditoria 022). 300 ms = depois de o Auth registrar o 1º envio, dentro de 1 s.
    const pedidoUm = pedirRecuperacao(email);
    await new Promise((ok) => setTimeout(ok, 300));
    const [primeira, segunda] = await Promise.all([pedidoUm, pedirRecuperacao(email)]);
    expect(segunda.status).toBe(primeira.status);
    expect(segunda.html).toBe(primeira.html);
    // Prova de que o caso foi exercitado: o 2º pedido NÃO gerou 2º e-mail (o Auth o recusou com 429).
    await esperarEmailsPara(email);
    await new Promise((ok) => setTimeout(ok, 1000));
    expect(await emailsPara(email)).toHaveLength(1);
  });

  it('sem o token do CAPTCHA (ou com lixo no lugar): 400 e nenhum e-mail, mesmo para conta que existe', async () => {
    const { email } = await criarUsuaria();
    const semToken = await pedirRecuperacao(email, { token: null });
    expect(semToken.status).toBe(400);
    expect(semToken.alerta).toMatch(/verifica/i);
    const lixo = await pedirRecuperacao(email, { token: 'com espaço e <script>' });
    expect(lixo.status).toBe(400);
    await new Promise((ok) => setTimeout(ok, 1200));
    expect(await emailsPara(email)).toEqual([]);
  });

  it('e-mail vazio: 400 pedindo o e-mail; lixo, gigante e com <script>: a mesma resposta genérica, sem 500 e sem eco', async () => {
    const vazio = await pedirRecuperacao('   ');
    expect(vazio.status).toBe(400);
    expect(vazio.alerta).toBe('Informe o e-mail.');
    const referencia = await pedirRecuperacao(`ninguem-${randomUUID()}@exemplo.test`);
    for (const lixo of ['isto-nao-e-email', 'a'.repeat(5000), '<script>alert(1)</script>@exemplo.test', "x'; drop table auth.users;--@exemplo.test"]) {
      const r = await pedirRecuperacao(lixo);
      expect(r.status, lixo.slice(0, 20)).toBe(referencia.status);
      expect(r.html, lixo.slice(0, 20)).toBe(referencia.html); // nem o e-mail digitado volta na página
    }
  });

  it('funciona DURANTE a espera do login (a saída de emergência nunca tranca): o login nega, a recuperação manda o e-mail', async () => {
    const { email, senha } = await criarUsuaria();
    const hashEmail = await hashDoEmail(segredo, email);
    const hashIp = await hashDoIp(segredo, ipNovo());
    for (let i = 0; i < 6; i++) {
      const r = await anon.rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: hashEmail, p_ip_hash: hashIp });
      expect(r.error).toBeNull();
    }
    const antes = await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: hashEmail, p_ip_hash: hashIp });
    expect((antes.data as { espera_segundos: number }).espera_segundos).toBeGreaterThan(0);
    // Controle: o login (mesmo com a senha CERTA) está em espera, 429.
    const login = await pedir('/entrar', { metodo: 'POST', corpo: { email, senha, [CAMPO_TOKEN]: TOKEN_CAPTCHA_DE_TESTE } });
    expect(login.status).toBe(429);
    // A recuperação segue aberta: 200 e o e-mail chega.
    const r = await pedirRecuperacao(email);
    expect(r.status).toBe(200);
    expect(r.aviso).toContain(GENERICA);
    expect(await esperarEmailsPara(email)).toHaveLength(1);
  });

  it('CSRF: pedido com Origin de outro site é recusado (403) e não manda e-mail', async () => {
    const { email } = await criarUsuaria();
    const r = await pedirRecuperacao(email, { origem: 'https://site-mau.test' });
    expect(r.status).toBe(403);
    await new Promise((ok) => setTimeout(ok, 1200));
    expect(await emailsPara(email)).toEqual([]);
  });

  it('rate limit por IP: o 21º POST no mesmo minuto é 429, sem tocar o Auth', async () => {
    const ip = ipNovo();
    // Os 21 EM PARALELO: desde o tempo mínimo do F4 (Fase 3.1) cada pedido leva ~1 s, e 21 em sequência (~21 s) cruzavam a
    // virada da janela de 60 s do limite uma vez em cada 3 rodadas (o contador zera e o 21º passa). Em paralelo, todos caem na
    // mesma janela; a ordem de chegada não importa, só a contagem.
    const respostas = await Promise.all(
      Array.from({ length: 21 }, (_, i) => pedirRecuperacao(`rl-${i}-${randomUUID()}@exemplo.test`, { ip }).then((r) => r.status)),
    );
    expect(respostas.filter((s) => s === 200)).toHaveLength(20);
    expect(respostas.filter((s) => s === 429)).toHaveLength(1);
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 2. O link
// -------------------------------------------------------------------------------------------------------------------

describe('/auth/confirmar: o link do e-mail', () => {
  it('link válido: 303 para /redefinir-senha e cookie de sessão HttpOnly (a conferência do token é do servidor)', async () => {
    const { email } = await criarUsuaria();
    const link = await linkDeRecuperacao(email);
    const jarro: Jarro = new Map();
    const r = await pedir(link, { jarro });
    expect(r.status).toBe(303);
    expect(localizacao(r)).toBe('/redefinir-senha');
    expect(temSessao(jarro)).toBe(true);
    const cookies = r.headers.getSetCookie().filter((c) => /^sb-.+-auth-token/.test(c));
    expect(cookies.length).toBeGreaterThan(0);
    for (const c of cookies) expect(c).toMatch(/;\s*HttpOnly/i);
    expect(r.headers.get('cache-control')).toMatch(/no-store/);
  });

  it('o link vale UMA vez: o 2º uso volta para /esqueci-a-senha com aviso e não cria sessão', async () => {
    const { email } = await criarUsuaria();
    const link = await linkDeRecuperacao(email);
    const primeiro = await entrarPeloLink(link);
    expect(primeiro.r.status).toBe(303);
    const segundo = await entrarPeloLink(link);
    expect(segundo.r.status).toBe(303);
    expect(localizacao(segundo.r)).toBe('/esqueci-a-senha?erro=link');
    expect(temSessao(segundo.jarro)).toBe(false);
    const pagina = await (await pedir('/esqueci-a-senha?erro=link')).text();
    expect(textoDoPapel(pagina, 'alert')).toMatch(/link/i);
  });

  it.each([
    ['sem token_hash', 'type=recovery'],
    ['token_hash inventado', `token_hash=${'a'.repeat(56)}&type=recovery`],
    ['token_hash com caracteres perigosos', `token_hash=${encodeURIComponent("../../x'--<script>")}&type=recovery`],
    ['token_hash gigante', `token_hash=${'a'.repeat(5000)}&type=recovery`],
    ['sem type', `token_hash=${'a'.repeat(56)}`],
  ])('%s: volta para /esqueci-a-senha?erro=link, sem sessão e sem erro 500', async (_nome, consulta) => {
    const { jarro, r } = await entrarPeloLink(`/auth/confirmar?${consulta}`);
    expect(r.status).toBe(303);
    expect(localizacao(r)).toBe('/esqueci-a-senha?erro=link');
    expect(temSessao(jarro)).toBe(false);
  });

  it('só o tipo "recovery" vale: o mesmo token com outro tipo é recusado SEM gastar o token (o link certo ainda funciona)', async () => {
    const { email } = await criarUsuaria();
    const link = await linkDeRecuperacao(email);
    const hash = new URL(link, app.base).searchParams.get('token_hash');
    for (const tipo of ['email', 'magiclink', 'signup', 'invite', 'email_change', 'qualquer']) {
      const { jarro, r } = await entrarPeloLink(`/auth/confirmar?token_hash=${hash}&type=${tipo}`);
      expect(localizacao(r), tipo).toBe('/esqueci-a-senha?erro=link');
      expect(temSessao(jarro), tipo).toBe(false);
    }
    const { r } = await entrarPeloLink(link);
    expect(localizacao(r)).toBe('/redefinir-senha');
  });

  it('não segue redirecionamento externo: `next=` e `redirect_to=` são ignorados, o destino é sempre /redefinir-senha', async () => {
    const { email } = await criarUsuaria();
    const link = await linkDeRecuperacao(email);
    const { r } = await entrarPeloLink(`${link}&next=${encodeURIComponent('https://site-mau.test/')}&redirect_to=${encodeURIComponent('https://site-mau.test/')}`);
    expect(localizacao(r)).toBe('/redefinir-senha');
  });

  it('só GET: POST e outros métodos não confirmam nada (405)', async () => {
    const { email } = await criarUsuaria();
    const link = await linkDeRecuperacao(email);
    const jarro: Jarro = new Map();
    const r = await pedir(link, { metodo: 'POST', jarro, corpo: {} });
    expect(r.status).toBe(405);
    expect(temSessao(jarro)).toBe(false);
    // o token não foi gasto
    const { r: depois } = await entrarPeloLink(link);
    expect(localizacao(depois)).toBe('/redefinir-senha');
  });

  it('a CSP das rotas de redefinição é a estrita (sem Cloudflare)', async () => {
    const r = await pedir('/auth/confirmar?token_hash=x&type=recovery');
    expect(r.headers.get('content-security-policy')).not.toContain('cloudflare');
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 3. A nova senha
// -------------------------------------------------------------------------------------------------------------------

describe('/redefinir-senha: trocar a senha', () => {
  it('sem sessão: GET e POST mandam para /entrar (a rota é protegida) e nada muda', async () => {
    const { email, senha } = await criarUsuaria();
    const get = await pedir('/redefinir-senha');
    expect(get.status).toBe(302);
    expect(localizacao(get)).toMatch(/^\/entrar/);
    const nova = novaSenha();
    const post = await pedir('/redefinir-senha', { metodo: 'POST', corpo: { senha: nova, confirmacao: nova } });
    expect([302, 303]).toContain(post.status);
    expect(localizacao(post)).toMatch(/^\/entrar/);
    const login = await loginDeTeste(clienteAnon(), email, senha);
    expect(login.error).toBeNull(); // continua a senha antiga
  });

  it('com a sessão do link: o formulário abre, com os dois campos rotulados e o aviso do teto de 72 bytes', async () => {
    const { email } = await criarUsuaria();
    const { jarro } = await entrarPeloLink(await linkDeRecuperacao(email));
    const r = await pedir('/redefinir-senha', { jarro });
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain('<label for="senha">Nova senha</label>');
    expect(html).toContain('<label for="confirmacao">Repita a nova senha</label>');
    expect(html).toMatch(/pelo menos 12 caracteres/i);
    expect(html).toMatch(/72 bytes/);
    expect(html).toContain('type="password"');
    expect(html).toContain('autocomplete="new-password"');
    expect(r.headers.get('cache-control')).toMatch(/no-store/);
  });

  it('ponta a ponta: a nova senha entra, a antiga deixa de entrar', async () => {
    const { email, senha } = await criarUsuaria();
    const { jarro } = await entrarPeloLink(await linkDeRecuperacao(email));
    const nova = novaSenha();
    const r = await pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo: { senha: nova, confirmacao: nova } });
    // Plano 03.1-10 (A5): a troca da recuperação encerra TODAS as sessões e manda entrar de novo, com o aviso da lista fechada.
    expect(r.status).toBe(303);
    expect(localizacao(r)).toBe('/entrar?aviso=senha-trocada');
    expect((await loginDeTeste(clienteAnon(), email, nova)).error).toBeNull();
    expect((await loginDeTeste(clienteAnon(), email, senha)).error).not.toBeNull();
  });

  it('a senha nova também entra pela TELA de entrada do app', async () => {
    const { email } = await criarUsuaria();
    const { jarro } = await entrarPeloLink(await linkDeRecuperacao(email));
    const nova = novaSenha();
    await pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo: { senha: nova, confirmacao: nova } });
    const entrada: Jarro = new Map();
    const r = await pedir('/entrar', { metodo: 'POST', jarro: entrada, corpo: { email, senha: nova, [CAMPO_TOKEN]: TOKEN_CAPTCHA_DE_TESTE } });
    expect(r.status).toBe(303);
    expect(temSessao(entrada)).toBe(true);
  });

  it.each([
    ['curta (11 caracteres)', () => ['a'.repeat(11), 'a'.repeat(11)], /pelo menos 12 caracteres/],
    ['longa (73 bytes)', () => ['a'.repeat(73), 'a'.repeat(73)], /72 bytes/],
    ['longa por acentos (37 "é" = 74 bytes)', () => ['é'.repeat(37), 'é'.repeat(37)], /72 bytes/],
    ['gigante (100 mil caracteres)', () => ['a'.repeat(100_000), 'a'.repeat(100_000)], /72 bytes/],
    ['confirmação diferente', () => [novaSenha(), novaSenha()], /não são iguais/],
    ['vazia', () => ['', ''], /Escolha a nova senha/],
  ])('senha %s: 400 com a explicação, e a senha NÃO muda', async (_nome, gerar, mensagem) => {
    const { email, senha } = await criarUsuaria();
    const { jarro } = await entrarPeloLink(await linkDeRecuperacao(email));
    const [nova, confirmacao] = gerar();
    const r = await pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo: { senha: nova, confirmacao } });
    expect(r.status).toBe(400);
    const html = await r.text();
    expect(textoDoPapel(html, 'alert')).toMatch(mensagem);
    expect(html).not.toContain(nova.slice(0, 40) || 'nada'); // a senha digitada nunca volta no HTML
    expect((await loginDeTeste(clienteAnon(), email, senha)).error).toBeNull();
  });

  it('senha igual à atual: o Auth recusa e a tela explica, sem 500', async () => {
    const { email, senha } = await criarUsuaria();
    const { jarro } = await entrarPeloLink(await linkDeRecuperacao(email));
    const r = await pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo: { senha, confirmacao: senha } });
    expect(r.status).toBe(400);
    expect(textoDoPapel(await r.text(), 'alert')).toMatch(/diferente da atual/i);
  });

  it('redefinir ZERA o contador de falhas do e-mail (a espera do login some)', async () => {
    const { email } = await criarUsuaria();
    const hashEmail = await hashDoEmail(segredo, email);
    const hashIp = await hashDoIp(segredo, ipNovo());
    for (let i = 0; i < 6; i++) await anon.rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: hashEmail, p_ip_hash: hashIp });
    const antes = (await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: hashEmail, p_ip_hash: hashIp })).data as { espera_segundos: number; desafio: boolean };
    expect(antes.espera_segundos).toBeGreaterThan(0);
    expect(antes.desafio).toBe(true);
    const { jarro } = await entrarPeloLink(await linkDeRecuperacao(email));
    const nova = novaSenha();
    const r = await pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo: { senha: nova, confirmacao: nova } });
    expect(r.status).toBe(303);
    const depois = (await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: hashEmail, p_ip_hash: hashIp })).data as { espera_segundos: number; desafio: boolean };
    expect(depois).toEqual({ espera_segundos: 0, desafio: false }); // sem espera e sem desafio por e-mail (o IP tem só 6 falhas, longe das 10)
    // E a dona entra de verdade com a nova senha (antes da redefinição o login estava em espera).
    const entrada = await pedir('/entrar', { metodo: 'POST', corpo: { email, senha: nova, [CAMPO_TOKEN]: TOKEN_CAPTCHA_DE_TESTE } });
    expect(entrada.status).toBe(303);
  });

  it('redefinir encerra TODAS as sessões da dona, inclusive a do link (plano 03.1-10, A5): o outro aparelho e esta perdem o acesso', async () => {
    const { email, senha } = await criarUsuaria();
    const outroAparelho = clienteAnon();
    expect((await loginDeTeste(outroAparelho, email, senha)).error).toBeNull();
    const { jarro } = await entrarPeloLink(await linkDeRecuperacao(email));
    const nova = novaSenha();
    const r = await pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo: { senha: nova, confirmacao: nova } });
    expect(r.status).toBe(303);
    const renovar = await outroAparelho.auth.refreshSession();
    expect(renovar.error).not.toBeNull(); // o refresh token do outro aparelho foi revogado
    const depois = await pedir('/redefinir-senha', { jarro });
    expect(depois.status).toBe(302); // a sessão do link também acabou: a porta manda para /entrar
  });

  it('CSRF: POST com Origin de outro site é recusado (403) e a senha não muda', async () => {
    const { email, senha } = await criarUsuaria();
    const { jarro } = await entrarPeloLink(await linkDeRecuperacao(email));
    const nova = novaSenha();
    const r = await pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo: { senha: nova, confirmacao: nova }, origem: 'https://site-mau.test' });
    expect(r.status).toBe(403);
    expect((await loginDeTeste(clienteAnon(), email, senha)).error).toBeNull();
  });

  it('a CSP de /redefinir-senha é a estrita (sem Cloudflare) e o HTML não carrega nenhum script', async () => {
    const { email } = await criarUsuaria();
    const { jarro } = await entrarPeloLink(await linkDeRecuperacao(email));
    const r = await pedir('/redefinir-senha', { jarro });
    expect(r.headers.get('content-security-policy')).not.toContain('cloudflare');
    expect(await r.text()).not.toMatch(/<script/i);
  });
});
