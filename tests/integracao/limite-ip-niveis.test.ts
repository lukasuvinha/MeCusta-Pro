// Limite por IP em NÍVEIS, pela rede de verdade (Fase 3.1, plano 09, D3 da auditoria 022; reprodução do A1 e do A3).
//
// O ataque: o limite do Worker contava só o /64. Quem tem um /48 (65 536 redes /64) trocava de /64 a cada pedido e nunca
// passava de 1 no limite. Aqui cada rajada usa um /64 (ou um IPv4) DIFERENTE por pedido, todos dentro da mesma rede maior, e
// prova que o nível maior barra.
//
// Como contar com a janela fixa de 60 s do limitador: a virada da janela pode cair no meio da rajada e zerar o contador.
// Com L de limite, mandamos 2L+1 pedidos numa rajada curta (poucos segundos cruzam no máximo uma virada): se a janela virar
// depois de k pedidos, um dos lados recebe mais de L, então PELO MENOS UM 429 vem sempre; e, sem virada, no máximo L+1.
// Também vale sempre: pelo menos L pedidos atendidos normalmente (400 = formulário vazio, nem Auth nem banco).
//
// Isolamento: IPv6 da faixa de documentação 2001:db8::/32 com redes sorteadas; IPv4 da TEST-NET-3 (203.0.113.0/24). Cada
// arquivo de teste sobe o próprio `astro preview`, e o limitador local guarda a contagem na memória dele.
import { randomBytes, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TOKEN_CAPTCHA_DE_TESTE, clienteAdmin, limpar } from './ambiente';
import { subirApp, type AppNoAr } from './app';

const PORTA = 4386; // 4387 troca-de-senha, 4388 servidor falso de senhas vazadas ... 4400 Playwright
const admin = clienteAdmin();

let app: AppNoAr;
const idsDeUsuarias: string[] = [];

const hex4 = () => randomBytes(2).toString('hex');
const byte = () => randomBytes(1)[0];
const h = (n: number) => n.toString(16);

type Jarro = Map<string, string>;

function guardarCookies(jarro: Jarro, r: Response): void {
  for (const linha of r.headers.getSetCookie()) {
    const par = linha.split(';')[0].trim();
    const i = par.indexOf('=');
    const valor = par.slice(i + 1);
    if (valor === '') jarro.delete(par.slice(0, i));
    else jarro.set(par.slice(0, i), valor);
  }
}

async function postar(caminho: string, ip: string, o: { jarro?: Jarro; corpo?: Record<string, string> } = {}): Promise<Response> {
  const cabecalhos: Record<string, string> = {
    'cf-connecting-ip': ip,
    origin: app.base,
    'content-type': 'application/x-www-form-urlencoded',
  };
  if (o.jarro && o.jarro.size > 0) cabecalhos.cookie = [...o.jarro].map(([n, v]) => `${n}=${v}`).join('; ');
  const r = await fetch(`${app.base}${caminho}`, {
    method: 'POST',
    headers: cabecalhos,
    body: new URLSearchParams(o.corpo ?? {}).toString(),
    redirect: 'manual',
  });
  if (o.jarro) guardarCookies(o.jarro, r);
  return r;
}

/**
 * Manda `quantos` POSTs vazios em lotes paralelos de 50 (rápido o bastante para cruzar no máximo uma virada da janela, e
 * leve para o servidor local). `ipDoPedido(i)` escolhe o IP de cada um. Devolve os status, na ordem.
 */
async function rajada(caminho: string, quantos: number, ipDoPedido: (i: number) => string, jarro?: Jarro): Promise<number[]> {
  const status: number[] = [];
  for (let inicio = 0; inicio < quantos; inicio += 50) {
    const lote = Array.from({ length: Math.min(50, quantos - inicio) }, (_, j) =>
      postar(caminho, ipDoPedido(inicio + j), { jarro }).then(async (r) => {
        await r.arrayBuffer(); // consome o corpo: a conexão volta para o pool
        return r.status;
      }),
    );
    status.push(...(await Promise.all(lote)));
  }
  return status;
}

/** As regras que valem com qualquer alinhamento da janela (ver o topo do arquivo). */
function conferirRajada(status: number[], limite: number, normal = 400): void {
  const barrados = status.filter((s) => s === 429).length;
  const atendidos = status.filter((s) => s === normal).length;
  const resumo = `429=${barrados} ${normal}=${atendidos} outros=${status.filter((s) => s !== 429 && s !== normal).join(',')}`;
  expect(barrados + atendidos, resumo).toBe(status.length); // nada além de 429 e da resposta normal
  expect(barrados, resumo).toBeGreaterThanOrEqual(1);
  expect(barrados, resumo).toBeLessThanOrEqual(limite + 1);
  expect(atendidos, resumo).toBeGreaterThanOrEqual(limite);
}

