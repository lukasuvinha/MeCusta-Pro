// Logout. SÓ por POST: se o GET saísse, uma imagem escondida em outro site (<img src="/sair">) derrubaria a sessão da
// dona (CSRF de logout). A conferência de origem do POST é do middleware.
import { parseCookieHeader } from '@supabase/ssr';
import type { APIRoute } from 'astro';

export const POST: APIRoute = async ({ locals, request, cookies }) => {
  // scope "local": revoga o refresh token DESTE aparelho no Auth (não só esquece no navegador). O padrão ("global")
  // derrubaria também o celular ao sair do PC. O access token já emitido vale até expirar (15 min, B4).
  await locals.supabase.auth.signOut({ scope: 'local' });
  // Garantia extra: apaga o cookie da sessão mesmo que o Auth esteja fora do ar e o signOut não tenha limpado nada.
  for (const { name } of parseCookieHeader(request.headers.get('cookie') ?? '')) {
    if (/^sb-.+-auth-token(\.\d+)?$/.test(name)) cookies.delete(name, { path: '/' });
  }
  return new Response(null, { status: 303, headers: { Location: '/entrar' } });
};

// Qualquer outro método (GET, PUT...): 405 e a sessão segue intacta.
export const ALL: APIRoute = () =>
  new Response('Use POST para sair.', {
    status: 405,
    headers: { Allow: 'POST', 'content-type': 'text/plain; charset=utf-8' },
  });
