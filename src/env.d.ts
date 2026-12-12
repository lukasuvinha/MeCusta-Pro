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
    /**
     * Prova de origem das RPCs login_* (Fase 3.1, F1 da auditoria 019): o banco só atende quem apresenta este segredo, que ele
     * confere contra o Vault (`login_prova_worker`). O MESMO valor nos dois lados. Só o servidor; nunca no navegador nem em log.
     */
    LOGIN_PROVA_SEGREDO: string;
    /** Para onde vai o alerta imediato de conta no teto de tentativas (plano 03-05). SEGREDO: só variável de ambiente, nunca em arquivo versionado. */
    ADMIN_ALERT_EMAIL?: string;
    /** Caixa de e-mail de DESENVOLVIMENTO (Mailpit, só local). Ausente na nuvem: o enviador do provedor real entra no 03-09. */
    MAILPIT_URL?: string;
    /**
     * Base do serviço de senhas vazadas (k-anonimato, Fase 3.1 F12). Ausente = o serviço oficial. No local e nos testes aponta
     * para um servidor falso (scripts/gerar-dev-vars.mjs), para nenhuma senha de teste nem prefixo sair da máquina.
     */
    SENHA_VAZADA_URL?: string;
    /** Bindings de rate limit do Worker (wrangler.jsonc, `ratelimits`): limite por IP em níveis (limite-ip.ts). IPv4 /32 e IPv6 /64. */
    LIMITE_LOGIN: import('./lib/seguranca/limite-ip').Limitador;
    /** IPv6 /56, 60 por minuto (Fase 3.1, plano 09). */
    LIMITE_IP_56: import('./lib/seguranca/limite-ip').Limitador;
    /** IPv6 /48, 200 por minuto (Fase 3.1, plano 09). */
    LIMITE_IP_48: import('./lib/seguranca/limite-ip').Limitador;
    /** IPv4 /24, 60 por minuto (Fase 3.1, plano 09). */
    LIMITE_IPV4_24: import('./lib/seguranca/limite-ip').Limitador;
  }
}

declare namespace App {
  interface Locals {
    /** Identidade conferida pelo middleware (assinatura do JWT verificada). Ausente = sem sessão. */
    usuario?: { id: string; email: string | null };
    /** Nível de garantia da sessão (claim `aal` do JWT já conferido): aal1 = só senha; aal2 = senha + código do app autenticador (plano 03-06). */
    nivel?: 'aal1' | 'aal2';
    /** Cliente do Supabase DESTA requisição (carrega o token da dona; o RLS enxerga quem ela é). */
    supabase: import('@supabase/supabase-js').SupabaseClient;
  }
}
