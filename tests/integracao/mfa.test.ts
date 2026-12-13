// MFA TOTP (app autenticador) pela REDE de verdade (Fase 3, plano 03-06, AUTH-08): o app roda no workerd (`astro preview`) e
// fala com o Supabase LOCAL (Auth com TOTP ligado + as policies restritivas de aal2 + o contador de códigos). Sem mock.
// Quem faz o papel do aplicativo autenticador da dona é o gerador de código dos testes (RFC 6238, tests/integracao/totp.ts),
// alimentado com o SEGREDO que a própria tela de ativação mostra (o mesmo que o QR code carrega).
//
// O que cada bloco prova:
//   1. ativar: a tela mostra o QR como <img data:> (nunca {@html}) e o segredo em texto; código errado não ativa; certo ativa
//      e a sessão sobe para aal2; fator "não confirmado" não prende a conta; SMS (phone) segue desligado;
//   2. entrar com TOTP: depois da senha a sessão é aal1; o middleware só deixa abrir /entrar/verificar e /sair; senha roubada +
//      API direta (JWT aal1) não lê nem grava nada (o banco, não a tela, é quem barra);
//   3. código errado repetido: mesma escada do login (espera de 30 s na 6ª falha), e durante a espera nem o código CERTO entra;
//      código certo zera o contador; código mal formado não conta como tentativa;
//   4. segundo aparelho de reserva (até 2) e remoção; desativar exige aal2 (no app e no Auth);
//   5. redefinir senha de quem tem TOTP: o link do e-mail sozinho não basta, o código vem antes de gravar a senha;
//   6. quem não ativou o TOTP não sente nada: entra direto, como antes.
//
// Cuidados: senha aleatória só em memória; e-mails @exemplo.test; o SEGREDO do TOTP nunca é impresso nem gravado em arquivo.
// Os fatores criados aqui são removidos no afterAll e o contador de códigos é zerado pela função do banco (limpar() falha se sobrar).
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  TOKEN_CAPTCHA_DE_TESTE,
  apagarEmailsPara,
  clienteAdmin,
  clienteAnon,
  esperarEmailsPara,
  limpar,
  loginDeTeste,
  primeiroLinkDoEmail,
} from './ambiente';
import { subirApp, type AppNoAr } from './app';
import { codigoTotp } from './totp';

const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const PORTA = 4393; // 4394 aviso-login, 4395 recuperação, 4396 proteção de login, 4397..4399 outros, 4400 Playwright
const admin = clienteAdmin();
const CAMPO_TOKEN = 'cf-turnstile-response';

let app: AppNoAr;
const usuarias: { id: string; email: string; senha: string; confeitaria: string }[] = [];

// -------------------------------------------------------------------------------------------------------------------
// Ajudantes: um "navegador" mínimo (formulário e cookies), a dona descartável e o "aplicativo autenticador"
// -------------------------------------------------------------------------------------------------------------------

const hex4 = () => randomBytes(2).toString('hex');
const ipNovo = () => `2001:db8:${hex4()}:${hex4()}::${hex4()}`;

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
  origem?: string | null;
}

