// F10 da auditoria 019 (Fase 3.1, plano 04): o portão do 2º fator não pode acreditar no cookie.
//
// O cookie de sessão do @supabase/ssr guarda o access token (JWT, ASSINADO pelo Auth) e, junto, o objeto `user` inteiro, só
// codificado em base64 (qualquer um edita). O middleware perguntava "esta conta tem TOTP?" ao `user.factors` do cookie. A 019
// trocou `user.factors` por [] e a sessão aal1 de uma conta COM TOTP abriu as páginas do app (200), sem o código.
// Os dados continuavam protegidos (o banco exige aal2), mas o portão era decidido por uma dica que o cliente controla.
//
// Agora a decisão vem do banco (`public.mfa_pendente()`: claim `aal` do JWT conferido + fatores verificados em
// auth.mfa_factors). O teste refaz o ataque: com o cookie adulterado, a resposta tem de ser o redirecionamento ao código.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOKEN_CAPTCHA_DE_TESTE, clienteAdmin, clienteAnon, limpar, loginDeTeste } from './ambiente';
import { subirApp, type AppNoAr } from './app';
import { codigoTotp } from './totp';

const A = '00000000-0000-0000-0000-00000000000a';
const PORTA = 4389; // 4390 enumeracao-tempo, 4391 corrida-login ... 4400 Playwright
const admin = clienteAdmin();
let app: AppNoAr;
const usuarias: { id: string; fator?: string }[] = [];

const hex4 = () => randomBytes(2).toString('hex');
const ipNovo = () => `2001:db8:${hex4()}:${hex4()}::${hex4()}`;
type Jarro = Map<string, string>;

function guardarCookies(jarro: Jarro, r: Response): void {
  for (const linha of r.headers.getSetCookie()) {
    const [par, ...atributos] = linha.split(';').map((p) => p.trim());
    const i = par.indexOf('=');
    const apagado = par.slice(i + 1) === '' || atributos.some((a) => /^max-age=0$/i.test(a));
    if (apagado) jarro.delete(par.slice(0, i));
    else jarro.set(par.slice(0, i), par.slice(i + 1));
  }
}

async function pedir(caminho: string, jarro: Jarro, corpo?: Record<string, string>): Promise<Response> {
  const cabecalhos: Record<string, string> = { 'cf-connecting-ip': ipNovo() };
  if (jarro.size > 0) cabecalhos.cookie = [...jarro].map(([n, v]) => `${n}=${v}`).join('; ');
  if (corpo) {
    cabecalhos.origin = app.base;
    cabecalhos['content-type'] = 'application/x-www-form-urlencoded';
  }
  const r = await fetch(`${app.base}${caminho}`, {
    method: corpo ? 'POST' : 'GET', headers: cabecalhos, body: corpo ? new URLSearchParams(corpo).toString() : undefined, redirect: 'manual',
  });
  guardarCookies(jarro, r);
  return r;
}

const nomesDeSessao = (jarro: Jarro) => [...jarro.keys()].filter((n) => /^sb-.+-auth-token(\.\d+)?$/.test(n)).sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));

/** Abre o cookie da sessão, deixa `mexer` alterar o objeto e grava de volta (mesmo formato: "base64-" + base64url do JSON). */
function adulterar(jarro: Jarro, mexer: (sessao: Record<string, unknown>) => void): void {
  const nomes = nomesDeSessao(jarro);
  const bruto = nomes.map((n) => jarro.get(n)).join('');
  const sessao = JSON.parse(Buffer.from(bruto.slice('base64-'.length), 'base64url').toString('utf8')) as Record<string, unknown>;
  mexer(sessao);
  for (const n of nomes) jarro.delete(n);
  const base = nomes[0].replace(/\.\d+$/, '');
  jarro.set(base, `base64-${Buffer.from(JSON.stringify(sessao)).toString('base64url')}`);
}

