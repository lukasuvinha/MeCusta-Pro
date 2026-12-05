// HMAC-SHA-256 do e-mail e do IP, para o contador de falhas de login (Fase 3, plano 03-04, decisão Q3).
//
// O banco guarda quantas vezes "este e-mail" e "este IP" erraram a senha, mas NUNCA o e-mail nem o IP em texto: o
// repositório e os relatórios são públicos, a LGPD pede o mínimo de dado pessoal, e quem lesse a tabela não deve saber
// quem tentou entrar. O que vai ao banco é um hash.
//
// Por que HMAC e não um SHA-256 simples: o universo de e-mails comuns é pequeno; com SHA-256 puro um atacante que lesse
// a tabela testaria uma lista de e-mails e veria quais batem. O HMAC mistura um SEGREDO (LOGIN_HMAC_SEGREDO) que só o
// servidor conhece: sem ele, o hash não se refaz. O segredo nunca vai ao banco nem ao navegador.
//
// Web Crypto (crypto.subtle) existe no Worker da Cloudflare e no Node, sem dependência nova.
import { chaveDoIp } from './ip';

const codificador = new TextEncoder();

/** HMAC-SHA-256 de `texto` com `segredo`, em 64 hexadecimais minúsculos (o formato que as RPCs login_* aceitam). */
export async function hmacHex(segredo: string, texto: string): Promise<string> {
  const chave = await crypto.subtle.importKey('raw', codificador.encode(segredo), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const assinatura = await crypto.subtle.sign('HMAC', chave, codificador.encode(texto));
  return [...new Uint8Array(assinatura)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** "  Ana@X " e "ana@x" são a mesma conta para o Auth (ele também baixa as maiúsculas); têm que ser o mesmo contador. */
export function normalizarEmail(email: string): string {
  return email.trim().toLowerCase();
}

// Cada hash leva uma etiqueta do tipo antes do texto: o hash de um e-mail e o de um IP com texto igual não colidem.
export async function hashDoEmail(segredo: string, email: string): Promise<string> {
  return hmacHex(segredo, `email:${normalizarEmail(email)}`);
}

/** IP ausente ou inválido cai num balde fixo (nunca um IP real): quem não tem IP confiável divide um contador só. */
export async function hashDoIp(segredo: string, ip: string | null): Promise<string> {
  const chave = ip === null ? null : chaveDoIp(ip);
  return hmacHex(segredo, `ip:${chave ?? 'desconhecido'}`);
}
