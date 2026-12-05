// Regras da NOVA senha (Fase 3, plano 03-05). O Auth recusa senha curta (12 caracteres) e senha acima de 72 BYTES (limite do
// bcrypt); a tela confere antes para avisar com clareza e para nem chamar o Auth com lixo. Conta bytes UTF-8, não letras:
// "é" ocupa 2 bytes, então 37 "é" (74 bytes) passam do teto e 36 "é" (72 bytes) cabem.
import { describe, expect, it } from 'vitest';
import { MAX_BYTES_DA_SENHA, MIN_CARACTERES_DA_SENHA, bytesUtf8, validarNovaSenha } from '../../src/lib/seguranca/senha';

describe('bytesUtf8', () => {
  it('conta bytes, não letras', () => {
    expect(bytesUtf8('abc')).toBe(3);
    expect(bytesUtf8('é')).toBe(2);
    expect(bytesUtf8('😀')).toBe(4);
    expect(bytesUtf8('')).toBe(0);
  });
});

describe('validarNovaSenha', () => {
  const boa = 'uma-senha-longa-e-boa-123';

  it('aceita senha de tamanho normal com a confirmação igual', () => {
    expect(validarNovaSenha(boa, boa)).toBeNull();
  });

  it('exige 12 caracteres: 11 recusa, 12 aceita', () => {
    expect(MIN_CARACTERES_DA_SENHA).toBe(12);
    expect(validarNovaSenha('a'.repeat(11), 'a'.repeat(11))).toBe('curta');
    expect(validarNovaSenha('a'.repeat(12), 'a'.repeat(12))).toBeNull();
  });

  it('o mínimo conta caracteres, não bytes: 12 letras "é" (24 bytes) passam', () => {
    expect(validarNovaSenha('é'.repeat(12), 'é'.repeat(12))).toBeNull();
  });

  it('o teto é de 72 BYTES: 72 aceita, 73 recusa', () => {
    expect(MAX_BYTES_DA_SENHA).toBe(72);
    expect(validarNovaSenha('a'.repeat(72), 'a'.repeat(72))).toBeNull();
    expect(validarNovaSenha('a'.repeat(73), 'a'.repeat(73))).toBe('longa');
  });

  it('o teto conta bytes UTF-8: 36 "é" (72 bytes) cabem, 37 "é" (74 bytes) não', () => {
    expect(validarNovaSenha('é'.repeat(36), 'é'.repeat(36))).toBeNull();
    expect(validarNovaSenha('é'.repeat(37), 'é'.repeat(37))).toBe('longa');
  });

  it('texto gigante é recusado como longo (sem hashear nem enviar)', () => {
    const gigante = 'a'.repeat(100_000);
    expect(validarNovaSenha(gigante, gigante)).toBe('longa');
  });

  it('confirmação diferente é recusada, mesmo com a senha boa', () => {
    expect(validarNovaSenha(boa, `${boa}x`)).toBe('diferente');
    expect(validarNovaSenha(boa, '')).toBe('diferente');
  });

  it('vazia é recusada como vazia', () => {
    expect(validarNovaSenha('', '')).toBe('vazia');
  });

  it('ordem dos problemas: vazia, depois longa, depois curta, depois diferente', () => {
    expect(validarNovaSenha('a'.repeat(80), 'b')).toBe('longa');
    expect(validarNovaSenha('abc', 'xyz')).toBe('curta');
  });
});
