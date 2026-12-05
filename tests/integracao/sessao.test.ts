// Integração da SESSÃO do app (Fase 3, plano 02): login, cookie, middleware, logout, CSRF, redirect aberto e
// cabeçalhos, provados pela rede de verdade. O app roda no workerd (`astro preview`) e fala com o Supabase LOCAL.
// Sem mock: o que se confere aqui é a resposta HTTP que o navegador receberia.
//
// O que cada bloco prova (casos de abuso do CLAUDE.md: 13 = sessão após logout e cookie legível por JavaScript):
//   - login certo grava o cookie da sessão com HttpOnly + SameSite=Lax (+ Secure fora do localhost) e leva para "/";
//   - sem sessão, TODA rota (existente ou não) manda para /entrar; com sessão, /entrar manda para "/";
//   - o middleware confere a ASSINATURA do token (getClaims): cookie com claims adulteradas não passa;
//   - sessão com access token vencido é renovada no servidor, sem pedir login (B4);
//   - logout revoga o refresh token no Auth (chamada direta ao Auth recusa) e apaga o cookie; só por POST;
//   - CSRF: POST com Origin de outro site é recusado (inclusive com content-type fora dos "de formulário");
//   - redirect aberto: ?volta= só aceita caminho interno;
//   - login errado não revela qual dos dois (e-mail ou senha) estava errado;
//   - toda resposta leva CSP sem unsafe-eval, frame-ancestors 'none', Referrer-Policy e nosniff.
//
// Cuidados: senha aleatória só em memória (nunca em arquivo ou log); e-mails @exemplo.test; a usuária e o vínculo
// criados aqui são apagados no afterAll (limpar() falha se algo ficar).
import { randomBytes, randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOKEN_CAPTCHA_DE_TESTE, clienteAdmin, clienteAnon, limpar } from './ambiente';
import { subirApp, type AppNoAr } from './app';

const A = '00000000-0000-0000-0000-00000000000a';
const PORTA = 4398; // 4399 é do app-no-ar, 4397 do sem-supabase-no-navegador, 4400 do Playwright
const admin = clienteAdmin();

let app: AppNoAr;
let idDona = '';
const email = `sessao-${randomUUID()}@exemplo.test`;
const senha = randomBytes(18).toString('base64url');
let nomeDaConfeitaria = '';

beforeAll(async () => {
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idDona = criada.data.user.id;
  const vinculo = await admin.from('membro').insert({ confeitaria_id: A, user_id: idDona, papel: 'dona' });
  if (vinculo.error) throw vinculo.error;
  const conf = await admin.from('confeitaria').select('nome').eq('id', A).single();
  if (conf.error) throw conf.error;
  nomeDaConfeitaria = conf.data.nome;
  app = await subirApp(PORTA);
}, 240_000);

afterAll(async () => {
  app?.parar();
  await limpar([
    idDona ? ['vínculo da dona', () => admin.from('membro').delete().eq('user_id', idDona)] : null,
    idDona ? ['usuária', () => admin.auth.admin.deleteUser(idDona)] : null,
  ]);
});

// ---------------------------------------------------------------------------------------------------------------
// Ajudantes: um "navegador" mínimo (só o que o teste precisa: enviar formulário, guardar e reenviar cookies).
// ---------------------------------------------------------------------------------------------------------------

type Jarro = Map<string, string>;

/** Atualiza o "jarro de cookies" com os Set-Cookie de uma resposta (valor vazio ou Max-Age=0 = cookie apagado). */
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

const cabecalhoCookie = (jarro: Jarro) => [...jarro].map(([n, v]) => `${n}=${v}`).join('; ');

interface Opcoes {
  metodo?: string;
  jarro?: Jarro;
  corpo?: Record<string, string>;
  origem?: string | null; // null = sem cabeçalho Origin; indefinido = a origem do próprio app
  tipo?: string; // content-type; padrão: formulário
  cabecalhos?: Record<string, string>;
}

