// Unidade: o limite por IP em NÍVEIS (Fase 3.1, plano 09, D3 da auditoria 022).
//
// O problema (A1 e A3 da 022): o limite do Worker contava só o /64. Quem tem um /48 (comum em servidor alugado) tem 65 536
// redes /64 e trocava de rede a cada pedido: o limite nunca passava de 1. Agora cada pedido conta em TODOS os níveis do
// endereço (IPv6: /64, /56, /48; IPv4: /32, /24) e só passa se TODOS deixarem.
//
// Aqui os limitadores são falsos (anotam as chamadas e respondem o que o teste mandar); o limitador de verdade do workerd é
// exercitado em tests/integracao/limite-ip-niveis.test.ts.
import { describe, expect, it } from 'vitest';
import { hashDoIp, hmacHex } from '../../src/lib/seguranca/hash';
import { dentroDosLimites, type BindingsDeLimite, type Limitador } from '../../src/lib/seguranca/limite-ip';

const SEGREDO = 'segredo-de-teste-com-mais-de-32-caracteres!!';

/** Limitador falso: guarda as chaves pedidas e responde `passa` (ou lança, se `quebrado`). */
function falso(passa = true, quebrado = false): Limitador & { chaves: string[] } {
  const chaves: string[] = [];
  return {
    chaves,
    async limit({ key }) {
      chaves.push(key);
      if (quebrado) throw new Error('binding fora do ar');
      return { success: passa };
    },
  };
}

function todos(o: Partial<Record<keyof BindingsDeLimite, Limitador & { chaves: string[] }>> = {}) {
  return {
    LIMITE_LOGIN: o.LIMITE_LOGIN ?? falso(),
    LIMITE_IP_56: o.LIMITE_IP_56 ?? falso(),
    LIMITE_IP_48: o.LIMITE_IP_48 ?? falso(),
    LIMITE_IPV4_24: o.LIMITE_IPV4_24 ?? falso(),
  };
}

const IPV6 = '2001:db8:abcd:12ff::1';
const IPV4 = '198.51.100.9';

describe('dentroDosLimites: quais níveis contam', () => {
  it('IPv6: conta no /64 (LIMITE_LOGIN), no /56 e no /48, e não no /24 do IPv4', async () => {
    const b = todos();
    expect(await dentroDosLimites(b, 'entrar', IPV6, SEGREDO)).toBe('dentro');
    expect(b.LIMITE_LOGIN.chaves).toHaveLength(1);
    expect(b.LIMITE_IP_56.chaves).toHaveLength(1);
    expect(b.LIMITE_IP_48.chaves).toHaveLength(1);
    expect(b.LIMITE_IPV4_24.chaves).toHaveLength(0);
  });

  it('IPv4: conta no /32 (LIMITE_LOGIN) e no /24, e não nos níveis do IPv6', async () => {
    const b = todos();
    expect(await dentroDosLimites(b, 'entrar', IPV4, SEGREDO)).toBe('dentro');
    expect(b.LIMITE_LOGIN.chaves).toHaveLength(1);
    expect(b.LIMITE_IPV4_24.chaves).toHaveLength(1);
    expect(b.LIMITE_IP_56.chaves).toHaveLength(0);
    expect(b.LIMITE_IP_48.chaves).toHaveLength(0);
  });

  it('sem IP confiável: um balde só ("desconhecido") no LIMITE_LOGIN, o mesmo hash do contador do banco', async () => {
    const b = todos();
    expect(await dentroDosLimites(b, 'entrar', null, SEGREDO)).toBe('dentro');
    expect(b.LIMITE_LOGIN.chaves).toEqual([`entrar:${await hashDoIp(SEGREDO, null)}`]);
    expect(b.LIMITE_IP_56.chaves.length + b.LIMITE_IP_48.chaves.length + b.LIMITE_IPV4_24.chaves.length).toBe(0);
  });
});

