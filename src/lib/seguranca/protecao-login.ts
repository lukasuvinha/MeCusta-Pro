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

/** Resultado de gravar uma falha: gravou, o banco está no TETO GLOBAL (F1: 20 000 linhas na última hora) ou outra falha. */
export type ResultadoDaFalha = 'ok' | 'teto' | 'falha';

/**
 * `login_registrar_falha`: soma 1 ao e-mail e ao IP. Chamada ANTES de responder (senão a rajada passa na frente).
 * O teto global volta como erro próprio (54000, mensagem fixa "teto global"): quem chama responde 503 e avisa o
 * administrador. Os dois campos precisam bater, para que outro erro qualquer com 54000 não seja lido como teto.
 */
export async function registrarFalha(supabase: SupabaseClient, hashEmail: string, hashIp: string, prova: string): Promise<ResultadoDaFalha> {
  const { error } = await supabase.rpc('login_registrar_falha', { p_email_hash: hashEmail, p_ip_hash: hashIp, p_prova: prova });
  if (!error) return 'ok';
  return error.code === '54000' && error.message === 'teto global' ? 'teto' : 'falha';
}

/** `login_registrar_sucesso`: zera o contador do e-mail. Exige sessão: use o cliente que ACABOU de fazer login. */
export async function registrarSucesso(supabase: SupabaseClient, hashEmail: string): Promise<boolean> {
  const { error } = await supabase.rpc('login_registrar_sucesso', { p_email_hash: hashEmail });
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

/**
 * `login_aviso_dona_devido` (plano 03-05): quantas falhas houve nas últimas 24 h, UMA vez por e-mail e por 24 h (0 nas
 * outras). Exige a sessão que ACABOU de nascer (cliente da requisição) e deve ser chamada ANTES de `registrarSucesso`,
 * que apaga as falhas. Qualquer resposta que não seja um inteiro maior que zero vira 0 (não avisa).
 */
export async function avisoDonaDevido(supabase: SupabaseClient, hashEmail: string): Promise<number> {
  const { data, error } = await supabase.rpc('login_aviso_dona_devido', { p_email_hash: hashEmail });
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
