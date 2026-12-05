import { ORIGEM_DO_TURNSTILE } from './turnstile';

// Cabeçalhos de segurança de TODA resposta do app (aplicados no middleware).
//
// Content-Security-Policy (CSP): a lista do que a página pode carregar. Se um XSS conseguir injetar um <script>, o
// navegador o recusa por não estar na lista. Cada diretiva:
//   default-src 'none'   começa proibindo tudo; só o que está listado abaixo é permitido;
//   script-src 'self'    JavaScript só de arquivos do próprio app (sem <script> inline, sem eval);
//   style-src 'self'     CSS só de arquivos do próprio app (o build não embute CSS na página);
//   img-src 'self' data: imagens do app e ícones embutidos (data:);
//   font-src 'self'      fontes hospedadas no app (nada do Google Fonts);
//   connect-src 'self'   fetch/XHR só para o próprio app: o navegador NUNCA fala com o Supabase (B1);
//   form-action 'self'   formulários só enviam para o próprio app (um formulário injetado não leva a senha para fora);
//   base-uri 'none'      <base href> não pode redirecionar os links relativos;
//   object-src 'none'    sem <object>/<embed> (plugins);
//   frame-ancestors 'none'  ninguém pode embutir o app num <iframe> (clickjacking: enganar a dona para clicar escondido).
// Os próximos planos acrescentam o que precisarem, sempre aqui, com o motivo.
//
// Turnstile (plano 03-04): SÓ a tela de entrada carrega o CAPTCHA da Cloudflare, então só ela recebe duas permissões a
// mais, ambas para um único domínio e sem 'unsafe-inline' nem 'unsafe-eval':
//   script-src ... https://challenges.cloudflare.com   o script do widget (api.js), que é arquivo externo;
//   frame-src  https://challenges.cloudflare.com       o desafio roda num <iframe> da Cloudflare.
// O widget é montado pelo próprio script (atributos data-* numa <div>), sem ilha Svelte e sem <script> ou <style> inline
// nossos: por isso não é preciso hash nem nonce. Toda outra página segue com a política estrita.
//
// Ilhas Svelte (plano 03-07): uma ilha `client:load` faz o Astro escrever na página um <script> (o elemento <astro-island> e
// o carregador da ilha) e um <style> inline. Com `script-src 'self'` e `style-src 'self'` o navegador os bloqueia e a ilha
// nunca "acorda". A saída é o HASH: a impressão digital (SHA-256) do conteúdo EXATO de cada bloco. O navegador só executa o
// bloco inline cujo hash está na lista; um <script> injetado por um XSS tem outro conteúdo, outro hash, e continua
// bloqueado. 'unsafe-inline' liberaria qualquer bloco (inclusive o do atacante) e por isso NUNCA entra.
// Quem calcula os hashes é o próprio Astro no build (`security.csp` no astro.config.mjs); o middleware os lê do cabeçalho que
// o Astro devolve (hashesDaCspDoAstro) e os acrescenta a ESTA política, que segue sendo a única fonte da CSP do app.
export interface HashesCsp {
  script: readonly string[];
  style: readonly string[];
}

// Um hash de CSP bem formado: sha256, 43 caracteres base64 e um "=" (32 bytes), entre aspas simples.
const HASH_SHA256 = /^'sha256-[A-Za-z0-9+/]{43}='$/;

/** Fica só com o que é hash bem formado e tira os repetidos: nada mais passa por aqui (nem 'unsafe-inline', nem URL). */
function soHashes(valores: readonly string[]): string[] {
  return [...new Set(valores.map((v) => (v.startsWith("'") ? v : `'${v}'`)).filter((v) => HASH_SHA256.test(v)))];
}

/**
 * Lê a CSP que o Astro montou (cabeçalho Content-Security-Policy da resposta da página) e devolve SÓ os hashes de
 * `script-src` e `style-src`. Fontes (`'self'`, URLs, `'unsafe-*'`) e qualquer outra diretiva são ignoradas de propósito:
 * o Astro decide os hashes, o app decide o resto.
 */
export function hashesDaCspDoAstro(cabecalho: string | null | undefined): { script: string[]; style: string[] } {
  const resultado = { script: [] as string[], style: [] as string[] };
  for (const diretiva of (cabecalho ?? '').split(';')) {
    const [nome, ...valores] = diretiva.trim().split(/\s+/);
    if (nome === 'script-src') resultado.script.push(...soHashes(valores));
    else if (nome === 'style-src') resultado.style.push(...soHashes(valores));
  }
  // Devolve sem as aspas (é o formato do `hashes` de politicaCsp, que as recoloca).
  const semAspas = (hs: string[]) => soHashes(hs).map((h) => h.slice(1, -1));
  return { script: semAspas(resultado.script), style: semAspas(resultado.style) };
}

export function politicaCsp({ turnstile = false, hashes }: { turnstile?: boolean; hashes?: HashesCsp } = {}): string {
  const hashesScript = soHashes(hashes?.script ?? []);
  const hashesEstilo = soHashes(hashes?.style ?? []);
  return [
    "default-src 'none'",
    ['script-src', "'self'", ...(turnstile ? [ORIGEM_DO_TURNSTILE] : []), ...hashesScript].join(' '),
    ['style-src', "'self'", ...hashesEstilo].join(' '),
    "img-src 'self' data:",
    "font-src 'self'",
    "connect-src 'self'",
    "form-action 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    ...(turnstile ? [`frame-src ${ORIGEM_DO_TURNSTILE}`] : []),
  ].join('; ');
}

export function cabecalhosDeSeguranca({
  https,
  turnstile = false,
  hashes,
}: {
  https: boolean;
  turnstile?: boolean;
  hashes?: HashesCsp;
}): Record<string, string> {
  const cabecalhos: Record<string, string> = {
    'Content-Security-Policy': politicaCsp({ turnstile, hashes }),
    // O navegador não "adivinha" o tipo do arquivo: um upload de texto não vira script.
    'X-Content-Type-Options': 'nosniff',
    // Ao seguir um link para outro site, manda só o domínio (sem caminho nem parâmetros) como "de onde vim".
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    // O app não usa câmera, microfone, localização, pagamento nem USB: desliga para qualquer código injetado.
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    // Igual ao frame-ancestors, para navegadores antigos que só entendem este.
    'X-Frame-Options': 'DENY',
    // Isola a janela do app de janelas abertas por outros sites (ataques de canal lateral e window.opener).
    'Cross-Origin-Opener-Policy': 'same-origin',
  };
  // HSTS: depois da 1ª visita por HTTPS, o navegador se recusa a falar com o domínio por HTTP durante 1 ano. Só em
  // HTTPS: em http://localhost o cabeçalho seria ignorado, e vale não prender o navegador do desenvolvedor.
  if (https) cabecalhos['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  return cabecalhos;
}
