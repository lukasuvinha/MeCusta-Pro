// Opções do cookie que guarda a sessão da dona. Arquivo separado do cliente (servidor.ts) para poder ser testado
// sem o runtime da Cloudflare: é uma função pura.
//
// Por que cada atributo (conceitos de cookie para estudar):
//   HttpOnly  o JavaScript da página NÃO enxerga o cookie (document.cookie não o lista). Se um XSS acontecer, o
//             atacante não consegue roubar a sessão. O exemplo oficial do Supabase deixa o cookie legível porque o
//             navegador também fala com o Supabase; aqui ele nunca fala (B1), então não precisa ler.
//   SameSite=Lax  o navegador só manda o cookie em navegação de topo (clicar num link) vinda de outro site, nunca em
//             POST, imagem ou iframe de outro site. É a primeira barreira contra CSRF (a segunda é conferir a Origin).
//   Secure    o navegador só manda o cookie por HTTPS. Fica desligado só no localhost, onde o desenvolvimento usa http.
//   Path=/    vale para o app todo.
export interface OpcoesDoCookie {
  httpOnly: true;
  sameSite: 'lax';
  secure: boolean;
  path: '/';
}

const HOSTS_LOCAIS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Decide pelo HOST da requisição (e não pelo esquema http/https): "fora do localhost, sempre Secure". Se a decisão
 * dependesse do esquema, uma requisição que chegasse ao Worker como http (um proxy mal configurado, por exemplo)
 * criaria um cookie sem Secure em produção.
 */
export function opcoesDoCookie(url: URL): OpcoesDoCookie {
  return { httpOnly: true, sameSite: 'lax', secure: !HOSTS_LOCAIS.has(url.hostname), path: '/' };
}