beforeAll(async () => {
  app = await subirApp(PORTA);
}, 240_000);

afterAll(async () => {
  app?.parar();
  // O contador do e-mail não precisa de limpeza: o login certo pela tela já o zera, e a rajada no /redefinir-senha não o toca.
  const passos: Parameters<typeof limpar>[0] = [];
  for (const id of idsDeUsuarias) passos.push(['usuária de teste', () => admin.auth.admin.deleteUser(id)]);
  await limpar(passos);
});

describe('IPv6: um /64 diferente por pedido não escapa mais do limite', () => {
  it('/56 (60 por minuto): 121 POSTs de /64 diferentes dentro do mesmo /56 em /entrar recebem 429; um /56 vizinho segue livre', async () => {
    const prefixo = `2001:db8:${hex4()}`;
    const alto = byte() << 8; // o byte de cima do 4º grupo fixa o /56; o de baixo escolhe o /64
    const status = await rajada('/entrar', 121, (i) => `${prefixo}:${h(alto | i)}::1`);
    conferirRajada(status, 60);
    // O /56 vizinho (mesmo /48, que tem teto de 200 e recebeu só 121) não foi afetado.
    const vizinho = await postar('/entrar', `${prefixo}:${h((alto + 0x100) & 0xffff)}::1`);
    expect(vizinho.status).toBe(400);
  }, 120_000);

  it('/48 (200 por minuto): 401 POSTs em /entrar, cada /56 com no máximo 2 e cada /64 com 1, recebem 429', async () => {
    const prefixo = `2001:db8:${hex4()}`;
    // 4º grupo: o byte de cima (o /56) gira de 0 a 255; o de baixo (o /64) muda a cada volta. Nenhum /56 passa de 2 pedidos.
    const status = await rajada('/entrar', 401, (i) => `${prefixo}:${h(((i % 256) << 8) | (i >> 8))}::1`);
    conferirRajada(status, 200);
    expect((await postar('/entrar', `2001:db8:${hex4()}:1::1`)).status).toBe(400); // outro /48 segue livre
  }, 180_000);

  it('/56 também em /esqueci-a-senha (contador próprio, mesmos níveis)', async () => {
    const prefixo = `2001:db8:${hex4()}`;
    const alto = byte() << 8;
    const status = await rajada('/esqueci-a-senha', 121, (i) => `${prefixo}:${h(alto | i)}::1`);
    conferirRajada(status, 60);
  }, 120_000);
});

describe('IPv4: um endereço diferente por pedido dentro do mesmo /24', () => {
  it('/24 (60 por minuto): 121 POSTs de endereços diferentes em /entrar recebem 429', async () => {
    const status = await rajada('/entrar', 121, (i) => `203.0.113.${i + 1}`);
    conferirRajada(status, 60);
  }, 120_000);
});

describe('/redefinir-senha ganhou o limite (antes não tinha nenhum)', () => {
  it('41 POSTs com sessão do mesmo /64: 429 com Retry-After e página inteira; o /entrar do mesmo IP tem contador próprio', async () => {
    const email = `limite-${randomUUID()}@exemplo.test`;
    const senha = `${randomBytes(18).toString('base64url')} frase`;
    const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
    if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
    idsDeUsuarias.push(criada.data.user.id);

    const jarro: Jarro = new Map();
    const login = await postar('/entrar', `2001:db8:${hex4()}:${hex4()}::1`, {
      jarro,
      corpo: { email, senha, 'cf-turnstile-response': TOKEN_CAPTCHA_DE_TESTE },
    });
    expect(login.status, 'login pela tela').toBe(303);

    const ip = `2001:db8:${hex4()}:${hex4()}::9`;
    const status = await rajada('/redefinir-senha', 41, () => ip, jarro);
    conferirRajada(status, 20);

    // A resposta do 429 por dentro. Em sequência até 21 pedidos: mesmo que a janela tenha virado logo depois da rajada, o
    // 21º da janela nova é barrado (a rota não tem tempo mínimo, então são poucos segundos).
    let barrado: Response | null = null;
    for (let n = 0; n < 21 && barrado === null; n++) {
      const r = await postar('/redefinir-senha', ip, { jarro });
      if (r.status === 429) barrado = r;
      else await r.arrayBuffer();
    }
    expect(barrado, 'nenhum 429 em 21 pedidos depois da rajada').not.toBeNull();
    expect(barrado?.headers.get('retry-after')).toBe('60');
    const html = (await barrado?.text()) ?? '';
    expect(html).toContain('Muitas tentativas vindas desta rede');
    expect(html).toContain('<form'); // página inteira, não um erro seco
    // O mesmo IP no /entrar: contador separado pelo prefixo da rota, segue atendido.
    expect((await postar('/entrar', ip)).status).toBe(400);
  }, 120_000);
});
