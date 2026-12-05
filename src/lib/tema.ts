// Preferência de tema (Q9 da Fase 3): "sistema" (segue o aparelho), "claro" ou "escuro", guardada no cookie `tema`.
//
// Por que cookie e não localStorage: o cookie viaja no pedido, então o SERVIDOR já escreve `data-theme` no <html> da
// primeira resposta e a página nasce no tema certo, sem piscar claro antes de virar escuro. localStorage só existe no
// navegador, depois da página pronta.
//
// O cookie é editável por qualquer um (e por um XSS), logo é entrada NÃO CONFIÁVEL: o servidor só aceita um dos três
// valores EXATOS da lista (allowlist). Qualquer outra coisa vira "sistema", e o texto do cookie nunca é copiado para o HTML.
// Este arquivo é puro (sem Astro, sem DOM): a página, a ilha do seletor e os testes usam as mesmas funções.

export const NOME_DO_COOKIE = 'tema';
export const PREFERENCIAS = ['sistema', 'claro', 'escuro'] as const;
export type Preferencia = (typeof PREFERENCIAS)[number];

const UM_ANO_EM_SEGUNDOS = 365 * 24 * 60 * 60;

/** Valor do cookie -> preferência. Só os três valores exatos passam; o resto (ausente, torto, hostil) é "sistema". */
export function preferenciaDoCookie(valor: string | null | undefined): Preferencia {
  return PREFERENCIAS.find((p) => p === valor) ?? 'sistema';
}

/**
 * Preferência -> valor do atributo `data-theme` do <html> (os seletores de tokens.css: `:root[data-theme="dark"]` e
 * `:root:not([data-theme="light"])`). "sistema" devolve undefined: sem atributo, vale o `prefers-color-scheme` do aparelho.
 */
export function dataThemeDe(preferencia: Preferencia): 'light' | 'dark' | undefined {
  if (preferencia === 'claro') return 'light';
  if (preferencia === 'escuro') return 'dark';
  return undefined;
}

/**
 * Texto para `document.cookie = ...` (gravado pela ilha do seletor). Dura 1 ano, vale para o site todo e usa SameSite=Lax:
 * não acompanha requisição vinda de outro site. Em HTTPS leva Secure. Não é HttpOnly (o JavaScript precisa gravá-lo), o que é
 * aceitável: é só uma preferência de aparência, sem nada de sessão.
 */
export function textoDoCookie(preferencia: Preferencia, https: boolean): string {
  if (!PREFERENCIAS.includes(preferencia)) throw new Error('Preferência de tema inválida.');
  return `${NOME_DO_COOKIE}=${preferencia}; Path=/; Max-Age=${UM_ANO_EM_SEGUNDOS}; SameSite=Lax${https ? '; Secure' : ''}`;
}
