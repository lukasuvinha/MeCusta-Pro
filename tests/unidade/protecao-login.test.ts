// Unidade: textos da espera de login (Fase 3, plano 03-04). A decisão de esperar é do banco (login_situacao devolve os
// segundos que FALTAM); aqui só se confere como isso é dito à dona, em linguagem simples.
import { describe, expect, it } from 'vitest';
import { textoDaEspera } from '../../src/lib/seguranca/protecao-login';

describe('textoDaEspera', () => {
  it('menos de um minuto: em segundos', () => {
    expect(textoDaEspera(1)).toBe('1 s');
    expect(textoDaEspera(30)).toBe('30 s');
    expect(textoDaEspera(59)).toBe('59 s');
  });

  it('a partir de um minuto: em minutos, arredondando PARA CIMA (nunca diz "2 min" quando faltam 2 min e 5 s)', () => {
    expect(textoDaEspera(60)).toBe('1 min');
    expect(textoDaEspera(61)).toBe('2 min');
    expect(textoDaEspera(120)).toBe('2 min');
    expect(textoDaEspera(121)).toBe('3 min');
    expect(textoDaEspera(600)).toBe('10 min'); // teto da escada
  });

  it('valor estranho nunca vira texto estranho: zero, negativo, NaN e infinito viram "1 s" ou o teto', () => {
    expect(textoDaEspera(0)).toBe('1 s');
    expect(textoDaEspera(-5)).toBe('1 s');
    expect(textoDaEspera(Number.NaN)).toBe('1 s');
    expect(textoDaEspera(Number.POSITIVE_INFINITY)).toBe('10 min');
    expect(textoDaEspera(99999)).toBe('10 min');
  });
});
