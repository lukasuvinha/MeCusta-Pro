// Avisos de tentativa de login pela REDE de verdade (Fase 3, plano 03-05, opção B decidida pelo Lukas em 2026-12-05): o app
// roda no workerd (`astro preview`), fala com o Supabase LOCAL e manda os e-mails ao Mailpit (a caixa falsa); o teste lê de
// lá, como o administrador e a dona leriam.
//
// O desenho, em uma frase: ninguém descobre se uma conta existe olhando para o que o app responde, nem para quem ele escreve.
//   - ALERTA ao administrador: a conta chegou ao teto de tentativas (11 falhas na última hora). Vai para um endereço FIXO,
//     com a conta MASCARADA, no máximo 1 por e-mail e por 24 h, EXISTA A CONTA OU NÃO;
//   - AVISO à dona: só depois de um login CERTO, "houve N tentativas falhas, foi você?", no máximo 1 por 24 h.
//
// O que cada bloco prova:
//   1. teto: o administrador recebe 1 alerta (mascarado, sem o e-mail inteiro, sem IP) para a conta que existe E para a que
//      não existe; a dona NÃO recebe nada no teto; o 2º pedido não gera outro alerta;
//   2. ATAQUE OBRIGATÓRIO: a resposta ao visitante (status, corpo, cabeçalhos, cookies, Retry-After) é a mesma com e sem
//      conta, no teto, na senha errada e no pedido de recuperação, e não muda entre o pedido que gerou o alerta e o que não;
//   3. aviso à dona: chega depois do login certo, com o N certo, 1 por 24 h, e nunca sem falha anterior.
//
// Como se chega ao teto: pela tela só se chega à 11ª falha depois de esperar 8 minutos (a escada de espera), então o teste
// grava as falhas direto na função do banco (`login_registrar_falha`, a mesma que a tela chama, com os MESMOS hashes) e
// usa a tela para o que importa: o pedido que cai na espera.
//
// Isolamento: e-mails e IPs aleatórios por teste (@exemplo.test com domínio único, que é o que identifica o alerta na caixa
// compartilhada do administrador); IPs em 2001:db8::/32; senhas aleatórias só em memória.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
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
  linhasDoContador,
  loginDeTeste,
  mailpitLocal,
  sqlLocal,
  sqlLocalSemTravar,
  type EmailRecebido,
  zerarAgrupamentoDeAlertas,
} from './ambiente';
import { lerDevVar, subirApp, type AppNoAr, provaDoLogin } from './app';

// Prova de origem das RPCs login_* (Fase 3.1, F1): o teste chama as funções como o Worker, com o segredo do .dev.vars.
const PROVA = await provaDoLogin();

const PORTA = 4394; // 4395 recuperação, 4396 proteção de login, 4397..4399 outros, 4400 Playwright
const admin = clienteAdmin();
const anon = clienteAnon();
const CAMPO_TOKEN = 'cf-turnstile-response';
const TETO = 11; // falhas na última hora a partir das quais a espera já é a máxima

let app: AppNoAr;
let segredo = '';
let destinoDoAdmin = '';
const idsDeUsuarias: string[] = [];
const emailsUsados: string[] = [];
const idsDeAlertas = new Set<string>(); // mensagens ao administrador que ESTE teste leu (para limpar só as suas)
let limpador: ReturnType<typeof clienteAnon>;

// -------------------------------------------------------------------------------------------------------------------
// Ajudantes
// -------------------------------------------------------------------------------------------------------------------

const hex4 = () => randomBytes(2).toString('hex');
const ipNovo = () => `2001:db8:${hex4()}:${hex4()}::${hex4()}`;
const senhaNova = () => randomBytes(18).toString('base64url');

/** E-mail novo. Todos têm o MESMO tamanho (o tamanho do corpo da resposta entra na comparação) e domínio único. */
function emailNovo(): { email: string; dominio: string } {
  const dominio = `d${randomBytes(4).toString('hex')}.exemplo.test`;
  const email = `rec-${randomUUID()}@${dominio}`;
  emailsUsados.push(email);
  return { email, dominio };
}

