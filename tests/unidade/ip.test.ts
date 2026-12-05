// Unidade: de onde vem o IP e como ele vira chave do contador (Fase 3, plano 03-04).
//
// A regra de ouro: o IP só pode vir de quem o servidor confia. Na Cloudflare, o cabeçalho CF-Connecting-IP é escrito
// pela própria Cloudflare (sobrescreve qualquer valor mandado pelo cliente). X-Forwarded-For é escrito pelo CLIENTE e
// quem o lê entrega ao atacante a escolha do próprio "IP": bastaria trocá-lo a cada tentativa para o contador por IP
// nunca passar de 1. Por isso o cabeçalho X-Forwarded-For NUNCA é lido.
import { describe, expect, it } from 'vitest';
import { chaveDoIp, ipDaRequisicao } from '../../src/lib/seguranca/ip';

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
