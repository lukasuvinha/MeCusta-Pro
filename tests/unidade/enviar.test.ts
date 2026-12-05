// A interface de envio de e-mail e o adaptador do Mailpit (Fase 3, plano 03-05). O adaptador do provedor real entra no
// 03-09, depois da escolha do provedor (Q5): ele implementa a MESMA interface, e o resto do app não muda.
// Aqui só a parte que não precisa de rede: a forma do pedido, as recusas e o tempo limite. O envio de verdade ao Mailpit
// está em tests/integracao/aviso-login.test.ts.
import { describe, expect, it } from 'vitest';
import { criarEnviadorMailpit, enviadorDoAmbiente } from '../../src/lib/email/enviar';

const msg = { para: 'destino@example.com', assunto: 'Assunto de teste', texto: 'Corpo de teste' };

function falso(resposta: Response | Error) {
  const pedidos: { url: string; init: RequestInit }[] = [];
  const buscar = (async (url: string, init: RequestInit) => {
    pedidos.push({ url, init });
    if (resposta instanceof Error) throw resposta;
    return resposta;
  }) as unknown as typeof fetch;
  return { buscar, pedidos };
}

describe('criarEnviadorMailpit', () => {
  it('faz POST em /api/v1/send com remetente, destinatário, assunto e texto', async () => {
    const { buscar, pedidos } = falso(new Response('{"ID":"x"}', { status: 200 }));
    await criarEnviadorMailpit('http://127.0.0.1:54324/', 'contato@app.invalid', buscar).enviar(msg);
    expect(pedidos).toHaveLength(1);
    expect(pedidos[0].url).toBe('http://127.0.0.1:54324/api/v1/send');
    expect(pedidos[0].init.method).toBe('POST');
    const corpo = JSON.parse(String(pedidos[0].init.body));
    expect(corpo).toEqual({
      From: { Email: 'contato@app.invalid' },
      To: [{ Email: 'destino@example.com' }],
      Subject: 'Assunto de teste',
      Text: 'Corpo de teste',
    });
  });

  it('recusa um endereço que não seja o do próprio computador (nunca manda e-mail para fora por este adaptador)', () => {
    for (const url of ['https://mail.exemplo.test', 'http://192.0.2.10:54324', 'http://127.0.0.1.exemplo.test', 'lixo', '']) {
      expect(() => criarEnviadorMailpit(url, 'contato@app.invalid'), url).toThrow();
    }
    for (const url of ['http://127.0.0.1:54324', 'http://localhost:54324', 'http://[::1]:54324']) {
      expect(() => criarEnviadorMailpit(url, 'contato@app.invalid'), url).not.toThrow();
    }
  });

  it('lança quando o Mailpit responde erro (sem copiar a resposta para a mensagem)', async () => {
    const { buscar } = falso(new Response('corpo com destino@example.com', { status: 500 }));
    const erro = await criarEnviadorMailpit('http://127.0.0.1:54324', 'contato@app.invalid', buscar).enviar(msg).catch((e: Error) => e);
    expect(erro).toBeInstanceOf(Error);
    expect((erro as Error).message).toContain('500');
    expect((erro as Error).message).not.toContain('destino@example.com');
  });

  it('lança quando a rede falha', async () => {
    const { buscar } = falso(new Error('rede'));
    await expect(criarEnviadorMailpit('http://127.0.0.1:54324', 'contato@app.invalid', buscar).enviar(msg)).rejects.toThrow();
  });

  it('manda um tempo limite no pedido (um Mailpit travado não pode segurar o login)', async () => {
    const { buscar, pedidos } = falso(new Response('{}', { status: 200 }));
    await criarEnviadorMailpit('http://127.0.0.1:54324', 'contato@app.invalid', buscar).enviar(msg);
    expect(pedidos[0].init.signal).toBeInstanceOf(AbortSignal);
  });

  it.each([
    ['destinatário que não parece e-mail', { ...msg, para: 'isto nao e email' }],
    ['destinatário com quebra de linha', { ...msg, para: 'a@example.com\nBcc: b@example.com' }],
    ['assunto com quebra de linha (injeção de cabeçalho)', { ...msg, assunto: 'a\r\nBcc: b@example.com' }],
    ['assunto vazio', { ...msg, assunto: '' }],
  ])('recusa %s antes de chamar a rede', async (_nome, m) => {
    const { buscar, pedidos } = falso(new Response('{}', { status: 200 }));
    await expect(criarEnviadorMailpit('http://127.0.0.1:54324', 'contato@app.invalid', buscar).enviar(m)).rejects.toThrow();
    expect(pedidos).toHaveLength(0);
  });
});

describe('enviadorDoAmbiente', () => {
  it('sem MAILPIT_URL: null (no local não há enviador; na nuvem o do provedor entra no 03-09)', () => {
    expect(enviadorDoAmbiente({})).toBeNull();
    expect(enviadorDoAmbiente({ MAILPIT_URL: '' })).toBeNull();
  });

  it('com MAILPIT_URL local: um enviador; com endereço de fora: null e nunca lança (a tela não pode cair por isso)', () => {
    expect(enviadorDoAmbiente({ MAILPIT_URL: 'http://127.0.0.1:54324' })).not.toBeNull();
    expect(enviadorDoAmbiente({ MAILPIT_URL: 'https://mail.exemplo.test' })).toBeNull();
  });
});