async function criarUsuaria(): Promise<{ id: string; email: string; dominio: string; senha: string }> {
  const { email, dominio } = emailNovo();
  const senha = senhaNova();
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idsDeUsuarias.push(criada.data.user.id);
  return { id: criada.data.user.id, email, dominio, senha };
}

/** Grava `n` falhas do e-mail direto no banco, pela mesma função da tela e com os mesmos hashes. */
async function gravarFalhas(email: string, n: number): Promise<void> {
  const emailHash = await hashDoEmail(segredo, email);
  const ipHash = await hashDoIp(segredo, ipNovo());
  for (let i = 0; i < n; i++) {
    const r = await anon.rpc('login_registrar_falha', { p_prova: PROVA, p_email_hash: emailHash, p_ip_hash: ipHash });
    expect(r.error).toBeNull();
  }
}

interface Captura {
  status: number;
  html: string;
  cabecalhos: Headers;
  cookies: string[];
}

async function enviarForm(caminho: string, campos: Record<string, string>, ip = ipNovo()): Promise<Captura> {
  const r = await fetch(`${app.base}${caminho}`, {
    method: 'POST',
    headers: { origin: app.base, 'cf-connecting-ip': ip, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ [CAMPO_TOKEN]: TOKEN_CAPTCHA_DE_TESTE, ...campos }).toString(),
    redirect: 'manual',
  });
  return { status: r.status, html: await r.text(), cabecalhos: r.headers, cookies: r.headers.getSetCookie() };
}
const entrar = (email: string, senha: string, ip?: string) => enviarForm('/entrar', { email, senha }, ip);
const recuperar = (email: string) => enviarForm('/esqueci-a-senha', { email });

const temSessao = (c: Captura) => c.cookies.some((x) => /^sb-.+-auth-token/.test(x) && !/max-age=0/i.test(x));

/** O que o VISITANTE enxerga, pronto para comparar: o e-mail digitado e os segundos de espera não contam como diferença. */
function visto(c: Captura, email: string) {
  const ignorados = new Set(['date', 'content-length', 'retry-after']);
  return {
    status: c.status,
    corpo: c.html.replaceAll(email, '<EMAIL>').replace(/\d+ (s|min)/g, 'N $1'),
    cabecalhos: [...c.cabecalhos].filter(([nome]) => !ignorados.has(nome)).sort(([a], [b]) => a.localeCompare(b)),
    cookies: c.cookies,
    temRetryAfter: c.cabecalhos.has('retry-after'),
  };
}
const retryAfter = (c: Captura) => Number(c.cabecalhos.get('retry-after'));

/** Alertas ao administrador sobre as contas do domínio dado (a caixa do administrador é compartilhada). */
async function alertasDe(dominio: string): Promise<EmailRecebido[]> {
  const todos = await emailsPara(destinoDoAdmin);
  const meus = todos.filter((m) => m.texto.includes(dominio));
  for (const m of meus) idsDeAlertas.add(m.id);
  return meus;
}
async function esperarAlertas(dominio: string, quantidade: number): Promise<EmailRecebido[]> {
  const limite = Date.now() + 15_000;
  for (;;) {
    const meus = await alertasDe(dominio);
    if (meus.length >= quantidade) return meus;
    if (Date.now() > limite) throw new Error(`esperava ${quantidade} alerta(s) ao administrador sobre ${dominio} e chegaram ${meus.length}.`);
    await new Promise((ok) => setTimeout(ok, 200));
  }
}
const aguardar = (ms: number) => new Promise((ok) => setTimeout(ok, ms));

beforeAll(async () => {
  app = await subirApp(PORTA); // primeiro: é ele que cria/atualiza o .dev.vars (ADMIN_ALERT_EMAIL, MAILPIT_URL)
  segredo = lerDevVar('LOGIN_HMAC_SEGREDO');
  destinoDoAdmin = lerDevVar('ADMIN_ALERT_EMAIL');
  const dela = await criarUsuaria(); // só para a LIMPEZA: login_registrar_sucesso exige sessão
  limpador = clienteAnon();
  const login = await loginDeTeste(limpador, dela.email, dela.senha);
  if (login.error) throw login.error;
}, 240_000);

