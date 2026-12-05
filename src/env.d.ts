// Tipos do ambiente do Worker. As variáveis chegam por `cloudflare:workers` (.dev.vars local, `wrangler secret` na
// nuvem). Quando o `wrangler types` for adotado, este arquivo passa a ser gerado.
declare namespace Cloudflare {
  interface Env {
    SUPABASE_URL: string;
    SUPABASE_ANON_KEY: string;
    /** Chave do SITE do Turnstile (pública por natureza: vai no HTML). O segredo fica só no Auth do Supabase. */
    TURNSTILE_SITE_KEY: string;
    /** Segredo do HMAC de e-mail e IP do contador de login. Só o servidor; nunca no banco nem no navegador. */
    LOGIN_HMAC_SEGREDO: string;
    /** Binding de rate limit do Worker (wrangler.jsonc, `ratelimits`): limite por IP no POST de /entrar. */
    LIMITE_LOGIN: { limit(opcoes: { key: string }): Promise<{ success: boolean }> };
  }
}

declare namespace App {
  interface Locals {
    /** Identidade conferida pelo middleware (assinatura do JWT verificada). Ausente = sem sessão. */
    usuario?: { id: string; email: string | null };
    /** Cliente do Supabase DESTA requisição (carrega o token da dona; o RLS enxerga quem ela é). */
    supabase: import('@supabase/supabase-js').SupabaseClient;
  }
}
