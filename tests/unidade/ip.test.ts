// Unidade: de onde vem o IP e como ele vira chave do contador (Fase 3, plano 03-04).
//
// A regra de ouro: o IP só pode vir de quem o servidor confia. Na Cloudflare, o cabeçalho CF-Connecting-IP é escrito
// pela própria Cloudflare (sobrescreve qualquer valor mandado pelo cliente). X-Forwarded-For é escrito pelo CLIENTE e
// quem o lê entrega ao atacante a escolha do próprio "IP": bastaria trocá-lo a cada tentativa para o contador por IP
// nunca passar de 1. Por isso o cabeçalho X-Forwarded-For NUNCA é lido.
import { describe, expect, it } from 'vitest';
import { chaveDoIp, chavesDoIp, ipDaRequisicao } from '../../src/lib/seguranca/ip';

const cab = (o: Record<string, string>) => new Headers(o);

describe('ipDaRequisicao', () => {
  it('usa o CF-Connecting-IP quando existe (nuvem)', () => {
    expect(ipDaRequisicao(cab({ 'CF-Connecting-IP': '198.51.100.7' }), '10.0.0.1')).toBe('198.51.100.7');
  });

  it('sem o cabeçalho, usa o endereço da conexão (clientAddress, ambiente local)', () => {
    expect(ipDaRequisicao(cab({}), '127.0.0.1')).toBe('127.0.0.1');
  });

  it('IGNORA o X-Forwarded-For e outros cabeçalhos que o cliente controla', () => {
    const h = cab({
      'X-Forwarded-For': '203.0.113.99, 203.0.113.100',
      'X-Real-IP': '203.0.113.98',
      Forwarded: 'for=203.0.113.97',
      'True-Client-IP': '203.0.113.96',
    });
    expect(ipDaRequisicao(h, '198.51.100.7')).toBe('198.51.100.7');
    expect(ipDaRequisicao(h, undefined)).toBeNull();
  });

  it('o CF-Connecting-IP tem prioridade sobre o X-Forwarded-For quando os dois vêm', () => {
    const h = cab({ 'CF-Connecting-IP': '198.51.100.7', 'X-Forwarded-For': '203.0.113.99' });
    expect(ipDaRequisicao(h, undefined)).toBe('198.51.100.7');
  });

  it('valor que não é IP (lixo, texto enorme, lista) é descartado em vez de virar chave', () => {
    for (const lixo of ['', ' ', 'abc', '999.1.1.1', '1.2.3', '1.2.3.4.5', '198.51.100.7, 198.51.100.8', 'x'.repeat(5000), "1.2.3.4'; drop", 'fe80::1%eth0']) {
      expect(ipDaRequisicao(cab({ 'CF-Connecting-IP': lixo }), undefined), JSON.stringify(lixo).slice(0, 40)).toBeNull();
    }
  });

  it('cabeçalho inválido cai para o endereço da conexão, e sem nenhum dos dois devolve null', () => {
    expect(ipDaRequisicao(cab({ 'CF-Connecting-IP': 'lixo' }), '192.0.2.5')).toBe('192.0.2.5');
    expect(ipDaRequisicao(cab({}), undefined)).toBeNull();
    expect(ipDaRequisicao(cab({}), 'lixo')).toBeNull();
  });
});

describe('chaveDoIp', () => {
  it('IPv4 vale por inteiro', () => {
    expect(chaveDoIp('192.0.2.1')).toBe('192.0.2.1');
  });

  it('IPv6 é reduzido ao /64 (os 4 primeiros grupos), escrito de forma canônica', () => {
    expect(chaveDoIp('2001:db8:1:2::1')).toBe('2001:db8:1:2::/64');
    expect(chaveDoIp('2001:DB8:0001:0002:ffff:ffff:ffff:ffff')).toBe('2001:db8:1:2::/64');
    expect(chaveDoIp('2001:db8::1')).toBe('2001:db8:0:0::/64');
    expect(chaveDoIp('::1')).toBe('0:0:0:0::/64');
  });

  it('IPv6 com IPv4 no final e IPv4 mapeado', () => {
    expect(chaveDoIp('::ffff:192.0.2.9')).toBe('192.0.2.9');
    expect(chaveDoIp('64:ff9b::192.0.2.33')).toBe('64:ff9b:0:0::/64');
  });

  it('entrada que não é IP volta como null (quem chama decide o balde)', () => {
    for (const lixo of ['', 'abc', '1.2.3', '2001:db8:::1', '2001:db8:1:2:3:4:5:6:7', '12345::1', 'fe80::1%eth0']) {
      expect(chaveDoIp(lixo), lixo).toBeNull();
    }
  });
});

