// Varre o CÓDIGO do app atrás de valor visual solto (CLAUDE.md, "Visual", regra 1): hex, rgb()/hsl(), px de raio e
// font-family literais só podem existir em src/styles/tokens.css. Em componente, página e CSS comum só entram
// variáveis (var(--...)). Também garante que nenhuma fonte vem do Google Fonts (privacidade, regra do design system).
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { describe, expect, it } from 'vitest';

const EXTENSOES = new Set(['.astro', '.svelte', '.css', '.ts']);
const EXCECAO = join('src', 'styles', 'tokens.css');

/** Remove comentários para não acusar um "#D6204F" citado de propósito numa explicação. */
function semComentarios(texto: string): string {
  return texto
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/(^|[\s;{}])\/\/[^\n]*/g, '$1'); // `//` de linha, mas não o de "https://"
}

interface Achado { regra: string; trecho: string }

/** Devolve os valores soltos encontrados em um texto (já sem comentários). */
function acharValoresSoltos(texto: string): Achado[] {
  const limpo = semComentarios(texto);
  const regras: Array<[string, RegExp]> = [
    ['hex solto', /(?<![\w&/&])#[0-9a-fA-F]{3,8}\b(?![\w-])/g],
    ['função de cor solta', /\b(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch|color-mix)\s*\(/gi],
    ['raio em unidade fixa', /border(?:-[a-z]+){0,2}-radius\s*:[^;}]*\d(?:\.\d+)?\s*(?:px|rem|em)\b/gi],
    ['font-family literal', /font-family\s*:(?![^;}]*var\()[^;}]+/gi],
    ['Google Fonts', /fonts\.(?:googleapis|gstatic)\.com/gi],
  ];
  const achados: Achado[] = [];
  for (const [regra, re] of regras) for (const m of limpo.matchAll(re)) achados.push({ regra, trecho: m[0].trim() });
  return achados;
}

function arquivos(dir: string): string[] {
  return readdirSync(dir).flatMap((nome) => {
    const caminho = join(dir, nome);
    if (statSync(caminho).isDirectory()) return arquivos(caminho);
    return EXTENSOES.has(extname(caminho)) ? [caminho] : [];
  });
}

describe('acharValoresSoltos: o detector funciona (senão a varredura abaixo não provaria nada)', () => {
  it.each([
    ['hex de 6', 'a { color: #D6204F; }', 'hex solto'],
    ['hex de 3', 'a { color: #fff; }', 'hex solto'],
    ['rgb', 'a { color: rgb(1, 2, 3); }', 'função de cor solta'],
    ['rgba', 'a { background: rgba(0,0,0,.3); }', 'função de cor solta'],
    ['hsl', 'a { color: hsl(10 20% 30%); }', 'função de cor solta'],
    ['raio em px', 'a { border-radius: 24px; }', 'raio em unidade fixa'],
    ['raio de canto em px', 'a { border-top-left-radius: 8px; }', 'raio em unidade fixa'],
    ['font-family literal', 'body { font-family: "Roboto", sans-serif; }', 'font-family literal'],
    ['Google Fonts', '<link href="https://fonts.googleapis.com/css2?family=Outfit">', 'Google Fonts'],
  ])('acusa %s', (_n, texto, regra) => {
    expect(acharValoresSoltos(texto).map((a) => a.regra)).toContain(regra);
  });

  it.each([
    ['cor por variável', 'a { color: var(--color-cta); }'],
    ['raio por variável', 'a { border-radius: var(--radius-card); }'],
    ['raio zero', 'a { border-radius: 0; }'],
    ['font-family por variável', 'body { font-family: var(--font-sans); }'],
    ['âncora #id e entidade HTML', '<a href="#conteudo">ir</a> &#39;'],
    ['hex citado só em comentário', '/* o cta é #D6204F */ a { color: var(--color-cta); }'],
    ['comentário de linha em .ts', "const x = 1; // #fff do tema"],
    ['URL com // dentro do código', "const u = 'https://app.invalid';"],
  ])('NÃO acusa %s', (_n, texto) => {
    expect(acharValoresSoltos(texto)).toEqual([]);
  });
});

describe('src/ não tem valor visual solto fora de tokens.css', () => {
  const lista = arquivos('src').filter((f) => f !== EXCECAO);

  it('há arquivos para varrer (a varredura não está vazia por engano)', () => {
    expect(lista.length).toBeGreaterThan(0);
  });

  it.each(lista)('%s', (arquivo) => {
    expect(acharValoresSoltos(readFileSync(arquivo, 'utf8')), arquivo).toEqual([]);
  });

  it('tokens.css existe e é a única exceção', () => {
    expect(statSync(EXCECAO).isFile()).toBe(true);
  });
});
