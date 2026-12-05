// Destino do link do e-mail de recuperação (Fase 3, plano 03-05): confere o token NO SERVIDOR e cria a sessão.
//
// O fluxo, e por que é assim (B1: o navegador nunca fala com o Supabase):
//   e-mail -> /auth/confirmar?token_hash=...&type=recovery -> (servidor) verifyOtp -> cookie HttpOnly -> /redefinir-senha
// O link "padrão" do Supabase leva ao Auth, que devolve a sessão no "#" do endereço, onde só JavaScript no navegador a lê
// (e o navegador teria que falar com o Supabase). Aqui o token_hash chega por uma requisição comum, o servidor o troca pela
// sessão, e o navegador só recebe um cookie que o JavaScript não consegue ler.
//
// Regras:
//   - só GET (o link do e-mail é um clique); POST e outros métodos: 405;
//   - só type=recovery, no formato esperado: qualquer outro tipo (magic link, convite, cadastro) é recusado ANTES de ir ao
//     Auth, sem gastar o token;
//   - destino fixo: nunca lemos `next=`/`redirect_to=` (nada de redirecionamento aberto);
//   - link vencido, já usado ou inventado: a MESMA volta para /esqueci-a-senha?erro=link (sem dizer qual dos casos);
//   - a resposta nunca fica em cache nem manda o endereço (com o token) adiante como "de onde vim".
import type { APIRoute } from 'astro';
import { DESTINO_DO_LINK_INVALIDO, TIPO_DO_LINK_DE_RECUPERACAO, tokenHashValido } from '../../lib/seguranca/recuperacao';

const para = (destino: string) =>
  new Response(null, { status: 303, headers: { Location: destino, 'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer' } });

export const GET: APIRoute = async ({ url, locals }) => {
  const tokenHash = url.searchParams.get('token_hash') ?? '';
  if (url.searchParams.get('type') !== TIPO_DO_LINK_DE_RECUPERACAO || !tokenHashValido(tokenHash)) {
    return para(DESTINO_DO_LINK_INVALIDO);
  }
  const { error } = await locals.supabase.auth.verifyOtp({ type: 'recovery', token_hash: tokenHash });
  if (error) return para(DESTINO_DO_LINK_INVALIDO);
  return para('/redefinir-senha');
};

export const ALL: APIRoute = () =>
  new Response('Use o link do e-mail (GET).', {
    status: 405,
    headers: { Allow: 'GET', 'content-type': 'text/plain; charset=utf-8' },
  });