/** Conta com TOTP VERIFICADO (pela API do Auth, como a tela faria) e vínculo com a confeitaria A. */
async function contaComTotp(): Promise<{ email: string; senha: string }> {
  const email = `f10-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url');
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  const registro: { id: string; fator?: string } = { id: criada.data.user.id };
  usuarias.push(registro);
  const vinculo = await admin.from('membro').insert({ confeitaria_id: A, user_id: registro.id, papel: 'dona' });
  if (vinculo.error) throw vinculo.error;
  const c = clienteAnon();
  const login = await loginDeTeste(c, email, senha);
  if (login.error) throw login.error;
  const fator = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Aparelho principal' });
  if (fator.error || !fator.data) throw fator.error ?? new Error('fator não criado');
  registro.fator = fator.data.id;
  const ok = await c.auth.mfa.challengeAndVerify({ factorId: fator.data.id, code: await codigoTotp(fator.data.totp.secret) });
  if (ok.error) throw ok.error;
  return { email, senha };
}

async function entrar(u: { email: string; senha: string }): Promise<Jarro> {
  const jarro: Jarro = new Map();
  const r = await pedir('/entrar', jarro, { email: u.email, senha: u.senha, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE });
  expect(r.status).toBe(303);
  return jarro;
}

beforeAll(async () => {
  app = await subirApp(PORTA);
}, 240_000);

afterAll(async () => {
  app?.parar();
  await limpar([
    ...usuarias.flatMap((u): [string, () => PromiseLike<{ error: unknown }>][] => [
      ...(u.fator ? [['fator TOTP de teste', () => admin.auth.admin.mfa.deleteFactor({ id: u.fator!, userId: u.id })] as [string, () => PromiseLike<{ error: unknown }>]] : []),
      ['vínculo de teste', () => admin.from('membro').delete().eq('user_id', u.id)],
      ['usuária de teste', () => admin.auth.admin.deleteUser(u.id)],
    ]),
  ]);
});

describe('F10: o portão do 2º fator decide pelo JWT e pelo banco, nunca pelo cookie', () => {
  it('controle: conta com TOTP, sessão aal1 SEM adulterar: / manda ao código', async () => {
    const jarro = await entrar(await contaComTotp());
    const r = await pedir('/', jarro);
    expect([302, 303]).toContain(r.status);
    expect(r.headers.get('location')).toMatch(/^\/entrar\/verificar/);
  });

  it('o ataque da 019: cookie com user.factors = [] continua mandando ao código, em / e em /configuracoes/seguranca', async () => {
    const jarro = await entrar(await contaComTotp());
    adulterar(jarro, (sessao) => {
      const user = sessao.user as Record<string, unknown>;
      user.factors = [];
    });
    for (const caminho of ['/', '/configuracoes/seguranca']) {
      const r = await pedir(caminho, jarro);
      expect([302, 303], caminho).toContain(r.status);
      expect(r.headers.get('location'), caminho).toMatch(/^\/entrar\/verificar/);
    }
  });

  it('cookie sem o objeto user inteiro: o app NÃO abre (vai ao código ou de volta à entrada; nunca 200)', async () => {
    const jarro = await entrar(await contaComTotp());
    adulterar(jarro, (sessao) => {
      delete sessao.user;
    });
    const r = await pedir('/', jarro);
    expect([302, 303]).toContain(r.status);
    expect(r.headers.get('location')).toMatch(/^\/entrar/);
  });

  it('conta SEM TOTP em aal1 abre normalmente (nada de código para quem não ativou)', async () => {
    const email = `f10-sem-${randomUUID()}@exemplo.test`;
    const senha = randomBytes(18).toString('base64url');
    const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
    if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
    usuarias.push({ id: criada.data.user.id });
    await admin.from('membro').insert({ confeitaria_id: A, user_id: criada.data.user.id, papel: 'dona' });
    const jarro = await entrar({ email, senha });
    expect((await pedir('/', jarro)).status).toBe(200);
  });
});
