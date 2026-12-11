// MFA TOTP no servidor (Fase 3, plano 03-06, AUTH-08): fala com a API de MFA do Supabase Auth em nome da dona e traduz o
// resultado para o que as telas precisam. O navegador nunca fala com o Auth (B1): tudo passa por aqui, no Worker.
//
// Vocabulário (para estudar):
//   fator       um segundo "jeito de provar quem é". Aqui só existe um tipo: TOTP (o app autenticador). Cada aparelho da dona
//               é um fator. `unverified` = o segredo foi entregue (QR code), mas ninguém provou que o aplicativo gera os
//               códigos certos; `verified` = ela digitou um código correto.
//   challenge   o Auth abre um "desafio" para um fator (como uma ficha numerada); o código digitado responde a ESSE desafio.
//   verify      entrega o código. Se estiver certo, o Auth devolve uma sessão nova, de nível aal2, e o cliente a grava no cookie.
//   aal1/aal2   nível de garantia da sessão: aal1 = só senha; aal2 = senha + código.
// O que protege os dados é a policy restritiva do banco (migration *_mfa_exige_aal2); o que está aqui é o caminho que a dona
// percorre para chegar a aal2 e para ligar e desligar o TOTP.
import type { SupabaseClient } from '@supabase/supabase-js';
import { consultarSituacaoMfa, registrarFalhaMfa } from '../seguranca/protecao-login';
import { qrParaImagem } from './qr';

/** Máximo de aparelhos confirmados por conta: o principal e 1 de reserva (config.toml: max_enrolled_factors = 3 inclui 1 em ativação). */
export const MAX_APARELHOS = 2;
const NOMES_DOS_APARELHOS = ['Aparelho principal', 'Aparelho de reserva'] as const;

export interface Fator {
  id: string;
  nome: string;
  verificado: boolean;
}

/** Os fatores TOTP da dona, lidos AO VIVO do Auth. `null` = o Auth não respondeu (quem chama decide; nunca assuma "sem fator"). */
export async function listarFatores(supabase: SupabaseClient): Promise<Fator[] | null> {
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error || !data) return null;
  return data.all
    .filter((f) => f.factor_type === 'totp')
    .map((f) => ({ id: f.id, nome: f.friendly_name ?? '', verificado: f.status === 'verified' }));
}

/**
 * A sessão aal1 desta requisição precisa do código antes de abrir o app? Quem responde é o BANCO (`public.mfa_pendente()`,
 * Fase 3.1, F10 da 019), com duas provas que o cliente não forja: o claim `aal` do JWT (assinado pelo Auth e conferido pelo
 * PostgREST) e os fatores VERIFICADOS em auth.mfa_factors.
 *
 * Antes, a 1ª etapa era uma "dica barata" lida do cookie (`getAuthenticatorAssuranceLevel`, que olha `user.factors` do
 * usuário gravado no cookie). Mas esse usuário é só JSON em base64, sem assinatura: a 019 trocou `user.factors` por [] e o
 * portão abriu. Regra: decisão de segurança só usa dado assinado ou lido no servidor; o resto do cookie é dica.
 *
 * O middleware só chama isto para sessões aal1 (quem já é aal2 não paga a ida ao banco). Erro do banco = 'indisponivel'
 * (o middleware responde 503): sem resposta não dá para saber se falta o código, e abrir "por via das dúvidas" seria a
 * mesma falha do F10 por outro caminho.
 */
export async function precisaDoSegundoFator(supabase: SupabaseClient): Promise<boolean | 'indisponivel'> {
  const { data, error } = await supabase.rpc('mfa_pendente');
  if (error || typeof data !== 'boolean') return 'indisponivel';
  return data;
}

/**
 * O código do aplicativo: 6 dígitos ASCII. Aceita espaço no meio ("123 456", como os aplicativos mostram). Qualquer outra
 * coisa (letras, tamanho errado, dígitos de outros alfabetos, quebra de linha) devolve `null`: nem chega ao Auth e NÃO conta
 * como tentativa (um texto mal formado nunca seria um chute válido).
 */