afterAll(async () => {
  app?.parar();
  const passos: Parameters<typeof limpar>[0] = [];
  for (const email of emailsUsados) {
    passos.push(['e-mails do teste', () => apagarEmailsPara(email).then(() => ({ error: null }))]);
    if (limpador) passos.push(['contador do e-mail de teste', async () => limpador.rpc('login_registrar_sucesso', { p_email_hash: await hashDoEmail(segredo, email) })]);
  }
  if (idsDeAlertas.size > 0) {
    passos.push([
      'alertas lidos pelo teste',
      async () => {
        const r = await fetch(`${mailpitLocal()}/api/v1/messages`, {
          method: 'DELETE',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ IDs: [...idsDeAlertas] }),
        });
        return { error: r.ok ? null : new Error(`Mailpit: apagar alertas respondeu ${r.status}`) };
      },
    ]);
  }
  for (const id of idsDeUsuarias) passos.push(['usuária de teste', () => admin.auth.admin.deleteUser(id)]);
  await limpar(passos);
});

// O agrupamento por hora dos alertas (F8, Fase 3.1) é GLOBAL e dura entre execuções: cada teste começa numa "hora nova",
// senão só o primeiro alerta do arquivo sairia. Quem testa o agrupamento em si está no bloco 4.
beforeEach(() => zerarAgrupamentoDeAlertas());

// -------------------------------------------------------------------------------------------------------------------
// 1. O teto: alerta ao administrador
// -------------------------------------------------------------------------------------------------------------------

