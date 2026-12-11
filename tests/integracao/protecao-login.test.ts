// Proteção de login pela REDE de verdade (Fase 3, plano 03-04, achado B2): o app roda no workerd (`astro preview`) e fala
// com o Supabase LOCAL (Auth com CAPTCHA ligado + as RPCs do contador do 03-03). Sem mock.
//
// O que cada bloco prova:
//   - a tela de entrada monta o widget do Turnstile e SÓ ela abre a CSP para a Cloudflare;
//   - escada por e-mail: 1ª a 3ª falha sem desafio; a partir da 4ª o desafio fica visível; envio sem token é recusado;
//     6ª falha: espera de 30 s, e durante a espera nem a SENHA CERTA entra (o servidor não chama o Auth);
//   - e-mail inexistente e e-mail com conta recebem EXATAMENTE as mesmas respostas (sem enumeração);
//   - login certo depois do desafio zera o contador do e-mail;
//   - por IP: 10 falhas de e-mails diferentes pedem o desafio, e o `X-Forwarded-For` mandado pelo cliente é IGNORADO;
//     endereços do mesmo /64 do IPv6 contam juntos;
//   - rate limit do Worker no POST: 20 por minuto por IP, depois 429 sem tocar o Auth nem o banco.
//
// Isolamento (os contadores vivem no banco, que dura entre execuções): cada teste usa um e-mail e um IP IPv6 ALEATÓRIOS
// (a /64 muda a cada teste). O `afterAll` zera os e-mails pela função de sucesso; as linhas de IP somem em 24 h.
// Senhas aleatórias só em memória; e-mails @exemplo.test; IPs na faixa de documentação 2001:db8::/32 (RFC 3849).
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashDoEmail, hashDoIp } from '../../src/lib/seguranca/hash';
import { TOKEN_CAPTCHA_DE_TESTE, clienteAdmin, clienteAnon, limpar, loginDeTeste } from './ambiente';
import { lerDevVar, subirApp, type AppNoAr, provaDoLogin } from './app';

// Prova de origem das RPCs login_* (Fase 3.1, F1): o teste chama as funções como o Worker, com o segredo do .dev.vars.
const PROVA = await provaDoLogin();

const PORTA = 4396; // 4399 app-no-ar, 4398 sessao, 4397 sem-supabase-no-navegador, 4400 Playwright
const admin = clienteAdmin();
const anon = clienteAnon();
const CAMPO_TOKEN = 'cf-turnstile-response';

let app: AppNoAr;
let segredo = '';
let chaveDoSite = '';
let idsDeUsuarias: string[] = [];
const emailsUsados: string[] = []; // para zerar os contadores no fim
let limpador: ReturnType<typeof clienteAnon>; // sessão que chama login_registrar_sucesso na limpeza

// -------------------------------------------------------------------------------------------------------------------
// Ajudantes
// -------------------------------------------------------------------------------------------------------------------

const hex4 = () => randomBytes(2).toString('hex');
/** IPv6 aleatório de documentação. Cada chamada cai numa /64 NOVA (os 4 primeiros grupos mudam). */
const ipNovo = () => `2001:db8:${hex4()}:${hex4()}::${hex4()}`;
/** Outro endereço da MESMA /64 do `ip` dado. */
const mesmaRede = (ip: string) => `${ip.split('::')[0]}::${hex4()}`;
const emailNovo = () => {
  const e = `prot-${randomUUID()}@exemplo.test`;
  emailsUsados.push(e);
  return e;
};

async function criarUsuaria(): Promise<{ email: string; senha: string }> {
  const email = emailNovo();
  const senha = randomBytes(18).toString('base64url');
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idsDeUsuarias.push(criada.data.user.id);
  return { email, senha };
}

interface Resposta {
  status: number;
  html: string;
  cabecalhos: Headers;
  cookies: string[];
  /** Texto do aviso `role="alert"` (sem os números, para comparar respostas), ou null. */
  alerta: string | null;
  /** `data-appearance` do widget: 'interaction-only' (discreto) ou 'always' (desafio visível); null = sem widget. */
  widget: string | null;
}

interface Envio {
  email?: string;
  senha?: string;
  /** undefined = token de teste; null = não manda o campo. */
  token?: string | null;
  ip?: string | null; // null = não manda CF-Connecting-IP (ambiente local)
  xff?: string;
  metodo?: 'GET' | 'POST';
}

