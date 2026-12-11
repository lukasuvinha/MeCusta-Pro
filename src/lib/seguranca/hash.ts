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

// F3 da auditoria 019 (Fase 3.1, plano 02, decisão P5): SÓ ASCII na chave do contador.
//
// O problema: o Auth (escrito em Go) e este código (JavaScript) não baixam as maiúsculas do mesmo jeito. "İ" (U+0130) vira
// "i" + ponto combinante no JavaScript e "i" no Auth: para o app eram dois e-mails (dois contadores), para o Auth uma conta
// só. Com k letras "i", 2^k contadores para a mesma conta, e a escada de espera multiplicada por 2^k.
//
// Por que NÃO imitamos o Go: a tabela de maiúsculas e minúsculas do Unicode é grande, muda com a versão, e o Auth pode
// trocar de biblioteca. Uma imitação incompleta reabre o furo sem ninguém perceber. Uma ALLOWLIST fecha a classe inteira:
// só letras ASCII, dígitos e . _ + @ -, de 3 a 254 caracteres. Todo o resto vai para um balde único, que conta falhas como
// qualquer e-mail e NUNCA chega ao Auth (/entrar responde como senha errada; /esqueci-a-senha, como pedido aceito).
// Consequência aceita (DECISOES): contas só com e-mail ASCII. Quem cria as contas é o administrador.
const EMAIL_ACEITO = /^[A-Za-z0-9._+@-]{3,254}$/;
const BALDE_DE_EMAIL_INVALIDO = 'email:invalido';

/** O e-mail (depois do trim) usa só os caracteres aceitos? Se não, ele não pode ir ao Auth. */
export function emailAceito(email: string): boolean {
  return EMAIL_ACEITO.test(email.trim());
}

/** O texto que entra no HMAC: `email:<ascii minúsculo>` ou o balde único `email:invalido`. */
export function chaveDoEmail(email: string): string {
  return emailAceito(email) ? `email:${normalizarEmail(email)}` : BALDE_DE_EMAIL_INVALIDO;
}

// Cada hash leva uma etiqueta do tipo antes do texto: o hash de um e-mail e o de um IP com texto igual não colidem.
export async function hashDoEmail(segredo: string, email: string): Promise<string> {
  return hmacHex(segredo, chaveDoEmail(email));
}

/**
 * Hash para quando ainda não há e-mail (GET da tela): só o contador do IP deve pesar. Não pode ser o balde, que RECEBE
 * falhas (dos e-mails fora de ASCII): com ele, um robô que errasse com "İ" faria todo visitante ver o desafio.
 * `email:` (vazio) nunca recebe falha, porque POST sem e-mail é recusado antes de contar.
 */
export async function hashSemEmail(segredo: string): Promise<string> {
  return hmacHex(segredo, 'email:');
}

/** IP ausente ou inválido cai num balde fixo (nunca um IP real): quem não tem IP confiável divide um contador só. */
export async function hashDoIp(segredo: string, ip: string | null): Promise<string> {
  const chave = ip === null ? null : chaveDoIp(ip);
  return hmacHex(segredo, `ip:${chave ?? 'desconhecido'}`);
}