describe('alerta ao administrador: a conta chegou ao teto de tentativas', () => {
  it('conta que EXISTE: 1 alerta ao administrador, com a conta mascarada e sem o e-mail inteiro nem IP; a dona não recebe nada', async () => {
    const dona = await criarUsuaria();
    await gravarFalhas(dona.email, TETO);
    const ip = ipNovo();
    const r = await entrar(dona.email, 'senha-errada-qualquer-12', ip);
    expect(r.status).toBe(429);
    const [alerta] = await esperarAlertas(dona.dominio, 1);
    expect(alerta.para).toEqual([destinoDoAdmin]);
    expect(alerta.assunto).toContain(marca.nome);
    expect(alerta.texto).toContain(`r***@${dona.dominio}`);
    // O alerta não entrega o e-mail inteiro nem o identificador da conta, nem de onde veio a tentativa.
    expect(alerta.texto).not.toContain(dona.email);
    expect(alerta.texto).not.toContain(dona.email.split('@')[0]);
    expect(alerta.texto).not.toContain(ip);
    expect(alerta.html).not.toContain(dona.email);
    // Decisão B: no teto a DONA não é avisada (só o administrador). Dá um tempo para um envio indevido aparecer.
    await aguardar(1500);
    expect(await emailsPara(dona.email)).toHaveLength(0);
  });

  it('conta que NÃO existe: o administrador recebe o mesmo alerta (o envio não depende de a conta existir)', async () => {
    const { email, dominio } = emailNovo();
    await gravarFalhas(email, TETO);
    const r = await entrar(email, 'senha-errada-qualquer-12');
    expect(r.status).toBe(429);
    const [alerta] = await esperarAlertas(dominio, 1);
    expect(alerta.para).toEqual([destinoDoAdmin]);
    expect(alerta.texto).toContain(`r***@${dominio}`);
    expect(alerta.texto).not.toContain(email);
  });

  it('no máximo 1 alerta por e-mail e por 24 h: o 2º e o 3º pedido na espera não geram outro', async () => {
    const { email, dominio } = emailNovo();
    await gravarFalhas(email, TETO);
    await entrar(email, 'senha-errada-qualquer-12');
    await esperarAlertas(dominio, 1);
    await entrar(email, 'senha-errada-qualquer-12');
    await entrar(email, 'outra-senha-errada-12');
    await aguardar(1500);
    expect(await alertasDe(dominio)).toHaveLength(1);
  });

  it('abaixo do teto (10 falhas) não há alerta, e cada e-mail tem a sua marca (outro e-mail no teto alerta por conta própria)', async () => {
    const abaixo = emailNovo();
    await gravarFalhas(abaixo.email, TETO - 1);
    expect((await entrar(abaixo.email, 'senha-errada-qualquer-12')).status).toBe(429); // 10 falhas: já há espera, mas não é o teto
    const outro = emailNovo();
    await gravarFalhas(outro.email, TETO);
    await entrar(outro.email, 'senha-errada-qualquer-12');
    await esperarAlertas(outro.dominio, 1);
    expect(await alertasDe(abaixo.dominio)).toHaveLength(0);
  });

  it('a espera de um e-mail que já tinha alerta não impede o alerta de outro (sem marca compartilhada)', async () => {
    const a = emailNovo();
    const b = emailNovo();
    await gravarFalhas(a.email, TETO);
    await gravarFalhas(b.email, TETO);
    await entrar(a.email, 'senha-errada-qualquer-12');
    await esperarAlertas(a.dominio, 1);
    // Desde a Fase 3.1 (F8) sai no máximo 1 e-mail por hora no total: a "hora" é zerada para olhar só a marca POR CONTA.
    zerarAgrupamentoDeAlertas();
    await entrar(b.email, 'senha-errada-qualquer-12');
    expect(await esperarAlertas(a.dominio, 1)).toHaveLength(1);
    expect(await esperarAlertas(b.dominio, 1)).toHaveLength(1);
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 2. ATAQUE OBRIGATÓRIO: a resposta ao visitante não depende de a conta existir
// -------------------------------------------------------------------------------------------------------------------

describe('SEM ENUMERAÇÃO: a resposta ao visitante é a mesma com e sem conta (status, corpo, cabeçalhos, cookies, Retry-After)', () => {
  it('NO TETO, com senha errada: conta que existe e conta que não existe recebem a mesma resposta', async () => {
    const dona = await criarUsuaria();
    const fantasma = emailNovo();
    await gravarFalhas(dona.email, TETO);
    await gravarFalhas(fantasma.email, TETO);
    const daDona = await entrar(dona.email, 'senha-errada-qualquer-12');
    const doFantasma = await entrar(fantasma.email, 'senha-errada-qualquer-12');
    expect(daDona.status).toBe(429);
    expect(visto(daDona, dona.email)).toEqual(visto(doFantasma, fantasma.email));
    expect(Math.abs(retryAfter(daDona) - retryAfter(doFantasma))).toBeLessThanOrEqual(3);
    expect(retryAfter(daDona)).toBeGreaterThan(0);
    expect(temSessao(daDona)).toBe(false);
    expect(daDona.cookies).toEqual([]);
  });

  it('NO TETO, com a senha CERTA da conta que existe: nada de sessão, e a resposta é a mesma que a do e-mail inexistente', async () => {
    const dona = await criarUsuaria();
    const fantasma = emailNovo();
    await gravarFalhas(dona.email, TETO);
    await gravarFalhas(fantasma.email, TETO);
    const daDona = await entrar(dona.email, dona.senha);
    const doFantasma = await entrar(fantasma.email, senhaNova());
    expect(temSessao(daDona)).toBe(false);
    expect(visto(daDona, dona.email)).toEqual(visto(doFantasma, fantasma.email));
  });

  it('o pedido que GEROU o alerta e o seguinte (sem alerta) são idênticos: quem manda um e-mail não deixa rastro na resposta', async () => {
    const dona = await criarUsuaria();
    await gravarFalhas(dona.email, TETO);
    const primeiro = await entrar(dona.email, 'senha-errada-qualquer-12');
    await esperarAlertas(dona.dominio, 1);
    const segundo = await entrar(dona.email, 'senha-errada-qualquer-12');
    expect(visto(primeiro, dona.email)).toEqual(visto(segundo, dona.email));
    expect(Math.abs(retryAfter(primeiro) - retryAfter(segundo))).toBeLessThanOrEqual(3);
  });

  it('NA SENHA ERRADA (6ª falha, 30 s de espera): conta que existe e que não existe recebem a mesma resposta', async () => {
    const dona = await criarUsuaria();
    const fantasma = emailNovo();
    await gravarFalhas(dona.email, 5);
    await gravarFalhas(fantasma.email, 5);
    const daDona = await entrar(dona.email, 'senha-errada-qualquer-12');
    const doFantasma = await entrar(fantasma.email, 'senha-errada-qualquer-12');
    expect(daDona.status).toBe(401);
    expect(visto(daDona, dona.email)).toEqual(visto(doFantasma, fantasma.email));
    expect(Math.abs(retryAfter(daDona) - retryAfter(doFantasma))).toBeLessThanOrEqual(3);
  });

  it('NO PEDIDO DE RECUPERAÇÃO, no teto: a mesma resposta com e sem conta (e o pedido não dispara alerta)', async () => {
    const dona = await criarUsuaria();
    const fantasma = emailNovo();
    await gravarFalhas(dona.email, TETO);
    await gravarFalhas(fantasma.email, TETO);
    const daDona = await recuperar(dona.email);
    const doFantasma = await recuperar(fantasma.email);
    expect(daDona.status).toBe(200);
    expect(visto(daDona, dona.email)).toEqual(visto(doFantasma, fantasma.email));
    expect(daDona.cookies).toEqual(doFantasma.cookies);
    // A recuperação é a saída de emergência e não passa pela espera nem pelo alerta: nada foi enviado ao administrador.
    await aguardar(1000);
    expect(await alertasDe(dona.dominio)).toHaveLength(0);
    expect(await alertasDe(fantasma.dominio)).toHaveLength(0);
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 3. Aviso à dona: só depois de um login certo
// -------------------------------------------------------------------------------------------------------------------

describe('aviso à dona: "houve N tentativas falhas, foi você?" depois de um login certo', () => {
  it('4 senhas erradas e depois a certa: entra, e UM e-mail chega à dona com o N certo (sem IP), enviado só depois do login', async () => {
    const dona = await criarUsuaria();
    for (let n = 1; n <= 4; n++) expect((await entrar(dona.email, `${dona.senha}x`)).status).toBe(401);
    // Antes do login certo NADA foi enviado a ela (o aviso só existe depois de provar que é a dona).
    await aguardar(1000);
    expect(await emailsPara(dona.email)).toHaveLength(0);

    const certo = await entrar(dona.email, dona.senha);
    expect(certo.status).toBe(303);
    expect(temSessao(certo)).toBe(true);
    const recebidos = await esperarEmailsPara(dona.email);
    expect(recebidos).toHaveLength(1);
    expect(recebidos[0].para).toEqual([dona.email]);
    expect(recebidos[0].assunto).toContain(marca.nome);
    expect(recebidos[0].texto).toContain('4 tentativas');
    expect(recebidos[0].texto).toMatch(/Foi você\?/);
    expect(recebidos[0].texto).not.toMatch(/\b\d{1,3}(\.\d{1,3}){3}\b|2001:db8/);
  });

  it('no máximo 1 aviso por 24 h: mais falhas e outro login certo não geram um 2º e-mail', async () => {
    const dona = await criarUsuaria();
    for (let n = 1; n <= 2; n++) await entrar(dona.email, `${dona.senha}x`);
    expect((await entrar(dona.email, dona.senha)).status).toBe(303);
    expect(await esperarEmailsPara(dona.email)).toHaveLength(1);
    for (let n = 1; n <= 3; n++) await entrar(dona.email, `${dona.senha}x`);
    expect((await entrar(dona.email, dona.senha)).status).toBe(303);
    await aguardar(1500);
    expect(await emailsPara(dona.email)).toHaveLength(1);
  });

  it('login certo SEM falha antes: nenhum aviso', async () => {
    const dona = await criarUsuaria();
    expect((await entrar(dona.email, dona.senha)).status).toBe(303);
    await aguardar(1500);
    expect(await emailsPara(dona.email)).toHaveLength(0);
  });

  it('a falha de OUTRO e-mail não aparece no aviso: o N é só do e-mail que entrou', async () => {
    const dona = await criarUsuaria();
    const outro = await criarUsuaria();
    for (let n = 1; n <= 3; n++) await entrar(outro.email, `${outro.senha}x`);
    expect((await entrar(dona.email, dona.senha)).status).toBe(303);
    await aguardar(1500);
    expect(await emailsPara(dona.email)).toHaveLength(0);
  });

  it('maiúsculas e espaços no e-mail digitado contam como a mesma conta: o aviso vai ao endereço da CONTA, em minúsculas', async () => {
    const dona = await criarUsuaria();
    const digitado = `  ${dona.email.toUpperCase()} `;
    for (let n = 1; n <= 2; n++) await entrar(digitado, `${dona.senha}x`);
    // O login CERTO também é digitado em maiúsculas e com espaços: o aviso tem que ir para o endereço da conta (o do Auth).
    expect((await entrar(digitado, dona.senha)).status).toBe(303);
    const [aviso] = await esperarEmailsPara(dona.email);
    expect(aviso.para).toEqual([dona.email]);
    expect(aviso.texto).toContain('2 tentativas');
  });

  it('o aviso à dona não vira alerta ao administrador, e o login certo depois de falhas não deixa o contador em pé', async () => {
    const dona = await criarUsuaria();
    for (let n = 1; n <= 3; n++) await entrar(dona.email, `${dona.senha}x`);
    expect((await entrar(dona.email, dona.senha)).status).toBe(303);
    await esperarEmailsPara(dona.email);
    expect(await alertasDe(dona.dominio)).toHaveLength(0);
    // contador zerado pelo sucesso: sem desafio e sem espera
    const r = await anon.rpc('login_situacao', { p_prova: PROVA, p_email_hash: await hashDoEmail(segredo, dona.email), p_ip_hash: await hashDoIp(segredo, ipNovo()) });
    expect(r.data).toEqual({ desafio: false, espera_segundos: 0 });
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 4. F8 da 019 (Fase 3.1): no máximo 1 e-mail por hora ao administrador; e o teto GLOBAL também avisa (P2)
// -------------------------------------------------------------------------------------------------------------------
describe('F8: alertas ao administrador agrupados por hora', () => {
  it('6 contas no teto na mesma hora = 1 e-mail; a 1ª conta depois da hora manda o resumo "e mais 5 contas"', async () => {
    const contas = Array.from({ length: 6 }, () => emailNovo());
    for (const c of contas) {
      await gravarFalhas(c.email, TETO);
      expect((await entrar(c.email, 'senha-errada-qualquer-12')).status).toBe(429);
    }
    await esperarAlertas(contas[0].dominio, 1);
    await aguardar(1500); // tempo para um envio indevido aparecer
    for (const c of contas.slice(1)) expect(await alertasDe(c.dominio), c.dominio).toHaveLength(0);

    // A hora fecha (o último envio recua 61 min) e chega mais uma conta ao teto.
    sqlLocal("update interno.alerta_admin_envio set enviado_em = enviado_em - interval '61 minutes';");
    const setima = emailNovo();
    await gravarFalhas(setima.email, TETO);
    await entrar(setima.email, 'senha-errada-qualquer-12');
    const [resumo] = await esperarAlertas(setima.dominio, 1);
    expect(resumo.texto).toContain('E mais 5 contas chegaram ao limite de tentativas desde o último alerta.');
    // O resumo dá o número, nunca quais contas.
    for (const c of contas.slice(1)) expect(resumo.texto).not.toContain(c.dominio);
  });

  // D2 (plano 08, A1 da 022): o teto NÃO derruba mais o login. Antes, com 20 000 linhas na última hora, este mesmo pedido
  // levava 503 ("Não foi possível entrar agora"), e qualquer um que enchesse o teto tirava o login do ar para todos.
  // Hashes da enxurrada: um prefixo desta execução + número sequencial (rápido de inserir e fácil de apagar só os nossos).
  it('teto GLOBAL (D2): a dona com a senha certa ENTRA, a senha errada grava só a linha de e-mail, e o administrador é avisado', async () => {
    const prefixo = randomBytes(8).toString('hex');
    const antes = new Set((await emailsPara(destinoDoAdmin)).map((m) => m.id));
    await sqlLocalSemTravar(`insert into interno.tentativa_login (chave_tipo, chave_hash)
              select 'ip', '${prefixo}' || lpad(to_hex(n), 48, '0') from generate_series(1, 20000) n;`);
    try {
      // A dona entra, como num dia qualquer.
      const dona = await criarUsuaria();
      const r = await entrar(dona.email, dona.senha);
      expect(r.status, 'no teto a dona com a senha certa entra (antes: 503)').toBe(303);
      expect(temSessao(r)).toBe(true);

      // Senha errada: a escada por conta continua (linha de e-mail), a contagem por IP para (sem linha de IP).
      const { email } = emailNovo();
      const ip = ipNovo();
      const errada = await entrar(email, 'senha-errada-qualquer-12', ip);
      expect(errada.status).toBe(401);
      expect(linhasDoContador([await hashDoEmail(segredo, email)], 'email'), 'no teto a linha de e-mail é gravada').toBe(1);
      expect(linhasDoContador([await hashDoIp(segredo, ip)], 'ip'), 'no teto a linha de IP NÃO é gravada').toBe(0);

      const limite = Date.now() + 15_000;
      let novos: EmailRecebido[] = [];
      while (novos.length === 0 && Date.now() < limite) {
        novos = (await emailsPara(destinoDoAdmin)).filter((m) => !antes.has(m.id) && m.assunto.includes('limite geral'));
        if (novos.length === 0) await aguardar(200);
      }
      for (const m of novos) idsDeAlertas.add(m.id);
      expect(novos, 'alerta de teto global ao administrador').toHaveLength(1);
      expect(novos[0].texto).toContain('O login continua funcionando');
      expect(novos[0].texto).not.toContain(email);
      expect(novos[0].texto).not.toContain(dona.email);

      // No teto, mais tentativas NÃO geram mais e-mails (nem eventos: pgTAP 88).
      await entrar(emailNovo().email, 'senha-errada-qualquer-12');
      await aguardar(1500);
      const depois = (await emailsPara(destinoDoAdmin)).filter((m) => !antes.has(m.id) && m.assunto.includes('limite geral'));
      for (const m of depois) idsDeAlertas.add(m.id);
      expect(depois).toHaveLength(1);
    } finally {
      await sqlLocalSemTravar(`delete from interno.tentativa_login where chave_hash like '${prefixo}%';`);
    }
  }, 60_000);

  it('teto DURO (D2): 300 000 linhas de e-mail guardadas, a dona entra e a senha errada não grava nada', async () => {
    const prefixo = randomBytes(8).toString('hex');
    // 2 h atrás: conta para o teto duro (24 h) e não para o teto de 1 h. Prova que o duro vale sozinho.
    await sqlLocalSemTravar(`insert into interno.tentativa_login (chave_tipo, chave_hash, ocorrido_em)
              select 'email', '${prefixo}' || lpad(to_hex(n), 48, '0'), now() - interval '2 hours'
                from generate_series(1, 300000) n;`);
    try {
      const { email } = emailNovo();
      const ip = ipNovo();
      const errada = await entrar(email, 'senha-errada-qualquer-12', ip);
      expect(errada.status).toBe(401);
      expect(linhasDoContador([await hashDoEmail(segredo, email), await hashDoIp(segredo, ip)]), 'no teto duro nada é gravado').toBe(0);

      const dona = await criarUsuaria();
      const r = await entrar(dona.email, dona.senha);
      expect(r.status, 'no teto duro a dona com a senha certa entra').toBe(303);
      expect(temSessao(r)).toBe(true);
    } finally {
      await sqlLocalSemTravar(`delete from interno.tentativa_login where chave_hash like '${prefixo}%';`);
    }
  }, 120_000);
});
