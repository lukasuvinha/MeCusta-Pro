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
let statusCache: Record<string, string> | undefined;

export function urlEhLocal(url: string): boolean {
  const { hostname } = new URL(url);
  return hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '::1' || hostname === '[::1]';
}

/**
 * Saída inteira do `supabase status` (URL, chaves, segredo do JWT). Existe para testes que procuram VAZAMENTO desses
 * valores (ex.: no JavaScript enviado ao navegador): eles precisam saber todos, não só os três de ambienteLocal().
 * Os valores nunca são impressos nem entram em mensagem de erro.
 */
export function statusLocal(): Record<string, string> {
  if (statusCache) return statusCache;
  const saida = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'], // stderr traz avisos de versão do CLI; não interessa aqui
  });
  statusCache = JSON.parse(saida) as Record<string, string>;
  return statusCache;
}

export function ambienteLocal(): Ambiente {
  if (cache) return cache;
  const status = statusLocal();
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

/**
 * Token de CAPTCHA dos testes. O Auth local confere o token com o segredo de TESTE da Cloudflare ("sempre passa"), que
 * aceita qualquer texto NÃO vazio: por isso este valor é só um exemplo, não uma credencial. Desde o plano 03-04 o Auth
 * exige o campo em TODO login (`[auth.captcha]` no config.toml), então todo `signInWithPassword` dos testes passa por
 * `loginDeTeste`. Sem ele o Auth responde `captcha_failed`.
 */
export const TOKEN_CAPTCHA_DE_TESTE = 'XXXX.DUMMY.TOKEN.XXXX';

/** Login por e-mail e senha com o token de CAPTCHA de teste (ver TOKEN_CAPTCHA_DE_TESTE). */
export function loginDeTeste(cliente: SupabaseClient, email: string, senha: string) {
  return cliente.auth.signInWithPassword({ email, password: senha, options: { captchaToken: TOKEN_CAPTCHA_DE_TESTE } });
}

/** Um passo de limpeza: o que ele apaga (para a mensagem de erro) e a chamada, que só roda na vez dela. */
export type PassoDeLimpeza = [oQue: string, executar: () => PromiseLike<{ error: unknown }>];

/**
 * Limpeza de teste que FALHA se algum passo falhar (IN-02 da revisão da Fase 2.1).
 *
 * Por quê: o supabase-js não lança exceção quando um delete é recusado, só devolve `{ error }`. Um afterAll
 * que ignora esse `error` deixa resíduo no banco em silêncio, e a falha aparece depois, em outro teste
 * (por exemplo, a contagem de 14 ingredientes da A), com uma mensagem que não aponta a causa.
 *
 * Os passos rodam na ordem dada (filhos antes dos pais, por causa das FKs com RESTRICT). Todos são
 * tentados mesmo depois de uma falha, para um passo quebrado não impedir os outros de limpar; no fim, se
 * algum falhou, o erro lista todos. Entradas `null` (passo que não se aplica) são ignoradas.
 */
export async function limpar(passos: (PassoDeLimpeza | null)[]): Promise<void> {
  const falhas: string[] = [];
  for (const passo of passos) {
    if (!passo) continue;
    const [oQue, executar] = passo;
    try {
      const { error } = await executar();
      if (error) falhas.push(`${oQue}: ${(error as { message?: string }).message ?? String(error)}`);
    } catch (e) {
      falhas.push(`${oQue}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  if (falhas.length > 0) {
    throw new Error(`Limpeza do teste falhou (ficou resíduo no banco local): ${falhas.join(' | ')}`);
  }
}
