// Envio de e-mail do app (Fase 3, plano 03-05). Uma INTERFACE pequena e um adaptador para o Mailpit (a caixa de e-mail de
// desenvolvimento, que só recebe e mostra; nada sai para a internet). O adaptador do provedor real entra no 03-09,
// depois da escolha do provedor (Q5): ele implementa a mesma interface e o resto do app não muda.
//
// Por que uma interface e não "chamar o Mailpit direto": o código que decide AVISAR (aviso-login.ts) não precisa saber
// por onde o e-mail sai. Trocar o destino é trocar quem implementa `EnviadorDeEmail`.
//
// Segurança:
//   - o adaptador do Mailpit só aceita endereço do PRÓPRIO computador (127.0.0.1, localhost, ::1). Um MAILPIT_URL
//     apontando para fora seria um jeito de o app mandar e-mail (e dado) para um servidor qualquer;
//   - destinatário e assunto são conferidos ANTES de montar o pedido: quebra de linha neles é o clássico "injeção de
//     cabeçalho de e-mail" (colocar um Bcc: escondido). O Mailpit monta o JSON, não o cabeçalho cru, mas a conferência
//     fica porque o adaptador do provedor real vai herdar o mesmo contrato;
//   - o pedido tem tempo limite: um servidor de e-mail travado não pode segurar a tela de login;
//   - a mensagem de erro não copia a resposta do servidor (ela poderia trazer o endereço do destinatário).
import { marca } from '../../config/marca';

export interface MensagemDeEmail {
  para: string;
  assunto: string;
  texto: string;
}

export interface EnviadorDeEmail {
  /** Envia ou LANÇA. Quem chama decide o que fazer com a falha (aviso-login.ts: registra no log e segue). */
  enviar(mensagem: MensagemDeEmail): Promise<void>;
}

/** Tempo máximo do pedido ao servidor de e-mail, em milissegundos. */
export const TEMPO_LIMITE_DO_ENVIO_MS = 3000;

const ENDERECOS_LOCAIS = new Set(['127.0.0.1', 'localhost', '[::1]', '::1']);
// Formato mínimo de e-mail: sem espaço, sem < > , ; e sem quebra de linha. Não pretende validar o endereço (quem valida é o
// provedor), só impedir que o texto vire outra coisa no pedido.
const EMAIL_SIMPLES = /^[^\s@<>,;"]{1,64}@[^\s@<>,;"]{1,255}\.[^\s@<>,;"]{2,63}$/;

function conferirMensagem(m: MensagemDeEmail): void {
  if (typeof m.para !== 'string' || m.para.length > 254 || !EMAIL_SIMPLES.test(m.para)) {
    throw new Error('destinatário inválido');
  }
  if (typeof m.assunto !== 'string' || m.assunto.trim() === '' || m.assunto.length > 200 || /[\r\n\u0000]/.test(m.assunto)) {
    throw new Error('assunto inválido');
  }
  if (typeof m.texto !== 'string' || m.texto.length > 20_000 || m.texto.includes('\u0000')) {
    throw new Error('texto inválido');
  }
}

/** Adaptador do Mailpit (API HTTP `POST /api/v1/send`). `buscar` existe para o teste de unidade trocar o `fetch`. */
export function criarEnviadorMailpit(urlBase: string, remetente: string, buscar: typeof fetch = fetch): EnviadorDeEmail {
  let base: URL;
  try {
    base = new URL(urlBase);
  } catch {
    throw new Error('MAILPIT_URL inválida');
  }
  if (base.protocol !== 'http:' || !ENDERECOS_LOCAIS.has(base.hostname)) {
    throw new Error('MAILPIT_URL: só aceita endereço do próprio computador');
  }
  const destino = `${base.origin}/api/v1/send`;

  return {
    async enviar(mensagem) {
      conferirMensagem(mensagem);
      const resposta = await buscar(destino, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          From: { Email: remetente },
          To: [{ Email: mensagem.para }],
          Subject: mensagem.assunto,
          Text: mensagem.texto,
        }),
        signal: AbortSignal.timeout(TEMPO_LIMITE_DO_ENVIO_MS),
      });
      if (!resposta.ok) throw new Error(`o servidor de e-mail respondeu ${resposta.status}`);
    },
  };
}

/**
 * O enviador que o ambiente configura, ou null. Hoje só existe o Mailpit (variável MAILPIT_URL, só no desenvolvimento
 * local). Sem a variável, ou com um endereço que o adaptador recusa, devolve null e NUNCA lança: um problema de
 * configuração de e-mail não pode derrubar a tela de login.
 */
export function enviadorDoAmbiente(ambiente: { MAILPIT_URL?: string }): EnviadorDeEmail | null {
  const url = ambiente.MAILPIT_URL;
  if (typeof url !== 'string' || url === '') return null;
  try {
    return criarEnviadorMailpit(url, marca.emailContato);
  } catch {
    return null;
  }
}
