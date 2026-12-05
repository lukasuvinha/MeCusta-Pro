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
export function politicaCsp({ turnstile = false }: { turnstile?: boolean } = {}): string {
  return [
    "default-src 'none'",
    turnstile ? `script-src 'self' ${ORIGEM_DO_TURNSTILE}` : "script-src 'self'",
    "style-src 'self'",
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

export function cabecalhosDeSeguranca({ https, turnstile = false }: { https: boolean; turnstile?: boolean }): Record<string, string> {
  const cabecalhos: Record<string, string> = {
    'Content-Security-Policy': politicaCsp({ turnstile }),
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
