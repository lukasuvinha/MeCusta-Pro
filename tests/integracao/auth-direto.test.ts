// O CAMINHO DIRETO pela API do Auth (Fase 3, plano 03-04, decisão Q1 de 2026-12-04).
//
// O furo: a URL do Supabase e a chave `anon` são PÚBLICAS por natureza. Quem quiser chama
// `POST /auth/v1/token?grant_type=password` direto, sem passar pelo nosso servidor, e todos os contadores, esperas e
// desafios do SSR ficam de enfeite (o robô testa mil senhas por minuto contra o Auth). Contar falhas DENTRO do Auth
// exigiria o "Password Verification Hook", que só existe no plano Team. A saída do plano Free é o CAPTCHA NATIVO do
// Auth (`[auth.captcha]`, Turnstile): ligado, o Auth recusa login, cadastro e recuperação de senha sem um token
// de CAPTCHA válido, venha a chamada de onde vier.
//
// Aqui o ataque é feito do jeito do atacante: HTTP puro para o Auth, com a senha CERTA (o pior caso: ele já sabe a
// senha e só falta passar pela porta) e sem token. O token de teste é um texto qualquer: o segredo de teste da
// Cloudflare ("sempre passa") aceita qualquer token NÃO VAZIO, e é isso que prova que o Auth está conferindo o campo.
//
// Segredos: o segredo do Turnstile NÃO está neste arquivo nem em nenhum arquivo versionado (vem do ambiente do
// `supabase start`). O token abaixo é um texto de exemplo, não uma credencial.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { deveDesfazerReserva } from '../../src/lib/seguranca/protecao-login';
import { TOKEN_CAPTCHA_DE_TESTE, ambienteLocal, clienteAdmin, clienteAnon, limpar, loginDeTeste } from './ambiente';

const admin = clienteAdmin();
const { url, anonKey } = ambienteLocal();
const email = `direto-${randomUUID()}@exemplo.test`;
const senha = randomBytes(18).toString('base64url');
let idUsuaria = '';

beforeAll(async () => {
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idUsuaria = criada.data.user.id;
});

afterAll(async () => {
  await limpar([idUsuaria ? ['usuária de teste', () => admin.auth.admin.deleteUser(idUsuaria)] : null]);
});

/** Chamada crua ao Auth (o que um atacante faria com curl): sem supabase-js, sem passar pelo app. */
async function authDireto(caminho: string, corpo: Record<string, unknown>) {
  const r = await fetch(`${url}/auth/v1/${caminho}`, {
    method: 'POST',
    headers: { apikey: anonKey, 'content-type': 'application/json' },
    body: JSON.stringify(corpo),
  });
  const json = (await r.json().catch(() => ({}))) as { error_code?: string; access_token?: string; msg?: string };
  return { status: r.status, json };
}

describe('login direto na API do Auth (caso de ataque novo da Fase 3)', () => {
  it('senha CERTA sem token de CAPTCHA é recusada (captcha_failed) e não devolve sessão', async () => {
    const r = await authDireto('token?grant_type=password', { email, password: senha });
    expect(r.json.error_code).toBe('captcha_failed');
    expect(r.status).toBe(400);
    expect(r.json.access_token).toBeUndefined();
  });

  it('token vazio ou só espaços também é recusado (não basta mandar o campo)', async () => {
    for (const token of ['', '   ']) {
      const r = await authDireto('token?grant_type=password', {
        email,
        password: senha,
        gotrue_meta_security: { captcha_token: token },
      });
      expect(r.json.error_code, `token "${token}"`).toBe('captcha_failed');
      expect(r.json.access_token).toBeUndefined();
    }
  });

  it('com um token, a MESMA chamada entra: a barreira é o token, não o login quebrado', async () => {
    const r = await authDireto('token?grant_type=password', {
      email,
      password: senha,
      gotrue_meta_security: { captcha_token: TOKEN_CAPTCHA_DE_TESTE },
    });
    expect(r.status).toBe(200);
    expect(typeof r.json.access_token).toBe('string');
  });

  it('com token e senha ERRADA volta o erro de credencial (não o de captcha): o captcha foi conferido antes', async () => {
    const r = await authDireto('token?grant_type=password', {
      email,
      password: `${senha}x`,
      gotrue_meta_security: { captcha_token: TOKEN_CAPTCHA_DE_TESTE },
    });
    expect(r.status).toBe(400);
    expect(r.json.error_code).toBe('invalid_credentials');
    // e senha errada NUNCA desfaz a reserva (a escada de espera depende disso)
    expect(deveDesfazerReserva({ code: r.json.error_code, status: r.status })).toBe(false);
  });

  it('pelo supabase-js: signInWithPassword sem captchaToken é recusado e com captchaToken entra', async () => {
    const sem = await clienteAnon().auth.signInWithPassword({ email, password: senha });
    expect(sem.data.session).toBeNull();
    expect(sem.error?.code).toBe('captcha_failed');
    // CONTRATO (A1/A2 da 022, plano 07): o erro REAL que o Auth devolve para CAPTCHA recusado precisa cair na lista fechada
    // do Worker. Se uma versão nova do Auth renomear o código, o desfazer pararia em silêncio (tokens falsos voltariam a
    // contar); este teste fica vermelho antes disso.
    expect(deveDesfazerReserva(sem.error ?? {})).toBe(true);

    const com = await loginDeTeste(clienteAnon(), email, senha);
    expect(com.error).toBeNull();
    expect(com.data.session).not.toBeNull();
  });
});

describe('o CAPTCHA do Auth vale também para a recuperação de senha', () => {
  it('POST /recover sem token é recusado (senão o atacante usaria a rota para mandar e-mail em massa)', async () => {
    const r = await authDireto('recover', { email });
    expect(r.json.error_code).toBe('captcha_failed');
    expect(r.status).toBe(400);
  });
});
