// Unidade: a sessão nasceu do link de recuperação há pouco? (Fase 3.1, plano 05, F13 da 019, decisão P10.)
// O claim `amr` do JWT lista COMO a sessão foi criada: [{ method: 'password' | 'recovery' | 'otp' | 'totp' ..., timestamp }].
// Só `recovery` com menos de 15 min dispensa a senha atual na troca; tudo o que for estranho conta como "não" (pede a atual).
import { describe, expect, it } from 'vitest';
import { JANELA_RECUPERACAO_S, recuperacaoRecente } from '../../src/lib/seguranca/amr';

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
