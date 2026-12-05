// Unidade: a preferência de tema (sistema / claro / escuro) guardada no cookie `tema`. O cookie vem do navegador, então é
// entrada NÃO CONFIÁVEL: o servidor só aceita os três valores exatos da lista (allowlist); qualquer outra coisa vira "sistema".
import { describe, expect, it } from 'vitest';
import { NOME_DO_COOKIE, PREFERENCIAS, dataThemeDe, preferenciaDoCookie, textoDoCookie } from '../../src/lib/tema';

describe('preferenciaDoCookie: allowlist estrita', () => {
  it.each([
    ['claro', 'claro'],
    ['escuro', 'escuro'],
    ['sistema', 'sistema'],
  ])('%s é aceito', (valor, esperado) => {
    expect(preferenciaDoCookie(valor)).toBe(esperado);
  });

  it.each([
    ['ausente', undefined],
    ['nulo', null],
    ['vazio', ''],
    ['em inglês', 'dark'],
    ['maiúsculas', 'ESCURO'],
    ['com espaço', 'escuro '],
    ['prefixo', 'escuro2'],
    ['tentativa de quebrar o atributo', 'escuro" onload="alert(1)'],
    ['tentativa de <script>', '<script>alert(1)</script>'],
    ['valor gigante', 'a'.repeat(10_000)],
    ['objeto', '__proto__'],
  ])('valor fora da lista (%s) vira "sistema"', (_n, valor) => {
    expect(preferenciaDoCookie(valor)).toBe('sistema');
  });

  it('a lista tem exatamente os três valores e o cookie se chama "tema"', () => {
    expect([...PREFERENCIAS]).toEqual(['sistema', 'claro', 'escuro']);
    expect(NOME_DO_COOKIE).toBe('tema');
  });
});

describe('dataThemeDe: o valor do atributo data-theme do <html>', () => {
  it('claro e escuro forçam o tema; sistema NÃO escreve o atributo (o CSS segue o prefers-color-scheme)', () => {
    expect(dataThemeDe('claro')).toBe('light');
    expect(dataThemeDe('escuro')).toBe('dark');
    expect(dataThemeDe('sistema')).toBeUndefined();
  });
});

describe('textoDoCookie: o que a ilha grava em document.cookie', () => {
  it('vale 1 ano, para o site todo, e não viaja em requisição de outro site (SameSite=Lax)', () => {
    expect(textoDoCookie('escuro', false)).toBe('tema=escuro; Path=/; Max-Age=31536000; SameSite=Lax');
  });

  it('em HTTPS leva Secure', () => {
    expect(textoDoCookie('claro', true)).toBe('tema=claro; Path=/; Max-Age=31536000; SameSite=Lax; Secure');
  });

  it('só grava valor da lista (um valor torto nunca vira cookie)', () => {
    // @ts-expect-error de propósito: o tipo já barra, e o teste prova que em tempo de execução também.
    expect(() => textoDoCookie('escuro; Domain=.site-mau.test', false)).toThrow();
  });
});
