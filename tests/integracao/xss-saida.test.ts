// XSS na SAÍDA (Fase 3, plano 03-07, caso de abuso 10 / A13): texto da usuária com <script>, atributo quebrado ou fórmula de
// planilha tem que aparecer na tela como TEXTO, nunca executar e nunca virar marcação.
//
// Como se prova, em camadas (cada uma pega o que a outra deixaria passar):
//   1. a Ana (dona da A) grava os textos hostis em `ingrediente.observacoes` PELA API, com o token dela, e lê de volta: o
//      banco guarda texto (a defesa não está na entrada, que aceita qualquer caractere; está na saída);
//   2. a Container API do Astro renderiza componentes de verdade (a barra do topo, o estado vazio e um componente de amostra)
//      com esse texto lido da API e com o mesmo texto como prop: o HTML tem `&lt;script&gt;`, nunca `<script>`, e o
//      atributo não "escapa" das aspas;
//   3. o HTML renderizado é aberto num Chromium de verdade, SEM a CSP (o pior caso: se o escape falhasse, o script rodaria):
//      nenhum `dialog` (alert) dispara e o texto visível é exatamente o texto digitado;
//   4. varredura do código: nenhum `set:html`, `{@html}`, `innerHTML` etc. em src/ (um deles reabriria o buraco para sempre).
// Mutação deste teste: pôr `set:html={nome}` no <p> da BarraTopo deixa as camadas 2, 3 e 4 vermelhas.
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { getContainerRenderer } from '@astrojs/svelte/container-renderer';
import { chromium, type Browser } from '@playwright/test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { loadRenderers } from 'astro:container';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import BarraTopo from '../../src/components/BarraTopo.astro';
import EstadoVazio from '../../src/components/EstadoVazio.astro';
import ObservacaoAmostra from '../fixtures/ObservacaoAmostra.astro';
import { clienteAdmin, clienteAnon, limpar, loginDeTeste } from './ambiente';

const A = '00000000-0000-0000-0000-00000000000a';
const admin = clienteAdmin();

// Os dois pedidos do plano + variações que quebram atributo e tentam ligar evento.
const SCRIPT = '<script>alert(1)</script>';
const FORMULA = '=HYPERLINK("http://x")';
const ATRIBUTO = '" onmouseover="alert(1)" x="';
const IMAGEM = '<img src=x onerror=alert(1)>';
const HOSTIS = [SCRIPT, FORMULA, ATRIBUTO, IMAGEM] as const;

let ana: SupabaseClient;
let idAna = '';
const ingredientes: string[] = [];
const doBanco: string[] = []; // observações lidas de volta pela API
let container: Awaited<ReturnType<typeof AstroContainer.create>>;
let navegador: Browser;

