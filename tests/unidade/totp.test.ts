// Gerador de código TOTP dos TESTES (plano 03-06). O app NUNCA gera código: quem gera é o app autenticador da dona. Mas os
// testes precisam fazer o papel desse aplicativo para provar o fluxo inteiro, então ficam com um gerador próprio (Web Crypto,
// sem dependência nova). Se o gerador estivesse errado, todo teste de MFA falharia pelo motivo errado: por isso ele é
// conferido aqui contra os VALORES OFICIAIS da RFC 6238 (Apêndice B), publicados justamente para isso.
import { describe, expect, it } from 'vitest';
import { base32Decodificar, codigoTotp } from '../integracao/totp';

// RFC 6238, Apêndice B: o segredo de teste é o texto ASCII "12345678901234567890" (SHA-1). Em base32 (o formato que o
// app autenticador e o Supabase usam para mostrar o segredo) é:
const SEGREDO_DA_RFC = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ';

describe('base32', () => {
  it('decodifica o segredo da RFC para os bytes do texto "12345678901234567890"', () => {
    expect(new TextDecoder().decode(base32Decodificar(SEGREDO_DA_RFC))).toBe('12345678901234567890');
  });
  it('ignora minúsculas, espaços e o preenchimento "="', () => {
    expect(new TextDecoder().decode(base32Decodificar('gezd gnbv gy3t qojq gezd gnbv gy3t qojq=='))).toBe('12345678901234567890');
  });
  it('recusa caractere que não é base32 (o "1" e o "0" não existem no alfabeto)', () => {
    expect(() => base32Decodificar('GEZ1')).toThrow();
    expect(() => base32Decodificar('GEZ0')).toThrow();
  });
});

describe('TOTP (RFC 6238, Apêndice B, SHA-1)', () => {
  // [instante em segundos Unix, código de 8 dígitos da tabela da RFC]. O de 6 dígitos são os 6 últimos.
  const tabela: [number, string][] = [
    [59, '94287082'],
    [1111111109, '07081804'],
    [1111111111, '14050471'],
    [1234567890, '89005924'],
    [2000000000, '69279037'],
    [20000000000, '65353130'],
  ];
  it.each(tabela)('no instante %i o código de 8 dígitos é %s', async (segundos, esperado) => {
    expect(await codigoTotp(SEGREDO_DA_RFC, segundos * 1000, 8)).toBe(esperado);
  });
  it.each(tabela)('no instante %i o código de 6 dígitos (o do app autenticador) são os 6 últimos de %s', async (segundos, esperado) => {
    expect(await codigoTotp(SEGREDO_DA_RFC, segundos * 1000)).toBe(esperado.slice(-6));
  });
  it('o código muda de 30 em 30 segundos: o último instante da janela e o primeiro da próxima dão códigos diferentes', async () => {
    const a = await codigoTotp(SEGREDO_DA_RFC, 29_999);
    const b = await codigoTotp(SEGREDO_DA_RFC, 30_000);
    expect(a).not.toBe(b);
    expect(await codigoTotp(SEGREDO_DA_RFC, 0)).toBe(a);
  });
  it('tem sempre 6 dígitos, com zeros à esquerda', async () => {
    expect(await codigoTotp(SEGREDO_DA_RFC, 1234567890_000)).toBe('005924');
  });
});
