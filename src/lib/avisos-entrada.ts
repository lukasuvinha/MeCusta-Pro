// Avisos que a tela de entrada mostra a partir da URL (`/entrar?aviso=...`). Fase 3.1, plano 10 (A5 da 022): depois da
// troca de senha vinda da recuperação, todas as sessões são encerradas e a dona é mandada para /entrar com um aviso.
//
// LISTA FECHADA: o valor do parâmetro só escolhe um texto daqui; ele mesmo nunca vai para o HTML (quem monta o link pode
// ser qualquer um, inclusive um site mal-intencionado). `Object.hasOwn` evita que nomes herdados do objeto, como
// `constructor` ou `__proto__`, sejam tomados como avisos.

export const AVISOS_DA_ENTRADA = {
  'senha-trocada': 'Senha alterada. Por segurança, todos os aparelhos foram desconectados. Entre com a nova senha.',
} as const;

export function avisoDaEntrada(valor: string | null): string | null {
  if (valor === null || !Object.hasOwn(AVISOS_DA_ENTRADA, valor)) return null;
  return AVISOS_DA_ENTRADA[valor as keyof typeof AVISOS_DA_ENTRADA];
}
