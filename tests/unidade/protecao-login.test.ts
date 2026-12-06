// Unidade: textos da espera de login (Fase 3, plano 03-04). A decisão de esperar é do banco (login_situacao devolve os
// segundos que FALTAM); aqui só se confere como isso é dito à dona, em linguagem simples.
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  alertaAdminDevido,
  avisoDonaDevido,
  consultarSituacao,
  consultarSituacaoMfa,
  registrarFalha,
  registrarFalhaMfa,
  registrarSucessoMfa,
  textoDaEspera,
} from '../../src/lib/seguranca/protecao-login';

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
const PROVA = 'b'.repeat(64);

describe('alertaAdminDevido', () => {
  it('chama login_alerta_admin_devido só com o hash e a prova do Worker e devolve true quando o banco diz true', async () => {
    const { cliente, chamadas } = clienteQueResponde({ data: true, error: null });
    expect(await alertaAdminDevido(cliente, HASH, PROVA)).toBe(true);
    expect(chamadas).toEqual([{ nome: 'login_alerta_admin_devido', args: { p_email_hash: HASH, p_prova: PROVA } }]);
  });

  it('só um true de verdade vale: false, erro, null, texto e número viram "não avisa"', async () => {
    for (const data of [false, null, 'true', 1, {}, []]) {
      expect(await alertaAdminDevido(clienteQueResponde({ data, error: null }).cliente, HASH, PROVA), String(data)).toBe(false);
    }
    expect(await alertaAdminDevido(clienteQueResponde({ data: true, error: { message: 'x' } }).cliente, HASH, PROVA)).toBe(false);
  });
});

// F1 (Fase 3.1): a falha leva a prova do Worker, e o teto global volta como resultado próprio ('teto'), para o Worker
// responder 503 e avisar o administrador. Só o par exato (54000 + "teto global") é teto: outro erro qualquer é 'falha'.
describe('registrarFalha', () => {
  it('manda os dois hashes e a prova; sem erro é "ok"', async () => {
    const { cliente, chamadas } = clienteQueResponde({ data: null, error: null });
    expect(await registrarFalha(cliente, HASH, 'c'.repeat(64), PROVA)).toBe('ok');
    expect(chamadas).toEqual([{ nome: 'login_registrar_falha', args: { p_email_hash: HASH, p_ip_hash: 'c'.repeat(64), p_prova: PROVA } }]);
  });

  it('54000 com a mensagem "teto global" é "teto"; qualquer outro erro é "falha"', async () => {
    const com = (error: unknown) => registrarFalha(clienteQueResponde({ data: null, error }).cliente, HASH, HASH, PROVA);
    expect(await com({ code: '54000', message: 'teto global' })).toBe('teto');
    expect(await com({ code: '54000', message: 'outra coisa' })).toBe('falha');
    expect(await com({ code: '42501', message: 'teto global' })).toBe('falha');
    expect(await com({ code: '42501', message: 'origem não comprovada' })).toBe('falha');
    expect(await com({ message: 'rede' })).toBe('falha');
  });
});

describe('consultarSituacao', () => {
  it('manda a prova junto dos hashes', async () => {
    const { cliente, chamadas } = clienteQueResponde({ data: { desafio: false, espera_segundos: 0 }, error: null });
    expect(await consultarSituacao(cliente, HASH, HASH, PROVA)).toEqual({ desafio: false, esperaSegundos: 0 });
    expect(chamadas).toEqual([{ nome: 'login_situacao', args: { p_email_hash: HASH, p_ip_hash: HASH, p_prova: PROVA } }]);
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

// As 3 RPCs do contador de CÓDIGO TOTP (plano 03-06): sem parâmetro (a chave é a usuária da sessão, calculada no banco).

describe('contador de código TOTP', () => {
  it('consultarSituacaoMfa chama mfa_situacao SEM argumento e devolve {desafio, esperaSegundos}', async () => {
    const { cliente, chamadas } = clienteQueResponde({ data: { desafio: true, espera_segundos: 60 }, error: null });
    expect(await consultarSituacaoMfa(cliente)).toEqual({ desafio: true, esperaSegundos: 60 });
    expect(chamadas).toEqual([{ nome: 'mfa_situacao', args: undefined }]);
  });
  it('resposta fora do formato (ou erro) vira null: a tela responde "indisponível" (falha fechada)', async () => {
    for (const data of [null, [], 'x', { desafio: 'sim', espera_segundos: 0 }, { desafio: false, espera_segundos: -1 }, { desafio: false, espera_segundos: Number.NaN }]) {
      expect(await consultarSituacaoMfa(clienteQueResponde({ data, error: null }).cliente), JSON.stringify(data)).toBeNull();
    }
    expect(await consultarSituacaoMfa(clienteQueResponde({ data: { desafio: false, espera_segundos: 0 }, error: { message: 'x' } }).cliente)).toBeNull();
  });
  it('registrarFalhaMfa e registrarSucessoMfa chamam as RPCs sem argumento e dizem se deu certo', async () => {
    const a = clienteQueResponde({ data: null, error: null });
    expect(await registrarFalhaMfa(a.cliente)).toBe(true);
    expect(await registrarSucessoMfa(a.cliente)).toBe(true);
    expect(a.chamadas).toEqual([
      { nome: 'mfa_registrar_falha', args: undefined },
      { nome: 'mfa_registrar_sucesso', args: undefined },
    ]);
    const b = clienteQueResponde({ data: null, error: { message: 'x' } });
    expect(await registrarFalhaMfa(b.cliente)).toBe(false);
    expect(await registrarSucessoMfa(b.cliente)).toBe(false);
  });
});
