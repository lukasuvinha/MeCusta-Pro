// Proteção de login no SERVIDOR (Fase 3, plano 03-04, achado B2): fala com as 3 RPCs do 03-03 e diz a espera em
// português. Quem DECIDE é o banco (janela de 1 h, escada de espera, desafio); este arquivo só chama e valida o formato
// da resposta. Nada aqui recebe e-mail ou IP em texto: só os hashes (hash.ts).
//
// Prova de origem (Fase 3.1, F1 da auditoria 019): as 3 funções que o servidor chama SEM sessão (situação, falha e alerta)
// exigem `p_prova`, o segredo LOGIN_PROVA_SEGREDO do Worker, que o banco confere contra o Vault. A chave `anon` é pública;
// sem a prova, quem chama a API direto não grava nem lê nada. A prova nunca entra em mensagem de erro nem em log.
//
// Política de falha: se uma RPC falhar (banco fora, resposta em formato inesperado), devolvemos `null`/`false` e a tela
// responde "indisponível" (503). Falhar FECHADO (não deixar entrar sem contar) é intencional: sem o banco o Auth, que
// usa o mesmo Postgres, também não funciona, então não se perde nada de verdade.
import type { SupabaseClient } from '@supabase/supabase-js';

export interface SituacaoDeLogin {
  /** A partir de 4 falhas por e-mail ou 10 por IP (na última hora): o widget aparece e o envio sem token é recusado. */
  desafio: boolean;
  /** Segundos que FALTAM para poder tentar de novo (0 = pode agora). Não precisa de relógio no servidor. */
  esperaSegundos: number;
}

/** Teto da escada de espera (600 s = 10 min). Nunca bloqueio permanente. */
export const TETO_DA_ESPERA_SEGUNDOS = 600;