async function pedirEntrar(o: Envio = {}): Promise<Resposta> {
  const metodo = o.metodo ?? 'POST';
  const cabecalhos: Record<string, string> = { origin: app.base };
  if (o.ip !== null) cabecalhos['cf-connecting-ip'] = o.ip ?? ipNovo();
  if (o.xff) cabecalhos['x-forwarded-for'] = o.xff;
  let corpo: string | undefined;
  if (metodo === 'POST') {
    const campos: Record<string, string> = { email: o.email ?? '', senha: o.senha ?? '' };
    const token = o.token === undefined ? TOKEN_CAPTCHA_DE_TESTE : o.token;
    if (token !== null) campos[CAMPO_TOKEN] = token;
    cabecalhos['content-type'] = 'application/x-www-form-urlencoded';
    corpo = new URLSearchParams(campos).toString();
  }
  const r = await fetch(`${app.base}/entrar`, { method: metodo, headers: cabecalhos, body: corpo, redirect: 'manual' });
  const html = await r.text();
  const alerta = /<p[^>]*role="alert"[^>]*>\s*([\s\S]*?)\s*<\/p>/.exec(html)?.[1] ?? null;
  return {
    status: r.status,
    html,
    cabecalhos: r.headers,
    cookies: r.headers.getSetCookie(),
    // os segundos mudam de uma execução para outra: para comparar respostas, "30 s" e "29 s" viram "N s"
    alerta: alerta === null ? null : alerta.replace(/\d+ (s|min)/g, 'N $1'),
    widget: /data-appearance="([^"]+)"/.exec(html)?.[1] ?? null,
  };
}

const temSessao = (r: Resposta) => r.cookies.some((c) => /^sb-.+-auth-token/.test(c) && !/max-age=0/i.test(c));

/** A situação do contador vista pelo banco (a mesma pergunta que o servidor faz), com os MESMOS hashes do servidor. */
async function situacao(email: string, ip: string) {
  const r = await anon.rpc('login_situacao', { p_prova: PROVA,
    p_email_hash: await hashDoEmail(segredo, email),
    p_ip_hash: await hashDoIp(segredo, ip),
  });
  expect(r.error).toBeNull();
  return r.data as { desafio: boolean; espera_segundos: number };
}

beforeAll(async () => {
  segredo = lerDevVar('LOGIN_HMAC_SEGREDO');
  chaveDoSite = lerDevVar('TURNSTILE_SITE_KEY');
  // Uma usuária só para a LIMPEZA: login_registrar_sucesso exige sessão.
  const dela = await criarUsuaria();
  limpador = clienteAnon();
  const login = await loginDeTeste(limpador, dela.email, dela.senha);
  if (login.error) throw login.error;
  app = await subirApp(PORTA);
}, 240_000);

afterAll(async () => {
  app?.parar();
  const passos: Parameters<typeof limpar>[0] = [];
  if (limpador) {
    for (const email of emailsUsados) {
      passos.push(['contador do e-mail de teste', async () => limpador.rpc('login_registrar_sucesso', { p_email_hash: await hashDoEmail(segredo, email) })]);
    }
  }
  for (const id of idsDeUsuarias) passos.push(['usuária de teste', () => admin.auth.admin.deleteUser(id)]);
  await limpar(passos);
});

// -------------------------------------------------------------------------------------------------------------------
// A tela e a CSP
// -------------------------------------------------------------------------------------------------------------------

describe('a tela de entrada monta o widget do Turnstile', () => {
  it('traz a <div> do widget com a chave do SITE, em modo discreto (interaction-only), e o script da Cloudflare', async () => {
    const r = await pedirEntrar({ metodo: 'GET' });
    expect(r.status).toBe(200);
    expect(r.html).toContain('class="cf-turnstile');
    expect(r.html).toContain(`data-sitekey="${chaveDoSite}"`);
    expect(r.widget).toBe('interaction-only');
    expect(r.html).toContain('<script src="https://challenges.cloudflare.com/turnstile/v0/api.js"');
    // O que NÃO pode ir ao navegador: nada do segredo do HMAC.
    expect(r.html).not.toContain(segredo);
  });

  it('a CSP da tela de entrada abre SÓ script-src e frame-src para a Cloudflare, sem unsafe-inline nem unsafe-eval', async () => {
    const csp = (await pedirEntrar({ metodo: 'GET' })).cabecalhos.get('content-security-policy') ?? '';
    // Desde o 03-07 as ilhas trazem hashes (sha256) em script-src: as FONTES (fora os hashes) continuam 'self' + Cloudflare.
    const fontesDeScript = (csp.split(';').map((d) => d.trim().split(/\s+/)).find(([n]) => n === 'script-src') ?? []).slice(1);
    expect(fontesDeScript.filter((v) => !v.startsWith("'sha256-"))).toEqual(["'self'", 'https://challenges.cloudflare.com']);
    expect(csp).toContain('frame-src https://challenges.cloudflare.com');
    expect(csp).not.toContain('unsafe-inline');
    expect(csp).not.toContain('unsafe-eval');
    expect(csp.match(/cloudflare/g)).toHaveLength(2); // exatamente 2 ocorrências: script-src e frame-src
  });

  it('as OUTRAS páginas continuam com a CSP estrita (nenhuma menção à Cloudflare)', async () => {
    const { email, senha } = await criarUsuaria();
    const entrou = await pedirEntrar({ email, senha });
    expect(entrou.status).toBe(303);
    const cookie = entrou.cookies.map((c) => c.split(';')[0]).join('; ');
    const comSessao = await fetch(`${app.base}/`, { headers: { cookie }, redirect: 'manual' });
    expect(comSessao.status).toBe(200);
    expect(comSessao.headers.get('content-security-policy')).not.toContain('cloudflare');
    const semSessao = await fetch(`${app.base}/vendas`, { redirect: 'manual' }); // 302 para /entrar, mas a resposta é de /vendas
    expect(semSessao.status).toBe(302);
    expect(semSessao.headers.get('content-security-policy')).not.toContain('cloudflare');
  });
});

