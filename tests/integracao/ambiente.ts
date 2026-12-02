// Ambiente dos testes de integração: o Supabase LOCAL de verdade (Docker), sem mock.
//
// Por que as chaves não estão escritas aqui: elas são lidas em tempo de execução do `supabase status`.
// Assim nenhum arquivo do repositório carrega chave (nem as padrão públicas do Supabase local), e o
// gitleaks não tem o que acusar. No CI, o mesmo comando roda depois do `supabase start`.
//
// Trava de segurança: estes testes usam a chave service_role (que ignora o RLS) para preparar e conferir
// dados. Por isso o módulo se RECUSA a rodar se a URL não for o localhost: um teste mal configurado
// nunca pode apontar para um banco de produção.
import { execFileSync } from 'node:child_process';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

export interface Ambiente {
  url: string;
  anonKey: string;
  serviceRoleKey: string;
}

let cache: Ambiente | undefined;

export function urlEhLocal(url: string): boolean {
  const { hostname } = new URL(url);
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]';
}

export function ambienteLocal(): Ambiente {
  if (cache) return cache;
  const saida = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'], // stderr traz avisos de versão do CLI; não interessa aqui
  });
  const status = JSON.parse(saida) as Record<string, string>;
  const ambiente = {
    url: status.API_URL,
    anonKey: status.ANON_KEY,
    serviceRoleKey: status.SERVICE_ROLE_KEY,
  };
  if (!ambiente.url || !ambiente.anonKey || !ambiente.serviceRoleKey) {
    throw new Error('`supabase status` não trouxe API_URL/ANON_KEY/SERVICE_ROLE_KEY. O Supabase local está rodando?');
  }
  if (!urlEhLocal(ambiente.url)) {
    throw new Error(`Recusado: os testes de integração só rodam contra o Supabase local (URL recebida não é localhost).`);
  }
  cache = ambiente;
  return ambiente;
}

// Cliente sem sessão persistida: cada teste controla a própria sessão, nada vai para disco.
const opcoes = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } };

export function clienteAnon(): SupabaseClient {
  const { url, anonKey } = ambienteLocal();
  return createClient(url, anonKey, opcoes);
}

/** Cliente com service_role: SÓ para preparar e conferir dados no teste. Ignora o RLS. */
export function clienteAdmin(): SupabaseClient {
  const { url, serviceRoleKey } = ambienteLocal();
  return createClient(url, serviceRoleKey, opcoes);
}
