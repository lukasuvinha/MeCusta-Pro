// Contador de falhas de login pela API REST de verdade (supabase-js -> Kong -> PostgREST -> Postgres), sem mock.
// Fase 3, plano 03-03 (B2). As regras finas (escada de espera, janela, IP) estão no pgTAP 80/81; aqui o foco é a
// PORTA: o que o servidor do app (que usa a chave anon antes do login) consegue chamar, e o que ninguém consegue.
//
// Cuidado com resíduo: a tabela fica no schema `interno`, que a API NÃO expõe, então nem a service_role consegue
// apagar linhas por aqui. Duas defesas: (1) todo hash é aleatório por execução (nada colide com outro teste nem com
// a vida real); (2) o `afterAll` zera os e-mails pela própria função de sucesso. Sobram só as linhas de IP, que
// a limpeza por idade (24 h) apaga na próxima falha registrada por qualquer um.
import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ambienteLocal, clienteAdmin, clienteAnon, limpar, loginDeTeste } from './ambiente';
import { provaDoLogin } from './app';

// Prova de origem das RPCs login_* (Fase 3.1, F1): o teste chama as funções como o Worker, com o segredo do .dev.vars.
const PROVA = await provaDoLogin();

const admin = clienteAdmin();
const hashNovo = () => randomBytes(32).toString('hex'); // 64 hex minúsculos, no formato de um HMAC-SHA-256
const emailsUsados: string[] = [];
const emailNovo = () => {
  const h = hashNovo();
  emailsUsados.push(h);
  return h;
};

let idUsuaria = '';
let logada: SupabaseClient;

