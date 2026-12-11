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