// -------------------------------------------------------------------------------------------------------------------
// A escada por e-mail
// -------------------------------------------------------------------------------------------------------------------

interface Passo {
  status: number;
  alerta: string | null;
  widget: string | null;
  retryAfter: boolean;
  sessao: boolean;
}

/** Sobe a escada inteira para um e-mail e devolve o que o navegador veria em cada passo. */
async function escada(email: string, senhaCerta: string, ip: string): Promise<Passo[]> {
  const errada = `${senhaCerta}x`;
  const passos: Passo[] = [];
  const registrar = (r: Resposta) =>
    passos.push({ status: r.status, alerta: r.alerta, widget: r.widget, retryAfter: r.cabecalhos.has('retry-after'), sessao: temSessao(r) });
  for (let n = 1; n <= 4; n++) registrar(await pedirEntrar({ email, senha: errada, ip })); // 1ª a 4ª falha
  registrar(await pedirEntrar({ email, senha: senhaCerta, ip, token: null })); // sem token (senha CERTA): recusado
  registrar(await pedirEntrar({ email, senha: senhaCerta, ip, token: 'lixo com espaço' })); // token que não é token
  registrar(await pedirEntrar({ email, senha: errada, ip })); // 5ª falha
  registrar(await pedirEntrar({ email, senha: errada, ip })); // 6ª falha: começa a espera
  registrar(await pedirEntrar({ email, senha: senhaCerta, ip })); // senha CERTA durante a espera
  return passos;
}

describe('escada por e-mail (Q4): desafio a partir da 4ª falha, espera a partir da 6ª', () => {
  let doUsuario: Passo[] = [];
  let usuaria: { email: string; senha: string };
  const ip = ipNovo();

  it('1ª a 3ª falha: mensagem genérica e widget discreto; a 4ª já devolve a tela com o desafio VISÍVEL', async () => {
    usuaria = await criarUsuaria();
    doUsuario = await escada(usuaria.email, usuaria.senha, ip);
    for (const p of doUsuario.slice(0, 3)) {
      expect(p.status).toBe(401);
      expect(p.alerta).toBe('E-mail ou senha incorretos.');
      expect(p.widget).toBe('interaction-only');
      expect(p.sessao).toBe(false);
    }
    expect(doUsuario[3].status).toBe(401);
    expect(doUsuario[3].alerta).toBe('E-mail ou senha incorretos.');
    expect(doUsuario[3].widget).toBe('always');
  });

  it('com desafio ativo, envio SEM token (mesmo com a senha certa) e com token inválido são recusados, sem sessão', async () => {
    for (const p of doUsuario.slice(4, 6)) {
      expect(p.status).toBe(400);
      expect(p.alerta).toMatch(/verificação de segurança/);
      expect(p.sessao).toBe(false);
      expect(p.widget).toBe('always');
    }
  });

  it('esses envios recusados NÃO contam como falha de senha: a 5ª falha real ainda não tem espera, a 6ª tem', async () => {
    expect(doUsuario[6].status).toBe(401);
    expect(doUsuario[6].alerta).toBe('E-mail ou senha incorretos.'); // 5ª: sem espera
    expect(doUsuario[7].status).toBe(401);
    expect(doUsuario[7].alerta).toMatch(/E-mail ou senha incorretos\. Por segurança, tente de novo em N s\./); // 6ª: 30 s
    expect(doUsuario[7].retryAfter).toBe(true);
  });

  it('DURANTE a espera a senha CERTA não entra: 429, sem cookie de sessão, Retry-After, link "Esqueci minha senha"', async () => {
    const p = doUsuario[8];
    expect(p.status).toBe(429);
    expect(p.sessao).toBe(false);
    expect(p.retryAfter).toBe(true);
    expect(p.alerta).toMatch(/^Por segurança, tente de novo em N s\.$/);
    const de = await pedirEntrar({ email: usuaria.email, senha: usuaria.senha, ip }); // de novo, para olhar o HTML
    expect(de.status).toBe(429);
    expect(de.html).toContain('href="/esqueci-a-senha"');
    expect(de.html).toContain('Esqueci minha senha');
    expect(Number(de.cabecalhos.get('retry-after'))).toBeGreaterThan(0);
    expect(Number(de.cabecalhos.get('retry-after'))).toBeLessThanOrEqual(30);
  });

  it('as falhas ficaram registradas no banco ANTES da resposta: a situação já mostra desafio e espera', async () => {
    const s = await situacao(usuaria.email, ip);
    expect(s.desafio).toBe(true);
    expect(s.espera_segundos).toBeGreaterThan(0);
    expect(s.espera_segundos).toBeLessThanOrEqual(30);
  });

  it('a espera é DO E-MAIL: outra pessoa, de outra rede, entra normalmente', async () => {
    const outra = await criarUsuaria();
    const r = await pedirEntrar({ email: outra.email, senha: outra.senha });
    expect(r.status).toBe(303);
    expect(temSessao(r)).toBe(true);
  });

  it('SEM ENUMERAÇÃO: um e-mail que não existe recebe EXATAMENTE as mesmas respostas, passo a passo', async () => {
    const fantasma = emailNovo();
    const doFantasma = await escada(fantasma, 'qualquer-senha-12', ipNovo());
    expect(doFantasma).toEqual(doUsuario);
  });
});

