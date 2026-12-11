// Middleware: roda ANTES de toda página e endpoint, a cada requisição. Aqui moram as quatro regras que valem para o app
// inteiro, para nenhuma página precisar lembrar delas:
//   1. CSRF: pedido que altera estado só vale se vier do próprio app (origem.ts);
//   2. identidade: o token da sessão é CONFERIDO (getClaims verifica a assinatura do JWT) e, se o access token venceu,
//      renovado com o refresh token do cookie, sem pedir login (B4);
//   3. porta: sem sessão, toda rota que não esteja na lista fechada de públicas manda para /entrar;
//   3b. segundo fator (plano 03-06): quem ativou o app autenticador e ainda só digitou a senha (sessão aal1) só abre
//      /entrar/verificar e /sair, até digitar o código;
//   4. cabeçalhos de segurança em toda resposta, inclusive redirecionamentos e erros.
import { defineMiddleware } from 'astro:middleware';
import { cabecalhosDeSeguranca, hashesDaCspDoAstro } from './lib/seguranca/cabecalhos';
import { origemPermitida } from './lib/seguranca/origem';
import { caminhoDeVoltaSeguro } from './lib/seguranca/volta';
import { precisaDoSegundoFator } from './lib/supabase/mfa';
import { criarClienteDeServidor } from './lib/supabase/servidor';

// Lista FECHADA: só estas rotas abrem sem sessão. Rota nova nasce protegida; para torná-la pública, escreva-a aqui
// (e o teste de rotas protegidas mostra se alguma sobrou aberta). Plano 03-05: /esqueci-a-senha (pedir o link) e
// /auth/confirmar (o link do e-mail, que CRIA a sessão) abrem sem sessão por natureza. /redefinir-senha NÃO está aqui de
// propósito: só abre com a sessão que o link criou.
const ROTAS_PUBLICAS = new Set(['/entrar', '/esqueci-a-senha', '/auth/confirmar']);
// Com TOTP ativado e a sessão ainda em aal1 (só a senha), estas são as ÚNICAS rotas com sessão que abrem: digitar o código e sair.
// Lista fechada também: rota nova nasce BLOQUEADA para quem não completou o segundo fator. As rotas públicas (acima) não
// guardam dado nenhum e seguem abertas.
const ROTAS_COM_AAL1 = new Set(['/entrar/verificar', '/sair']);
const METODOS_QUE_NAO_ALTERAM = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Tira a barra final: "/entrar/" e "/entrar" são a mesma página para o Astro, e têm que ser a mesma para a porta. */
function normalizar(caminho: string): string {
  return caminho.length > 1 ? caminho.replace(/\/+$/, '') || '/' : caminho;
}

/**
 * Só as telas que carregam o CAPTCHA da Cloudflare recebem a CSP com o domínio do Turnstile: a de entrada e a de "esqueci
 * minha senha" (o Auth exige o token também em /recover). Toda outra página segue com a política estrita.
 */
function recebeTurnstile(caminho: string): boolean {
  return caminho === '/entrar' || caminho === '/esqueci-a-senha';
}