describe('dentroDosLimites: as chaves', () => {
  it('a chave do /64 é a de hoje (hashDoIp) com o prefixo da rota; as outras são o HMAC da rede do nível', async () => {
    const b = todos();
    await dentroDosLimites(b, 'entrar', IPV6, SEGREDO);
    expect(b.LIMITE_LOGIN.chaves).toEqual([`entrar:${await hashDoIp(SEGREDO, IPV6)}`]);
    expect(b.LIMITE_IP_56.chaves).toEqual([`entrar:${await hmacHex(SEGREDO, 'ip:2001:db8:abcd:1200::/56')}`]);
    expect(b.LIMITE_IP_48.chaves).toEqual([`entrar:${await hmacHex(SEGREDO, 'ip:2001:db8:abcd::/48')}`]);
  });

  it('o IP nunca passa em texto pelo binding: só o prefixo da rota e 64 hexadecimais', async () => {
    for (const ip of [IPV6, IPV4]) {
      const b = todos();
      await dentroDosLimites(b, 'recuperar', ip, SEGREDO);
      for (const chave of Object.values(b).flatMap((l) => l.chaves)) {
        expect(chave).toMatch(/^recuperar:[0-9a-f]{64}$/);
        expect(chave).not.toContain('2001');
        expect(chave).not.toContain('198.51');
      }
    }
  });

  it('cada rota tem o seu contador: o mesmo IP gera chaves diferentes em entrar, recuperar e redefinir', async () => {
    const vistas = new Set<string>();
    for (const rota of ['entrar', 'recuperar', 'redefinir'] as const) {
      const b = todos();
      await dentroDosLimites(b, rota, IPV6, SEGREDO);
      for (const chave of Object.values(b).flatMap((l) => l.chaves)) vistas.add(chave);
    }
    expect(vistas.size).toBe(9); // 3 rotas x 3 níveis do IPv6, nenhuma repetida
  });
});

describe('dentroDosLimites: a decisão', () => {
  it.each([
    ['LIMITE_LOGIN', IPV6],
    ['LIMITE_IP_56', IPV6],
    ['LIMITE_IP_48', IPV6],
    ['LIMITE_LOGIN', IPV4],
    ['LIMITE_IPV4_24', IPV4],
  ] as const)('basta um nível estourar (%s, %s): "excedido"', async (nome, ip) => {
    const b = todos({ [nome]: falso(false) });
    expect(await dentroDosLimites(b, 'entrar', ip, SEGREDO)).toBe('excedido');
  });

  it('todos os níveis contam mesmo quando um já estourou (o pedido barrado pesa nas redes maiores)', async () => {
    const b = todos({ LIMITE_LOGIN: falso(false) });
    await dentroDosLimites(b, 'entrar', IPV6, SEGREDO);
    expect(b.LIMITE_IP_56.chaves).toHaveLength(1);
    expect(b.LIMITE_IP_48.chaves).toHaveLength(1);
  });

  it('binding de um nível ausente: "indisponivel" (falha fechada, como o LIMITE_LOGIN sempre fez)', async () => {
    const b: BindingsDeLimite = { ...todos(), LIMITE_IP_56: undefined };
    expect(await dentroDosLimites(b, 'entrar', IPV6, SEGREDO)).toBe('indisponivel');
    const sem24: BindingsDeLimite = { ...todos(), LIMITE_IPV4_24: undefined };
    expect(await dentroDosLimites(sem24, 'entrar', IPV4, SEGREDO)).toBe('indisponivel');
  });

  it('binding que lança (fora do ar): "indisponivel", mesmo que outro nível tenha estourado', async () => {
    expect(await dentroDosLimites(todos({ LIMITE_IP_48: falso(true, true) }), 'entrar', IPV6, SEGREDO)).toBe('indisponivel');
    expect(await dentroDosLimites(todos({ LIMITE_LOGIN: falso(false), LIMITE_IP_48: falso(true, true) }), 'entrar', IPV6, SEGREDO)).toBe(
      'indisponivel',
    );
  });

  it('binding que responde algo estranho (sem success booleano) não deixa passar', async () => {
    const estranho = { chaves: [] as string[], limit: async () => ({}) as { success: boolean } };
    expect(await dentroDosLimites(todos({ LIMITE_IP_56: estranho }), 'entrar', IPV6, SEGREDO)).toBe('indisponivel');
  });
});
