// Checagem de senha VAZADA por k-anonimato (Fase 3.1, plano 05, F12 da auditoria 019, decisão P9).
//
// Por que existe: a lista curta de senha.ts pega só os padrões óbvios. Senhas reais que já vazaram em outros sites
// (milhões delas) são as primeiras que um atacante tenta. O serviço "Pwned Passwords" responde se uma senha está nessa
// base SEM receber a senha: mandamos só os 5 primeiros caracteres do SHA-1 dela, ele devolve todos os sufixos conhecidos
// com esse prefixo, e a comparação do resto é feita aqui, no Worker. O SHA-1 aqui é só um identificador combinado com o
// serviço, não proteção (a senha de verdade quem guarda é o Auth, com bcrypt).
//
// Quem chama decide o que fazer com 'indisponivel' (rede caiu, serviço lento): a tela de troca de senha deixa seguir,
// porque bloquear a troca de senha da dona por causa de um serviço de terceiros seria pior. Nunca vai a log a senha,
// o hash nem o prefixo.

export type ResultadoSenhaVazada = 'vazada' | 'limpa' | 'indisponivel';

export interface OpcoesSenhaVazada {
  /** Base do serviço, sem a barra final: o prefixo vai em `${url}/${prefixo}`. Vem de variável de ambiente. */
  url: string;
  /** Injetável para teste; padrão: o `fetch` do runtime. */
  fetch?: typeof fetch;
  /** Desiste depois disto (padrão 2 s): o login da dona não pode ficar pendurado num serviço externo. */
  timeoutMs?: number;
}

/** Serviço oficial; na nuvem a URL vem de `SENHA_VAZADA_URL` (o local e os testes apontam para um servidor falso). */
export const URL_PADRAO_SENHA_VAZADA = 'https://api.pwnedpasswords.com/range';

async function sha1Hex(texto: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(bytes), (b) => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

export async function senhaVazada(senha: string, opcoes: OpcoesSenhaVazada): Promise<ResultadoSenhaVazada> {
  // Só HTTP(S): a URL vem de configuração, mas um `file:` ou outro esquema nunca deve virar pedido.
  let base: URL;
  try {
    base = new URL(opcoes.url);
  } catch {
    return 'indisponivel';
  }
  if (base.protocol !== 'https:' && base.protocol !== 'http:') return 'indisponivel';

  const hash = await sha1Hex(senha);
  const prefixo = hash.slice(0, 5);
  const sufixo = hash.slice(5);
  const buscar = opcoes.fetch ?? fetch;
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), opcoes.timeoutMs ?? 2_000);
  try {
    const resposta = await buscar(`${opcoes.url.replace(/\/+$/, '')}/${prefixo}`, {
      // Add-Padding: o serviço acrescenta linhas falsas (contagem 0) para o tamanho da resposta não denunciar o prefixo.
      headers: { 'Add-Padding': 'true' },
      signal: controle.signal,
    });
    if (!resposta.ok) return 'indisponivel';
    const corpo = await resposta.text();
    for (const linha of corpo.split(/\r?\n/)) {
      const [suf, contagem] = linha.trim().split(':');
      // Linha de padding tem contagem 0: não conta.
      if (suf?.toUpperCase() === sufixo && Number(contagem) > 0) return 'vazada';
    }
    return 'limpa';
  } catch {
    return 'indisponivel';
  } finally {
    clearTimeout(relogio);
  }
}