async function pedir(caminho: string, o: Opcoes = {}): Promise<Response> {
  const metodo = o.metodo ?? 'GET';
  // Cada pedido sai de um IPv6 de documentação diferente (CF-Connecting-IP): o app limita 20 POSTs por minuto por IP
  // (plano 03-04) e conta falhas por IP; sem isto, os ~40 logins deste arquivo viriam todos "do mesmo IP".
  const cabecalhos: Record<string, string> = {
    'cf-connecting-ip': `2001:db8:${randomBytes(2).toString('hex')}:${randomBytes(2).toString('hex')}::1`,
    ...o.cabecalhos,
  };
  if (o.jarro && o.jarro.size > 0) cabecalhos.cookie = cabecalhoCookie(o.jarro);
  const origem = o.origem === undefined ? app.base : o.origem;
  if (metodo !== 'GET' && origem) cabecalhos.origin = origem;
  let corpo: string | undefined;
  if (o.corpo) {
    const tipo = o.tipo ?? 'application/x-www-form-urlencoded';
    cabecalhos['content-type'] = tipo;
    corpo = tipo.includes('json') ? JSON.stringify(o.corpo) : new URLSearchParams(o.corpo).toString();
  }
  const r = await fetch(`${app.base}${caminho}`, { method: metodo, headers: cabecalhos, body: corpo, redirect: 'manual' });
  if (o.jarro) guardarCookies(o.jarro, r);
  return r;
}

/** Faz o login pelo formulário do app e devolve a resposta + o jarro com a sessão. */
async function entrar(caminho = '/entrar', credenciais = { email, senha }): Promise<{ r: Response; jarro: Jarro }> {
  const jarro: Jarro = new Map();
  // O Auth exige um token de CAPTCHA em todo login (plano 03-04). No navegador é o widget do Turnstile que o preenche
  // (campo `cf-turnstile-response`); aqui, o token de teste (qualquer texto não vazio passa no segredo de teste).
  const corpo = { ...credenciais, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE };
  const r = await pedir(caminho, { metodo: 'POST', jarro, corpo });
  return { r, jarro };
}

const nomesDeSessao = (jarro: Jarro) => [...jarro.keys()].filter((n) => /^sb-.+-auth-token(\.\d+)?$/.test(n));

/** Junta os pedaços do cookie da sessão (o supabase divide em .0, .1... se passar de ~3 KB) e decodifica o JSON. */
function lerSessao(jarro: Jarro): Record<string, any> {
  const nomes = nomesDeSessao(jarro).sort();
  const bruto = nomes.map((n) => jarro.get(n)).join('');
  expect(bruto.startsWith('base64-'), 'formato do cookie da sessão').toBe(true);
  return JSON.parse(Buffer.from(bruto.slice('base64-'.length), 'base64url').toString('utf8'));
}

/** Escreve um cookie de sessão (único, sem pedaços) com o conteúdo dado: serve para montar casos de ataque. */
function cookieComSessao(jarroOriginal: Jarro, sessao: Record<string, any>): Jarro {
  const base = nomesDeSessao(jarroOriginal)[0].replace(/\.\d+$/, '');
  const novo: Jarro = new Map();
  novo.set(base, `base64-${Buffer.from(JSON.stringify(sessao)).toString('base64url')}`);
  return novo;
}

const localizacao = (r: Response) => r.headers.get('location');

// ---------------------------------------------------------------------------------------------------------------

