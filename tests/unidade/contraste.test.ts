// Testes de UNIDADE de contraste (WCAG 2.x) dos tokens do design system, nos dois temas.
// Regra do projeto (CLAUDE.md, "Visual", regra 3): texto >= 4,5:1; contorno de controle, foco e ícone >= 3:1.
// Se um par reprovar, o TOKEN está errado e quem decide é o design system (Lukas): o teste nunca é afrouxado.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { razaoContraste, luminanciaRelativa } from '../../scripts/contraste.mjs';

const json = JSON.parse(readFileSync('Claude-Outputs/design-system/tokens.json', 'utf8'));
const cor = (nome: string, tema: 'light' | 'dark'): string => {
  const t = json.color.tokens.find((x: { name: string }) => x.name === nome);
  if (!t) throw new Error(`token inexistente: ${nome}`);
  return t.value[tema];
};

describe('razaoContraste: a conta em si (valores de referência da especificação WCAG)', () => {
  it('preto sobre branco é 21:1 e a razão é simétrica', () => {
    expect(razaoContraste('#000000', '#FFFFFF')).toBeCloseTo(21, 5);
    expect(razaoContraste('#FFFFFF', '#000000')).toBeCloseTo(21, 5);
  });
  it('mesma cor é 1:1', () => {
    expect(razaoContraste('#D6204F', '#D6204F')).toBeCloseTo(1, 5);
  });
  it('cinza #767676 sobre branco é o clássico 4,54:1 (passa AA por pouco)', () => {
    expect(razaoContraste('#767676', '#FFFFFF')).toBeCloseTo(4.54, 2);
  });
  it('aceita #RGB curto e minúsculas; luminância do branco é 1 e a do preto é 0', () => {
    expect(razaoContraste('#fff', '#000')).toBeCloseTo(21, 5);
    expect(luminanciaRelativa('#FFFFFF')).toBeCloseTo(1, 5);
    expect(luminanciaRelativa('#000000')).toBe(0);
  });
  it('entrada que não é cor hex é recusada (rgba() do scrim não entra em par de contraste)', () => {
    expect(() => razaoContraste('rgba(0,0,0,0.32)', '#FFFFFF')).toThrow();
    expect(() => razaoContraste('vermelho', '#FFFFFF')).toThrow();
  });
});

// [texto, fundo]: 4,5:1. Pares do design system README ("Cor") e dos usos de cada token.
const TEXTO: Array<[string, string]> = [
  ...['sf', 'sf-low', 'sf-high', 'card'].flatMap((f): Array<[string, string]> => [['on-sf', f], ['on-sf-v', f]]),
  ['on-cta', 'cta'],
  ...['sf', 'sf-low', 'card'].map((f): [string, string] => ['cta-text', f]),
  ['on-hl', 'hl'],
  ['on-hero', 'hero'],
  ['on-s-c', 's-c'],
  ['on-t-c', 't-c'],
  ['ok-text', 'ok-c'], ['ok-text', 'sf'],
  ['on-err-c', 'err-c'],
  ['on-inv-sf', 'inv-sf'],
  ['inv-cta', 'inv-sf'],
];
// [contorno/ícone/foco, fundo]: 3:1.
const NAO_TEXTO: Array<[string, string]> = [
  ...['sf', 'sf-low', 'sf-high', 'card'].map((f): [string, string] => ['ol', f]),
  ...['sf', 'sf-low', 'card'].map((f): [string, string] => ['cta', f]), // anel de foco de 2px
];

describe.each(['light', 'dark'] as const)('contraste dos tokens: tema %s', (tema) => {
  it.each(TEXTO)('texto %s sobre %s >= 4,5:1', (frente, fundo) => {
    const r = razaoContraste(cor(frente, tema), cor(fundo, tema));
    expect(r, `${frente} ${cor(frente, tema)} sobre ${fundo} ${cor(fundo, tema)} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(4.5);
  });

  it.each(NAO_TEXTO)('contorno/foco %s sobre %s >= 3:1', (frente, fundo) => {
    const r = razaoContraste(cor(frente, tema), cor(fundo, tema));
    expect(r, `${frente} ${cor(frente, tema)} sobre ${fundo} ${cor(fundo, tema)} = ${r.toFixed(2)}`).toBeGreaterThanOrEqual(3);
  });
});

describe('o próprio teste detecta contraste ruim (sem isso um teste sempre verde não provaria nada)', () => {
  it('ol-v (divisória decorativa) sobre sf NÃO chega a 3:1: por isso ele não é usado em controle', () => {
    expect(razaoContraste(cor('ol-v', 'light'), cor('sf', 'light'))).toBeLessThan(3);
  });
  it('texto secundário claro sobre fundo escuro reprovaria 4,5:1', () => {
    expect(razaoContraste(cor('on-sf-v', 'light'), cor('sf', 'dark'))).toBeLessThan(4.5);
  });
});

describe('os pares citam só tokens que existem', () => {
  it('todo nome usado nas listas existe no JSON, nos dois temas', () => {
    for (const [a, b] of [...TEXTO, ...NAO_TEXTO]) {
      for (const tema of ['light', 'dark'] as const) {
        expect(cor(a, tema)).toMatch(/^#[0-9A-Fa-f]{6}$/);
        expect(cor(b, tema)).toMatch(/^#[0-9A-Fa-f]{6}$/);
      }
    }
  });
});
