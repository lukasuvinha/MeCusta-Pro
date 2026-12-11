// A1/A2 da auditoria 022 (Fase 3.1, plano 07), de ponta a ponta: CAPTCHA recusado não conta.
//
// O ataque (022): a reserva da tentativa acontece ANTES de o Auth conferir o CAPTCHA. Com um token falso (que a Cloudflare
// recusa), cada POST gravava 2 linhas: 10 200 POSTs encheram o teto global em 241 s e a dona, com a senha certa, recebeu
// 503 (A1); 6 POSTs punham uma conta em espera sem resolver CAPTCHA nenhum (A2). Agora o Worker desfaz a reserva quando o
// Auth responde `captcha_failed`.
//
// POR QUE ESTE ARQUIVO FICA FORA DO `npm test`: ele só faz sentido com o Auth ligado ao segredo de teste da Cloudflare que
// SEMPRE RECUSA o token. O `npm test` roda com o que sempre passa. Ele roda em `npm run test:captcha-recusado` (reinicia o
// Auth com o outro segredo e volta) e num passo próprio do CI. Fora desse modo, ele FALHA com explicação (nunca pula em
// silêncio): a primeira conferência abaixo exige que o Auth recuse até a senha certa.
//
// Isolamento: e-mails e IPs aleatórios (IPv6 de documentação 2001:db8::/32); a contagem de linhas é feita só nos hashes
// deste teste.
import { execFileSync } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { hashDoEmail, hashDoIp } from '../../src/lib/seguranca/hash';
import { TOKEN_CAPTCHA_DE_TESTE, clienteAdmin, clienteAnon, limpar } from '../integracao/ambiente';
import { lerDevVar, subirApp, type AppNoAr } from '../integracao/app';

const PORTA = 4401; // 4400 é o Playwright; este arquivo roda sozinho
const admin = clienteAdmin();
let app: AppNoAr;
let segredo = '';
let idUsuaria = '';
const email = `captcha-recusado-${randomUUID()}@exemplo.test`;
const senha = randomBytes(18).toString('base64url'); // só em memória

const hex4 = () => randomBytes(2).toString('hex');
const ipNovo = () => `2001:db8:${hex4()}:${hex4()}::${hex4()}`;

/** Quantas linhas do contador existem para estes hashes (consulta só no banco LOCAL, pelo CLI). */
function linhasDe(hashes: string[]): number {
  const lista = hashes.map((h) => `'${h.replace(/[^0-9a-f]/g, '')}'`).join(',');
  const saida = execFileSync('npx', ['supabase', 'db', 'query', '--output-format', 'json'], {
    input: `select count(*)::int as n from interno.tentativa_login where chave_hash in (${lista});`,
    stdio: ['pipe', 'pipe', 'pipe'], timeout: 60_000,
  }).toString();
  const n = (JSON.parse(saida) as { rows: { n: number }[] }).rows[0]?.n;
  if (typeof n !== 'number') throw new Error('contagem de linhas sem resposta');
  return n;
}

async function postEntrar(campos: Record<string, string>, ip: string): Promise<{ status: number; html: string }> {
  const r = await fetch(`${app.base}/entrar`, {
    method: 'POST',
    headers: { origin: app.base, 'cf-connecting-ip': ip, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ ...campos, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE }).toString(),
    redirect: 'manual',
  });
  return { status: r.status, html: await r.text() };
}

beforeAll(async () => {
  // Pré-condição: o Auth precisa estar no modo "sempre recusa". Com o segredo normal, a senha certa entraria e o teste
  // não provaria nada; aqui ele falha alto, dizendo como rodar.
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idUsuaria = criada.data.user.id;
  const tentativa = await clienteAnon().auth.signInWithPassword({ email, password: senha, options: { captchaToken: TOKEN_CAPTCHA_DE_TESTE } });
  if (tentativa.error?.code !== 'captcha_failed') {
    throw new Error('O Auth NÃO está com o segredo que sempre recusa o CAPTCHA. Rode `npm run test:captcha-recusado` (ele reinicia o Auth e volta).');
  }
  segredo = lerDevVar('LOGIN_HMAC_SEGREDO');
  app = await subirApp(PORTA);
}, 240_000);

afterAll(async () => {
  app?.parar();
  await limpar([idUsuaria ? ['usuária de teste', () => admin.auth.admin.deleteUser(idUsuaria)] : null]);
});

describe('A1/A2 (022): CAPTCHA recusado não conta', () => {
  it('8 POSTs com token recusado no MESMO e-mail: 8 x 400 (nenhum 429) e nenhuma linha gravada', async () => {
    const hashEmail = await hashDoEmail(segredo, email);
    const ips = Array.from({ length: 8 }, ipNovo);
    const statuses: number[] = [];
    for (const ip of ips) statuses.push((await postEntrar({ email, senha: 'qualquer-coisa-123' }, ip)).status);
    // Antes da correção (022): 400 x 6 e 429 x 2 (conta em espera), e 16 linhas.
    expect(statuses).toEqual(Array(8).fill(400));
    const hashesIp = await Promise.all(ips.map((ip) => hashDoIp(segredo, ip)));
    expect(linhasDe([hashEmail, ...hashesIp])).toBe(0);
  }, 120_000);

  it('enxurrada: 60 POSTs simultâneos com token recusado, e-mails e IPs aleatórios, não deixam linha nenhuma', async () => {
    const pedidos = Array.from({ length: 60 }, () => ({ email: `x-${randomUUID()}@exemplo.test`, ip: ipNovo() }));
    const respostas = await Promise.all(pedidos.map((p) => postEntrar({ email: p.email, senha: 'qualquer-coisa-123' }, p.ip)));
    expect(respostas.every((r) => r.status === 400)).toBe(true);
    const hashes = await Promise.all(pedidos.flatMap((p) => [hashDoEmail(segredo, p.email), hashDoIp(segredo, p.ip)]));
    expect(linhasDe(hashes)).toBe(0);
  }, 120_000);
});
