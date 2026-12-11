// Unidade: tempo mínimo das respostas de falha (Fase 3.1, plano 03, F4 da auditoria 019, decisão P6).
//
// O ataque: o TEXTO da resposta de /entrar é igual para conta que existe e conta que não existe ("E-mail ou senha
// incorretos"), mas o TEMPO não era: 181 ms com conta (o Auth roda o bcrypt) x 71 ms sem conta. Medindo, qualquer um
// descobria quais e-mails têm conta. A correção: toda resposta de falha leva pelo menos PISO + jitter (0 a 200 ms
// aleatórios), contados do começo da requisição. Como o piso fica acima do tempo do Auth, o tempo total deixa de depender
// do que aconteceu lá dentro.
import { describe, expect, it } from 'vitest';
import { JITTER_MAX_MS, PISO_MS, comTempoMinimo, esperaRestante, jitterMs } from '../../src/lib/seguranca/tempo-minimo';

describe('esperaRestante', () => {
  it('resposta rápida espera até o piso + jitter', () => {
    expect(esperaRestante(1_000, 1_070, 0)).toBe(PISO_MS - 70);
    expect(esperaRestante(1_000, 1_070, 150)).toBe(PISO_MS - 70 + 150);
  });

  it('resposta que já passou do piso + jitter não espera nada (nunca negativo)', () => {
    expect(esperaRestante(0, PISO_MS + 500, 100)).toBe(0);
    expect(esperaRestante(0, PISO_MS + JITTER_MAX_MS, JITTER_MAX_MS)).toBe(0);
  });

  it('relógio estranho (agora antes do início, NaN) espera o máximo, nunca menos', () => {
    expect(esperaRestante(1_000, 900, 0)).toBe(PISO_MS);
    expect(esperaRestante(Number.NaN, 0, 0)).toBe(PISO_MS + JITTER_MAX_MS);
  });
});

describe('jitterMs', () => {
  it('fica sempre entre 0 e o máximo, inclusive', () => {
    for (let i = 0; i < 2_000; i++) {
      const j = jitterMs();
      expect(Number.isInteger(j)).toBe(true);
      expect(j).toBeGreaterThanOrEqual(0);
      expect(j).toBeLessThanOrEqual(JITTER_MAX_MS);
    }
  });

  it('usa a fonte aleatória criptográfica que recebe (os extremos mapeiam para 0 e para o máximo)', () => {
    expect(jitterMs(() => 0)).toBe(0);
    expect(jitterMs(() => JITTER_MAX_MS)).toBe(JITTER_MAX_MS);
    expect(jitterMs(() => JITTER_MAX_MS + 1)).toBe(0); // módulo: volta ao começo
  });

  it('varia (não é um valor fixo disfarçado)', () => {
    expect(new Set(Array.from({ length: 200 }, () => jitterMs())).size).toBeGreaterThan(50);
  });
});

describe('comTempoMinimo', () => {
  it('dorme exatamente o que falta, com o relógio e o sorteio injetados', async () => {
    const dormidas: number[] = [];
    await comTempoMinimo(10_000, { agora: () => 10_100, jitter: () => 40, dormir: async (ms) => void dormidas.push(ms) });
    expect(dormidas).toEqual([PISO_MS - 100 + 40]);
  });

  it('não dorme quando já passou do piso + jitter', async () => {
    const dormidas: number[] = [];
    await comTempoMinimo(0, { agora: () => 5_000, jitter: () => 200, dormir: async (ms) => void dormidas.push(ms) });
    expect(dormidas).toEqual([]);
  });

  it('com o relógio de verdade: a promessa só resolve depois do piso', async () => {
    const inicio = Date.now();
    await comTempoMinimo(inicio);
    expect(Date.now() - inicio).toBeGreaterThanOrEqual(PISO_MS - 5); // setTimeout pode adiantar 1 ms; folga de 5
  });
});