describe('login certo', () => {
  it('responde 303 para "/" e grava o cookie da sessão com HttpOnly e SameSite=Lax', async () => {
    const { r, jarro } = await entrar();
    expect(r.status).toBe(303);
    expect(localizacao(r)).toBe('/');
    const cookies = r.headers.getSetCookie().filter((c) => /^sb-.+-auth-token/.test(c));
    expect(cookies.length).toBeGreaterThan(0);
    for (const c of cookies) {
      expect(c, 'HttpOnly: o JavaScript da página não lê o cookie (XSS não rouba a sessão)').toMatch(/;\s*HttpOnly/i);
      expect(c, 'SameSite=Lax: o navegador não manda o cookie em POST vindo de outro site').toMatch(/;\s*SameSite=Lax/i);
      expect(c).toMatch(/;\s*Path=\/(;|$)/i);
    }
    expect(nomesDeSessao(jarro).length).toBeGreaterThan(0);
  });

  it('com Host de produção (https/domínio próprio) o cookie também leva Secure', async () => {
    // O fetch do Node não deixa trocar o Host; o http.request deixa. O Worker monta a URL a partir do Host, então
    // isto simula o app atrás de um domínio da nuvem (sem precisar de TLS local). "app.localhost" porque o servidor
    // de preview (Vite) só aceita Host de máquina local; para o app, que só reconhece "localhost" exato como local, é
    // um host qualquer, logo o cookie precisa sair com Secure.
    const host = 'app.localhost';
    const corpo = new URLSearchParams({ email, senha, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE }).toString();
    const setCookie = await new Promise<string[]>((resolve, reject) => {
      const req = httpRequest(
        `${app.base}/entrar`,
        {
          method: 'POST',
          headers: {
            host,
            origin: `http://${host}`,
            'content-type': 'application/x-www-form-urlencoded',
            'content-length': Buffer.byteLength(corpo),
          },
        },
        (res) => {
          res.resume();
          resolve(res.headers['set-cookie'] ?? []);
        },
      );
      req.on('error', reject);
      req.end(corpo);
    });
    const da_sessao = setCookie.filter((c) => /^sb-.+-auth-token/.test(c));
    expect(da_sessao.length).toBeGreaterThan(0);
    for (const c of da_sessao) expect(c).toMatch(/;\s*Secure/i);
  });

  it('a página "/" mostra o nome da confeitaria lido pela API com o token da dona', async () => {
    const { jarro } = await entrar();
    const r = await pedir('/', { jarro });
    expect(r.status).toBe(200);
    const html = await r.text();
    expect(html).toContain(nomeDaConfeitaria);
  });

  it('o corpo da resposta não contém a senha nem os tokens (nada de sessão em HTML)', async () => {
    const { jarro } = await entrar();
    const html = await (await pedir('/', { jarro })).text();
    expect(html).not.toContain(senha);
    expect(html).not.toContain(lerSessao(jarro).access_token);
    expect(html).not.toContain(lerSessao(jarro).refresh_token);
  });
});

describe('rotas protegidas e /entrar', () => {
  it.each(['/', '/vendas', '/cardapio', '/cadastros', '/configuracoes', '/qualquer-coisa-que-nao-existe'])(
    'sem sessão, %s manda para /entrar (nem a existência da rota aparece)',
    async (caminho) => {
      const r = await pedir(caminho);
      expect(r.status).toBe(302);
      const esperado = caminho === '/' ? '/entrar' : `/entrar?volta=${encodeURIComponent(caminho)}`;
      expect(localizacao(r)).toBe(esperado);
    },
  );

  it('a tela de entrada é pública e responde 200 sem sessão', async () => {
    const r = await pedir('/entrar');
    expect(r.status).toBe(200);
  });

  it('com sessão, /entrar manda para "/"', async () => {
    const { jarro } = await entrar();
    const r = await pedir('/entrar', { jarro });
    expect(r.status).toBe(302);
    expect(localizacao(r)).toBe('/');
  });

  it('cookie de sessão lixo (corrompido) é tratado como sem sessão, não como erro 500', async () => {
    const jarro: Jarro = new Map([['sb-127-auth-token', 'base64-@@@isto-nao-e-base64@@@']]);
    const r = await pedir('/', { jarro });
    expect(r.status).toBe(302);
    expect(localizacao(r)).toBe('/entrar');
  });
});