export function normalizarCodigo(valor: unknown): string | null {
  if (typeof valor !== 'string' || valor.length > 20) return null;
  const limpo = valor.replace(/ /g, '');
  return /^[0-9]{6}$/.test(limpo) ? limpo : null;
}

export type ResultadoDoCodigo = 'ok' | 'incorreto' | 'indisponivel';

/**
 * Confere o código contra os fatores dados (challenge + verify em cada um, na ordem). Com 2 aparelhos, o código de qualquer
 * um serve; cada fator custa um chute (2 em 1 milhão por tentativa, o que o contador de falhas já considera). Em caso de
 * sucesso o cliente do Supabase grava a sessão aal2 nos cookies da resposta sozinho.
 */
export async function verificarCodigo(supabase: SupabaseClient, fatorIds: string[], codigo: string): Promise<ResultadoDoCodigo> {
  for (const factorId of fatorIds) {
    const desafio = await supabase.auth.mfa.challenge({ factorId });
    if (desafio.error || !desafio.data) {
      if (ehFalhaDoAuth(desafio.error?.status)) return 'indisponivel';
      continue; // fator que não existe mais, por exemplo: tenta o próximo
    }
    const resposta = await supabase.auth.mfa.verify({ factorId, challengeId: desafio.data.id, code: codigo });
    if (!resposta.error) return 'ok';
    if (resposta.error.code === 'mfa_verification_failed') continue; // código errado para este aparelho
    if (ehFalhaDoAuth(resposta.error.status)) return 'indisponivel';
  }
  return 'incorreto';
}

/** 5xx, 429 (limite do Auth) e erro de rede (status 0/ausente) não são "código errado": são "tente de novo". */
function ehFalhaDoAuth(status: number | undefined): boolean {
  return status === undefined || status === 0 || status === 429 || status >= 500;
}

/**
 * Soma um código errado e devolve a espera atual (segundos que faltam; 0 = pode tentar já). `null` se o banco falhou: a
 * tela responde "indisponível" (falha fechada). A falha é gravada ANTES de responder, senão uma rajada passaria na frente.
 */
export async function registrarFalhaDeCodigo(supabase: SupabaseClient): Promise<{ esperaSegundos: number } | null> {
  if (!(await registrarFalhaMfa(supabase))) return null;
  const depois = await consultarSituacaoMfa(supabase);
  return depois ? { esperaSegundos: depois.esperaSegundos } : null;
}

export interface Ativacao {
  segredo: string;
  /** Imagem pronta para <img src>, ou null se o QR do Auth não veio no formato esperado (a tela mostra só o segredo). */
  imagem: string | null;
}

/**
 * Começa a ativar um aparelho: apaga os fatores NÃO confirmados desta dona (QR lido e abandonado; não deixa acumular nem
 * bater no limite de fatores) e cria um novo. Devolve o segredo e o QR UMA vez: o Auth não os entrega de novo.
 * O segredo vale por si (quem o vê gera os códigos da dona): quem chama só o põe na resposta desta requisição, nunca em log.
 */
export async function iniciarAtivacao(supabase: SupabaseClient, emissor: string, fatoresAtuais: Fator[]): Promise<Ativacao | null> {
  for (const pendente of fatoresAtuais.filter((f) => !f.verificado)) {
    await supabase.auth.mfa.unenroll({ factorId: pendente.id });
  }
  const emUso = new Set(fatoresAtuais.filter((f) => f.verificado).map((f) => f.nome));
  const nome = NOMES_DOS_APARELHOS.find((n) => !emUso.has(n)) ?? NOMES_DOS_APARELHOS[1];
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: nome, issuer: emissor });
  if (error || !data || data.type !== 'totp') return null;
  return { segredo: data.totp.secret, imagem: qrParaImagem(data.totp.qr_code) };
}

/** Segredo em grupos de 4 letras ("ABCD EFGH ..."): mais fácil de digitar no aplicativo. */
export function segredoEmGrupos(segredo: string): string {
  return segredo.replace(/(.{4})/g, '$1 ').trim();
}