// Fase 3.1, plano 09 (D3 da 022): o limite por IP passa a contar em NÍVEIS. Quem tem um /48 inteiro (65 536 redes /64)
// trocava de /64 a cada pedido e nunca passava de 1 no limite do /64. Agora o mesmo pedido conta também no /56 e no /48
// (IPv6) ou no /24 (IPv4), cada nível com o seu teto.
describe('chavesDoIp (níveis do limite por IP)', () => {
  it('IPv4: o endereço inteiro (/32) e a rede /24', () => {
    expect(chavesDoIp('192.0.2.77')).toEqual([
      { nivel: 'v4_32', chave: '192.0.2.77' },
      { nivel: 'v4_24', chave: '192.0.2.0/24' },
    ]);
  });

  it('IPv6 completo: /64, /56 e /48; a chave do /64 é a mesma do chaveDoIp (o contador de hoje não muda)', () => {
    const niveis = chavesDoIp('2001:db8:abcd:12ff:1:2:3:4');
    expect(niveis).toEqual([
      { nivel: 'v6_64', chave: '2001:db8:abcd:12ff::/64' },
      { nivel: 'v6_56', chave: '2001:db8:abcd:1200::/56' },
      { nivel: 'v6_48', chave: '2001:db8:abcd::/48' },
    ]);
    expect(niveis?.[0].chave).toBe(chaveDoIp('2001:db8:abcd:12ff:1:2:3:4'));
  });

  it('IPv6 abreviado e com maiúsculas dá as mesmas chaves que a forma longa', () => {
    expect(chavesDoIp('2001:DB8:1::1')).toEqual(chavesDoIp('2001:0db8:0001:0000:0000:0000:0000:0001'));
    expect(chavesDoIp('2001:db8:1::1')).toEqual([
      { nivel: 'v6_64', chave: '2001:db8:1:0::/64' },
      { nivel: 'v6_56', chave: '2001:db8:1:0::/56' },
      { nivel: 'v6_48', chave: '2001:db8:1::/48' },
    ]);
  });

  it('dois /64 do mesmo /56 dividem o /56 e o /48; um /56 vizinho divide só o /48', () => {
    const [a64, a56, a48] = chavesDoIp('2001:db8:5:100::1') ?? [];
    const [b64, b56, b48] = chavesDoIp('2001:db8:5:1ff::1') ?? [];
    const [c64, c56, c48] = chavesDoIp('2001:db8:5:200::1') ?? [];
    expect(a64.chave).not.toBe(b64.chave);
    expect(a56.chave).toBe(b56.chave);
    expect(a48.chave).toBe(b48.chave);
    expect(c56.chave).not.toBe(a56.chave);
    expect(c48.chave).toBe(a48.chave);
    expect(c64.chave).not.toBe(a64.chave);
  });

  it('IPv4 escrito como IPv6 (::ffff:a.b.c.d) conta como IPv4, inclusive no /24', () => {
    expect(chavesDoIp('::ffff:198.51.100.9')).toEqual(chavesDoIp('198.51.100.9'));
    expect(chavesDoIp('::FFFF:c633:6409')).toEqual(chavesDoIp('198.51.100.9'));
  });

  it('entrada que não é IP volta null (quem chama usa o balde "desconhecido")', () => {
    for (const lixo of ['', 'abc', '1.2.3', '256.1.1.1', '2001:db8:::1', '2001:db8:1:2:3:4:5:6:7', 'fe80::1%eth0', 'x'.repeat(5000)]) {
      expect(chavesDoIp(lixo), lixo.slice(0, 40)).toBeNull();
    }
  });
});