describe('login certo zera o contador do e-mail', () => {
  it('depois de 4 falhas (desafio ativo), a senha certa COM token entra e o próximo login não pede desafio', async () => {
    const { email, senha } = await criarUsuaria();
    const ip = ipNovo();
    for (let n = 1; n <= 4; n++) await pedirEntrar({ email, senha: `${senha}x`, ip });
    expect((await situacao(email, ip)).desafio).toBe(true);

    const certo = await pedirEntrar({ email, senha, ip });
    expect(certo.status).toBe(303);
    expect(temSessao(certo)).toBe(true);
    // zerado: nem desafio nem espera para este e-mail (o IP tem só 4 falhas, longe das 10)
    expect(await situacao(email, ip)).toEqual({ desafio: false, espera_segundos: 0 });
    // e a próxima tentativa errada recomeça do zero: 401 com widget discreto
    const errada = await pedirEntrar({ email, senha: `${senha}x`, ip });
    expect(errada.status).toBe(401);
    expect(errada.widget).toBe('interaction-only');
  });
});

// -------------------------------------------------------------------------------------------------------------------
// O contador por IP
// -------------------------------------------------------------------------------------------------------------------

describe('contador por IP: 10 falhas de e-mails DIFERENTES pedem o desafio', () => {
  it('9 falhas ainda não; a 10ª sim (tela e envio sem token). O X-Forwarded-For forjado é ignorado; a /64 do IPv6 conta junta', async () => {
    const rede = ipNovo();
    for (let n = 1; n <= 9; n++) {
      // Cada tentativa: e-mail novo, ENDEREÇO diferente dentro da mesma /64 e um X-Forwarded-For forjado diferente.
      // Se o servidor lesse o X-Forwarded-For (ou contasse por endereço), os contadores se espalhariam e nada chegaria a 10.
      const r = await pedirEntrar({ email: emailNovo(), senha: 'senha-qualquer-12', ip: mesmaRede(rede), xff: `203.0.113.${n}` });
      expect(r.status).toBe(401);
    }
    expect((await pedirEntrar({ metodo: 'GET', ip: rede })).widget).toBe('interaction-only'); // 9: ainda discreto
    expect((await situacao(emailNovo(), rede)).desafio).toBe(false);

    const decima = await pedirEntrar({ email: emailNovo(), senha: 'senha-qualquer-12', ip: mesmaRede(rede), xff: '203.0.113.10' });
    expect(decima.status).toBe(401);
    expect(decima.widget).toBe('always'); // a própria resposta da 10ª já traz o desafio

    const tela = await pedirEntrar({ metodo: 'GET', ip: mesmaRede(rede) });
    expect(tela.widget).toBe('always');
    expect(tela.html).toContain('Confirme que você não é um robô');
    // E um e-mail LIMPO, vindo dessa rede, já não passa sem token.
    const semToken = await pedirEntrar({ email: emailNovo(), senha: 'senha-qualquer-12', ip: rede, token: null });
    expect(semToken.status).toBe(400);
    expect(semToken.alerta).toMatch(/verificação de segurança/);
  });

  it('outra rede não é afetada (o contador é do IP, não de todo mundo)', async () => {
    const r = await pedirEntrar({ metodo: 'GET', ip: ipNovo() });
    expect(r.widget).toBe('interaction-only');
  });

  it('o X-Forwarded-For, sozinho, nunca escolhe o IP: com o mesmo CF-Connecting-IP e XFF diferentes, as falhas se somam', async () => {
    const rede = ipNovo();
    for (let n = 1; n <= 10; n++) {
      await pedirEntrar({ email: emailNovo(), senha: 'senha-qualquer-12', ip: rede, xff: `198.51.100.${n}` });
    }
    expect((await situacao(emailNovo(), rede)).desafio).toBe(true);
  });

  it('sem CF-Connecting-IP (ambiente local) o app usa o endereço da conexão e continua funcionando', async () => {
    const r = await pedirEntrar({ email: emailNovo(), senha: 'senha-qualquer-12', ip: null });
    expect(r.status).toBe(401); // e não 503
    expect(r.alerta).toBe('E-mail ou senha incorretos.');
  });
});

