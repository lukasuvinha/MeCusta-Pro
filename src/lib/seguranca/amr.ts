// A sessão nasceu do link de recuperação há pouco? (Fase 3.1, plano 05, F13 da auditoria 019, decisão P10.)
//
// O claim `amr` ("authentication methods references") do JWT diz como a sessão foi criada, com o horário: senha, link de
// recuperação, código TOTP... Ele chega aqui já CONFERIDO (getClaims checa a assinatura), então não dá para forjar.
// Regra da tela: só uma sessão criada por código enviado ao e-mail com menos de 15 min troca a senha sem digitar a atual
// (quem esqueceu a senha não tem como digitá-la). O nosso link de recuperação passa pelo `verifyOtp` (token_hash), e o Auth
// grava o método como `otp`, não `recovery` (medido no Auth local em 2026-12-11); aceitamos os dois. São também os dois que
// o próprio Auth dispensa da senha atual (`require_current_password`). Quem tem uma sessão assim provou ter acesso ao e-mail.
// Formato estranho = "não" (pede a atual): na dúvida, a opção mais segura.

/** 15 min, em segundos (o `timestamp` do amr é em segundos). */
export const JANELA_RECUPERACAO_S = 15 * 60;

export function recuperacaoRecente(amr: unknown, agoraMs: number): boolean {
  if (!Array.isArray(amr)) return false;
  const agora = agoraMs / 1000;
  return amr.some((item) => {
    if (typeof item !== 'object' || item === null) return false;
    const { method, timestamp } = item as { method?: unknown; timestamp?: unknown };
    if ((method !== 'recovery' && method !== 'otp') || typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return false;
    const idade = agora - timestamp;
    // Futuro (relógio adiantado ou claim estranho) também não vale.
    return idade >= 0 && idade < JANELA_RECUPERACAO_S;
  });
}

/**
 * A sessão tem 24 h ou mais? (Fase 3.1, plano 10, D8 da 022.) Com `secure_password_change` ligado, o Auth só troca a senha de
 * uma sessão com mais de 24 h se vier junto o código de reautenticação (`nonce`), que ele manda ao e-mail pelo
 * `reauthenticate()`. A tela usa esta conta para mostrar o passo do código ANTES de a dona digitar tudo e levar um "não".
 *
 * A idade vem do horário MAIS ANTIGO do `amr`: é o do login que criou a sessão (o TOTP entra depois, no mesmo login). O Auth
 * olha o horário de criação da sessão no banco, que pode diferir por segundos; se a conta daqui errar, o Auth responde
 * `reauthentication_needed` e a tela cai no mesmo passo. Formato estranho (lista vazia, item sem horário, horário no futuro)
 * = "sim": mostrar o passo do código sem precisar só custa um e-mail; esconder custaria a troca.
 */
export const JANELA_REAUTENTICACAO_S = 24 * 3600;

export function precisaDeReautenticacao(amr: unknown, agoraMs: number): boolean {
  if (!Array.isArray(amr) || amr.length === 0) return true;
  const agora = agoraMs / 1000;
  let maisAntigo = Number.POSITIVE_INFINITY;
  for (const item of amr) {
    if (typeof item !== 'object' || item === null) return true;
    const { timestamp } = item as { timestamp?: unknown };
    if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp > agora) return true;
    maisAntigo = Math.min(maisAntigo, timestamp);
  }
  return agora - maisAntigo >= JANELA_REAUTENTICACAO_S;
}
