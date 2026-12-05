// Prova do B1 (auditoria 010): o NAVEGADOR nunca fala com o Supabase. Todo acesso passa pelo servidor (SSR).
//
// Por que importa: a porta da API do Supabase local expõe o admin do banco (pg-meta) sem chave, e a chave `anon` é
// pública por definição. Se o JavaScript enviado ao navegador tivesse a URL e a chave, qualquer página aberta no
// mesmo navegador poderia usá-las. Hoje isso não acontece, e este teste impede que volte a acontecer por descuido
// (uma ilha Svelte nova, um `PUBLIC_SUPABASE_URL`, um `createBrowserClient` copiado de um tutorial).
//
// Três varreduras:
//   1. o CÓDIGO (src/): não existe createBrowserClient, nem variável PUBLIC_* do Supabase, nem service_role;
//   2. o que é ENVIADO ao navegador (dist/client/): sem a URL, as chaves, o segredo do JWT nem createBrowserClient;
//   3. as páginas servidas (HTML): sem nenhum desses valores.
// A parte "o navegador não faz requisição para a porta da API" é do Playwright (tests/e2e/login.spec.ts).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { statusLocal } from './ambiente';
import { compilarSeNecessario, subirApp, type AppNoAr } from './app';

const PORTA = 4397; // 4399 app-no-ar, 4398 sessão, 4400 Playwright
let app: AppNoAr;

beforeAll(async () => {
  compilarSeNecessario();
  app = await subirApp(PORTA);
}, 240_000);

afterAll(() => app?.parar());

function arquivos(dir: string, extensoes?: Set<string>): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho, extensoes);
    return !extensoes || extensoes.has(extname(caminho)) ? [caminho] : [];
  });
}

const TEXTO = new Set(['.js', '.mjs', '.css', '.html', '.json', '.txt', '.svg', '.map', '.webmanifest']);

/** Valores que NUNCA podem chegar ao navegador (lidos do `supabase status` em tempo de execução). */
function valoresProibidos(): Array<[string, string]> {
  const s = statusLocal();
  const url = new URL(s.API_URL);
  const lista: Array<[string, string]> = [
    ['URL da API do Supabase', s.API_URL],
    ['host:porta da API do Supabase', url.host],
    ['chave anon', s.ANON_KEY],
    ['chave service_role', s.SERVICE_ROLE_KEY],
    ['chave publishable', s.PUBLISHABLE_KEY],
    ['chave secret', s.SECRET_KEY],
    ['segredo do JWT', s.JWT_SECRET],
  ];
  return lista.filter(([, valor]) => Boolean(valor)); // só os que o status trouxe
}

/** Tira comentários: um comentário que EXPLICA a regra ("service_role nunca entra") não é uso da chave. */
function semComentarios(texto: string): string {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/(^|[\s;{}(,])\/\/[^\n]*/g, '$1'); // `//` de linha, mas não o de "https://"
}

describe('código-fonte (src/)', () => {
  const fontes = arquivos('src').map((f) => [f, semComentarios(readFileSync(f, 'utf8'))] as const);

  it('não existe createBrowserClient (cliente de navegador do Supabase) em src/', () => {
    const achados = fontes.filter(([, t]) => /createBrowserClient/.test(t)).map(([f]) => f);
    expect(achados).toEqual([]);
  });

  it('nenhuma variável PUBLIC_* do Supabase (o Astro embute PUBLIC_* no JavaScript do navegador)', () => {
    const achados = fontes.filter(([, t]) => /PUBLIC_SUPABASE|PUBLIC_.*ANON|PUBLIC_.*SUPABASE/i.test(t)).map(([f]) => f);
    expect(achados).toEqual([]);
  });

  it('a chave service_role/secret nunca é lida pelo app', () => {
    const achados = fontes.filter(([, t]) => /service_role|SERVICE_ROLE|SUPABASE_SECRET|sb_secret/i.test(t)).map(([f]) => f);
    expect(achados).toEqual([]);
  });

  it('nenhum arquivo do app usa getSession() para decidir acesso (só getClaims, que confere a assinatura)', () => {
    const achados = fontes.filter(([, t]) => /auth\.getSession\s*\(/.test(t)).map(([f]) => f);
    expect(achados).toEqual([]);
  });
});

describe('o que é enviado ao navegador (dist/client/)', () => {
  // Lido DENTRO de cada teste (e não ao declarar o describe): o beforeAll é que compila, e ler o dist/ antes dele varreria
  // o build ANTERIOR. Foi assim que a mutação de prova (ilha com createBrowserClient) passou despercebida na 1ª versão.
  const enviadosAoNavegador = () => arquivos('dist/client', TEXTO).map((f) => [f, readFileSync(f, 'utf8')] as const);

  it('o build tem arquivos do cliente para varrer (senão a varredura abaixo não provaria nada)', () => {
    expect(enviadosAoNavegador().length).toBeGreaterThan(0);
  });

  it('nenhum arquivo contém a URL, as chaves nem o segredo do Supabase local', () => {
    const enviados = enviadosAoNavegador();
    const achados: string[] = [];
    for (const [rotulo, valor] of valoresProibidos()) {
      for (const [arquivo, texto] of enviados) if (texto.includes(valor)) achados.push(`${rotulo} em ${arquivo}`);
    }
    expect(achados).toEqual([]);
  });

  it('nenhum arquivo contém createBrowserClient, o domínio supabase.co nem rotas da API do Supabase', () => {
    const achados = enviadosAoNavegador()
      .filter(([, t]) => /createBrowserClient|supabase\.co|\/auth\/v1|\/rest\/v1|\/pg\/query/.test(t))
      .map(([f]) => f);
    expect(achados).toEqual([]);
  });
});

describe('páginas servidas', () => {
  it('o HTML de /entrar não contém URL, chaves nem segredo do Supabase', async () => {
    const html = await (await fetch(`${app.base}/entrar`)).text();
    const achados = valoresProibidos().filter(([, valor]) => html.includes(valor)).map(([rotulo]) => rotulo);
    expect(achados).toEqual([]);
    expect(html).not.toMatch(/supabase/i);
  });
});
