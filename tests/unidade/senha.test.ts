// Regras da NOVA senha (Fase 3, plano 03-05). O Auth recusa senha curta (12 caracteres) e senha acima de 72 BYTES (limite do
// bcrypt); a tela confere antes para avisar com clareza e para nem chamar o Auth com lixo. Conta bytes UTF-8, não letras:
// "é" ocupa 2 bytes, então 37 "é" (74 bytes) passam do teto e 36 "é" (72 bytes) cabem.
import { describe, expect, it } from 'vitest';
import { marca } from '../../src/config/marca';
import { MAX_BYTES_DA_SENHA, MENSAGENS_DA_SENHA, MIN_CARACTERES_DA_SENHA, bytesUtf8, validarNovaSenha } from '../../src/lib/seguranca/senha';

describe('bytesUtf8', () => {
  it('conta bytes, não letras', () => {
    expect(bytesUtf8('abc')).toBe(3);
    expect(bytesUtf8('é')).toBe(2);
    expect(bytesUtf8('😀')).toBe(4);
    expect(bytesUtf8('')).toBe(0);
  });
});

// Textos de tamanho exato SEM repetição nem sequência: desde o F12 (Fase 3.1), "aaaa..." é recusada como senha comum, então
// os testes de TAMANHO usam caracteres variados para medir só o tamanho.
const variada = (n: number) => 'k9#Lm2!vX7&tR4p8Zq'.repeat(10).slice(0, n);
const acentos = (n: number) => 'éáíóúãõâêôçà'.repeat(10).slice(0, n); // 2 bytes cada

describe('validarNovaSenha', () => {
  const boa = 'uma-senha-longa-e-boa-123';

  it('aceita senha de tamanho normal com a confirmação igual', () => {
    expect(validarNovaSenha(boa, boa)).toBeNull();
  });

  it('exige 12 caracteres: 11 recusa, 12 aceita', () => {
    expect(MIN_CARACTERES_DA_SENHA).toBe(12);
    expect(validarNovaSenha(variada(11), variada(11))).toBe('curta');
    expect(validarNovaSenha(variada(12), variada(12))).toBeNull();
  });

  it('o mínimo conta caracteres, não bytes: 12 letras "é" (24 bytes) passam', () => {
    expect(validarNovaSenha(acentos(12), acentos(12))).toBeNull();
  });

  it('o teto é de 72 BYTES: 72 aceita, 73 recusa', () => {
    expect(MAX_BYTES_DA_SENHA).toBe(72);
    expect(validarNovaSenha(variada(72), variada(72))).toBeNull();
    expect(validarNovaSenha(variada(73), variada(73))).toBe('longa');
  });

  it('o teto conta bytes UTF-8: 36 "é" (72 bytes) cabem, 37 "é" (74 bytes) não', () => {
    expect(validarNovaSenha(acentos(36), acentos(36))).toBeNull();
    expect(validarNovaSenha(acentos(37), acentos(37))).toBe('longa');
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

// F12 da auditoria 019 (Fase 3.1, plano 05, decisão P9): a regra era só de tamanho, e `123456789012` ou `aaaaaaaaaaaa`
// passavam. A lista abaixo é o mínimo que um atacante tenta primeiro. O nome da marca vem de marca.ts (nunca escrito à mão).
describe('validarNovaSenha: senhas fáceis de adivinhar (F12)', () => {
  const email = 'joana.confeiteira@doces.example';
  it.each([
    ['123456789012', 'sequência de dígitos (a da 019)'],
    ['aaaaaaaaaaaa', 'um caractere repetido (a da 019)'],
    ['qwertyuiop12', 'linha do teclado (a da 019)'],
    ['password1234', 'palavra comum + números (a da 019)'],
    ['senha1234567', 'senha em português + números'],
    ['abcdefghijkl', 'sequência de letras'],
    ['987654321098', 'sequência decrescente'],
    ['abababababab', 'dois caracteres alternados'],
    ['asdfghjklçç1', 'outra linha do teclado'],
    ['Joana.Confeiteira!', 'a parte local do e-mail'],
    ['xxjoana.confeiteira99', 'a parte local do e-mail no meio'],
    [`${marca.nome.replace(/\s/g, '')}2025!`, 'o nome da marca'],
    [`Eu uso o ${marca.nome} 1`, 'o nome da marca com espaços'],
  ])('%s é recusada (%s)', (senha) => {
    expect(validarNovaSenha(senha, senha, { email })).toBe('comum');
  });

  it.each([
    'cavalo correto bateria grampo',
    'minha-receita-de-bolo-2024!',
    'Brigadeiro de pistache no domingo',
    'q9#Lm2!vX7&tR4',
  ])('frase ou senha aleatória legítima passa: %s', (senha) => {
    expect(validarNovaSenha(senha, senha, { email })).toBeNull();
  });

  it('a mensagem explica em português e sugere uma frase', () => {
    expect(MENSAGENS_DA_SENHA.comum).toMatch(/fácil de adivinhar/);
  });

  it('ordem: curta vem antes de comum; comum vem antes de diferente', () => {
    expect(validarNovaSenha('123456', '123456', { email })).toBe('curta');
    expect(validarNovaSenha('123456789012', 'outra-coisa-qualquer', { email })).toBe('comum');
  });

  it('sem e-mail informado, as outras regras continuam valendo', () => {
    expect(validarNovaSenha('123456789012', '123456789012')).toBe('comum');
    expect(validarNovaSenha('cavalo correto bateria grampo', 'cavalo correto bateria grampo')).toBeNull();
  });
});
