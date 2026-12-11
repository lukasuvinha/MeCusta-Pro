// F4 da auditoria 019 (Fase 3.1, plano 03): enumeração de contas pelo TEMPO de resposta, medida de verdade.
//
// A 019 mediu: POST /entrar com senha errada levava ~181 ms para conta que existe (o Auth roda o bcrypt) e ~71 ms para
// conta que não existe, sem sobreposição. O texto era igual; o relógio, não. Este teste refaz a medição (20 + 20, IP
// aleatório por pedido) e exige:
//   - toda resposta de falha leva pelo menos o piso (800 ms, decisão P6);
//   - as MEDIANAS dos dois grupos ficam a menos de 80 ms uma da outra.
// Mediana, e não média: uma única resposta lenta (a máquina ocupada por um instante) puxa a média, mas não a mediana.
// Se o teste oscilar, a regra do plano é aumentar as amostras, nunca afrouxar o limite.
// Mesma medição em /esqueci-a-senha (lá o Auth só gera link e e-mail quando a conta existe).
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashDoEmail } from '../../src/lib/seguranca/hash';
import { TOKEN_CAPTCHA_DE_TESTE, clienteAdmin, clienteAnon, limpar, loginDeTeste } from './ambiente';
import { lerDevVar, subirApp, type AppNoAr } from './app';

const PORTA = 4390; // 4391 corrida-login, 4392 ilhas-csp-tema ... 4400 Playwright
// Por que 20 amostras e 80 ms: o jitter (0 a 200 ms, uniforme) faz a mediana de cada grupo variar sozinha. Com 12 amostras
// (como na 019) e limite de 60 ms, a diferença entre as medianas passaria do limite por puro acaso ~4% das vezes, mesmo sem
// vazamento nenhum (aconteceu na suíte completa). Com 20 e 80 ms, o falso alarme cai para ~0,05%, e o vazamento medido na
// 019 (~120 ms) continua bem acima do limite.
const AMOSTRAS = 20; // por grupo
const DIFERENCA_MAXIMA_MS = 80;
// O requisito (decisão P6), escrito aqui e NÃO importado do código: se alguém baixar o piso no código, o teste reprova (M10).
const PISO_EXIGIDO_MS = 800;

const admin = clienteAdmin();
let app: AppNoAr;
let segredo = '';
let limpador: ReturnType<typeof clienteAnon>;
const idsDeUsuarias: string[] = [];
const emailsUsados: string[] = [];
const existentes: string[] = [];

const hex4 = () => randomBytes(2).toString('hex');
const ipNovo = () => `2001:db8:${hex4()}:${hex4()}::${hex4()}`;

async function criarUsuaria(prefixo: string): Promise<{ email: string; senha: string }> {
  const email = `${prefixo}-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url');
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idsDeUsuarias.push(criada.data.user.id);
  emailsUsados.push(email);
  return { email, senha };
}

/** Um POST medido, do envio até o corpo inteiro chegar (o que um atacante mede com `curl -w %{time_total}`). */
async function medir(caminho: string, campos: Record<string, string>): Promise<{ ms: number; status: number }> {
  const inicio = performance.now();
  const r = await fetch(`${app.base}${caminho}`, {
    method: 'POST',
    headers: { origin: app.base, 'cf-connecting-ip': ipNovo(), 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...campos, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE }).toString(),
    redirect: 'manual',
  });
  await r.text();
  return { ms: performance.now() - inicio, status: r.status };
}

function mediana(valores: number[]): number {
  const v = [...valores].sort((a, b) => a - b);
  const meio = Math.floor(v.length / 2);
  return v.length % 2 ? v[meio] : (v[meio - 1] + v[meio]) / 2;
}

/** Alterna conta que existe e que não existe, para que uma lentidão passageira da máquina pese nos dois grupos. */
async function medirGrupos(caminho: string, campos: (email: string) => Record<string, string>) {
  const com: number[] = [];
  const sem: number[] = [];
  const status = new Set<number>();
  for (let i = 0; i < AMOSTRAS; i++) {
    const inexistente = `nao-existe-${randomUUID()}@exemplo.test`;
    emailsUsados.push(inexistente);
    const a = await medir(caminho, campos(existentes[i]));
    const b = await medir(caminho, campos(inexistente));
    com.push(a.ms);
    sem.push(b.ms);
    status.add(a.status).add(b.status);
  }
  return { com, sem, status, texto: `com conta: mediana ${mediana(com).toFixed(0)} ms; sem conta: ${mediana(sem).toFixed(0)} ms` };
}

beforeAll(async () => {
  segredo = lerDevVar('LOGIN_HMAC_SEGREDO');
  const dela = await criarUsuaria('limpador');
  limpador = clienteAnon();
  const login = await loginDeTeste(limpador, dela.email, dela.senha);
  if (login.error) throw login.error;
  for (let i = 0; i < AMOSTRAS; i++) existentes.push((await criarUsuaria('tempo')).email);
  app = await subirApp(PORTA);
}, 240_000);

afterAll(async () => {
  app?.parar();
  await limpar([
    ...emailsUsados.map((e): [string, () => PromiseLike<{ error: unknown }>] => [
      'contador do e-mail de teste', async () => limpador.rpc('login_registrar_sucesso', { p_email_hash: await hashDoEmail(segredo, e) }),
    ]),
    ...idsDeUsuarias.map((id): [string, () => PromiseLike<{ error: unknown }>] => ['usuária de teste', () => admin.auth.admin.deleteUser(id)]),
  ]);
});

describe('F4: o tempo não diz se a conta existe', () => {
  it(`/entrar, senha errada: ${AMOSTRAS} contas que existem x ${AMOSTRAS} que não, medianas a menos de ${DIFERENCA_MAXIMA_MS} ms e nenhuma abaixo do piso`, async () => {
    const g = await medirGrupos('/entrar', (email) => ({ email, senha: 'chute-errado-123456' }));
    expect([...g.status]).toEqual([401]);
    expect(Math.min(...g.com, ...g.sem), g.texto).toBeGreaterThanOrEqual(PISO_EXIGIDO_MS);
    expect(Math.abs(mediana(g.com) - mediana(g.sem)), g.texto).toBeLessThan(DIFERENCA_MAXIMA_MS);
  }, 180_000);

  it(`/esqueci-a-senha: mesma medição (o Auth só trabalha para conta que existe)`, async () => {
    const g = await medirGrupos('/esqueci-a-senha', (email) => ({ email }));
    expect([...g.status]).toEqual([200]);
    expect(Math.min(...g.com, ...g.sem), g.texto).toBeGreaterThanOrEqual(PISO_EXIGIDO_MS);
    expect(Math.abs(mediana(g.com) - mediana(g.sem)), g.texto).toBeLessThan(DIFERENCA_MAXIMA_MS);
  }, 180_000);
});