// -------------------------------------------------------------------------------------------------------------------
// Rate limit do Worker
// -------------------------------------------------------------------------------------------------------------------

describe('rate limit do Worker no POST /entrar (por IP)', () => {
  // O limitador do Workers conta em JANELA FIXA de 60 s (`simple: { limit: 20, period: 60 }`). Se a virada da janela cair no
  // meio da rajada, o contador zera e o 429 chega mais tarde: exigir "429 exatamente da 21ª à 24ª" falhava ~1 vez em 3.
  // O que vale em qualquer alinhamento: (1) tudo antes do 1º 429 é atendido normalmente; (2) o 1º 429 só vem depois de
  // PELO MENOS 20 aceitos na janela; (3) ele vem, no máximo, na 41ª (uma rajada de poucos segundos cruza no máximo uma
  // virada); (4) a resposta do 429 tem o formato certo.
  const LIMITE = 20;
  const MAXIMO = 2 * LIMITE + 1;

  /** Manda POSTs vazios do mesmo IP até o 1º 429 (ou até MAXIMO). Devolve os status e a resposta do 1º 429. */
  async function ateOPrimeiro429(ip: string) {
    const status: number[] = [];
    for (let n = 1; n <= MAXIMO; n++) {
      // E-mail e senha vazios: a resposta normal é 400 ("Informe o e-mail e a senha"), o que isola o limite de qualquer
      // outro efeito (nem Auth nem contador entram na conta).
      const r = await pedirEntrar({ ip });
      status.push(r.status);
      if (r.status === 429) return { status, primeiro429: r };
    }
    return { status, primeiro429: null };
  }

  it('passa de 20 POSTs por minuto do mesmo IP: 429 com página amigável, Retry-After e SEM tocar no contador nem no Auth', async () => {
    const ip = ipNovo();
    const { status, primeiro429 } = await ateOPrimeiro429(ip);
    expect(primeiro429, `nenhum 429 em ${MAXIMO} POSTs: ${status.join(',')}`).not.toBeNull();
    const antes = status.slice(0, -1);
    expect(antes.length).toBeGreaterThanOrEqual(LIMITE);
    expect(antes.every((s) => s === 400)).toBe(true);
    expect(primeiro429?.alerta).toBe('Muitas tentativas vindas desta rede. Aguarde N minuto e tente de novo.'); // "1 min" vira "N min" na normalização
    expect(primeiro429?.cabecalhos.get('retry-after')).toBe('60');
    expect(primeiro429?.html).toContain('<form'); // página inteira, não um erro seco
    // Outro IP não é afetado.
    expect((await pedirEntrar({ ip: ipNovo() })).status).toBe(400);
  }, 120_000); // desde o F4 (Fase 3.1) cada POST recusado leva ~1 s (tempo mínimo), e aqui são mais de 20 em sequência

  it('o limite só vale para o POST: a tela (GET) continua abrindo para o IP que estourou', async () => {
    const ip = ipNovo();
    const { primeiro429 } = await ateOPrimeiro429(ip);
    expect(primeiro429).not.toBeNull();
    expect((await pedirEntrar({ metodo: 'GET', ip })).status).toBe(200);
  }, 120_000);
});