function comCabecalhos(resposta: Response, https: boolean, turnstile: boolean): Response {
  // Ilhas Svelte (03-07): com `security.csp` ligado, o Astro devolve a CSP dele com os HASHES dos <script>/<style> inline que
  // ele mesmo escreve na página (hidratação da ilha). Só os hashes bem formados passam para a NOSSA política abaixo, que
  // continua a única CSP da resposta, sem 'unsafe-inline'. Respostas que não vêm do Astro (redirecionamento, 403) não têm
  // cabeçalho e ficam com a política estrita de sempre.
  const hashes = hashesDaCspDoAstro(resposta.headers.get('content-security-policy'));
  let alvo = resposta;
  try {
    alvo.headers.set('X-Content-Type-Options', 'nosniff'); // sonda: lança se os cabeçalhos forem imutáveis
  } catch {
    alvo = new Response(resposta.body, resposta); // resposta vinda de fetch(): cópia com cabeçalhos editáveis
  }
  for (const [nome, valor] of Object.entries(cabecalhosDeSeguranca({ https, turnstile, hashes }))) alvo.headers.set(nome, valor);
  // Página com dado da usuária não pode ficar no cache do navegador: depois do logout, o botão "voltar" mostraria a
  // página antiga. Só HTML; arquivos estáticos (CSS, fontes) seguem com o cache do build.
  if ((alvo.headers.get('content-type') ?? '').includes('text/html') && !alvo.headers.has('cache-control')) {
    alvo.headers.set('Cache-Control', 'private, no-store');
  }
  return alvo;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { request, url, cookies, locals } = context;
  const https = url.protocol === 'https:';
  const turnstile = recebeTurnstile(normalizar(url.pathname));

  // 1. CSRF
  if (!METODOS_QUE_NAO_ALTERAM.has(request.method) && !origemPermitida(request, url)) {
    return comCabecalhos(
      new Response('Pedido recusado: a origem não é a deste app.', {
        status: 403,
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      }),
      https,
      turnstile,
    );
  }

  // 2. identidade. Um cliente por requisição; as páginas usam este mesmo (locals.supabase) com o token da dona.
  const supabase = criarClienteDeServidor(request, cookies);
  locals.supabase = supabase;
  // getClaims() confere a ASSINATURA do JWT (getSession() só lê o cookie e NÃO prova nada: nunca autorizar com ele).
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (claims && typeof claims.sub === 'string') {
    locals.usuario = { id: claims.sub, email: typeof claims.email === 'string' ? claims.email : null };
    // `aal` vem do JWT JÁ CONFERIDO (getClaims). Ausente ou estranho conta como aal1: o mesmo que o banco faz.
    locals.nivel = claims.aal === 'aal2' ? 'aal2' : 'aal1';
  }

  // 3. porta
  const caminho = normalizar(url.pathname);
  const leitura = request.method === 'GET' || request.method === 'HEAD';
  const redirecionar = (destino: string) => comCabecalhos(context.redirect(destino, leitura ? 302 : 303), https, turnstile);

  if (!locals.usuario && !ROTAS_PUBLICAS.has(caminho)) {
    // Guarda para onde ela ia (só se for caminho interno seguro), para voltar depois do login.
    const volta = caminhoDeVoltaSeguro(url.pathname + url.search);
    return redirecionar(volta === '/' ? '/entrar' : `/entrar?volta=${encodeURIComponent(volta)}`);
  }
  if (locals.usuario && caminho === '/entrar') return redirecionar('/');

  // 3b. segundo fator. Esta checagem é de CONFORTO e de fluxo (leva a dona à tela do código); quem barra os dados é o banco, com a
  // policy restritiva de aal2, e continua barrando se esta parte falhar ou for pulada.
  if (locals.usuario && locals.nivel !== 'aal2' && !ROTAS_COM_AAL1.has(caminho) && !ROTAS_PUBLICAS.has(caminho)) {
    // Quem decide é o banco (mfa_pendente: claim `aal` do JWT + fatores verificados), nunca o `user` do cookie (F10 da 019).
    const pendente = await precisaDoSegundoFator(supabase);
    if (pendente === 'indisponivel') {
      return comCabecalhos(
        new Response('Não foi possível conferir a verificação em duas etapas agora. Tente de novo em instantes.', {
          status: 503,
          headers: { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '5' },
        }),
        https,
        turnstile,
      );
    }
    if (pendente) {
      const volta = caminhoDeVoltaSeguro(url.pathname + url.search);
      return redirecionar(volta === '/' ? '/entrar/verificar' : `/entrar/verificar?volta=${encodeURIComponent(volta)}`);
    }
  }

  // 4. cabeçalhos
  return comCabecalhos(await next(), https, turnstile);
});
