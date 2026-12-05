// Cliente do Supabase para o SERVIDOR (Worker). É o único lugar do app que fala com o Supabase (B1): o navegador
// recebe HTML e envia formulários; nunca recebe a URL nem a chave do Supabase.
//
// Um cliente por requisição: ele carrega os cookies DAQUELA requisição (a sessão da dona). Reusar um cliente entre
// requisições misturaria sessões de pessoas diferentes.
//
// URL e chave vêm de variáveis do Worker (`cloudflare:workers`): em desenvolvimento, do `.dev.vars` (gitignored,
// gerado por scripts/gerar-dev-vars.mjs); na nuvem, de `wrangler secret put`/painel. Nunca com prefixo PUBLIC_, que o
// Astro embutiria no JavaScript enviado ao navegador.
//
// Só a chave `anon` (pública por definição, protegida pelo RLS) entra aqui. A service_role NUNCA entra no app.
import { createServerClient, parseCookieHeader } from '@supabase/ssr';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AstroCookies } from 'astro';
import { env } from 'cloudflare:workers';
import { opcoesDoCookie } from './cookies';

export function criarClienteDeServidor(request: Request, cookies: AstroCookies): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    throw new Error('SUPABASE_URL/SUPABASE_ANON_KEY ausentes no ambiente do Worker (.dev.vars em desenvolvimento).');
  }
  const opcoes = opcoesDoCookie(new URL(request.url));
  return createServerClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    // Os mesmos atributos valem para gravar e para apagar o cookie (o navegador só apaga o cookie se Path/Domain baterem).
    cookieOptions: opcoes,
    cookies: {
      // Lê todos os cookies da requisição (o supabase junta os pedaços .0, .1... da sessão).
      getAll: () => parseCookieHeader(request.headers.get('cookie') ?? '').map((c) => ({ name: c.name, value: c.value ?? '' })),
      // Grava os cookies novos ou renovados na resposta. Sempre com as NOSSAS opções (HttpOnly etc.), não com as que a
      // biblioteca sugeriu: o valor delas é o mesmo, mas aqui não confiamos que um default futuro continue seguro.
      setAll: (lista) => {
        for (const { name, value, options } of lista) {
          cookies.set(name, value, { ...options, ...opcoes });
        }
      },
    },
  });
}

/**
 * Cliente ANÔNIMO, sem cookies nem sessão: para as chamadas que acontecem ANTES do login (contador de falhas).
 * Por que não usar o cliente da requisição: se a visitante chega com um cookie de sessão velho ou adulterado, o cliente
 * tentaria usá-lo (ou renová-lo) e a chamada anônima falharia por um motivo que não tem nada a ver com o contador.
 * Mesma chave `anon` (pública); quem protege é o `grant` da função no banco.
 */
export function criarClienteAnonimo(): SupabaseClient {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY) {
    throw new Error('SUPABASE_URL/SUPABASE_ANON_KEY ausentes no ambiente do Worker (.dev.vars em desenvolvimento).');
  }
  return createClient(env.SUPABASE_URL, env.SUPABASE_ANON_KEY, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
