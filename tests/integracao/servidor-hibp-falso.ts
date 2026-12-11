// Servidor FALSO do serviço de senhas vazadas (Fase 3.1, plano 05, F12), só para os testes de integração.
//
// Por que falso: o teste não pode depender de internet nem mandar a terceiros o prefixo do hash de senhas de teste. Ele
// responde como o serviço real (`GET /range/<5 hex>` → linhas `SUFIXO:contagem`, com linhas de padding de contagem 0) e
// anota cada prefixo pedido, para o teste provar que só o prefixo saiu do Worker.
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';

export const PORTA_HIBP_FALSO = 4388; // a mesma de SENHA_VAZADA_URL_LOCAL (scripts/gerar-dev-vars.mjs)

export interface HibpFalso {
  /** Caminhos pedidos (ex.: "/range/ABCDE"), na ordem. */
  pedidos: string[];
  /** Cabeçalho Add-Padding de cada pedido. */
  padding: (string | undefined)[];
  parar: () => Promise<void>;
}

const sha1 = (texto: string) => createHash('sha1').update(texto).digest('hex').toUpperCase();

/** Sobe o servidor com a "base de vazadas" `vazadas` (senhas em texto, só em memória do teste). */
export async function subirHibpFalso(vazadas: string[]): Promise<HibpFalso> {
  const hashes = vazadas.map(sha1);
  const pedidos: string[] = [];
  const padding: (string | undefined)[] = [];
  const servidor: Server = createServer((req, res) => {
    pedidos.push(req.url ?? '');
    padding.push(req.headers['add-padding'] as string | undefined);
    const m = /^\/range\/([0-9A-F]{5})$/.exec(req.url ?? '');
    if (!m) {
      res.writeHead(400).end();
      return;
    }
    const linhas = hashes.filter((h) => h.startsWith(m[1])).map((h) => `${h.slice(5)}:42`);
    linhas.push('0000000000000000000000000000000000A:0'); // padding, como o serviço real
    res.writeHead(200, { 'content-type': 'text/plain' }).end(linhas.join('\r\n'));
  });
  await new Promise<void>((ok, falha) => {
    servidor.once('error', falha);
    servidor.listen(PORTA_HIBP_FALSO, '127.0.0.1', () => ok());
  });
  return { pedidos, padding, parar: () => new Promise((ok) => servidor.close(() => ok())) };
}
