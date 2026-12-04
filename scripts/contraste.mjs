// Razão de contraste WCAG 2.x entre duas cores hex. Sem dependências (cabe em 30 linhas e evita mais um pacote).
//
// Conceito: o olho percebe brilho de forma não linear. A "luminância relativa" (0 = preto, 1 = branco) converte
// cada canal sRGB para luz linear e pesa pelo quanto o olho enxerga de verde, vermelho e azul. A razão é
// (mais clara + 0,05) / (mais escura + 0,05): vai de 1:1 (iguais) a 21:1 (preto no branco).
// Mínimos da WCAG AA: 4,5:1 para texto normal e 3:1 para contornos de controle, foco e ícones.

const HEX = /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

function canais(hex) {
  if (typeof hex !== 'string' || !HEX.test(hex)) throw new Error(`cor hex inválida: ${String(hex)}`);
  let h = hex.slice(1);
  if (h.length === 3) h = [...h].map((c) => c + c).join('');
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
}

/** Luminância relativa (WCAG) de uma cor #RGB ou #RRGGBB. */
export function luminanciaRelativa(hex) {
  const [r, g, b] = canais(hex).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Razão de contraste entre duas cores (simétrica): de 1 a 21. */
export function razaoContraste(a, b) {
  const [la, lb] = [luminanciaRelativa(a), luminanciaRelativa(b)];
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}
