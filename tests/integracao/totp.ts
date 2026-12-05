// Gerador de código TOTP SÓ PARA OS TESTES (plano 03-06). O app não gera código: quem gera é o aplicativo autenticador da
// dona (Google Authenticator, Aegis, 1Password...). Os testes fazem o papel desse aplicativo.
//
// COMO O TOTP FUNCIONA (RFC 6238), para estudar:
//   1. No cadastro, o servidor e o aplicativo da dona passam a dividir um SEGREDO (uma sequência de bytes). O Supabase o
//      mostra em base32 (letras A-Z e dígitos 2-7, fácil de digitar) e dentro do QR code.
//   2. Os dois lados contam "quantos períodos de 30 s se passaram desde 1/1/1970": é o contador T.
//   3. Cada lado calcula HMAC-SHA1(segredo, T) e "dobra" o resultado para 6 dígitos (truncamento dinâmico, RFC 4226).
//   Como os dois têm o mesmo segredo e o mesmo relógio, chegam ao mesmo número, sem nenhuma mensagem entre eles.
//   Quem não tem o segredo não adivinha o código (1 chance em 1 milhão por tentativa, e o código muda a cada 30 s).
// Web Crypto (crypto.subtle) existe no Node e no Worker: nenhuma dependência nova.

const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

/** base32 (RFC 4648) para bytes. Ignora minúsculas, espaços e o preenchimento "="; recusa qualquer outro caractere. */
export function base32Decodificar(texto: string): Uint8Array {
  const limpo = texto.replace(/[\s=]/g, '').toUpperCase();
  const bytes: number[] = [];
  let acumulado = 0;
  let bits = 0;
  for (const letra of limpo) {
    const valor = ALFABETO.indexOf(letra);
    if (valor < 0) throw new Error('segredo base32 com caractere inválido');
    acumulado = (acumulado << 5) | valor;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((acumulado >> bits) & 0xff);
    }
  }
  return Uint8Array.from(bytes);
}

/** Código TOTP (SHA-1, período de 30 s) do segredo base32 no instante `agoraMs` (milissegundos Unix). */
export async function codigoTotp(segredoBase32: string, agoraMs: number = Date.now(), digitos = 6): Promise<string> {
  const contador = Math.floor(agoraMs / 1000 / 30);
  // O contador entra como 8 bytes big-endian. Number aguenta até 2^53, o que sobra para qualquer data razoável.
  const mensagem = new Uint8Array(8);
  new DataView(mensagem.buffer).setBigUint64(0, BigInt(contador));
  const chave = await crypto.subtle.importKey('raw', base32Decodificar(segredoBase32), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  const hash = new Uint8Array(await crypto.subtle.sign('HMAC', chave, mensagem));
  // Truncamento dinâmico: o último nibble do hash escolhe a posição de onde se lêem 4 bytes (31 bits, sem o sinal).
  const posicao = hash[hash.length - 1]! & 0x0f;
  const inteiro =
    ((hash[posicao]! & 0x7f) << 24) | (hash[posicao + 1]! << 16) | (hash[posicao + 2]! << 8) | hash[posicao + 3]!;
  return String(inteiro % 10 ** digitos).padStart(digitos, '0');
}