beforeAll(async () => {
  // Uma usuária SEM vínculo com confeitaria: basta ter sessão para chamar o login_registrar_sucesso.
  const email = `login-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url'); // nunca escrita em arquivo nem em log
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idUsuaria = criada.data.user.id;
  logada = clienteAnon();
  const login = await loginDeTeste(logada, email, senha);
  if (login.error) throw login.error;
});

afterAll(async () => {
  await limpar([
    ...emailsUsados.map((h): [string, () => PromiseLike<{ error: unknown }>] => [
      'falhas do e-mail de teste', () => logada.rpc('login_registrar_sucesso', { p_email_hash: h }),
    ]),
    idUsuaria ? ['usuária de teste', () => admin.auth.admin.deleteUser(idUsuaria)] : null,
  ]);
});

describe('o caminho do servidor (visitante com a chave anon)', () => {
  it('lê a situação de um e-mail sem falhas: um OBJETO { desafio, espera_segundos }, não uma lista', async () => {
    const r = await clienteAnon().rpc('login_situacao', { p_prova: PROVA, p_email_hash: emailNovo(), p_ip_hash: hashNovo() });
    expect(r.error).toBeNull();
    expect(r.data).toEqual({ desafio: false, espera_segundos: 0 });
  });

  it('registra falhas e a situação sobe a escada: desafio na 4ª, espera de 30 s na 6ª', async () => {
    const anon = clienteAnon();
    const email = emailNovo();
    const ip = hashNovo();
    const situacao = async () => (await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: email, p_ip_hash: ip })).data;

    for (let n = 1; n <= 6; n++) {
      const f = await anon.rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: email, p_ip_hash: ip });
      expect(f.error).toBeNull();
      const s = await situacao();
      if (n <= 3) expect(s).toEqual({ desafio: false, espera_segundos: 0 });
      if (n === 4 || n === 5) expect(s).toEqual({ desafio: true, espera_segundos: 0 });
      if (n === 6) {
        expect(s.desafio).toBe(true);
        // Passou alguns ms entre a falha e a leitura: a espera é o que FALTA, arredondado para cima (30, nunca 31).
        expect(s.espera_segundos).toBeGreaterThan(25);
        expect(s.espera_segundos).toBeLessThanOrEqual(30);
      }
    }
  });

  it('o IP sozinho pede desafio na 10ª falha, mesmo com e-mails sempre diferentes', async () => {
    const anon = clienteAnon();
    const ip = hashNovo();
    for (let n = 1; n <= 10; n++) {
      const f = await anon.rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: emailNovo(), p_ip_hash: ip });
      expect(f.error).toBeNull();
    }
    const r = await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: emailNovo(), p_ip_hash: ip });
    expect(r.data).toEqual({ desafio: true, espera_segundos: 0 });
  });

  it('com sessão, o login certo zera as falhas do e-mail', async () => {
    const anon = clienteAnon();
    const email = emailNovo();
    const ip = hashNovo();
    for (let n = 1; n <= 5; n++) await anon.rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: email, p_ip_hash: ip });
    const antes = await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: email, p_ip_hash: ip });
    expect(antes.data.desafio).toBe(true); // controle: havia o que zerar

    const z = await logada.rpc('login_registrar_sucesso', { p_email_hash: email });
    expect(z.error).toBeNull();
    const depois = await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: email, p_ip_hash: hashNovo() });
    expect(depois.data).toEqual({ desafio: false, espera_segundos: 0 });
  });
});

describe('ataques pela API', () => {
  it('visitante não zera contador: login_registrar_sucesso devolve 42501 (HTTP 401)', async () => {
    const anon = clienteAnon();
    const email = emailNovo();
    const ip = hashNovo();
    for (let n = 1; n <= 4; n++) await anon.rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: email, p_ip_hash: ip });

    const z = await anon.rpc('login_registrar_sucesso', { p_email_hash: email });
    expect(z.error?.code).toBe('42501');
    expect(z.status).toBe(401);
    // A MENSAGEM prova qual camada barrou: "permission denied for function" é a falta de EXECUTE (a 1ª defesa).
    // Se alguém desse EXECUTE a anon por engano, a função ainda recusaria ("sessão exigida", 2ª defesa), com o mesmo
    // código e o mesmo HTTP 401; sem olhar a mensagem, o furo na 1ª camada passaria despercebido.
    expect(z.error?.message).toContain('permission denied for function login_registrar_sucesso');
    // O alvo continua com as 4 falhas (o ataque não teve efeito).
    const s = await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: email, p_ip_hash: hashNovo() });
    expect(s.data.desafio).toBe(true);
  });

  it('visitante não lê a tabela: nem em public (404), nem em interno (schema fora da API, 406)', async () => {
    const anon = clienteAnon();
    const emPublic = await anon.from('tentativa_login').select('*');
    expect(emPublic.data).toBeNull();
    expect(emPublic.status).toBe(404);

    const emInterno = await anon.schema('interno' as never).from('tentativa_login').select('*');
    expect(emInterno.data).toBeNull();
    expect(emInterno.error?.code).toBe('PGRST106'); // "Invalid schema": o PostgREST só serve os schemas de [api] schemas
    expect(emInterno.status).toBe(406);
  });

  it('a usuária logada também não lê nem apaga a tabela', async () => {
    const leitura = await logada.schema('interno' as never).from('tentativa_login').select('*');
    expect(leitura.data).toBeNull();
    expect(leitura.status).toBe(406);
    const apagar = await logada.from('tentativa_login').delete().neq('id', 0);
    expect(apagar.status).toBe(404);
  });

  it('a função auxiliar do schema interno não vira RPC', async () => {
    const r = await clienteAnon().schema('interno' as never).rpc('login_hash_valido', { p_hash: hashNovo() });
    expect(r.data).toBeNull();
    expect(r.status).toBe(406);
  });

  it.each([
    ['63 caracteres', 'a'.repeat(63)],
    ['65 caracteres', 'a'.repeat(65)],
    ['maiúsculo', 'A'.repeat(64)],
    ['e-mail em texto puro', 'ana@exemplo.test'],
    ['10 000 caracteres', 'a'.repeat(10_000)],
    ['vazio', ''],
  ])('hash inválido (%s) é recusado com 22023 e nada é gravado', async (_rotulo, ruim) => {
    const anon = clienteAnon();
    const ip = hashNovo();
    const f = await anon.rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: ruim, p_ip_hash: ip });
    expect(f.error?.code).toBe('22023');
    expect(f.status).toBe(400);
    // A mensagem é fixa: nunca devolve o valor recebido de volta (um texto gigante viraria eco gigante).
    expect(JSON.stringify(f.error)).not.toContain(ruim.length > 20 ? ruim.slice(0, 20) : 'ana@');

    const s = await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: ruim, p_ip_hash: ip });
    expect(s.error?.code).toBe('22023');
    // Nada foi gravado para o IP bom: continua sem falhas.
    const limpo = await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: hashNovo(), p_ip_hash: ip });
    expect(limpo.data).toEqual({ desafio: false, espera_segundos: 0 });
  });

  it('parâmetro ausente ou extra é recusado pela API (não chega a gravar)', async () => {
    const anon = clienteAnon();
    const semIp = await anon.rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: hashNovo() });
    expect(semIp.error).not.toBeNull();
    const comExtra = await anon.rpc('login_registrar_falha', { p_prova: PROVA,
      p_email_hash: hashNovo(), p_ip_hash: hashNovo(), p_confeitaria_id: randomUUID(),
    } as never);
    expect(comExtra.error).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// F1 da auditoria 019 (Fase 3.1, plano 01): o comando de ataque da auditoria, pela API real. A chave `anon` é pública; sem a
// prova do Worker, nada é gravado nem lido. O ataque original gravava 2000 de 2000 chamadas (579/s).
// ---------------------------------------------------------------------------------------------------------------------
describe('F1: chamada direta à API sem a prova do Worker', () => {
  it('o comando da 019 (fetch cru, só a chave anon) é recusado e não grava nada', async () => {
    const { url, anonKey } = ambienteLocal();
    const email = emailNovo();
    const ip = hashNovo();
    // O ataque: 30 chamadas em paralelo, sem prova, com o mesmo e-mail (bastaria uma passar para a conta subir).
    const respostas = await Promise.all(
      Array.from({ length: 30 }, () =>
        fetch(`${url}/rest/v1/rpc/login_registrar_falha`, {
          method: 'POST',
          headers: { apikey: anonKey, authorization: `Bearer ${anonKey}`, 'content-type': 'application/json' },
          body: JSON.stringify({ p_email_hash: email, p_ip_hash: ip }),
        }),
      ),
    );
    // Sem o parâmetro p_prova a assinatura nem existe (o PostgREST não acha a função): nada é executado.
    expect(respostas.every((r) => !r.ok)).toBe(true);

    // Com o parâmetro, mas um valor qualquer: 42501 "origem não comprovada".
    for (const prova of ['', 'chute', 'a'.repeat(64), PROVA.toUpperCase(), PROVA.slice(0, 63)]) {
      const r = await clienteAnon().rpc('login_registrar_falha', { p_prova: prova, p_email_hash: email, p_ip_hash: ip });
      expect(r.error?.code, `prova de ${prova.length} caracteres`).toBe('42501');
      expect(r.error?.message).toBe('origem não comprovada');
      // A mensagem é fixa: nem a prova recebida nem a esperada aparecem no erro.
      expect(JSON.stringify(r.error)).not.toContain(PROVA);
    }
    for (const nome of ['login_situacao', 'login_alerta_admin_devido'] as const) {
      const args = nome === 'login_situacao' ? { p_email_hash: email, p_ip_hash: ip, p_prova: 'chute' } : { p_email_hash: email, p_prova: 'chute' };
      const r = await clienteAnon().rpc(nome, args);
      expect(r.error?.code, nome).toBe('42501');
    }

    // Nada foi gravado: o e-mail continua sem falha nenhuma (com 30 + 5 falhas, estaria em espera de 600 s).
    const s = await clienteAnon().rpc('login_situacao', { p_prova: PROVA, p_email_hash: email, p_ip_hash: hashNovo() });
    expect(s.data).toEqual({ desafio: false, espera_segundos: 0 });
  });

  it('com a prova certa, a mesma chamada grava (o Worker continua funcionando)', async () => {
    const email = emailNovo();
    const ip = hashNovo();
    for (let n = 1; n <= 4; n++) {
      const r = await clienteAnon().rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: email, p_ip_hash: ip });
      expect(r.error).toBeNull();
    }
    const s = await clienteAnon().rpc('login_situacao', { p_prova: PROVA, p_email_hash: email, p_ip_hash: hashNovo() });
    expect(s.data).toEqual({ desafio: true, espera_segundos: 0 });
  });
});
