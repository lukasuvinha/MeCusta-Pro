// Unidade: a sessão nasceu do link de recuperação há pouco? (Fase 3.1, plano 05, F13 da 019, decisão P10.)
// O claim `amr` do JWT lista COMO a sessão foi criada: [{ method: 'password' | 'recovery' | 'otp' | 'totp' ..., timestamp }].
// Só `recovery` com menos de 15 min dispensa a senha atual na troca; tudo o que for estranho conta como "não" (pede a atual).
import { describe, expect, it } from 'vitest';
import { JANELA_REAUTENTICACAO_S, JANELA_RECUPERACAO_S, precisaDeReautenticacao, recuperacaoRecente } from '../../src/lib/seguranca/amr';

const agora = 1_800_000_000_000; // ms
const seg = agora / 1000;

describe('recuperacaoRecente', () => {
  it('recovery de 1 min atrás: sim', () => {
    expect(recuperacaoRecente([{ method: 'recovery', timestamp: seg - 60 }], agora)).toBe(true);
  });
  it('a janela é de 15 min: 14:59 sim, 15:01 não', () => {
    expect(JANELA_RECUPERACAO_S).toBe(900);
    expect(recuperacaoRecente([{ method: 'recovery', timestamp: seg - 899 }], agora)).toBe(true);
    expect(recuperacaoRecente([{ method: 'recovery', timestamp: seg - 901 }], agora)).toBe(false);
  });
  it('o link de recuperação pelo verifyOtp aparece como "otp" (medido no Auth local): sim, com a mesma janela', () => {
    expect(recuperacaoRecente([{ method: 'otp', timestamp: seg - 60 }], agora)).toBe(true);
    expect(recuperacaoRecente([{ method: 'otp', timestamp: seg - 901 }], agora)).toBe(false);
  });
  it('login por senha (o caso do F13): não', () => {
    expect(recuperacaoRecente([{ method: 'password', timestamp: seg - 10 }], agora)).toBe(false);
  });
  it('recovery seguido de TOTP (aal2): continua valendo o recovery', () => {
    expect(recuperacaoRecente([{ method: 'totp', timestamp: seg - 5 }, { method: 'recovery', timestamp: seg - 60 }], agora)).toBe(true);
  });
  it.each([
    ['ausente', undefined],
    ['texto', 'recovery'],
    ['lista de textos (formato antigo)', ['recovery']],
    ['timestamp no futuro', [{ method: 'recovery', timestamp: seg + 600 }]],
    ['timestamp não numérico', [{ method: 'recovery', timestamp: '1' }]],
    ['objeto nulo', [null]],
  ])('formato estranho (%s): não', (_nome, amr) => {
    expect(recuperacaoRecente(amr as unknown, agora)).toBe(false);
  });
});

// Plano 03.1-10 (D8 da 022): o Auth pede o código de reautenticação para trocar a senha quando a SESSÃO tem mais de 24 h
// (`secure_password_change`). A tela adivinha a idade pelo `amr`: o horário mais antigo da lista é o do login que criou a
// sessão (o TOTP vem depois, no mesmo login). Formato estranho = "sim" (mostra o passo do código: na dúvida, o seguro).
describe('precisaDeReautenticacao', () => {
  it('a janela é de 24 h: 23:59 não, 24:00 sim', () => {
    expect(JANELA_REAUTENTICACAO_S).toBe(24 * 3600);
    expect(precisaDeReautenticacao([{ method: 'password', timestamp: seg - 24 * 3600 + 60 }], agora)).toBe(false);
    expect(precisaDeReautenticacao([{ method: 'password', timestamp: seg - 24 * 3600 }], agora)).toBe(true);
  });
  it('login de 25 h com TOTP de 1 min: conta o login (o mais antigo), então sim', () => {
    expect(
      precisaDeReautenticacao([{ method: 'totp', timestamp: seg - 60 }, { method: 'password', timestamp: seg - 25 * 3600 }], agora),
    ).toBe(true);
  });
  it('login de agora: não', () => {
    expect(precisaDeReautenticacao([{ method: 'password', timestamp: seg - 5 }], agora)).toBe(false);
  });
  it.each([
    ['ausente', undefined],
    ['não é lista', { method: 'password', timestamp: seg }],
    ['lista vazia', []],
    ['sem timestamp', [{ method: 'password' }]],
    ['timestamp texto', [{ method: 'password', timestamp: String(seg) }]],
    ['timestamp NaN', [{ method: 'password', timestamp: Number.NaN }]],
    ['item nulo', [null]],
    ['só itens ruins misturados a um bom', [{ method: 'password', timestamp: seg - 5 }, { method: 'x', timestamp: 'y' }]],
  ])('formato estranho (%s): sim, mostra o passo do código', (_nome, amr) => {
    expect(precisaDeReautenticacao(amr, agora)).toBe(true);
  });
  it('horário no futuro (relógio adiantado): sim', () => {
    expect(precisaDeReautenticacao([{ method: 'password', timestamp: seg + 120 }], agora)).toBe(true);
  });
});
