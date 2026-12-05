// Unidade: textos da espera de login (Fase 3, plano 03-04). A decisão de esperar é do banco (login_situacao devolve os
// segundos que FALTAM); aqui só se confere como isso é dito à dona, em linguagem simples.
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { alertaAdminDevido, avisoDonaDevido, textoDaEspera } from '../../src/lib/seguranca/protecao-login';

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

// As 2 RPCs de aviso (plano 03-05): a resposta do banco é conferida pelo formato, e qualquer coisa estranha vira "não avisa".
function clienteQueResponde(resposta: { data: unknown; error: unknown }) {
  const chamadas: { nome: string; args: unknown }[] = [];
  const cliente = {
    rpc: async (nome: string, args: unknown) => {
      chamadas.push({ nome, args });
      return resposta;
    },
  } as unknown as SupabaseClient;
  return { cliente, chamadas };
}
const HASH = 'a'.repeat(64);

describe('alertaAdminDevido', () => {
  it('chama login_alerta_admin_devido só com o hash e devolve true quando o banco diz true', async () => {
    const { cliente, chamadas } = clienteQueResponde({ data: true, error: null });
    expect(await alertaAdminDevido(cliente, HASH)).toBe(true);
    expect(chamadas).toEqual([{ nome: 'login_alerta_admin_devido', args: { p_email_hash: HASH } }]);
  });

  it('só um true de verdade vale: false, erro, null, texto e número viram "não avisa"', async () => {
    for (const data of [false, null, 'true', 1, {}, []]) {
      expect(await alertaAdminDevido(clienteQueResponde({ data, error: null }).cliente, HASH), String(data)).toBe(false);
    }
    expect(await alertaAdminDevido(clienteQueResponde({ data: true, error: { message: 'x' } }).cliente, HASH)).toBe(false);
  });
});

describe('avisoDonaDevido', () => {
  it('chama login_aviso_dona_devido e devolve o N quando é um inteiro maior que zero', async () => {
    const { cliente, chamadas } = clienteQueResponde({ data: 4, error: null });
    expect(await avisoDonaDevido(cliente, HASH)).toBe(4);
    expect(chamadas).toEqual([{ nome: 'login_aviso_dona_devido', args: { p_email_hash: HASH } }]);
  });

  it('0, negativo, fração, NaN, texto, null e erro viram 0 (não avisa)', async () => {
    for (const data of [0, -1, 2.5, Number.NaN, '3', null, true, {}]) {
      expect(await avisoDonaDevido(clienteQueResponde({ data, error: null }).cliente, HASH), String(data)).toBe(0);
    }
    expect(await avisoDonaDevido(clienteQueResponde({ data: 3, error: { message: 'x' } }).cliente, HASH)).toBe(0);
  });
});
