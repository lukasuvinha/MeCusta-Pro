// Constantes do Cloudflare Turnstile (o CAPTCHA), num lugar só para a CSP e a tela de entrada concordarem.
// A chave do SITE (pública) vem do ambiente (TURNSTILE_SITE_KEY); o SEGREDO não passa pelo app: quem confere o token é o
// Auth do Supabase (`[auth.captcha]` do config.toml).

/** Única origem externa que a tela de entrada pode carregar (script do widget e o iframe do desafio). */
export const ORIGEM_DO_TURNSTILE = 'https://challenges.cloudflare.com';
export const SCRIPT_DO_TURNSTILE = `${ORIGEM_DO_TURNSTILE}/turnstile/v0/api.js`;

/** Nome do campo que o widget acrescenta sozinho ao formulário (padrão do Turnstile). */
export const CAMPO_DO_TOKEN = 'cf-turnstile-response';

/**
 * O token tem até 2048 caracteres e só usa letras, números, ponto, hífen e sublinhado. Quem manda outra coisa (vazio,
 * texto gigante, lixo) nem chega ao Auth: é recusado aqui, sem gastar uma ida ao Auth.
 */
export function tokenDeCaptchaValido(valor: string): boolean {
  return /^[A-Za-z0-9._-]{1,2048}$/.test(valor);
}
