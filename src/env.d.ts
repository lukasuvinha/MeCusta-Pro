// Tipos do ambiente do Worker. As variáveis chegam por `cloudflare:workers` (.dev.vars local, `wrangler secret` na
// nuvem). Quando o `wrangler types` for adotado, este arquivo passa a ser gerado.
declare namespace Cloudflare {
  interface Env {
    SUPABASE_URL: string;
    SUPABASE_ANON_KEY: string;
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