beforeAll(async () => {
  const email = `xss-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url');
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idAna = criada.data.user.id;
  const vinculo = await admin.from('membro').insert({ confeitaria_id: A, user_id: idAna, papel: 'dona' });
  if (vinculo.error) throw vinculo.error;
  ana = clienteAnon();
  const login = await loginDeTeste(ana, email, senha);
  if (login.error) throw login.error;

  // 1. grava pela API, como a Ana, e lê de volta. Nunca mexe em preço (armadilha do CLAUDE.md): só `observacoes`.
  for (const texto of HOSTIS) {
    const r = await ana
      .from('ingrediente')
      .insert({ confeitaria_id: A, nome: `Xss ${randomUUID().slice(0, 8)}`, unidade: 'un', observacoes: texto })
      .select('id, observacoes')
      .single();
    if (r.error) throw r.error;
    ingredientes.push(r.data.id);
    doBanco.push(r.data.observacoes);
  }

  const renderers = await loadRenderers([getContainerRenderer()]);
  container = await AstroContainer.create({ renderers });
  navegador = await chromium.launch();
}, 120_000);

afterAll(async () => {
  await navegador?.close();
  await limpar([
    ingredientes.length ? ['ingredientes do teste de XSS', () => admin.from('ingrediente').delete().in('id', ingredientes)] : null,
    idAna ? ['vínculo da Ana', () => admin.from('membro').delete().eq('user_id', idAna)] : null,
    idAna ? ['usuária Ana', () => admin.auth.admin.deleteUser(idAna)] : null,
  ]);
});

/** O texto como o Astro o escreve no HTML (conteúdo e atributo): só `& < > "` viram entidade. */
const escapado = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** O HTML sem os valores entre aspas dos atributos: o que sobra é a ESTRUTURA (tags e nomes de atributo). */
const estrutura = (html: string) => html.replace(/="[^"]*"/g, '=""');

/** Abre o HTML num Chromium SEM CSP e devolve se algum diálogo (alert/confirm/prompt) disparou, o texto de um seletor e o nº de <script>. */
async function noNavegador(html: string, seletor: string) {
  const page = await navegador.newPage();
  const dialogos: string[] = [];
  page.on('dialog', async (d) => {
    dialogos.push(d.message());
    await d.dismiss();
  });
  await page.setContent(`<!doctype html><html><body>${html}</body></html>`);
  await page.waitForTimeout(300); // tempo para onerror/onmouseover/script rodarem, se o escape falhar
  // Passa o mouse e tenta o evento de erro de imagem: o que um atacante precisaria para disparar atributo de evento.
  await page.locator(seletor).first().hover({ force: true }).catch(() => undefined);
  await page.waitForTimeout(100);
  const texto = await page.locator(seletor).first().innerText();
  const scripts = await page.locator('script').count();
  const eventos = await page.evaluate(() => [...document.querySelectorAll('*')].flatMap((e) => e.getAttributeNames().filter((a) => a.startsWith('on'))));
  await page.close();
  return { dialogos, texto, scripts, eventos };
}

describe('1. os textos hostis são guardados e devolvidos como texto pela API (a defesa está na saída)', () => {
  it('a Ana gravou os quatro e lê de volta exatamente o que mandou', () => {
    expect(doBanco).toEqual([...HOSTIS]);
  });
});

describe('2. o Astro escapa: barra do topo, estado vazio e componente de amostra (Container API)', () => {
  it.each(HOSTIS)('BarraTopo com o nome %s: o texto vira entidade e nenhuma tag nova aparece na estrutura', async (texto) => {
    const html = await container.renderToString(BarraTopo, { props: { nome: texto, ativo: null } });
    expect(html).toContain(`>${escapado(texto)}</p>`); // no conteúdo, escapado
    // Fora dos valores de atributo (onde "<" é só texto entre aspas) não pode haver tag nem atributo de evento novos.
    const sobra = estrutura(html).replace(/>[^<]*</g, '><'); // tira também o texto entre as tags
    expect(sobra).not.toMatch(/<script|<img/i);
    expect(sobra).not.toMatch(/\son[a-z]+=/i);
  });

  it('o <script> aparece como &lt;script&gt; (o texto exato pedido no plano)', async () => {
    const html = await container.renderToString(BarraTopo, { props: { nome: SCRIPT, ativo: null } });
    expect(html).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('as aspas do atributo title viram &quot;: o texto não consegue fechar o atributo e abrir outro', async () => {
    const html = await container.renderToString(BarraTopo, { props: { nome: ATRIBUTO, ativo: null } });
    expect(html).toContain('title="&quot; onmouseover=&quot;alert(1)&quot; x=&quot;"');
  });

  it.each(doBanco.map((t, i) => [HOSTIS[i], t]))('componente de amostra com a observação %s lida da API e como prop', async (_n, observacao) => {
    for (const props of [{ titulo: 'Ovo', observacao }, { titulo: observacao, observacao: 'normal' }]) {
      const html = await container.renderToString(ObservacaoAmostra, { props });
      const sobra = estrutura(html).replace(/>[^<]*</g, '><');
      expect(sobra).not.toMatch(/<script|<img/i);
      expect(sobra).not.toMatch(/\son[a-z]+=/i);
      expect(html).toContain(escapado(observacao));
    }
  });

  it('EstadoVazio com título hostil também escapa', async () => {
    const html = await container.renderToString(EstadoVazio, { props: { titulo: SCRIPT } });
    expect(html).toContain('&lt;script&gt;');
    expect(html).not.toContain('<script');
  });
});

describe('3. num navegador de verdade, sem CSP: nenhum alert, o texto aparece literal', () => {
  it.each(HOSTIS)('barra do topo com %s', async (texto) => {
    const html = await container.renderToString(BarraTopo, { props: { nome: texto, ativo: null } });
    const r = await noNavegador(html, '.nome');
    expect(r.dialogos, 'um diálogo disparou: o texto virou código').toEqual([]);
    expect(r.texto).toBe(texto);
    expect(r.scripts).toBe(0);
    expect(r.eventos).toEqual([]);
  });

  it.each(HOSTIS)('observação %s no componente de amostra', async (texto) => {
    const html = await container.renderToString(ObservacaoAmostra, { props: { titulo: 'Ovo', observacao: texto } });
    const r = await noNavegador(html, '.observacao');
    expect(r.dialogos).toEqual([]);
    expect(r.texto).toBe(texto);
    expect(r.scripts).toBe(0);
    expect(r.eventos).toEqual([]);
  });

  it('a fórmula de planilha aparece como texto e não vira link nem fórmula', async () => {
    const html = await container.renderToString(ObservacaoAmostra, { props: { titulo: 'Ovo', observacao: FORMULA } });
    expect(html).not.toContain('<a ');
    expect((await noNavegador(html, '.observacao')).texto).toBe(FORMULA);
  });
});

// -----------------------------------------------------------------------------------------------------------------------
// 4. varredura do código
// -----------------------------------------------------------------------------------------------------------------------
const SEMPRE_PERIGOSO: [string, RegExp][] = [
  ['set:html', /\bset:html\b/],
  ['{@html}', /\{@html\b/],
  ['innerHTML', /\binnerHTML\b/],
  ['outerHTML', /\bouterHTML\b/],
  ['insertAdjacentHTML', /\binsertAdjacentHTML\b/],
  ['document.write', /\bdocument\s*\.\s*write(?:ln)?\s*\(/],
  ['dangerouslySetInnerHTML', /\bdangerouslySetInnerHTML\b/],
  ['eval', /(?<![\w.])eval\s*\(/],
  ['new Function', /\bnew\s+Function\s*\(/],
];

/** Tira comentários (HTML, bloco e de linha): as explicações do código citam `set:html` de propósito, para dizer "nunca use". */
function semComentarios(texto: string): string {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/(^|[\s;{}(])\/\/[^\n]*/g, '$1');
}
function achados(texto: string): string[] {
  const limpo = semComentarios(texto);
  return SEMPRE_PERIGOSO.filter(([, re]) => re.test(limpo)).map(([nome]) => nome);
}
function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho);
    return ['.astro', '.svelte', '.ts', '.js', '.mjs'].includes(extname(caminho)) ? [caminho] : [];
  });
}

describe('4. src/ não tem nenhum jeito de injetar HTML', () => {
  it.each([
    ['set:html no Astro', '<p set:html={nome} />', 'set:html'],
    ['{@html} no Svelte', '<p>{@html obs}</p>', '{@html}'],
    ['innerHTML', 'el.innerHTML = x;', 'innerHTML'],
    ['insertAdjacentHTML', "el.insertAdjacentHTML('beforeend', x)", 'insertAdjacentHTML'],
    ['document.write', 'document.write(x)', 'document.write'],
    ['eval', 'eval(codigo)', 'eval'],
    ['new Function', "new Function('return 1')", 'new Function'],
  ])('o detector acusa %s', (_n, texto, esperado) => {
    expect(achados(texto)).toContain(esperado);
  });

  it('o detector NÃO acusa a palavra só em comentário (as explicações do código citam, para proibir)', () => {
    expect(achados('// nunca use set:html aqui\n/* nem {@html} */\n<!-- nem innerHTML -->')).toEqual([]);
  });

  const lista = arquivos('src');
  it('há arquivos para varrer', () => {
    expect(lista.length).toBeGreaterThan(10);
  });
  it.each(lista)('%s', (arquivo) => {
    expect(achados(readFileSync(arquivo, 'utf8')), `${arquivo} usa um jeito de injetar HTML`).toEqual([]);
  });
});
