// F2 e F3 da auditoria 019 (Fase 3.1, plano 02), pela rede de verdade: banco local + app no workerd (`astro preview`).
//
// F2, a CORRIDA. Antes, o servidor fazia "consultar a situação" e só depois do Auth "gravar a falha". Com 40 requisições ao
// mesmo tempo, todas consultavam antes de qualquer uma gravar, e as 40 passavam (019: 40 x 401, nenhum 429). Agora a
// tentativa é RESERVADA no banco, sob uma trava por e-mail, ANTES do Auth: a 7ª só confere depois que as 6 anteriores
// gravaram. Este é o teste que a mutação M6 (tirar a trava) precisa deixar vermelho.
//
// F3, a letra "İ" (U+0130). O Auth (Go) trata "İii-x@..." como a conta "iii-x@...", mas o JavaScript gerava outro hash, ou
// seja, outro contador. Agora e-mail fora de ASCII cai num balde único e NEM CHEGA ao Auth: nem a senha certa entra por ele,
// e /esqueci-a-senha não manda e-mail.
//
// Isolamento: e-mails e IPs aleatórios por execução (IPv6 de documentação, 2001:db8::/32); contadores zerados no afterAll.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashDoEmail } from '../../src/lib/seguranca/hash';
import { TOKEN_CAPTCHA_DE_TESTE, clienteAdmin, clienteAnon, emailsPara, limpar, loginDeTeste } from './ambiente';
import { lerDevVar, provaDoLogin, subirApp, type AppNoAr } from './app';

const PROVA = await provaDoLogin();
const PORTA = 4391; // 4392 ilhas-csp-tema, 4393 mfa, 4394 aviso-login ... 4400 Playwright
const PARALELAS = 40; // o número da 019
const PERMITIDAS = 6; // a escada: a partir da 6ª falha, espera

const admin = clienteAdmin();
let app: AppNoAr;
let segredo = '';
const idsDeUsuarias: string[] = [];
const hashesUsados: string[] = [];
let limpador: ReturnType<typeof clienteAnon>;

const hex4 = () => randomBytes(2).toString('hex');
const ipNovo = () => `2001:db8:${hex4()}:${hex4()}::${hex4()}`;
const hashNovo = () => randomBytes(32).toString('hex');