describe('o middleware confere a ASSINATURA do token (getClaims), não confia no cookie', () => {
  it('cookie com o access token adulterado (outro "sub") é recusado', async () => {
    const { jarro } = await entrar();
    const sessao = lerSessao(jarro);
    const [cab, payload, assinatura] = sessao.access_token.split('.');
    const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    claims.sub = randomUUID(); // "sou outra pessoa"
    const forjado = [cab, Buffer.from(JSON.stringify(claims)).toString('base64url'), assinatura].join('.');
    const r = await pedir('/', { jarro: cookieComSessao(jarro, { ...sessao, access_token: forjado }) });
    expect(r.status, 'claims adulteradas passaram: getSession/decodificação sem verificar assinatura?').toBe(302);
    expect(localizacao(r)).toBe('/entrar');
  });

  it('cookie com um JWT inventado (assinatura falsa) é recusado', async () => {
    const { jarro } = await entrar();
    const sessao = lerSessao(jarro);
    const falso = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', sessao.access_token.split('.')[1], 'AAAA'].join('.');
    const r = await pedir('/', { jarro: cookieComSessao(jarro, { ...sessao, access_token: falso }) });
    expect(r.status).toBe(302);
    expect(localizacao(r)).toBe('/entrar');
  });
});

describe('renovação da sessão no servidor (B4: token de 15 min)', () => {
  it('access token vencido + refresh token válido: a página abre (200) e o cookie é renovado, sem pedir login', async () => {
    const { jarro } = await entrar();
    const sessao = lerSessao(jarro);
    const vencida = cookieComSessao(jarro, { ...sessao, expires_at: Math.floor(Date.now() / 1000) - 60 });
    const r = await pedir('/', { jarro: vencida });
    expect(r.status, 'a dona seria jogada para o login a cada 15 min').toBe(200);
    expect(await r.text()).toContain(nomeDaConfeitaria);
    const renovado = lerSessao(vencida);
    expect(renovado.expires_at).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(renovado.refresh_token, 'o refresh token gira a cada renovação').not.toBe(sessao.refresh_token);
  });

  it('access token vencido + refresh token inventado: volta para o login', async () => {
    const { jarro } = await entrar();
    const sessao = lerSessao(jarro);
    const r = await pedir('/', {
      jarro: cookieComSessao(jarro, { ...sessao, expires_at: Math.floor(Date.now() / 1000) - 60, refresh_token: 'inventado123' }),
    });
    expect(r.status).toBe(302);
    expect(localizacao(r)).toBe('/entrar');
  });
});

