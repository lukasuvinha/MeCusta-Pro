// De onde vem o IP de quem está tentando entrar, e como ele vira a CHAVE do contador por IP (Fase 3, plano 03-04).
//
// Regra de ouro: o IP só pode vir de quem o servidor confia.
//   - Na nuvem, o cabeçalho `CF-Connecting-IP` é escrito pela PRÓPRIA Cloudflare e sobrescreve qualquer valor que o
//     cliente tenha mandado com esse nome. É a fonte confiável.
//   - Em desenvolvimento (sem Cloudflare na frente) não há cabeçalho; vale o endereço da conexão (`clientAddress`).
//   - `X-Forwarded-For`, `X-Real-IP`, `Forwarded` e afins são escritos pelo CLIENTE. Quem os lê deixa o atacante escolher
//     o próprio "IP": bastaria mudar o valor a cada tentativa para o contador por IP nunca passar de 1. Por isso estes
//     cabeçalhos NUNCA são lidos aqui (o teste de unidade e o de integração vigiam).
//
// Nada aqui vai ao banco em texto: o IP passa por `hashDoIp` (HMAC) antes de qualquer RPC.

/** Octetos de um IPv4 em notação decimal ("192.0.2.1"), ou null. Recusa zeros à esquerda ("01"), que são ambíguos. */
function lerIpv4(texto: string): number[] | null {
  const partes = texto.split('.');
  if (partes.length !== 4) return null;
  const octetos: number[] = [];
  for (const p of partes) {
    if (!/^(0|[1-9]\d{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    octetos.push(n);
  }
  return octetos;
}

/** Os 8 grupos de 16 bits de um IPv6 (aceita "::" e IPv4 no final), ou null. Recusa zona ("%eth0") e lixo. */
function lerIpv6(texto: string): number[] | null {
  if (texto.length < 2 || texto.length > 45 || !/^[0-9a-fA-F:.]+$/.test(texto)) return null;
  let corpo = texto;
  // IPv4 no final ("::ffff:192.0.2.9"): vira dois grupos de 16 bits.
  if (corpo.includes('.')) {
    const corte = corpo.lastIndexOf(':');
    const v4 = lerIpv4(corpo.slice(corte + 1));
    if (!v4) return null;
    corpo = `${corpo.slice(0, corte + 1)}${((v4[0] << 8) | v4[1]).toString(16)}:${((v4[2] << 8) | v4[3]).toString(16)}`;
  }
  const duplos = corpo.split('::');
  if (duplos.length > 2) return null; // "::" só pode aparecer uma vez
  const grupos = (parte: string): string[] | null => (parte === '' ? [] : parte.split(':'));
  const antes = grupos(duplos[0]);
  const depois = duplos.length === 2 ? grupos(duplos[1]) : [];
  if (!antes || !depois) return null;
  const todos = [...antes, ...depois];
  if (todos.some((g) => !/^[0-9a-fA-F]{1,4}$/.test(g))) return null;
  const falta = 8 - todos.length;
  if (duplos.length === 2 ? falta < 1 : falta !== 0) return null; // "::" substitui pelo menos um grupo
  const numeros = todos.map((g) => parseInt(g, 16));
  return duplos.length === 2 ? [...numeros.slice(0, antes.length), ...Array(falta).fill(0), ...numeros.slice(antes.length)] : numeros;
}

/** O IP (IPv4 ou IPv6) em texto, se for um endereço válido; senão null. */
function ipValido(texto: string | null | undefined): string | null {
  if (typeof texto !== 'string') return null;
  const t = texto.trim();
  if (t === '' || t.length > 45) return null;
  return lerIpv4(t) || lerIpv6(t) ? t : null;
}

/**
 * O IP de quem fez o pedido, ou null se não houver um confiável.
 * `enderecoDaConexao` é o `Astro.clientAddress` (ambiente local); na nuvem o cabeçalho da Cloudflare vence.
 */
export function ipDaRequisicao(cabecalhos: Headers, enderecoDaConexao?: string | null): string | null {
  return ipValido(cabecalhos.get('cf-connecting-ip')) ?? ipValido(enderecoDaConexao);
}

const hex = (n: number) => n.toString(16);

/**
 * A chave do contador por IP: IPv4 por inteiro; IPv6 reduzido ao /64 (os 4 primeiros grupos), escrito de forma única.
 * Por que /64: quem tem IPv6 recebe, no mínimo, uma rede /64 inteira (2^64 endereços) e troca de endereço à vontade.
 * Contar por endereço seria inútil; contar pelo /64 conta a casa, não o aparelho. IPv4 escrito como IPv6
 * ("::ffff:a.b.c.d") conta como o IPv4. Devolve null para o que não é IP.
 */
export function chaveDoIp(ip: string): string | null {
  const v4 = lerIpv4(ip);
  if (v4) return v4.join('.');
  const v6 = lerIpv6(ip);
  if (!v6) return null;
  if (v6.slice(0, 5).every((g) => g === 0) && v6[5] === 0xffff) {
    return [v6[6] >> 8, v6[6] & 255, v6[7] >> 8, v6[7] & 255].join('.');
  }
  return `${v6.slice(0, 4).map(hex).join(':')}::/64`;
}

// Fase 3.1, plano 09 (D3 da auditoria 022): o limite do Worker conta em NÍVEIS.
//
// Por que um nível só não basta: o /64 conta "a casa", mas um servidor alugado costuma receber um /48 inteiro, que contém
// 65 536 redes /64. Trocando de /64 a cada pedido, o atacante nunca passava de 1 no limite. Com os níveis, o MESMO pedido
// também conta no /56 (256 redes /64, o tamanho comum de um cliente doméstico) e no /48 (o provedor ou o servidor alugado),
// cada nível com um teto maior. No IPv4, além do endereço (/32), conta a rede /24 (256 endereços vizinhos).
//
// É atrito, não muro: na nuvem a contagem é por data center e aproximada. O contador por e-mail no banco continua sendo a
// trava de verdade contra adivinhar a senha de UMA conta.

export type NivelDoIp = 'v4_32' | 'v4_24' | 'v6_64' | 'v6_56' | 'v6_48';

export interface ChaveDoNivel {
  nivel: NivelDoIp;
  /** A rede do nível escrita de forma única (maiúsculas e zeros à esquerda não mudam a chave). */
  chave: string;
}

/**
 * As chaves de cada nível do limite por IP, da rede menor para a maior. A do 1º nível é igual à de `chaveDoIp` (o contador
 * de hoje não muda de nome). IPv4 escrito como IPv6 ("::ffff:a.b.c.d") conta como IPv4. Devolve null para o que não é IP.
 */
export function chavesDoIp(ip: string): ChaveDoNivel[] | null {
  const base = chaveDoIp(ip);
  if (base === null) return null;
  const v4 = lerIpv4(base); // chaveDoIp já converteu o IPv4 mapeado; o /64 do IPv6 termina em "::/64" e não é IPv4
  if (v4) {
    return [
      { nivel: 'v4_32', chave: base },
      { nivel: 'v4_24', chave: `${v4[0]}.${v4[1]}.${v4[2]}.0/24` },
    ];
  }
  const g = lerIpv6(ip) as number[]; // chaveDoIp já leu este endereço com sucesso
  return [
    { nivel: 'v6_64', chave: base },
    // /56 = os 3 primeiros grupos e o byte de cima do 4º (& 0xff00 zera o byte de baixo).
    { nivel: 'v6_56', chave: `${hex(g[0])}:${hex(g[1])}:${hex(g[2])}:${hex(g[3] & 0xff00)}::/56` },
    { nivel: 'v6_48', chave: `${hex(g[0])}:${hex(g[1])}:${hex(g[2])}::/48` },
  ];
}
