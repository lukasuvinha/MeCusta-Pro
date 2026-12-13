// Unidade (plano 03.1-10, D8 da 022): o código de reautenticação que a dona digita e o aviso da tela de entrada.
// O código vai ao Auth como `nonce`; texto mal formado é recusado aqui, sem ir ao Auth e sem contar como tentativa.
// O aviso de /entrar sai de uma LISTA FECHADA: o texto do parâmetro da URL nunca chega ao HTML.
import { describe, expect, it } from 'vitest';
import { lerCodigoDeReautenticacao } from '../../src/lib/seguranca/reautenticacao';
import { AVISOS_DA_ENTRADA, avisoDaEntrada } from '../../src/lib/avisos-entrada';

describe('lerCodigoDeReautenticacao', () => {
  it.each([
    ['123456', '123456'],
    [' 123456 ', '123456'],
    ['123 456', '123456'],
    ['000000', '000000'],
  ])('aceita %j', (texto, esperado) => {
    expect(lerCodigoDeReautenticacao(texto)).toBe(esperado);
  });
  it.each([
    ['vazio', ''],
    ['5 dígitos', '12345'],
    ['7 dígitos', '1234567'],
    ['letras', '12a456'],
    ['dígitos de outra escrita (árabe-índicos)', '١٢٣٤٥٦'],
    ['dígitos de largura total', '１２３４５６'],
    ['quebra de linha no meio', '123\n456'],
    ['tabulação no meio', '123\t456'],
    ['gigante', '1'.repeat(10_000)],
    ['sinal', '-12345'],
  ])('recusa %s', (_nome, texto) => {
    expect(lerCodigoDeReautenticacao(texto)).toBeNull();
  });
  it('recusa o que não é texto', () => {
    expect(lerCodigoDeReautenticacao(null)).toBeNull();
    expect(lerCodigoDeReautenticacao(123456 as unknown)).toBeNull();
  });
});

describe('avisoDaEntrada', () => {
  it('senha-trocada tem o texto da lista', () => {
    expect(avisoDaEntrada('senha-trocada')).toBe(AVISOS_DA_ENTRADA['senha-trocada']);
    expect(AVISOS_DA_ENTRADA['senha-trocada']).toMatch(/nova senha/);
  });
  it.each([null, '', 'qualquer', '<script>alert(1)</script>', 'senha-trocada ', 'SENHA-TROCADA', 'constructor', '__proto__', 'toString'])(
    'fora da lista (%j): nada',
    (valor) => {
      expect(avisoDaEntrada(valor)).toBeNull();
    },
  );
});
