// Unidade: HMAC-SHA-256 do e-mail e do IP (Fase 3, plano 03-04, decisão Q3).
//
// Por que um HMAC e não um SHA-256 simples: o banco guarda o contador de falhas por e-mail e por IP, mas não pode guardar
// nem e-mail nem IP em texto (repositório público, LGPD, e quem lê o banco não deve saber quem tentou entrar). Um SHA-256
// puro seria desfeito testando e-mails comuns; o HMAC mistura um segredo que só o servidor conhece.
import { describe, expect, it } from 'vitest';
import { hashDoEmail, hashDoIp, hmacHex, normalizarEmail } from '../../src/lib/seguranca/hash';

const SEGREDO = 'segredo-de-teste-com-pelo-menos-32-caracteres-aleatorios';
const FORMATO_DO_BANCO = /^[0-9a-f]{64}$/; // o que as RPCs login_* aceitam

describe('hmacHex', () => {
  it('bate com o vetor de teste oficial do RFC 4231 (caso 2): prova que é HMAC-SHA-256 de verdade', async () => {
    expect(await hmacHex('Jefe', 'what do ya want for nothing?')).toBe(
      '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    );
  });

  it('devolve 64 hexadecimais minúsculos, e segredo diferente dá hash diferente', async () => {
    const a = await hmacHex(SEGREDO, 'x');
    const b = await hmacHex(`${SEGREDO}!`, 'x');
    expect(a).toMatch(FORMATO_DO_BANCO);
    expect(b).toMatch(FORMATO_DO_BANCO);
    expect(a).not.toBe(b);
  });
});

describe('normalizarEmail', () => {
  it('tira espaços das pontas e põe tudo em minúsculas', () => {
    expect(normalizarEmail('  Ana@Exemplo.TEST \t')).toBe('ana@exemplo.test');
  });
});

describe('hashDoEmail', () => {
  it('Ana@X e " ana@x " dão exatamente o mesmo hash (o atacante não foge do contador mudando maiúsculas ou espaços)', async () => {
    expect(await hashDoEmail(SEGREDO, 'Ana@X.test')).toBe(await hashDoEmail(SEGREDO, ' ana@x.test '));
  });

  it('e-mails diferentes dão hashes diferentes; o formato é o que o banco aceita', async () => {
    const a = await hashDoEmail(SEGREDO, 'ana@x.test');
    const b = await hashDoEmail(SEGREDO, 'bia@x.test');
    expect(a).not.toBe(b);
    expect(a).toMatch(FORMATO_DO_BANCO);
  });

  it('o segredo entra no resultado: sem ele ninguém refaz o hash de um e-mail conhecido', async () => {
    expect(await hashDoEmail(SEGREDO, 'ana@x.test')).not.toBe(await hashDoEmail(`${SEGREDO}x`, 'ana@x.test'));
  });

  it('um e-mail e um IP com o mesmo texto NÃO colidem (o hash é etiquetado por tipo)', async () => {
    expect(await hashDoEmail(SEGREDO, '192.0.2.1')).not.toBe(await hashDoIp(SEGREDO, '192.0.2.1'));
  });
});

describe('hashDoIp', () => {
  it('IPv4: cada endereço tem o seu hash', async () => {
    expect(await hashDoIp(SEGREDO, '192.0.2.1')).not.toBe(await hashDoIp(SEGREDO, '192.0.2.2'));
    expect(await hashDoIp(SEGREDO, '192.0.2.1')).toMatch(FORMATO_DO_BANCO);
  });

  it('IPv6: endereços do MESMO /64 dão o mesmo hash (uma rede doméstica tem 2^64 endereços; contar por endereço seria inútil)', async () => {
    const a = await hashDoIp(SEGREDO, '2001:db8:1:2::1');
    const b = await hashDoIp(SEGREDO, '2001:db8:1:2:ffff:ffff:ffff:ffff');
    const c = await hashDoIp(SEGREDO, '2001:0DB8:0001:0002:abcd::5'); // maiúsculas e zeros à esquerda
    expect(b).toBe(a);
    expect(c).toBe(a);
  });

  it('IPv6: /64 diferentes dão hashes diferentes', async () => {
    expect(await hashDoIp(SEGREDO, '2001:db8:1:2::1')).not.toBe(await hashDoIp(SEGREDO, '2001:db8:1:3::1'));
  });

  it('IPv4 escrito como IPv6 (::ffff:a.b.c.d) conta como o IPv4', async () => {
    expect(await hashDoIp(SEGREDO, '::ffff:192.0.2.9')).toBe(await hashDoIp(SEGREDO, '192.0.2.9'));
  });

  it('IP ausente cai num balde fixo (nunca explode e nunca vira o hash de um IP real)', async () => {
    const semIp = await hashDoIp(SEGREDO, null);
    expect(semIp).toMatch(FORMATO_DO_BANCO);
    expect(semIp).toBe(await hashDoIp(SEGREDO, null));
    expect(semIp).not.toBe(await hashDoIp(SEGREDO, '192.0.2.1'));
  });
});
