// Unidade: checagem de senha VAZADA por k-anonimato (Fase 3.1, plano 05, F12 da auditoria 019, decisão P9).
//
// Como funciona (o modelo do serviço "Pwned Passwords"): calcula-se o SHA-1 da senha e manda-se SÓ os 5 primeiros caracteres
// hexadecimais. O serviço devolve TODOS os sufixos conhecidos que começam com esse prefixo (centenas), e a comparação do
// resto é feita aqui. O serviço nunca fica sabendo qual senha foi consultada: um prefixo corresponde a milhares de senhas
// (é isso o "k-anonimato"). O SHA-1 aqui é só um identificador combinado, não uma proteção.
// `Add-Padding: true` pede ao serviço linhas falsas (contagem 0) para que o TAMANHO da resposta não denuncie o prefixo.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { senhaVazada } from '../../src/lib/seguranca/senha-vazada';

const SENHA = 'uma frase qualquer de teste';
const SHA1 = createHash('sha1').update(SENHA).digest('hex').toUpperCase();
const PREFIXO = SHA1.slice(0, 5);
const SUFIXO = SHA1.slice(5);

interface Pedido {
  url: string;
  cabecalhos: Headers;
}

function fetchFalso(corpo: string, status = 200, pedidos: Pedido[] = []): typeof fetch {
  return (async (url: string | URL | Request, init?: RequestInit) => {
    pedidos.push({ url: String(url), cabecalhos: new Headers(init?.headers) });
    return new Response(corpo, { status });
  }) as typeof fetch;
}

describe('senhaVazada', () => {
  it('manda SÓ o prefixo de 5 hex maiúsculos, com Add-Padding, e nunca a senha nem o hash inteiro', async () => {
    const pedidos: Pedido[] = [];
    await senhaVazada(SENHA, { url: 'http://hibp.test/range', fetch: fetchFalso('', 200, pedidos) });
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].url).toBe(`http://hibp.test/range/${PREFIXO}`);
    expect(pedidos[0].cabecalhos.get('add-padding')).toBe('true');
    expect(pedidos[0].url).not.toContain(SUFIXO);
    expect(pedidos[0].url).not.toContain(encodeURIComponent(SENHA));
  });

  it('o sufixo aparece na resposta com contagem > 0: "vazada" (aceita minúsculas e \\r\\n)', async () => {
    const corpo = `0000000000000000000000000000000000A:3\r\n${SUFIXO.toLowerCase()}:12\r\nFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF:1`;
    expect(await senhaVazada(SENHA, { url: 'http://x/range', fetch: fetchFalso(corpo) })).toBe('vazada');
  });

  it('o sufixo não aparece: "limpa"', async () => {
    expect(await senhaVazada(SENHA, { url: 'http://x/range', fetch: fetchFalso('0000000000000000000000000000000000A:3') })).toBe('limpa');
  });

  it('linha de padding (contagem 0) com o nosso sufixo NÃO conta como vazada', async () => {
    expect(await senhaVazada(SENHA, { url: 'http://x/range', fetch: fetchFalso(`${SUFIXO}:0`) })).toBe('limpa');
  });

  it('serviço com erro (500), resposta estranha ou falha de rede: "indisponivel" (quem chama decide; aqui nada vaza)', async () => {
    expect(await senhaVazada(SENHA, { url: 'http://x/range', fetch: fetchFalso('', 500) })).toBe('indisponivel');
    const quebrado = (async () => {
      throw new Error('rede caiu');
    }) as typeof fetch;
    expect(await senhaVazada(SENHA, { url: 'http://x/range', fetch: quebrado })).toBe('indisponivel');
  });

  it('serviço lento: desiste em ~2 s com "indisponivel" (o login da dona não fica pendurado)', async () => {
    const lento = ((_url: string, init?: RequestInit) =>
      new Promise<Response>((_ok, falha) => {
        init?.signal?.addEventListener('abort', () => falha(new Error('abortado')));
      })) as typeof fetch;
    const inicio = Date.now();
    expect(await senhaVazada(SENHA, { url: 'http://x/range', fetch: lento, timeoutMs: 200 })).toBe('indisponivel');
    expect(Date.now() - inicio).toBeLessThan(1_000);
  });

  it('URL não HTTP(S) é recusada sem fazer pedido', async () => {
    const pedidos: Pedido[] = [];
    expect(await senhaVazada(SENHA, { url: 'file:///etc/passwd', fetch: fetchFalso('', 200, pedidos) })).toBe('indisponivel');
    expect(pedidos).toHaveLength(0);
  });
});
