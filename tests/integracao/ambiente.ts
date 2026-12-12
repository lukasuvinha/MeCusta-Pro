// Ambiente dos testes de integração: o Supabase LOCAL de verdade (Docker), sem mock.
//
// Por que as chaves não estão escritas aqui: elas são lidas em tempo de execução do `supabase status`.
// Assim nenhum arquivo do repositório carrega chave (nem as padrão públicas do Supabase local), e o
// gitleaks não tem o que acusar. No CI, o mesmo comando roda depois do `supabase start`.
//
// Trava de segurança: estes testes usam a chave service_role (que ignora o RLS) para preparar e conferir
// dados. Por isso o módulo se RECUSA a rodar se a URL não for o localhost: um teste mal configurado
// nunca pode apontar para um banco de produção.
import { execFile, execFileSync } from 'node:child_process';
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

/**
 * SQL direto no banco LOCAL, pelo `supabase db query` (alvo local por padrão; nunca `--remote`), com o SQL pela entrada
 * padrão. Só para preparar estado que a API não alcança (o schema `interno`) e só em teste: recusa se o stack não for o
 * local (ambienteLocal confere a URL). UM comando SQL por chamada (o `db query` não aceita vários).
 */
export function sqlLocal(sql: string): void {
  ambienteLocal();
  execFileSync('npx', ['supabase', 'db', 'query'], { input: sql, stdio: ['pipe', 'ignore', 'pipe'], timeout: 60_000 });
}

/**
 * O mesmo que `sqlLocal`, sem travar o Node: para comandos DEMORADOS (inserir milhares de linhas) entre pedidos ao app.
 * Por quê: `execFileSync` trava o event loop durante o comando inteiro. Nesse tempo o servidor do app fecha a conexão
 * keep-alive ociosa, o `fetch` não fica sabendo (não processa eventos) e reaproveita o socket morto no pedido seguinte:
 * "fetch failed / other side closed". Era a instabilidade do teste do teto global (03.1-07 e 03.1-08).
 */
export function sqlLocalSemTravar(sql: string): Promise<void> {
  ambienteLocal();
  return new Promise((ok, falhou) => {
    const filho = execFile('npx', ['supabase', 'db', 'query'], { timeout: 120_000 }, (erro) => (erro ? falhou(erro) : ok()));
    filho.stdin?.end(sql);
  });
}

/**
 * Quantas linhas do contador de login (`interno.tentativa_login`) existem para estes hashes, opcionalmente só de um tipo.
 * Só no banco LOCAL, pelo CLI (a API não enxerga `interno`). Os hashes passam por uma allowlist de hex antes de entrar no
 * SQL: nada que venha do teste vira código.
 */
export function linhasDoContador(hashes: string[], tipo?: 'email' | 'ip'): number {
  ambienteLocal();
  const lista = hashes.map((h) => `'${h.replace(/[^0-9a-f]/g, '')}'`).join(',');
  const filtroTipo = tipo === undefined ? '' : ` and chave_tipo = '${tipo === 'email' ? 'email' : 'ip'}'`;
  const saida = execFileSync('npx', ['supabase', 'db', 'query', '--output-format', 'json'], {
    input: `select count(*)::int as n from interno.tentativa_login where chave_hash in (${lista})${filtroTipo};`,
    stdio: ['pipe', 'pipe', 'pipe'], timeout: 60_000,
  }).toString();
  // O formato do JSON depende de QUEM roda o CLI: sob um agente de IA (variáveis AI_AGENT/CLAUDECODE) ele embrulha o
  // resultado em `{ boundary, rows, warning }`; no CI e no terminal comum devolve o array puro. Aceita os dois (o CI do
  // 03.1-08 caiu aqui porque o helper só conhecia o formato do agente).
  const lido = JSON.parse(saida) as { n: number }[] | { rows: { n: number }[] };
  const n = (Array.isArray(lido) ? lido : lido.rows)?.[0]?.n;
  if (typeof n !== 'number') throw new Error('contagem de linhas sem resposta');
  return n;
}

/**
 * Zera o agrupamento por hora dos alertas ao administrador (F8, Fase 3.1): sem isso, o 2º teste que espera um alerta na
 * mesma hora não receberia e-mail (o agrupamento é GLOBAL e dura entre execuções). Só os registros do agrupamento; as
 * marcas de "já avisei esta conta" (24 h) ficam.
 */
