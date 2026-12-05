// QR code do app autenticador (Fase 3, plano 03-06). Ao ativar o TOTP, o Auth devolve o QR code como um "data URI" com
// um SVG de ~320 KB: um <rect> para cada quadradinho (preto ou branco). Duas decisões sobre o que fazer com isso:
//
// 1. NUNCA {@html} nem set:html (regra 6 do design system, e a segurança do caso de abuso 10): o SVG é texto que veio de
//    outro serviço. Mesmo confiando no Auth, o app não injeta HTML de fora na página.
// 2. NÃO repassar o SVG do Auth como veio. Esta função o LÊ com uma gramática estreita e REFAZ um SVG nosso: um fundo
//    branco e um único <path> preto com os quadradinhos pretos (juntando os vizinhos da mesma linha, o que reduz ~320 KB
//    para ~30 KB). Só números inteiros lidos do original entram no resultado; o que não bater com a gramática vira `null`
//    e a tela mostra só o segredo em texto (dá para digitar no aplicativo).
//
// O resultado vai num <img src="data:image/svg+xml;base64,...">: dentro de <img> o navegador não executa script nem busca
// nada externo, mesmo que o SVG tivesse algo (não tem). A CSP do app já permite `img-src data:`.
//
// Cores fixas (preto em fundo branco) de propósito, e não os tokens do tema: leitor de QR code lê preto sobre branco, e o
// tema escuro inverteria o código (muitos aplicativos não leem QR invertido).
const PREFIXO = 'data:image/svg+xml;utf-8,';
const TAMANHO_MAXIMO = 1_000_000; // o do Auth tem ~320 KB; acima de 1 MB algo está errado e nem se lê
const LADO_MAXIMO = 2000; // em unidades do SVG (o do Auth tem ~220)

// A gramática: exatamente o formato do Auth. Qualquer variação (atributo a mais, outra ordem, outra cor) NÃO casa.
const CABECALHO = /<svg width="(\d{1,4})" height="(\d{1,4})"\s+xmlns="http:\/\/www\.w3\.org\/2000\/svg"\s+xmlns:xlink="http:\/\/www\.w3\.org\/1999\/xlink">/;
const RECT = /<rect x="(\d{1,4})" y="(\d{1,4})" width="(\d{1,2})" height="(\d{1,2})" style="fill:(black|white);stroke:none" \/>/g;

/** Converte o QR code do Auth em uma imagem segura para <img src>, ou `null` se o formato não for o esperado. */
export function qrParaImagem(dataUri: unknown): string | null {
  if (typeof dataUri !== 'string' || dataUri.length > TAMANHO_MAXIMO || !dataUri.startsWith(PREFIXO)) return null;
  const corpo = dataUri.slice(PREFIXO.length);

  // Entidades XML e DOCTYPE não existem no formato do Auth; se aparecerem, é outra coisa (ou um ataque de expansão).
  if (/<!DOCTYPE|<!ENTITY/i.test(corpo)) return null;
  const cabecalho = CABECALHO.exec(corpo);
  if (!cabecalho) return null;
  const largura = Number(cabecalho[1]);
  const altura = Number(cabecalho[2]);
  if (largura < 1 || altura < 1 || largura > LADO_MAXIMO || altura > LADO_MAXIMO) return null;

  // Tudo que for tag dentro do <svg> tem que ser um <rect> da gramática: se sobrar qualquer outra tag, recusa.
  const dentro = corpo.slice(cabecalho.index + cabecalho[0].length);
  const fim = dentro.lastIndexOf('</svg>');
  if (fim < 0) return null;
  const miolo = dentro.slice(0, fim);
  const restante = miolo.replace(RECT, '');
  if (/[<>]/.test(restante)) return null;

  const pretos: { x: number; y: number; l: number; a: number }[] = [];
  let achados = 0;
  for (const m of miolo.matchAll(RECT)) {
    achados++;
    const [x, y, l, a] = [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
    if (l < 1 || a < 1 || x + l > largura || y + a > altura) return null; // quadradinho fora da área do desenho
    if (m[5] === 'black') pretos.push({ x, y, l, a });
  }
  if (achados === 0 || pretos.length === 0) return null;

  // Junta pretos vizinhos da mesma linha (mesmo y e mesma altura, colados lado a lado) num retângulo só.
  pretos.sort((p, q) => p.y - q.y || p.a - q.a || p.x - q.x);
  const faixas: typeof pretos = [];
  for (const p of pretos) {
    const ultima = faixas[faixas.length - 1];
    if (ultima && ultima.y === p.y && ultima.a === p.a && ultima.x + ultima.l === p.x) ultima.l += p.l;
    else faixas.push({ ...p });
  }
  const d = faixas.map((f) => `M${f.x} ${f.y}h${f.l}v${f.a}h-${f.l}z`).join('');

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${largura} ${altura}" width="${largura}" height="${altura}">` +
    `<rect width="${largura}" height="${altura}" fill="white"/><path d="${d}" fill="black"/></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}