async function pedir(caminho: string, o: Pedido = {}): Promise<Response> {
  const metodo = o.metodo ?? 'GET';
  const cabecalhos: Record<string, string> = { 'cf-connecting-ip': ipNovo() };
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

const localizacao = (r: Response) => r.headers.get('location');
const nomesDeSessao = (jarro: Jarro) => [...jarro.keys()].filter((n) => /^sb-.+-auth-token(\.\d+)?$/.test(n)).sort();

/** A sessão que o navegador carrega (o cookie decodificado). Só o teste a lê; nunca é impressa. */
function lerSessao(jarro: Jarro): { access_token: string; refresh_token: string } {
  const bruto = nomesDeSessao(jarro).map((n) => jarro.get(n)).join('');
  expect(bruto.startsWith('base64-'), 'formato do cookie da sessão').toBe(true);
  return JSON.parse(Buffer.from(bruto.slice('base64-'.length), 'base64url').toString('utf8'));
}
/** O nível de garantia (aal1/aal2) que o JWT do cookie carrega. */
const aalDoCookie = (jarro: Jarro): string => JSON.parse(Buffer.from(lerSessao(jarro).access_token.split('.')[1], 'base64url').toString()).aal;

const textoDoPapel = (html: string, papel: 'alert' | 'status') =>
  new RegExp(`<p[^>]*role="${papel}"[^>]*>\\s*([\\s\\S]*?)\\s*</p>`).exec(html)?.[1] ?? null;

async function criarUsuaria(confeitaria: string | null = A): Promise<{ id: string; email: string; senha: string; confeitaria: string }> {
  const email = `mfa-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url');
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  const id = criada.data.user.id;
  const usuaria = { id, email, senha, confeitaria: confeitaria ?? '' };
  usuarias.push(usuaria); // o MESMO objeto: se o teste trocar a senha, a limpeza do afterAll usa a nova
  if (confeitaria) {
    const vinculo = await admin.from('membro').insert({ confeitaria_id: confeitaria, user_id: id, papel: 'dona' });
    if (vinculo.error) throw vinculo.error;
  }
  return usuaria;
}

/** Login pelo formulário do app (a senha só; o código vem depois). */
async function entrar(u: { email: string; senha: string }): Promise<{ r: Response; jarro: Jarro }> {
  const jarro: Jarro = new Map();
  const r = await pedir('/entrar', { metodo: 'POST', jarro, corpo: { email: u.email, senha: u.senha, [CAMPO_TOKEN]: TOKEN_CAPTCHA_DE_TESTE } });
  return { r, jarro };
}

/** Cliente do supabase-js com a sessão da dona (para falar DIRETO com a API, como faria quem roubou a senha). */
async function clienteComSessao(u: { email: string; senha: string }) {
  const c = clienteAnon();
  const login = await loginDeTeste(c, u.email, u.senha);
  if (login.error) throw login.error;
  return c;
}

const ESTADO = /data-estado="(ligada|desligada)"/;

/** Abre /configuracoes/seguranca e devolve o estado (ligada/desligada), o HTML e a lista de fatores mostrados. */
async function telaDeSeguranca(jarro: Jarro) {
  const r = await pedir('/configuracoes/seguranca', { jarro });
  const html = await r.text();
  return { r, html, estado: ESTADO.exec(html)?.[1] ?? null, fatores: [...html.matchAll(/data-fator="([0-9a-f-]{36})"/g)].map((m) => m[1]) };
}

/** Começa a ativação e devolve o SEGREDO que a tela mostra (o que o aplicativo autenticador receberia pelo QR code). */
async function iniciarAtivacao(jarro: Jarro): Promise<{ r: Response; html: string; segredo: string }> {
  const r = await pedir('/configuracoes/seguranca', { metodo: 'POST', jarro, corpo: { acao: 'iniciar' } });
  const html = await r.text();
  const bruto = /<code[^>]*id="segredo"[^>]*>\s*([\s\S]*?)\s*<\/code>/.exec(html)?.[1] ?? '';
  return { r, html, segredo: bruto.replace(/\s/g, '') };
}

const confirmar = (jarro: Jarro, codigo: string) => pedir('/configuracoes/seguranca', { metodo: 'POST', jarro, corpo: { acao: 'confirmar', codigo } });
const verificar = (jarro: Jarro, codigo: string, caminho = '/entrar/verificar') => pedir(caminho, { metodo: 'POST', jarro, corpo: { codigo } });

/** Ativa o TOTP de uma usuária pelo app, de ponta a ponta, e devolve o segredo, o jarro (já aal2) e a sessão. */
async function ativarTotp(u: { email: string; senha: string }): Promise<{ segredo: string; jarro: Jarro }> {
  const { jarro } = await entrar(u);
  const { segredo } = await iniciarAtivacao(jarro);
  expect(segredo.length, 'o segredo base32 aparece na tela').toBeGreaterThanOrEqual(16);
  const r = await confirmar(jarro, await codigoTotp(segredo));
  expect(r.status).toBe(303);
  return { segredo, jarro };
}

beforeAll(async () => {
  app = await subirApp(PORTA);
}, 240_000);

afterAll(async () => {
  app?.parar();
  const passos: Parameters<typeof limpar>[0] = [];
  for (const u of usuarias) {
    // Zera o contador de códigos pela própria função (com a sessão da usuária) e remove os fatores antes de apagar a usuária.
    passos.push([
      'contador de códigos da usuária de teste',
      async () => {
        const c = clienteAnon();
        const login = await loginDeTeste(c, u.email, u.senha);
        if (login.error) return { error: null }; // a senha foi trocada no teste de redefinição: o contador some em 24 h
        return c.rpc('mfa_registrar_sucesso');
      },
    ]);
    passos.push([
      'fatores TOTP da usuária de teste',
      async () => {
        const lista = await admin.auth.admin.mfa.listFactors({ userId: u.id });
        for (const f of lista.data?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ userId: u.id, id: f.id });
        return { error: lista.error };
      },
    ]);
    passos.push(['e-mails do teste', () => apagarEmailsPara(u.email).then(() => ({ error: null }))]);
    if (u.confeitaria) passos.push(['vínculo da usuária de teste', () => admin.from('membro').delete().eq('user_id', u.id)]);
    passos.push(['usuária de teste', () => admin.auth.admin.deleteUser(u.id)]);
  }
  await limpar(passos);
});

// -------------------------------------------------------------------------------------------------------------------
// 1. Ativar o app autenticador
// -------------------------------------------------------------------------------------------------------------------

describe('ativar o TOTP em Configurações > Segurança', () => {
  it('sem sessão a tela manda para /entrar (rota nova nasce protegida)', async () => {
    const r = await pedir('/configuracoes/seguranca');
    expect(r.status).toBe(302);
    expect(localizacao(r)).toContain('/entrar');
  });

  it('com TOTP desligado, a tela mostra "desligada" e o botão de ativar', async () => {
    const u = await criarUsuaria();
    const { jarro } = await entrar(u);
    const tela = await telaDeSeguranca(jarro);
    expect(tela.r.status).toBe(200);
    expect(tela.estado).toBe('desligada');
    expect(tela.html).toMatch(/<button[^>]*type="submit"[^>]*>\s*Ativar/);
  });

  it('"iniciar" mostra o QR code como <img src="data:..."> e o segredo em texto, e NENHUM SVG entra no HTML', async () => {
    const u = await criarUsuaria();
    const { jarro } = await entrar(u);
    const { r, html, segredo } = await iniciarAtivacao(jarro);
    expect(r.status).toBe(200);
    expect(html).toMatch(/<img[^>]*src="data:image\/svg\+xml;base64,[A-Za-z0-9+/=]+"[^>]*alt="[^"]+"/);
    expect(segredo).toMatch(/^[A-Z2-7]{16,}$/);
    // O SVG vai DENTRO do data URI da imagem; nenhuma tag <svg>, <rect> ou <path> solta na página (nada de {@html}).
    expect(html).not.toMatch(/<svg|<rect|<path|<script/i);
    // O segredo aparece uma vez como texto e nunca no HTML de uma página que não seja esta (conferido adiante).
    expect(r.headers.get('cache-control')).toContain('no-store');
    // A CSP segue a estrita (img-src já permite data:, e nada foi aberto para esta tela).
    const csp = r.headers.get('content-security-policy') ?? '';
    expect(csp).toContain("img-src 'self' data:");
    expect(csp).not.toContain('unsafe');
    expect(csp).not.toContain('challenges.cloudflare.com');
  });

  it('código errado na confirmação não ativa nada (continua "desligada") e CONTA como tentativa (4 erros acendem o desafio)', async () => {
    const u = await criarUsuaria();
    const { jarro } = await entrar(u);
    const { segredo } = await iniciarAtivacao(jarro);
    const validos = new Set([await codigoTotp(segredo, Date.now() - 30_000), await codigoTotp(segredo), await codigoTotp(segredo, Date.now() + 30_000)]);
    const errado = ['000000', '000001'].find((c) => !validos.has(c))!;
    const c = await clienteComSessao(u);
    for (let i = 0; i < 4; i++) {
      const r = await confirmar(jarro, errado);
      expect(r.status, `erro ${i + 1}`).toBe(401);
      expect(textoDoPapel(await r.text(), 'alert')).toContain('Código incorreto');
    }
    expect((await telaDeSeguranca(jarro)).estado).toBe('desligada');
    expect(((await c.rpc('mfa_situacao')).data as { desafio: boolean }).desafio).toBe(true);
  });

  it('código certo ativa: 303 de volta à tela, "ligada", e o cookie passa a ser aal2', async () => {
    const u = await criarUsuaria();
    const { jarro } = await entrar(u);
    expect(aalDoCookie(jarro)).toBe('aal1');
    const { segredo } = await iniciarAtivacao(jarro);
    const r = await confirmar(jarro, await codigoTotp(segredo));
    expect(r.status).toBe(303);
    expect(localizacao(r)).toBe('/configuracoes/seguranca?ok=ativada');
    expect(aalDoCookie(jarro)).toBe('aal2');
    const tela = await telaDeSeguranca(jarro);
    expect(tela.estado).toBe('ligada');
    expect(tela.fatores).toHaveLength(1);
    // O código aceita espaço no meio ("123 456", como o aplicativo mostra): é conferido na tela de entrada, adiante.
  });

  it('o segredo do TOTP não aparece em nenhuma outra tela (a de segurança já ligada não o repete)', async () => {
    const u = await criarUsuaria();
    const { segredo, jarro } = await ativarTotp(u);
    for (const caminho of ['/configuracoes/seguranca', '/']) {
      const r = await pedir(caminho, { jarro });
      const html = (await r.text()).replace(/\s/g, '');
      expect(html.includes(segredo), `segredo em ${caminho}`).toBe(false);
    }
  });

  it('um fator NÃO confirmado não tranca a conta: o QR lido sem digitar o código deixa a entrada como era', async () => {
    const u = await criarUsuaria();
    const { jarro } = await entrar(u);
    await iniciarAtivacao(jarro); // leu o QR e desistiu
    const { jarro: outro, r } = await entrar(u);
    expect(r.status).toBe(303);
    expect(localizacao(r)).toBe('/');
    const home = await pedir('/', { jarro: outro });
    expect(home.status).toBe(200); // sem redirecionar para /entrar/verificar
    expect(aalDoCookie(outro)).toBe('aal1');
  });

  it('"iniciar" de novo apaga o fator pendente antes de criar outro (não acumula fatores sem confirmar)', async () => {
    const u = await criarUsuaria();
    const { jarro } = await entrar(u);
    for (let i = 0; i < 5; i++) {
      const { r, segredo } = await iniciarAtivacao(jarro);
      expect(r.status, `tentativa ${i + 1}`).toBe(200);
      expect(segredo.length).toBeGreaterThan(0);
    }
    const lista = await admin.auth.admin.mfa.listFactors({ userId: u.id });
    expect(lista.data?.factors.filter((f) => f.status === 'unverified')).toHaveLength(1);
  });

  it('o SMS (fator "phone") segue desligado no Auth: só TOTP foi ligado', async () => {
    const u = await criarUsuaria();
    const c = await clienteComSessao(u);
    const r = await c.auth.mfa.enroll({ factorType: 'phone', phone: '+5500000000000' });
    expect(r.error).not.toBeNull();
    expect(r.data).toBeNull();
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 2. Entrar com o TOTP ativado
// -------------------------------------------------------------------------------------------------------------------

describe('entrar com o TOTP ativado', () => {
  let u: { id: string; email: string; senha: string };
  let segredo = '';

  beforeAll(async () => {
    u = await criarUsuaria();
    ({ segredo } = await ativarTotp(u));
  });

  it('depois da senha a sessão é aal1 e a primeira página manda para /entrar/verificar (com a volta guardada)', async () => {
    const { r, jarro } = await entrar(u);
    expect(r.status).toBe(303); // a senha foi aceita
    expect(aalDoCookie(jarro)).toBe('aal1');
    const home = await pedir('/', { jarro });
    expect(home.status).toBe(302);
    expect(localizacao(home)).toBe('/entrar/verificar');
    const seguranca = await pedir('/configuracoes/seguranca', { jarro });
    expect(seguranca.status).toBe(302);
    expect(localizacao(seguranca)).toBe(`/entrar/verificar?volta=${encodeURIComponent('/configuracoes/seguranca')}`);
  });

  it('com aal1 NENHUMA página do app abre: nem as que existem, nem as que não existem (só /entrar/verificar e /sair)', async () => {
    const { jarro } = await entrar(u);
    for (const caminho of ['/', '/vendas', '/cardapio', '/cadastros', '/configuracoes', '/redefinir-senha', '/configuracoes/seguranca', '/nao-existe']) {
      const r = await pedir(caminho, { jarro });
      expect(r.status, caminho).toBe(302);
      expect(localizacao(r), caminho).toContain('/entrar/verificar');
    }
    expect((await pedir('/entrar/verificar', { jarro })).status).toBe(200);
  });

  it('a tela do código é um formulário acessível (rótulo, teclado numérico, sem preenchimento do navegador)', async () => {
    const { jarro } = await entrar(u);
    const r = await pedir('/entrar/verificar', { jarro });
    const html = await r.text();
    expect(html).toContain('<label for="codigo">');
    expect(html).toMatch(/<input[^>]*id="codigo"[^>]*name="codigo"[^>]*inputmode="numeric"[^>]*autocomplete="one-time-code"/s);
    expect(html).toMatch(/<form[^>]*method="post"[^>]*action="\/sair"/); // quem perdeu o aparelho pode sair
    expect(r.headers.get('cache-control')).toContain('no-store');
    expect(r.headers.get('content-security-policy')).not.toContain('challenges.cloudflare.com');
    expect(html).not.toContain(segredo);
  });

  it('ATAQUE: senha roubada + API direta com o JWT aal1: lê 0 linhas e não grava em nenhuma tabela (o banco barra)', async () => {
    const c = await clienteComSessao(u);
    const sessao = await c.auth.getSession();
    const claims = JSON.parse(Buffer.from(sessao.data.session!.access_token.split('.')[1], 'base64url').toString());
    expect(claims.aal).toBe('aal1'); // o atacante só tem a senha
    for (const tabela of ['confeitaria', 'membro', 'ingrediente', 'ingrediente_preco', 'receita', 'receita_ingrediente', 'custo_fixo', 'produto', 'categoria']) {
      const r = await c.from(tabela).select('*', { count: 'exact', head: true });
      expect(r.error, tabela).toBeNull();
      expect(r.count, `${tabela}: linhas visíveis com aal1`).toBe(0);
    }
    for (const view of ['v_ingrediente_custo_atual', 'v_custo_fixo_unitario', 'v_receita_custo', 'v_produto_preco', 'v_ingrediente_impacto']) {
      const r = await c.from(view).select('*', { count: 'exact', head: true });
      expect(r.count, view).toBe(0);
    }
    const criar = await c.from('ingrediente').insert({ confeitaria_id: A, nome: 'Invasor aal1', unidade: 'g' });
    expect(criar.error?.code).toBe('42501');
    const mudar = await c.from('confeitaria').update({ nome: 'Invadida' }).eq('id', A).select();
    expect(mudar.data ?? []).toHaveLength(0);
    const apagar = await c.from('custo_fixo').delete().eq('confeitaria_id', A).select();
    expect(apagar.data ?? []).toHaveLength(0);
    const nome = await admin.from('confeitaria').select('nome').eq('id', A).single();
    expect(nome.data?.nome).not.toBe('Invadida');
    expect((await admin.from('ingrediente').select('id').eq('nome', 'Invasor aal1')).data).toHaveLength(0);
  });

  it('ATAQUE: com o JWT aal1 o Auth também recusa trocar a senha e desativar o fator (insufficient_aal)', async () => {
    const c = await clienteComSessao(u);
    const troca = await c.auth.updateUser({ password: randomBytes(18).toString('base64url') });
    expect(troca.error?.code).toBe('insufficient_aal');
    const lista = await c.auth.mfa.listFactors();
    const fator = lista.data?.totp[0];
    expect(fator).toBeDefined();
    const remocao = await c.auth.mfa.unenroll({ factorId: fator!.id });
    expect(remocao.error?.code).toBe('insufficient_aal');
    expect((await c.auth.mfa.listFactors()).data?.totp).toHaveLength(1);
  });

  it('código certo (com espaço no meio, como o aplicativo mostra): 303, sessão aal2, e o app abre', async () => {
    const { jarro } = await entrar(u);
    const codigo = await codigoTotp(segredo);
    const r = await verificar(jarro, `${codigo.slice(0, 3)} ${codigo.slice(3)}`);
    expect(r.status).toBe(303);
    expect(localizacao(r)).toBe('/');
    expect(aalDoCookie(jarro)).toBe('aal2');
    const home = await pedir('/', { jarro });
    expect(home.status).toBe(200);
    expect(await home.text()).toContain('Principal'); // a navegação do app (aria-label), só renderizada com sessão aal2
  });

  it('a volta guardada é respeitada, e só caminho interno: ?volta=https://site-mau vira "/"', async () => {
    const { jarro } = await entrar(u);
    const r = await verificar(jarro, await codigoTotp(segredo), `/entrar/verificar?volta=${encodeURIComponent('/configuracoes/seguranca')}`);
    expect(localizacao(r)).toBe('/configuracoes/seguranca');
    const { jarro: j2 } = await entrar(u);
    const r2 = await verificar(j2, await codigoTotp(segredo), `/entrar/verificar?volta=${encodeURIComponent('https://site-mau.test/x')}`);
    expect(localizacao(r2)).toBe('/');
    const { jarro: j3 } = await entrar(u);
    const r3 = await verificar(j3, await codigoTotp(segredo), `/entrar/verificar?volta=${encodeURIComponent('/entrar/verificar')}`);
    expect(localizacao(r3)).toBe('/');
  });

  it('sem laço: se o fator foi removido em OUTRO aparelho, a sessão aal1 velha (cookie ainda diz "tem fator") abre o app normalmente', async () => {
    const dona = await criarUsuaria();
    await ativarTotp(dona);
    const { jarro } = await entrar(dona); // aal1; o cookie guarda o usuário COM o fator
    // O administrador remove o fator pelo Studio (ou a dona o remove em outro aparelho): o cookie deste aparelho ficou velho.
    const lista = await admin.auth.admin.mfa.listFactors({ userId: dona.id });
    for (const f of lista.data?.factors ?? []) await admin.auth.admin.mfa.deleteFactor({ userId: dona.id, id: f.id });
    const home = await pedir('/', { jarro });
    expect(home.status, 'confirmado ao vivo no Auth: sem fator, não há código a pedir').toBe(200);
    const verificarSemFator = await pedir('/entrar/verificar', { jarro });
    expect(verificarSemFator.status).toBe(302);
    expect(localizacao(verificarSemFator)).toBe('/');
  });

  it('já em aal2, /entrar/verificar manda direto para "/"; sem sessão, para /entrar', async () => {
    const { jarro } = await entrar(u);
    await verificar(jarro, await codigoTotp(segredo));
    const r = await pedir('/entrar/verificar', { jarro });
    expect(r.status).toBe(302);
    expect(localizacao(r)).toBe('/');
    const sem = await pedir('/entrar/verificar');
    expect(sem.status).toBe(302);
    expect(localizacao(sem)).toContain('/entrar');
  });

  it('POST de outro site (CSRF) na tela do código é recusado antes de qualquer tentativa', async () => {
    const { jarro } = await entrar(u);
    const r = await pedir('/entrar/verificar', { metodo: 'POST', jarro, corpo: { codigo: await codigoTotp(segredo) }, origem: 'https://site-mau.test' });
    expect(r.status).toBe(403);
    expect(aalDoCookie(jarro)).toBe('aal1');
  });

  it('código mal formado (letras, curto, longo, vazio) é recusado com 400, sem chamar o Auth e SEM contar como tentativa', async () => {
    const { jarro } = await entrar(u);
    for (const ruim of ['', 'abcdef', '12345', '1234567', '12 34', "123456' or '1'='1", '１２３４５６', '12345\n6']) {
      const r = await verificar(jarro, ruim);
      expect(r.status, JSON.stringify(ruim)).toBe(400);
      expect(textoDoPapel(await r.text(), 'alert')).toContain('6 números');
    }
    const c = await clienteComSessao(u);
    expect((await c.rpc('mfa_situacao')).data).toEqual({ desafio: false, espera_segundos: 0 });
  });

  it('fluxo sem o campo "codigo" e corpo que não é formulário: 400, sem erro 500', async () => {
    const { jarro } = await entrar(u);
    const semCampo = await pedir('/entrar/verificar', { metodo: 'POST', jarro, corpo: { outro: '1' } });
    expect(semCampo.status).toBe(400);
    const cookie = [...jarro].map(([n, v]) => `${n}=${v}`).join('; ');
    const json = await fetch(`${app.base}/entrar/verificar`, {
      method: 'POST',
      headers: { origin: app.base, cookie, 'content-type': 'application/json', 'cf-connecting-ip': ipNovo() },
      body: JSON.stringify({ codigo: '123456' }),
      redirect: 'manual',
    });
    expect(json.status).toBe(400);
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 3. Código errado repetido: a mesma escada do login
// -------------------------------------------------------------------------------------------------------------------

describe('código TOTP errado repetido', () => {
  it('as 5 primeiras falhas respondem 401; a 6ª ainda é 401 mas já traz a espera (Retry-After) e, durante ela, nem o código CERTO entra (429)', async () => {
    const u = await criarUsuaria();
    const { segredo } = await ativarTotp(u);
    const { jarro } = await entrar(u);
    const certo = await codigoTotp(segredo);
    // Um código que nunca é o certo (nem o do vizinho de 30 s): os 3 válidos ficam de fora.
    const validos = new Set([await codigoTotp(segredo, Date.now() - 30_000), certo, await codigoTotp(segredo, Date.now() + 30_000)]);
    const errados = Array.from({ length: 10 }, (_, i) => String(100_000 + i * 7919)).filter((c) => !validos.has(c));
    for (let i = 0; i < 5; i++) {
      const r = await verificar(jarro, errados[i]);
      expect(r.status, `falha ${i + 1}`).toBe(401);
      expect(textoDoPapel(await r.text(), 'alert')).toContain('Código incorreto');
    }
    const sexta = await verificar(jarro, errados[5]);
    expect(sexta.status).toBe(401); // esta tentativa errou (e foi contada); a espera vale a partir da PRÓXIMA
    expect(Number(sexta.headers.get('retry-after'))).toBeGreaterThan(0);
    expect(Number(sexta.headers.get('retry-after'))).toBeLessThanOrEqual(30);
    expect(textoDoPapel(await sexta.text(), 'alert')).toMatch(/Código incorreto\..*tente de novo em \d+ s/);
    // Durante a espera o código CERTO também é recusado (o servidor nem chama o Auth): a sessão segue aal1.
    const certoNaEspera = await verificar(jarro, certo);
    expect(certoNaEspera.status).toBe(429);
    expect(aalDoCookie(jarro)).toBe('aal1');
    const c = await clienteComSessao(u);
    const situacao = (await c.rpc('mfa_situacao')).data as { desafio: boolean; espera_segundos: number };
    expect(situacao.desafio).toBe(true);
    expect(situacao.espera_segundos).toBeGreaterThan(0);
  });

  it('a espera é da USUÁRIA, não da sessão: entrar de novo com a senha não a livra', async () => {
    const u = await criarUsuaria();
    const { segredo } = await ativarTotp(u);
    const c = await clienteComSessao(u);
    for (let i = 0; i < 6; i++) expect((await c.rpc('mfa_registrar_falha')).error).toBeNull();
    const { jarro } = await entrar(u); // sessão nova, mesma usuária
    const r = await verificar(jarro, await codigoTotp(segredo));
    expect(r.status).toBe(429);
    expect(aalDoCookie(jarro)).toBe('aal1');
  });

  it('a espera de uma usuária não atrapalha outra', async () => {
    const lenta = await criarUsuaria();
    const { segredo: segredoLenta } = await ativarTotp(lenta);
    const livre = await criarUsuaria();
    const { segredo: segredoLivre } = await ativarTotp(livre);
    const cLenta = await clienteComSessao(lenta);
    for (let i = 0; i < 6; i++) await cLenta.rpc('mfa_registrar_falha');
    const { jarro } = await entrar(livre);
    const r = await verificar(jarro, await codigoTotp(segredoLivre));
    expect(r.status).toBe(303);
    const { jarro: j2 } = await entrar(lenta);
    expect((await verificar(j2, await codigoTotp(segredoLenta))).status).toBe(429);
  });

  it('código certo zera o contador (as falhas anteriores somem)', async () => {
    const u = await criarUsuaria();
    const { segredo } = await ativarTotp(u);
    const { jarro } = await entrar(u);
    const certo = await codigoTotp(segredo);
    const validos = new Set([await codigoTotp(segredo, Date.now() - 30_000), certo, await codigoTotp(segredo, Date.now() + 30_000)]);
    const errado = ['111111', '222222', '333333'].find((c) => !validos.has(c))!;
    const c = await clienteComSessao(u);
    for (let i = 0; i < 4; i++) expect((await verificar(jarro, errado)).status).toBe(401);
    expect(((await c.rpc('mfa_situacao')).data as { desafio: boolean }).desafio, 'preparo: 4 falhas acendem o desafio').toBe(true);
    expect((await verificar(jarro, certo)).status).toBe(303);
    expect((await c.rpc('mfa_situacao')).data).toEqual({ desafio: false, espera_segundos: 0 });
  });

  it('o desafio aparece a partir da 4ª falha (a função do banco o devolve; a tela segue sem Turnstile: ver o resíduo no SUMMARY)', async () => {
    const u = await criarUsuaria();
    await ativarTotp(u);
    const c = await clienteComSessao(u);
    for (let i = 0; i < 4; i++) await c.rpc('mfa_registrar_falha');
    expect(((await c.rpc('mfa_situacao')).data as { desafio: boolean }).desafio).toBe(true);
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 4. Segundo aparelho e remoção
// -------------------------------------------------------------------------------------------------------------------

describe('segundo aparelho de reserva e remoção', () => {
  it('um 2º aparelho entra, qualquer dos dois códigos vale na entrada, e um 3º aparelho é recusado', async () => {
    const u = await criarUsuaria();
    const { segredo: s1, jarro } = await ativarTotp(u);
    const { segredo: s2, r } = await iniciarAtivacao(jarro);
    expect(r.status).toBe(200);
    expect((await confirmar(jarro, await codigoTotp(s2))).status).toBe(303);
    const tela = await telaDeSeguranca(jarro);
    expect(tela.estado).toBe('ligada');
    expect(tela.fatores).toHaveLength(2);
    // Na entrada, o código de QUALQUER dos dois aparelhos abre.
    const { jarro: ja } = await entrar(u);
    expect((await verificar(ja, await codigoTotp(s1))).status).toBe(303);
    const { jarro: jb } = await entrar(u);
    expect((await verificar(jb, await codigoTotp(s2))).status).toBe(303);
    // Um 3º aparelho: recusado (o limite é 2 verificados).
    const terceiro = await pedir('/configuracoes/seguranca', { metodo: 'POST', jarro, corpo: { acao: 'iniciar' } });
    expect(terceiro.status).toBe(400);
    expect(textoDoPapel(await terceiro.text(), 'alert')).toContain('dois aparelhos');
  });

  it('remover exige aal2: com aal1 o app manda para o código e o fator continua lá', async () => {
    const u = await criarUsuaria();
    await ativarTotp(u);
    const { jarro } = await entrar(u); // aal1
    const c = await clienteComSessao(u);
    const fatorId = (await c.auth.mfa.listFactors()).data!.totp[0].id;
    const r = await pedir('/configuracoes/seguranca', { metodo: 'POST', jarro, corpo: { acao: 'remover', fator: fatorId } });
    expect(r.status).toBe(303);
    expect(localizacao(r)).toContain('/entrar/verificar');
    expect((await c.auth.mfa.listFactors()).data?.totp).toHaveLength(1);
  });

  it('com aal2, remover o único aparelho desliga o TOTP; uma conta sem TOTP volta a entrar só com a senha', async () => {
    const u = await criarUsuaria();
    const { jarro } = await ativarTotp(u);
    const { fatores } = await telaDeSeguranca(jarro);
    const r = await pedir('/configuracoes/seguranca', { metodo: 'POST', jarro, corpo: { acao: 'remover', fator: fatores[0] } });
    expect(r.status).toBe(303);
    expect(localizacao(r)).toBe('/configuracoes/seguranca?ok=removida');
    const tela = await telaDeSeguranca(jarro);
    expect(tela.estado).toBe('desligada');
    const { jarro: novo } = await entrar(u);
    expect((await pedir('/', { jarro: novo })).status).toBe(200); // sem passar pelo código
    // E, no banco, aal1 volta a bastar (a restritiva lê o fator AO VIVO).
    const c = await clienteComSessao(u);
    expect((await c.from('confeitaria').select('id')).data).toHaveLength(1);
  });

  it('remover um fator que não é seu, ou um valor qualquer no campo: 400, nada muda', async () => {
    const dona = await criarUsuaria();
    const { jarro } = await ativarTotp(dona);
    const outra = await criarUsuaria();
    const { jarro: jarroOutra } = await ativarTotp(outra);
    const idDaOutra = (await telaDeSeguranca(jarroOutra)).fatores[0];
    for (const alvo of [idDaOutra, 'nao-e-uuid', '', "' or 1=1 --", randomUUID()]) {
      const r = await pedir('/configuracoes/seguranca', { metodo: 'POST', jarro, corpo: { acao: 'remover', fator: alvo } });
      expect(r.status, alvo).toBe(400);
    }
    expect((await telaDeSeguranca(jarroOutra)).estado).toBe('ligada');
    expect((await telaDeSeguranca(jarro)).estado).toBe('ligada');
  });

  it('ação desconhecida no formulário: 400', async () => {
    const u = await criarUsuaria();
    const { jarro } = await entrar(u);
    for (const acao of ['', 'apagar-tudo', 'INICIAR']) {
      const r = await pedir('/configuracoes/seguranca', { metodo: 'POST', jarro, corpo: { acao } });
      expect(r.status, acao).toBe(400);
    }
  });

  it('"cancelar" apaga o fator pendente (QR lido e abandonado)', async () => {
    const u = await criarUsuaria();
    const { jarro } = await entrar(u);
    await iniciarAtivacao(jarro);
    const r = await pedir('/configuracoes/seguranca', { metodo: 'POST', jarro, corpo: { acao: 'cancelar' } });
    expect(r.status).toBe(303);
    const lista = await admin.auth.admin.mfa.listFactors({ userId: u.id });
    expect(lista.data?.factors ?? []).toHaveLength(0);
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 5. Redefinir senha de quem tem TOTP
// -------------------------------------------------------------------------------------------------------------------

describe('redefinir a senha de quem tem TOTP: o link do e-mail sozinho não basta', () => {
  it('o link cria uma sessão aal1; sem o código a nova senha NÃO é gravada; com o código, é', async () => {
    const u = await criarUsuaria();
    const { segredo } = await ativarTotp(u);
    // 1. pede o link
    const pedido = await pedir('/esqueci-a-senha', { metodo: 'POST', corpo: { email: u.email, [CAMPO_TOKEN]: TOKEN_CAPTCHA_DE_TESTE } });
    expect(pedido.status).toBe(200);
    const [mensagem] = await esperarEmailsPara(u.email);
    const link = new URL(primeiroLinkDoEmail(mensagem));
    // 2. clica no link: nasce a sessão (aal1) e vai para /redefinir-senha
    const jarro: Jarro = new Map();
    const clique = await pedir(`${link.pathname}${link.search}`, { jarro });
    expect(clique.status).toBe(303);
    expect(localizacao(clique)).toBe('/redefinir-senha');
    expect(aalDoCookie(jarro)).toBe('aal1');
    // 3. a tela de nova senha NÃO abre: o middleware pede o código antes
    const tela = await pedir('/redefinir-senha', { jarro });
    expect(tela.status).toBe(302);
    expect(localizacao(tela)).toBe(`/entrar/verificar?volta=${encodeURIComponent('/redefinir-senha')}`);
    // 4. mandar a nova senha direto (sem passar pela tela) também não grava
    const nova = randomBytes(18).toString('base64url');
    const direto = await pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo: { senha: nova, confirmacao: nova } });
    expect(direto.status).toBe(303);
    expect(localizacao(direto)).toContain('/entrar/verificar');
    expect((await loginDeTeste(clienteAnon(), u.email, nova)).error).not.toBeNull(); // a senha nova não vale
    expect((await loginDeTeste(clienteAnon(), u.email, u.senha)).error).toBeNull(); // a antiga segue valendo
    // 5. com o código, a sessão vira aal2 e a troca funciona
    const cod = await verificar(jarro, await codigoTotp(segredo), `/entrar/verificar?volta=${encodeURIComponent('/redefinir-senha')}`);
    expect(cod.status).toBe(303);
    expect(localizacao(cod)).toBe('/redefinir-senha');
    expect(aalDoCookie(jarro)).toBe('aal2');
    const troca = await pedir('/redefinir-senha', { metodo: 'POST', jarro, corpo: { senha: nova, confirmacao: nova } });
    expect(troca.status).toBe(303); // plano 03.1-10 (A5): sai de todas as sessões e volta para /entrar
    expect(localizacao(troca)).toBe('/entrar?aviso=senha-trocada');
    expect((await loginDeTeste(clienteAnon(), u.email, nova)).error).toBeNull();
    u.senha = nova; // o afterAll usa a senha atual
  });
});

// -------------------------------------------------------------------------------------------------------------------
// 6. Quem não ativou o TOTP não sente nada
// -------------------------------------------------------------------------------------------------------------------

describe('quem não ativou o TOTP', () => {
  it('entra direto, o app abre, o banco responde com aal1 (a outra confeitaria, a B, idem) e /entrar/verificar volta para "/"', async () => {
    for (const confeitaria of [A, B]) {
      const u = await criarUsuaria(confeitaria);
      const { r, jarro } = await entrar(u);
      expect(r.status).toBe(303);
      expect(localizacao(r)).toBe('/');
      const home = await pedir('/', { jarro });
      expect(home.status).toBe(200);
      expect(aalDoCookie(jarro)).toBe('aal1');
      const v = await pedir('/entrar/verificar', { jarro });
      expect(v.status).toBe(302);
      expect(localizacao(v)).toBe('/');
      const c = await clienteComSessao(u);
      const conf = await c.from('confeitaria').select('id');
      expect(conf.data?.map((x) => x.id)).toEqual([confeitaria]);
    }
  });

  it('o visitante sem sessão não vê /entrar/verificar nem /configuracoes/seguranca', async () => {
    for (const caminho of ['/entrar/verificar', '/configuracoes/seguranca']) {
      const r = await pedir(caminho);
      expect(r.status, caminho).toBe(302);
      expect(localizacao(r), caminho).toContain('/entrar');
      expect(localizacao(r), caminho).not.toContain('/entrar/verificar?');
    }
  });
});
