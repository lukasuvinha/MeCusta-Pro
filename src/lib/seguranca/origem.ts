// Defesa contra CSRF (Cross-Site Request Forgery): outro site faz o navegador da dona enviar um POST ao app, e o
// navegador anexa o cookie da sessão sozinho. O cookie é SameSite=Lax (primeira barreira); aqui fica a segunda:
// conferir DE ONDE o navegador diz que o pedido veio.
//
// Cabeçalhos que o navegador preenche e o JavaScript de outro site não consegue forjar:
//   Origin           site de origem do pedido (em todo POST entre sites);
//   Sec-Fetch-Site   "same-origin" | "same-site" | "cross-site" | "none" (digitado na barra de endereço).
//
// Regra: pedido que altera estado (qualquer método fora GET/HEAD/OPTIONS, QUALQUER content-type) só passa se vier do
// próprio app. O check embutido do Astro só olha content-types de formulário, por isso esta conferência é nossa.
export function origemPermitida(request: Request, url: URL): boolean {
  const lugar = request.headers.get('sec-fetch-site');
  if (lugar !== null && lugar !== 'same-origin' && lugar !== 'none') return false;
  const origem = request.headers.get('origin');
  if (origem !== null) return origem === url.origin; // "null" (iframe isolado) nunca é igual
  // Sem Origin: só vale se o próprio navegador garantiu "mesma origem". Sem nenhum dos dois, recusa (padrão fechado).
  return lugar === 'same-origin' || lugar === 'none';
}