async function criarUsuaria(prefixo: string): Promise<{ email: string; senha: string }> {
  const email = `${prefixo}-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url'); // só em memória
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idsDeUsuarias.push(criada.data.user.id);
  return { email, senha };
}

async function post(caminho: string, campos: Record<string, string>, ip = ipNovo()): Promise<{ status: number; html: string; cookies: string[] }> {
  const r = await fetch(`${app.base}${caminho}`, {
    method: 'POST',
    headers: { origin: app.base, 'cf-connecting-ip': ip, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...campos, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE }).toString(),
    redirect: 'manual',
  });
  return { status: r.status, html: await r.text(), cookies: r.headers.getSetCookie() };
}

const alerta = (html: string) => /<p[^>]*role="alert"[^>]*>\s*([\s\S]*?)\s*<\/p>/.exec(html)?.[1] ?? null;
const temSessao = (cookies: string[]) => cookies.some((c) => /^sb-.+-auth-token/.test(c) && !/max-age=0/i.test(c));

beforeAll(async () => {
  segredo = lerDevVar('LOGIN_HMAC_SEGREDO');
  const dela = await criarUsuaria('limpador');
  limpador = clienteAnon();
  const login = await loginDeTeste(limpador, dela.email, dela.senha);
  if (login.error) throw login.error;
  app = await subirApp(PORTA);
}, 240_000);

afterAll(async () => {
  app?.parar();
  await limpar([
    ...hashesUsados.map((h): [string, () => PromiseLike<{ error: unknown }>] => [
      'contador do e-mail de teste', () => limpador.rpc('login_registrar_sucesso', { p_email_hash: h }),
    ]),
    ...idsDeUsuarias.map((id): [string, () => PromiseLike<{ error: unknown }>] => ['usuária de teste', () => admin.auth.admin.deleteUser(id)]),
  ]);
});

describe('F2: a corrida', () => {
  it(`no banco: ${PARALELAS} reservas simultâneas do MESMO e-mail (IPs diferentes) dão no máximo ${PERMITIDAS} permitidas`, async () => {
    const email = hashNovo();
    hashesUsados.push(email);
    // Um cliente por chamada: cada uma vira uma requisição HTTP própria, ou seja, uma conexão e uma transação próprias no banco.
    const respostas = await Promise.all(
      Array.from({ length: PARALELAS }, () =>
        clienteAnon().rpc('login_reservar_tentativa', { p_email_hash: email, p_ip_hash: hashNovo(), p_prova: PROVA }),
      ),
    );
    for (const r of respostas) expect(r.error).toBeNull();
    const permitidas = respostas.filter((r) => (r.data as { permitido: boolean }).permitido).length;
    expect(permitidas).toBe(PERMITIDAS);
  });

  it(`pelo app (o comando da 019): ${PARALELAS} POST /entrar simultâneos, senha errada: no máximo ${PERMITIDAS} chegam ao Auth (401), o resto é 429`, async () => {
    const email = `alvo-${randomUUID()}@exemplo.test`;
    hashesUsados.push(await hashDoEmail(segredo, email));
    const respostas = await Promise.all(
      Array.from({ length: PARALELAS }, () => post('/entrar', { email, senha: 'chute-errado-123456' })),
    );
    const contagem = respostas.reduce<Record<number, number>>((c, r) => ({ ...c, [r.status]: (c[r.status] ?? 0) + 1 }), {});
    expect(contagem[401] ?? 0, JSON.stringify(contagem)).toBeLessThanOrEqual(PERMITIDAS);
    expect((contagem[401] ?? 0) + (contagem[429] ?? 0), JSON.stringify(contagem)).toBe(PARALELAS);
  }, 60_000);
});

describe('F3: e-mail fora de ASCII não chega ao Auth', () => {
  it('a SENHA CERTA com "İ" no lugar de "i" não entra: a resposta é a de senha errada', async () => {
    const { email, senha } = await criarUsuaria('iii');
    const variante = `İ${email.slice(1)}`; // "İii-..." : para o Auth (Go), a mesma conta
    hashesUsados.push(await hashDoEmail(segredo, variante));

    const certa = await post('/entrar', { email: variante, senha });
    const errada = await post('/entrar', { email: `nao-existe-${randomUUID()}@exemplo.test`, senha: 'chute-errado-123456' });
    expect(certa.status).toBe(401);
    expect(temSessao(certa.cookies)).toBe(false);
    expect(alerta(certa.html)).toBe(alerta(errada.html));

    // Controle: a mesma senha, com o e-mail ASCII, entra (a conta existe e a senha é a certa).
    const ascii = await post('/entrar', { email, senha });
    expect(ascii.status).toBe(303);
  });

  // CARACTERÍSTICA (não fica vermelho sem a correção, e isso foi conferido): o próprio Auth recusa e-mail fora de ASCII no
  // /recover (400 validation_failed), então o "İ" nunca mandou e-mail de recuperação. A correção do app (o balde não chama o
  // Auth) é por coerência com /entrar; este teste garante que a resposta continua igual e que nada sai, se o Auth mudar.
  it('/esqueci-a-senha com "İ": mesma resposta de sempre e NENHUM e-mail sai', async () => {
    const { email } = await criarUsuaria('iii');
    const variante = `İ${email.slice(1)}`;
    const r = await post('/esqueci-a-senha', { email: variante });
    const controle = await post('/esqueci-a-senha', { email: `nao-existe-${randomUUID()}@exemplo.test` });
    expect(r.status).toBe(controle.status);
    expect(r.status).toBe(200);
    // O Auth leva menos de 1 s para pôr o e-mail no Mailpit (os outros testes esperam até 15 s; aqui 4 s bastam para ver
    // que NADA chegou, e o teste vermelho, antes da correção, mostra que chegava).
    await new Promise((resolve) => setTimeout(resolve, 4_000));
    expect(await emailsPara(email)).toEqual([]);
  }, 30_000);
});