export function zerarAgrupamentoDeAlertas(): void {
  // UM comando só: o `supabase db query` recusa vários (prepared statement). A CTE com `delete` apaga as duas tabelas juntas.
  sqlLocal('with envios as (delete from interno.alerta_admin_envio) delete from interno.alerta_admin_evento;');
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

// -------------------------------------------------------------------------------------------------------------------
// Mailpit: a caixa de e-mail FALSA do Supabase local (`[local_smtp]` do config.toml, plano 03-05)
// -------------------------------------------------------------------------------------------------------------------
// O Auth (SMTP) e o app (API HTTP de envio, plano 03-05) entregam tudo ao Mailpit; nada sai de verdade. Os testes leem
// o que chegou pela API HTTP dele (/api/v1). Como a caixa é compartilhada entre todos os testes (e dura entre execuções),
// TODO teste usa um destinatário único (e-mail aleatório em @exemplo.test) e só olha as mensagens PARA ele: nunca conta
// "todas as mensagens da caixa". Mesma trava do restante deste arquivo: só fala com o localhost.

/** Endereço da API do Mailpit, lido do `supabase status` (MAILPIT_URL). Recusa o que não for localhost. */
export function mailpitLocal(): string {
  const url = statusLocal().MAILPIT_URL;
  if (!url) {
    throw new Error('`supabase status` não trouxe MAILPIT_URL: o [local_smtp] está ligado e o stack foi reiniciado (stop/start)?');
  }
  if (!urlEhLocal(url)) throw new Error('Recusado: o Mailpit dos testes só pode ser o do localhost.');
  return url.replace(/\/$/, '');
}

export interface EmailRecebido {
  id: string;
  para: string[];
  assunto: string;
  texto: string;
  html: string;
}

const consultaPara = (destinatario: string) => `to:"${destinatario.replace(/"/g, '')}"`;

/** Mensagens que chegaram PARA este endereço (mais novas primeiro), já com texto e HTML. */
export async function emailsPara(destinatario: string): Promise<EmailRecebido[]> {
  const base = mailpitLocal();
  const lista = await fetch(`${base}/api/v1/search?query=${encodeURIComponent(consultaPara(destinatario))}&limit=50`);
  if (!lista.ok) throw new Error(`Mailpit: busca respondeu ${lista.status}`);
  const { messages } = (await lista.json()) as { messages: { ID: string }[] };
  const completos: EmailRecebido[] = [];
  for (const { ID } of messages) {
    const r = await fetch(`${base}/api/v1/message/${ID}`);
    if (!r.ok) throw new Error(`Mailpit: mensagem respondeu ${r.status}`);
    const m = (await r.json()) as { To: { Address: string }[]; Subject: string; Text: string; HTML: string };
    completos.push({ id: ID, para: m.To.map((t) => t.Address), assunto: m.Subject, texto: m.Text, html: m.HTML });
  }
  return completos;
}

/** Espera chegarem pelo menos `quantidade` mensagens para o endereço (falha com mensagem clara se estourar o prazo). */
export async function esperarEmailsPara(destinatario: string, { quantidade = 1, ateMs = 15_000 } = {}): Promise<EmailRecebido[]> {
  const limite = Date.now() + ateMs;
  for (;;) {
    const recebidos = await emailsPara(destinatario);
    if (recebidos.length >= quantidade) return recebidos;
    if (Date.now() > limite) throw new Error(`Mailpit: esperava ${quantidade} e-mail(s) para o destinatário do teste e chegaram ${recebidos.length}.`);
    await new Promise((ok) => setTimeout(ok, 200));
  }
}

/** Apaga as mensagens PARA este endereço (limpeza do teste; não toca nas dos outros). */
export async function apagarEmailsPara(destinatario: string): Promise<void> {
  const r = await fetch(`${mailpitLocal()}/api/v1/search?query=${encodeURIComponent(consultaPara(destinatario))}`, { method: 'DELETE' });
  if (!r.ok) throw new Error(`Mailpit: apagar respondeu ${r.status}`);
}

/** O 1º link do HTML do e-mail (href), com `&amp;` desfeito: o que a dona clicaria. */
export function primeiroLinkDoEmail(email: EmailRecebido): string {
  const href = /href="([^"]+)"/.exec(email.html)?.[1];
  if (!href) throw new Error('O e-mail não tem nenhum link.');
  return href.replace(/&amp;/g, '&');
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