/** "30 s" abaixo de 1 min; "N min" (arredondado PARA CIMA) daí em diante. Valor estranho vira "1 s" ou o teto. */
export function textoDaEspera(segundos: number): string {
  if (Number.isNaN(segundos)) return '1 s';
  const s = Math.min(Math.max(Math.ceil(segundos), 1), TETO_DA_ESPERA_SEGUNDOS);
  return s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`;
}

/** `login_situacao`: devolve UM objeto { desafio, espera_segundos }. Qualquer outra forma = falha (null). */
export async function consultarSituacao(supabase: SupabaseClient, hashEmail: string, hashIp: string, prova: string): Promise<SituacaoDeLogin | null> {
  const { data, error } = await supabase.rpc('login_situacao', { p_email_hash: hashEmail, p_ip_hash: hashIp, p_prova: prova });
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) return null;
  const { desafio, espera_segundos: espera } = data as { desafio?: unknown; espera_segundos?: unknown };
  if (typeof desafio !== 'boolean' || typeof espera !== 'number' || !Number.isFinite(espera) || espera < 0) return null;
  return { desafio, esperaSegundos: espera };
}

/**
 * Resposta da reserva (F2 da 019, Fase 3.1): `permitida` traz os ids da reserva, para o login certo apagar a linha de IP
 * dela e o CAPTCHA recusado desfazê-la; `espera` traz os segundos que faltam (nada foi gravado); `falha` é qualquer outro
 * problema (banco fora, formato inesperado).
 *
 * D2 (plano 08, A1 da 022): o teto global NÃO derruba mais o login (antes era o tipo `teto`, respondido com 503 a todos).
 * Ele só decide o que o banco grava, e volta como `modo` da permitida:
 *   - `normal`: grava e-mail e IP (os dois ids);
 *   - `teto` (20 000 linhas na última hora): só e-mail (`reserva` null);
 *   - `duro` (300 000 linhas de e-mail em 24 h): nada (os dois null).
 */
export type ModoDaReserva = 'normal' | 'teto' | 'duro';
export type Reserva =
  | { tipo: 'permitida'; modo: 'normal'; desafio: boolean; reserva: number; reservaEmail: number }
  | { tipo: 'permitida'; modo: 'teto'; desafio: boolean; reserva: null; reservaEmail: number }
  | { tipo: 'permitida'; modo: 'duro'; desafio: boolean; reserva: null; reservaEmail: null }
  | { tipo: 'espera'; desafio: boolean; esperaSegundos: number }
  | { tipo: 'falha' };

/**
 * `login_reservar_tentativa`: confere a situação E anota a tentativa numa operação só, sob uma trava por e-mail no banco,
 * ANTES de chamar o Auth. Antes eram duas idas (consultar e, depois do Auth, gravar a falha), e 40 requisições
 * simultâneas passavam todas pela consulta antes de qualquer gravação (corrida do F2). Os ids precisam COMBINAR com o
 * modo; qualquer outra combinação é `falha` (o Worker nunca age sobre uma linha que o banco não disse ter gravado).
 */
export async function reservarTentativa(supabase: SupabaseClient, hashEmail: string, hashIp: string, prova: string): Promise<Reserva> {
  const { data, error } = await supabase.rpc('login_reservar_tentativa', { p_email_hash: hashEmail, p_ip_hash: hashIp, p_prova: prova });
  if (error) return { tipo: 'falha' };
  if (!data || typeof data !== 'object' || Array.isArray(data)) return { tipo: 'falha' };
  const { permitido, desafio, espera_segundos: espera, modo, reserva, reserva_email: reservaEmail } = data as Record<string, unknown>;
  if (typeof desafio !== 'boolean') return { tipo: 'falha' };
  const idValido = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v > 0;
  if (permitido === true) {
    if (modo === 'normal' && idValido(reserva) && idValido(reservaEmail)) return { tipo: 'permitida', modo, desafio, reserva, reservaEmail };
    if (modo === 'teto' && reserva === null && idValido(reservaEmail)) return { tipo: 'permitida', modo, desafio, reserva, reservaEmail };
    if (modo === 'duro' && reserva === null && reservaEmail === null) return { tipo: 'permitida', modo, desafio, reserva, reservaEmail };
    return { tipo: 'falha' };
  }
  if (permitido === false && typeof espera === 'number' && Number.isFinite(espera) && espera > 0) {
    return { tipo: 'espera', desafio, esperaSegundos: espera };
  }
  return { tipo: 'falha' };
}

/**
 * A1/A2 da auditoria 022 (Fase 3.1, plano 07): quais erros do Auth DESFAZEM a reserva. LISTA FECHADA com um item só.
 * O CAPTCHA recusado não é palpite de senha (a senha nem foi conferida), então não deve contar: senão um token falso
 * enchia o teto global e travava contas sem resolver CAPTCHA nenhum. Qualquer outro erro (senha errada, limite do Auth,
 * Auth fora, código desconhecido) continua contando, como manda o P4. Um erro de senha aqui dentro apagaria a escada de
 * espera em silêncio: por isso a comparação é exata, e o teste de unidade enumera os vizinhos.
 */
const ERROS_QUE_DESFAZEM_A_RESERVA: readonly string[] = ['captcha_failed'];

export function deveDesfazerReserva(erro: { code?: string; status?: number }): boolean {
  return typeof erro.code === 'string' && ERROS_QUE_DESFAZEM_A_RESERVA.includes(erro.code);
}

/**
 * `login_desfazer_reserva`: apaga as linhas daquela reserva (id + hash certos, menos de 5 min). Devolve quantas linhas
 * apagou (0 a 2) ou null em qualquer problema. Null não muda a resposta à pessoa: a tentativa só continua contada, que é
 * o lado seguro (quem chama registra no log).
 */
export async function desfazerReserva(
  supabase: SupabaseClient, hashEmail: string, hashIp: string, ids: { reserva: number | null; reservaEmail: number }, prova: string,
): Promise<number | null> {
  const { data, error } = await supabase.rpc('login_desfazer_reserva', {
    p_email_hash: hashEmail, p_ip_hash: hashIp, p_reserva: ids.reserva, p_reserva_email: ids.reservaEmail, p_prova: prova,
  });
  if (error) return null;
  return typeof data === 'number' && Number.isInteger(data) && data >= 0 && data <= 2 ? data : null;
}

/** Resultado de gravar uma falha. Desde o plano 08 (D2) o banco não recusa por teto: só 'ok' ou 'falha'. */
export type ResultadoDaFalha = 'ok' | 'falha';

/**
 * `login_registrar_falha`: soma 1 ao e-mail e ao IP. Desde a Fase 3.1 (F2) o /entrar usa `reservarTentativa`; esta fica para
 * quem precisa só anotar uma falha (testes que sobem a escada até o alerta do administrador).
 */
export async function registrarFalha(supabase: SupabaseClient, hashEmail: string, hashIp: string, prova: string): Promise<ResultadoDaFalha> {
  const { error } = await supabase.rpc('login_registrar_falha', { p_email_hash: hashEmail, p_ip_hash: hashIp, p_prova: prova });
  return error ? 'falha' : 'ok';
}

/**
 * `login_registrar_sucesso`: zera o contador do e-mail. Exige sessão: use o cliente que ACABOU de fazer login.
 * Com `reserva` (o /entrar), apaga também a linha de IP DAQUELA reserva: um login certo não alimenta o contador do IP. O
 * banco só apaga se o hash do IP bater e a reserva tiver menos de 5 min (ids são sequenciais; sem o hash, chutar não serve).
 */
export async function registrarSucesso(supabase: SupabaseClient, hashEmail: string, reserva?: { hashIp: string; id: number }): Promise<boolean> {
  const { error } = await supabase.rpc('login_registrar_sucesso', {
    p_email_hash: hashEmail,
    ...(reserva ? { p_ip_hash: reserva.hashIp, p_reserva: reserva.id } : {}),
  });
  return !error;
}

/**
 * `login_alerta_admin_devido` (plano 03-05): true UMA vez por e-mail (hash) e por 24 h quando o e-mail chegou ao teto de
 * tentativas. A marca é gravada JUNTO, antes do envio. Só um `true` de verdade vale; erro ou outra forma = não avisa.
 * A função não olha se a conta existe: não há como usá-la para descobrir contas.
 */
export async function alertaAdminDevido(supabase: SupabaseClient, hashEmail: string, prova: string): Promise<boolean> {
  const { data, error } = await supabase.rpc('login_alerta_admin_devido', { p_email_hash: hashEmail, p_prova: prova });
  return !error && data === true;
}

/** Resposta do agrupamento por hora (F8): não mandar agora, ou mandar com o que se acumulou desde o último e-mail. */
export type Agrupamento = { enviar: false } | { enviar: true; contas: number; tetoGlobal: number };

/**
 * `login_alerta_admin_agrupar` (Fase 3.1, F8 da 019 + acréscimo ao P2): "posso mandar e-mail ao administrador AGORA?".
 * No máximo 1 por hora; o 1º evento da hora sai na hora, os outros entram no próximo resumo. `tipo` é `conta` (uma conta
 * chegou ao teto e `alertaAdminDevido` disse true) ou `teto_global` (a reserva bateu no teto de linhas). Erro ou resposta
 * em formato estranho = não manda (o alerta nunca derruba o login).
 */
export async function alertaAdminAgrupar(supabase: SupabaseClient, tipo: 'conta' | 'teto_global', prova: string): Promise<Agrupamento> {
  const { data, error } = await supabase.rpc('login_alerta_admin_agrupar', { p_tipo: tipo, p_prova: prova });
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) return { enviar: false };
  const { enviar, contas, teto_global: teto } = data as Record<string, unknown>;
  const contagem = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  if (enviar === true && contagem(contas) && contagem(teto) && contas + teto > 0) return { enviar: true, contas, tetoGlobal: teto };
  return { enviar: false };
}

/**
 * `login_aviso_dona_devido` (plano 03-05): quantas falhas houve nas últimas 24 h, UMA vez por e-mail e por 24 h (0 nas
 * outras). Exige a sessão que ACABOU de nascer (cliente da requisição) e deve ser chamada ANTES de `registrarSucesso`,
 * que apaga as falhas. `reservaEmail` (Fase 3.1, F2): a linha de e-mail da reserva DESTE login, que não é falha e fica
 * fora da conta. Qualquer resposta que não seja um inteiro maior que zero vira 0 (não avisa).
 */
export async function avisoDonaDevido(supabase: SupabaseClient, hashEmail: string, reservaEmail?: number): Promise<number> {
  const { data, error } = await supabase.rpc('login_aviso_dona_devido', {
    p_email_hash: hashEmail,
    ...(reservaEmail === undefined ? {} : { p_reserva_email: reservaEmail }),
  });
  return !error && typeof data === 'number' && Number.isInteger(data) && data > 0 ? data : 0;
}

// ---------------------------------------------------------------------------------------------------------------------
// Contador de CÓDIGOS TOTP errados (plano 03-06, AUTH-08). Mesma escada do login por e-mail, mas as 3 funções do banco NÃO
// recebem hash: a chave é a usuária da SESSÃO (auth.uid() dentro do banco). Por isso estas chamadas exigem o cliente da
// requisição (com o token da dona, mesmo que ainda aal1): com o cliente anônimo o banco recusa.
// ---------------------------------------------------------------------------------------------------------------------

/** `mfa_situacao`: { desafio, espera_segundos } dos códigos errados desta usuária. Outra forma de resposta = falha (null). */
export async function consultarSituacaoMfa(supabase: SupabaseClient): Promise<SituacaoDeLogin | null> {
  const { data, error } = await supabase.rpc('mfa_situacao');
  if (error || !data || typeof data !== 'object' || Array.isArray(data)) return null;
  const { desafio, espera_segundos: espera } = data as { desafio?: unknown; espera_segundos?: unknown };
  if (typeof desafio !== 'boolean' || typeof espera !== 'number' || !Number.isFinite(espera) || espera < 0) return null;
  return { desafio, esperaSegundos: espera };
}

/** `mfa_registrar_falha`: soma um código errado. Chamada ANTES de responder (senão a rajada passa na frente). */
export async function registrarFalhaMfa(supabase: SupabaseClient): Promise<boolean> {
  const { error } = await supabase.rpc('mfa_registrar_falha');
  return !error;
}

/** `mfa_registrar_sucesso`: código certo zera os códigos errados desta usuária. */
export async function registrarSucessoMfa(supabase: SupabaseClient): Promise<boolean> {
  const { error } = await supabase.rpc('mfa_registrar_sucesso');
  return !error;
}