describe('logout', () => {
  it('POST /sair apaga o cookie, manda para /entrar e as páginas voltam a pedir login', async () => {
    const { jarro } = await entrar();
    const r = await pedir('/sair', { metodo: 'POST', jarro });
    expect(r.status).toBe(303);
    expect(localizacao(r)).toBe('/entrar');
    expect(nomesDeSessao(jarro), 'cookie da sessão deveria ter sido apagado').toEqual([]);
    const depois = await pedir('/', { jarro });
    expect(depois.status).toBe(302);
    expect(localizacao(depois)).toBe('/entrar');
  });

  it('o refresh token de antes do logout é RECUSADO pelo Auth (revogado, não só esquecido pelo navegador)', async () => {
    const { jarro } = await entrar();
    const antigo = lerSessao(jarro).refresh_token as string;
    await pedir('/sair', { metodo: 'POST', jarro });
    // Chamada direta ao Auth, como um atacante com o token roubado faria (a chave anon é pública).
    const r = await clienteAnon().auth.refreshSession({ refresh_token: antigo });
    expect(r.error, 'o logout não revogou o refresh token: quem o roubou continua entrando').not.toBeNull();
    expect(r.data.session).toBeNull();
  });

  it('o cookie guardado antes do logout (reenviado por um atacante) não renova a sessão depois dele', async () => {
    const { jarro } = await entrar();
    const sessao = lerSessao(jarro);
    const copia = cookieComSessao(jarro, { ...sessao, expires_at: Math.floor(Date.now() / 1000) - 60 }); // vencido
    await pedir('/sair', { metodo: 'POST', jarro });
    const r = await pedir('/', { jarro: copia });
    expect(r.status).toBe(302);
    expect(localizacao(r)).toBe('/entrar');
  });

  it('GET /sair não faz logout (senão um <img src="/sair"> em outro site derrubaria a sessão): 405 e a sessão segue válida', async () => {
    const { jarro } = await entrar();
    const r = await pedir('/sair', { jarro });
    expect(r.status).toBe(405);
    expect(r.headers.get('allow')).toBe('POST');
    expect((await pedir('/', { jarro })).status).toBe(200);
  });

  it('logout vale só para ESTE aparelho: a outra sessão da mesma dona continua e consegue renovar o token', async () => {
    const celular = (await entrar()).jarro;
    const pc = (await entrar()).jarro;
    await pedir('/sair', { metodo: 'POST', jarro: celular });
    expect((await pedir('/', { jarro: pc })).status).toBe(200);
    // O access token do PC ainda valeria por minutos mesmo com o refresh token revogado; para provar que o refresh token
    // do PC sobreviveu ao logout do celular, vence-se o access token e confere-se que a renovação funciona.
    const vencida = cookieComSessao(pc, { ...lerSessao(pc), expires_at: Math.floor(Date.now() / 1000) - 60 });
    const r = await pedir('/', { jarro: vencida });
    expect(r.status, 'o logout do celular derrubou o PC (signOut global em vez de local)').toBe(200);
  });

  it('LIMITE CONHECIDO (B4): o access token emitido antes do logout segue aceito pelo middleware até vencer (no máx. 15 min)', async () => {
    // O que o logout revoga é o REFRESH token (provado acima). O access token é um JWT conferido só pela assinatura e
    // pela validade: o Auth não é consultado a cada requisição. Por isso o prazo curto (jwt_expiry = 900): é ele que limita
    // o quanto um cookie roubado e reenviado depois do logout ainda abre páginas. Se este teste ficar vermelho porque o
    // middleware passou a consultar o Auth (getUser) a cada requisição, a janela deixou de existir: atualize o teste e o
    // DECISOES (custo: uma ida ao Auth por requisição).
    const { jarro } = await entrar();
    const copia = new Map(jarro); // o atacante guardou o cookie antes do logout
    await pedir('/sair', { metodo: 'POST', jarro });
    const r = await pedir('/', { jarro: copia });
    expect(r.status).toBe(200);
    const { exp } = JSON.parse(Buffer.from(lerSessao(copia).access_token.split('.')[1], 'base64url').toString('utf8')) as { exp: number };
    expect(exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(900);
  });
});

describe('CSRF: POST vindo de outro site', () => {
  it('login com Origin de outro site é recusado (403), sem cookie de sessão', async () => {
    const jarro: Jarro = new Map();
    const r = await pedir('/entrar', { metodo: 'POST', jarro, corpo: { email, senha }, origem: 'https://site-mau.exemplo.test' });
    expect(r.status).toBe(403);
    expect(nomesDeSessao(jarro)).toEqual([]);
  });

  it('Origin "null" (iframe isolado, página local) também é recusado', async () => {
    const r = await pedir('/entrar', { metodo: 'POST', corpo: { email, senha }, origem: 'null' });
    expect(r.status).toBe(403);
  });

  it('o content-type não esconde o ataque: JSON com Origin de outro site também é recusado', async () => {
    // O check embutido do Astro só olha formulários (urlencoded/multipart/text-plain). O app confere para todo
    // método que altera estado, qualquer que seja o content-type.
    const jarro: Jarro = new Map();
    const r = await pedir('/entrar', {
      metodo: 'POST',
      jarro,
      corpo: { email, senha },
      tipo: 'application/json',
      origem: 'https://site-mau.exemplo.test',
    });
    expect(r.status).toBe(403);
    expect(nomesDeSessao(jarro)).toEqual([]);
  });

  it('logout com Origin de outro site é recusado (403) e a sessão continua valendo', async () => {
    const { jarro } = await entrar();
    const r = await pedir('/sair', { metodo: 'POST', jarro, origem: 'https://site-mau.exemplo.test' });
    expect(r.status).toBe(403);
    expect((await pedir('/', { jarro })).status).toBe(200);
  });

  it('POST sem Origin e sem Sec-Fetch-Site (cliente que não é navegador) também é recusado', async () => {
    const r = await pedir('/entrar', { metodo: 'POST', corpo: { email, senha }, origem: null });
    expect(r.status).toBe(403);
  });

  it('o navegador que avisa "Sec-Fetch-Site: cross-site" é recusado mesmo com Origin do próprio app forjado', async () => {
    const r = await pedir('/entrar', {
      metodo: 'POST',
      corpo: { email, senha },
      cabecalhos: { 'sec-fetch-site': 'cross-site' },
    });
    expect(r.status).toBe(403);
  });
});

describe('redirect aberto: ?volta=', () => {
  it('login com ?volta= de outro site cai em "/" (nunca sai do app)', async () => {
    for (const volta of ['https://site-mau.exemplo.test', '//site-mau.exemplo.test', '/\\site-mau.exemplo.test', 'javascript:alert(1)']) {
      const { r } = await entrar(`/entrar?volta=${encodeURIComponent(volta)}`);
      expect(r.status).toBe(303);
      expect(localizacao(r), `volta=${volta}`).toBe('/');
    }
  });

  it('login com ?volta= interno volta para lá', async () => {
    const { r } = await entrar(`/entrar?volta=${encodeURIComponent('/vendas?dia=2026-12-01')}`);
    expect(localizacao(r)).toBe('/vendas?dia=2026-12-01');
  });

  it('?volta= de outro site no GET de /entrar de quem já tem sessão também não vaza', async () => {
    const { jarro } = await entrar();
    const r = await pedir(`/entrar?volta=${encodeURIComponent('https://site-mau.exemplo.test')}`, { jarro });
    expect(r.status).toBe(302);
    expect(localizacao(r)).toBe('/');
  });
});

describe('login errado', () => {
  const MENSAGEM = 'E-mail ou senha incorretos';

  it('senha errada: 401, mensagem genérica, nenhum cookie de sessão', async () => {
    const { r, jarro } = await entrar('/entrar', { email, senha: `${senha}x` });
    expect(r.status).toBe(401);
    expect(await r.text()).toContain(MENSAGEM);
    expect(nomesDeSessao(jarro)).toEqual([]);
  });

  it('e-mail que não existe: a MESMA resposta (não revela quais e-mails têm conta)', async () => {
    const certoErrado = await entrar('/entrar', { email, senha: `${senha}x` });
    const inexistente = await entrar('/entrar', { email: `ninguem-${randomUUID()}@exemplo.test`, senha });
    expect(inexistente.r.status).toBe(certoErrado.r.status);
    const normaliza = (html: string) => html.replace(/value="[^"]*"/g, 'value=""');
    expect(normaliza(await inexistente.r.text())).toBe(normaliza(await certoErrado.r.text()));
  });

  it('a mensagem não aponta qual campo estava errado', async () => {
    const html = await (await entrar('/entrar', { email: `ninguem-${randomUUID()}@exemplo.test`, senha: 'qualquer-coisa-12' })).r.text();
    expect(html).not.toMatch(/n[ãa]o (existe|encontrad)|usu[áa]ri[oa] inv[áa]lid|senha (est[áa] )?(errada|incorreta)(?!s)/i);
  });

  it('campos vazios, e-mail gigante e senha gigante não derrubam o servidor (sem 500) e não logam', async () => {
    const casos = [
      { email: '', senha: '' },
      { email: 'a'.repeat(5000) + '@exemplo.test', senha },
      { email, senha: 'a'.repeat(5000) },
      { email: '<script>alert(1)</script>', senha },
    ];
    for (const c of casos) {
      const { r, jarro } = await entrar('/entrar', c);
      expect(r.status, JSON.stringify(c).slice(0, 40)).toBeLessThan(500);
      expect(r.status).not.toBe(303);
      expect(nomesDeSessao(jarro)).toEqual([]);
    }
  });

  it('o e-mail digitado volta no formulário escapado (XSS refletido não executa) e a senha nunca volta', async () => {
    const ataque = '"><script>alert(1)</script>';
    const html = await (await entrar('/entrar', { email: ataque, senha: 'senha-qualquer-12' })).r.text();
    // O texto fica DENTRO do atributo value="...": a aspa do ataque virou &quot; e não fecha o atributo, então o
    // <script> é só texto. Tirando o conteúdo do atributo, o único <script> que sobra é o arquivo externo do Turnstile
    // (plano 03-04): nenhum dos que o ataque tentou injetar.
    expect(html).toContain('value="&quot;');
    const semValores = html.replace(/value="[^"]*"/g, 'value=""');
    expect(semValores.match(/<script/gi)).toHaveLength(1);
    expect(semValores).toContain('<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"');
    expect(semValores).not.toContain('alert(1)');
    expect(html).not.toContain('senha-qualquer-12');
  });

  it('corpo que não é formulário (JSON) com a Origin certa não loga', async () => {
    const jarro: Jarro = new Map();
    const r = await pedir('/entrar', { metodo: 'POST', jarro, corpo: { email, senha }, tipo: 'application/json' });
    expect(r.status).not.toBe(303);
    expect(r.status).toBeLessThan(500);
    expect(nomesDeSessao(jarro)).toEqual([]);
  });
});

describe('cabeçalhos de segurança em toda resposta', () => {
  async function conferir(r: Response, nome: string) {
    const csp = r.headers.get('content-security-policy') ?? '';
    expect(csp, `${nome}: CSP ausente`).not.toBe('');
    expect(csp, `${nome}: unsafe-eval`).not.toContain("'unsafe-eval'");
    expect(csp, `${nome}: frame-ancestors`).toContain("frame-ancestors 'none'");
    expect(r.headers.get('referrer-policy'), `${nome}: Referrer-Policy`).toBe('strict-origin-when-cross-origin');
    expect(r.headers.get('x-content-type-options'), `${nome}: nosniff`).toBe('nosniff');
    expect(r.headers.get('x-frame-options'), `${nome}: X-Frame-Options`).toBe('DENY');
    expect(r.headers.get('permissions-policy'), `${nome}: Permissions-Policy`).toContain('camera=()');
  }

  it('na tela de entrada (200), no redirecionamento (302), no 404 e no 403', async () => {
    await conferir(await pedir('/entrar'), '/entrar');
    await conferir(await pedir('/vendas'), 'redirecionamento 302');
    await conferir(await pedir('/entrar', { metodo: 'POST', corpo: { email, senha }, origem: 'https://site-mau.exemplo.test' }), '403 de CSRF');
    const { r, jarro } = await entrar();
    await conferir(r, 'login 303');
    await conferir(await pedir('/', { jarro }), '/ logada');
    const inexistente = await pedir(`/nao-existe-${Date.now()}`, { jarro });
    expect(inexistente.status).toBe(404); // logada, a rota que não existe é 404 (sem sessão cairia no login)
    await conferir(inexistente, '404 logada');
  });

  it('páginas com dado da usuária não ficam em cache (Cache-Control: no-store): o "voltar" não mostra a página depois do logout', async () => {
    const { jarro } = await entrar();
    const r = await pedir('/', { jarro });
    expect(r.headers.get('cache-control')).toMatch(/no-store/);
  });
});
