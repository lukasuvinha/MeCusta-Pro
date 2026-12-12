// Unidade: textos da espera de login (Fase 3, plano 03-04). A decisão de esperar é do banco (login_situacao devolve os
// segundos que FALTAM); aqui só se confere como isso é dito à dona, em linguagem simples.
import { describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  alertaAdminAgrupar,
  alertaAdminDevido,
  avisoDonaDevido,
  consultarSituacao,
  consultarSituacaoMfa,
  desfazerReserva,
  deveDesfazerReserva,
  registrarFalha,
  registrarFalhaMfa,
  registrarSucesso,
  registrarSucessoMfa,
  reservarTentativa,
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

describe('alertaAdminAgrupar (F8, Fase 3.1)', () => {
  it('manda o tipo e a prova; devolve enviar com as contagens', async () => {
    const { cliente, chamadas } = clienteQueResponde({ data: { enviar: true, contas: 6, teto_global: 1 }, error: null });
    expect(await alertaAdminAgrupar(cliente, 'conta', PROVA)).toEqual({ enviar: true, contas: 6, tetoGlobal: 1 });
    expect(chamadas).toEqual([{ nome: 'login_alerta_admin_agrupar', args: { p_tipo: 'conta', p_prova: PROVA } }]);
  });

  it('qualquer coisa fora do formato (ou erro) é "não manda"', async () => {
    for (const data of [null, true, [], { enviar: false }, { enviar: 'true', contas: 1, teto_global: 0 }, { enviar: true, contas: -1, teto_global: 0 },
      { enviar: true, contas: 0, teto_global: 0 }, { enviar: true, contas: 1.5, teto_global: 0 }, { enviar: true, contas: 1 }]) {
      expect(await alertaAdminAgrupar(clienteQueResponde({ data, error: null }).cliente, 'teto_global', PROVA), JSON.stringify(data)).toEqual({ enviar: false });
    }
    expect(await alertaAdminAgrupar(clienteQueResponde({ data: { enviar: true, contas: 1, teto_global: 0 }, error: { message: 'x' } }).cliente, 'conta', PROVA))
      .toEqual({ enviar: false });
  });
});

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

// F1 (Fase 3.1): a falha leva a prova do Worker. Desde o plano 08 (A1 da 022) o banco não recusa mais por teto global:
// qualquer erro é 'falha' (inclusive um 54000, que deixou de ter significado próprio).
describe('registrarFalha', () => {
  it('manda os dois hashes e a prova; sem erro é "ok"', async () => {
    const { cliente, chamadas } = clienteQueResponde({ data: null, error: null });
    expect(await registrarFalha(cliente, HASH, 'c'.repeat(64), PROVA)).toBe('ok');
    expect(chamadas).toEqual([{ nome: 'login_registrar_falha', args: { p_email_hash: HASH, p_ip_hash: 'c'.repeat(64), p_prova: PROVA } }]);
  });

  it('qualquer erro é "falha" (o 54000 "teto global" não existe mais)', async () => {
    const com = (error: unknown) => registrarFalha(clienteQueResponde({ data: null, error }).cliente, HASH, HASH, PROVA);
    expect(await com({ code: '54000', message: 'teto global' })).toBe('falha');
    expect(await com({ code: '42501', message: 'origem não comprovada' })).toBe('falha');
    expect(await com({ message: 'rede' })).toBe('falha');
  });
});

// F2 (Fase 3.1): a reserva confere e anota numa ida só. A resposta é conferida pelo formato: só os desenhos esperados
// passam; qualquer outra coisa vira 'falha' (o /entrar responde 503).
// D2 (plano 08, A1 da 022): a permitida traz o MODO, e os ids precisam combinar com ele:
//   normal = os dois ids; teto = só o de e-mail (a linha de IP não foi gravada); duro = nenhum (nada foi gravado).
// Um modo com ids que não combinam é 'falha': o Worker nunca tenta apagar ou desfazer uma linha que o banco não disse ter.
describe('reservarTentativa', () => {
  it('permitida em modo normal: manda os 2 hashes e a prova, devolve desafio, modo e os 2 ids', async () => {
    const { cliente, chamadas } = clienteQueResponde({
      data: { permitido: true, desafio: true, espera_segundos: 0, modo: 'normal', reserva: 41, reserva_email: 40 }, error: null,
    });
    expect(await reservarTentativa(cliente, HASH, 'c'.repeat(64), PROVA)).toEqual({ tipo: 'permitida', modo: 'normal', desafio: true, reserva: 41, reservaEmail: 40 });
    expect(chamadas).toEqual([{ nome: 'login_reservar_tentativa', args: { p_email_hash: HASH, p_ip_hash: 'c'.repeat(64), p_prova: PROVA } }]);
  });

  it('permitida no TETO: só a reserva de e-mail (o login segue)', async () => {
    const { cliente } = clienteQueResponde({
      data: { permitido: true, desafio: false, espera_segundos: 0, modo: 'teto', reserva: null, reserva_email: 40 }, error: null,
    });
    expect(await reservarTentativa(cliente, HASH, HASH, PROVA)).toEqual({ tipo: 'permitida', modo: 'teto', desafio: false, reserva: null, reservaEmail: 40 });
  });

  it('permitida no TETO DURO: nenhuma reserva (o login segue)', async () => {
    const { cliente } = clienteQueResponde({
      data: { permitido: true, desafio: false, espera_segundos: 0, modo: 'duro', reserva: null, reserva_email: null }, error: null,
    });
    expect(await reservarTentativa(cliente, HASH, HASH, PROVA)).toEqual({ tipo: 'permitida', modo: 'duro', desafio: false, reserva: null, reservaEmail: null });
  });

  it('negada: devolve a espera', async () => {
    const { cliente } = clienteQueResponde({ data: { permitido: false, desafio: true, espera_segundos: 30 }, error: null });
    expect(await reservarTentativa(cliente, HASH, HASH, PROVA)).toEqual({ tipo: 'espera', desafio: true, esperaSegundos: 30 });
  });

  it('formato estranho é "falha" (nunca "permitida" por engano)', async () => {
    const ok = { permitido: true, desafio: false, espera_segundos: 0 };
    for (const data of [
      null, true, [], 'permitido',
      { ...ok, modo: 'normal', reserva: 1 }, // sem reserva_email
      { ...ok, modo: 'normal', reserva: '1', reserva_email: 2 }, // id em texto
      { ...ok, modo: 'normal', reserva: 0, reserva_email: 2 }, // id zero
      { ...ok, modo: 'normal', reserva: null, reserva_email: 2 }, // normal sem a linha de IP
      { ...ok, reserva: 1, reserva_email: 2 }, // sem modo
      { ...ok, modo: 'NORMAL', reserva: 1, reserva_email: 2 }, // modo fora da lista
      { ...ok, modo: 'teto', reserva: 1, reserva_email: 2 }, // teto com linha de IP
      { ...ok, modo: 'teto', reserva: null, reserva_email: null }, // teto sem a linha de e-mail
      { ...ok, modo: 'duro', reserva: null, reserva_email: 2 }, // duro com linha gravada
      { permitido: 'true', desafio: false, modo: 'normal', reserva: 1, reserva_email: 2 },
      { permitido: true, modo: 'normal', reserva: 1, reserva_email: 2 }, // sem desafio
      { permitido: false, desafio: true, espera_segundos: 0 }, // negada sem espera não faz sentido
      { permitido: false, desafio: true, espera_segundos: Number.NaN },
    ]) {
      expect(await reservarTentativa(clienteQueResponde({ data, error: null }).cliente, HASH, HASH, PROVA), JSON.stringify(data)).toEqual({ tipo: 'falha' });
    }
  });

  it('qualquer erro é "falha" (o 54000 "teto global" não existe mais: o login não cai por teto)', async () => {
    const com = (error: unknown) => reservarTentativa(clienteQueResponde({ data: null, error }).cliente, HASH, HASH, PROVA);
    expect(await com({ code: '54000', message: 'teto global' })).toEqual({ tipo: 'falha' });
    expect(await com({ code: '42501', message: 'origem não comprovada' })).toEqual({ tipo: 'falha' });
  });
});

describe('deveDesfazerReserva (A1/A2 da 022, Fase 3.1 plano 07)', () => {
  // LISTA FECHADA: só o CAPTCHA recusado desfaz a reserva. Se um erro de SENHA desfizesse, a escada de espera sumiria em
  // silêncio e a força bruta voltaria. Por isso o teste enumera os vizinhos perigosos, um a um.
  it('true só para captcha_failed', () => {
    expect(deveDesfazerReserva({ code: 'captcha_failed', status: 400 })).toBe(true);
  });

  it('false para senha errada, limites, Auth fora e qualquer código desconhecido', () => {
    for (const erro of [
      { code: 'invalid_credentials', status: 400 },
      { code: 'over_request_rate_limit', status: 429 },
      { code: 'unexpected_failure', status: 500 },
      { code: 'email_not_confirmed', status: 400 },
      { code: 'CAPTCHA_FAILED', status: 400 }, // caixa diferente não é o mesmo código
      { code: 'captcha_failed ', status: 400 },
      { code: '', status: 400 },
      { code: undefined, status: 400 },
      { status: 0 },
    ]) {
      expect(deveDesfazerReserva(erro), JSON.stringify(erro)).toBe(false);
    }
  });
});

describe('desfazerReserva', () => {
  it('manda os 2 hashes, os 2 ids e a prova; devolve quantas linhas apagou', async () => {
    const { cliente, chamadas } = clienteQueResponde({ data: 2, error: null });
    expect(await desfazerReserva(cliente, HASH, 'c'.repeat(64), { reserva: 41, reservaEmail: 40 }, PROVA)).toBe(2);
    expect(chamadas).toEqual([{ nome: 'login_desfazer_reserva', args: {
      p_email_hash: HASH, p_ip_hash: 'c'.repeat(64), p_reserva: 41, p_reserva_email: 40, p_prova: PROVA,
    } }]);
  });

  it('erro ou resposta estranha é null (a tentativa continua contada: o lado seguro)', async () => {
    expect(await desfazerReserva(clienteQueResponde({ data: null, error: { code: '42501' } }).cliente, HASH, HASH, { reserva: 1, reservaEmail: 2 }, PROVA)).toBeNull();
    for (const data of [null, '2', -1, 3, Number.NaN, {}]) {
      expect(await desfazerReserva(clienteQueResponde({ data, error: null }).cliente, HASH, HASH, { reserva: 1, reservaEmail: 2 }, PROVA), String(data)).toBeNull();
    }
  });
});

describe('registrarSucesso', () => {
  it('sem reserva: só o hash do e-mail (recuperação de senha, MFA); com reserva: hash do IP e id juntos', async () => {
    const a = clienteQueResponde({ data: null, error: null });
    expect(await registrarSucesso(a.cliente, HASH)).toBe(true);
    expect(a.chamadas).toEqual([{ nome: 'login_registrar_sucesso', args: { p_email_hash: HASH } }]);
    const b = clienteQueResponde({ data: null, error: null });
    expect(await registrarSucesso(b.cliente, HASH, { hashIp: 'c'.repeat(64), id: 7 })).toBe(true);
    expect(b.chamadas).toEqual([{ nome: 'login_registrar_sucesso', args: { p_email_hash: HASH, p_ip_hash: 'c'.repeat(64), p_reserva: 7 } }]);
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
    // F2: com a reserva do login, o id da linha de e-mail vai junto (fica fora da conta)
    const b = clienteQueResponde({ data: 2, error: null });
    expect(await avisoDonaDevido(b.cliente, HASH, 40)).toBe(2);
    expect(b.chamadas).toEqual([{ nome: 'login_aviso_dona_devido', args: { p_email_hash: HASH, p_reserva_email: 40 } }]);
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
