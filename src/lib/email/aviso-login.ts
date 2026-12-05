// Os dois avisos de tentativa de login (Fase 3, plano 03-05, opção B decidida pelo Lukas em 2026-12-05) e o jeito
// seguro de mandá-los. Quem DECIDE se é hora de avisar é o banco (migration `aviso_login`); aqui só se monta o texto e
// se envia.
//
//   * ALERTA AO ADMINISTRADOR: um e-mail chegou ao teto de tentativas. Vai para um endereço FIXO (o administrador, vindo
//     do segredo ADMIN_ALERT_EMAIL), cita a conta MASCARADA e sai exista a conta ou não. Como o destinatário nunca muda
//     e o texto não diz se a conta existe, o alerta não ajuda ninguém a descobrir quais e-mails têm conta.
//   * AVISO À DONA: login CERTO depois de falhas nas últimas 24 h: "houve N tentativas falhas, foi você?". Só chega a
//     quem acabou de provar que é a dona.
//
// Os textos não levam IP, cidade nem aparelho: o aviso fala de QUANTAS tentativas, não de DE ONDE (e o público do
// repositório e dos relatórios não deve ver esses dados em lugar nenhum).
import { marca } from '../../config/marca';
import type { EnviadorDeEmail, MensagemDeEmail } from './enviar';

const LIMITE_DO_EMAIL = 254;

/**
 * "ana@doces.example" -> "a***@doces.example". O administrador reconhece a conta sem que o e-mail inteiro viaje.
 *  - mostra a 1ª letra do nome SÓ se o nome tiver 2 ou mais caracteres e a 1ª for letra ou número (com 1 letra, mostrar
 *    seria entregar o nome inteiro; símbolo, emoji e caractere invisível nunca aparecem);
 *  - sempre 3 asteriscos: o tamanho do nome não vaza;
 *  - o domínio aparece (identifica a confeitaria), mas só com letras, números, ponto e hífen: qualquer outro caractere
 *    (quebra de linha, espaço, "<") vira "?", para o texto do e-mail não ser alterado por um endereço hostil;
 *  - entrada que não parece e-mail (sem "@", nome ou domínio vazio, acima de 254 caracteres, não é texto) vira "***".
 */
export function mascararEmail(email: unknown): string {
  if (typeof email !== 'string' || email.length > LIMITE_DO_EMAIL) return '***';
  const arroba = email.lastIndexOf('@');
  if (arroba <= 0 || arroba === email.length - 1) return '***';
  const nome = Array.from(email.slice(0, arroba));
  const dominio = email.slice(arroba + 1).replace(/[^\p{L}\p{N}.-]/gu, '?');
  const primeira = nome[0];
  const mostra = nome.length >= 2 && /^[\p{L}\p{N}]$/u.test(primeira) ? primeira : '';
  return `${mostra}***@${dominio}`;
}

/** Alerta imediato ao administrador (a conta já vem mascarada: ver `mascararEmail`). */
export function mensagemAlertaAdmin(para: string, contaMascarada: string): MensagemDeEmail {
  return {
    para,
    assunto: `${marca.nome}: muitas tentativas de entrada falharam`,
    texto: [
      `Uma conta chegou ao limite de tentativas de entrada com senha errada: ${contaMascarada}`,
      '',
      'O acesso dessa conta ficou em espera (no máximo 10 minutos por vez). Nada foi bloqueado para sempre.',
      '',
      'Este alerta não quer dizer que a conta exista: o aviso sai igual para e-mails cadastrados e não cadastrados, ' +
        'justamente para não revelar quem tem conta. Se for um padrão (muitos alertas seguidos), vale olhar o log do servidor.',
      '',
      `Você recebe este e-mail no máximo uma vez por dia para cada conta. ${marca.nome}`,
    ].join('\n'),
  };
}

/** Aviso à dona depois de um login certo: quantas tentativas falharam desde o último dia. */
export function mensagemAvisoDona(para: string, tentativas: number): MensagemDeEmail {
  const n = Number.isFinite(tentativas) ? Math.max(1, Math.floor(tentativas)) : 1;
  const quantas = n === 1 ? '1 tentativa' : `${n} tentativas`;
  return {
    para,
    assunto: `${marca.nome}: houve tentativas de entrada na sua conta`,
    texto: [
      `Antes de você entrar agora, houve ${quantas} com senha errada na sua conta nas últimas 24 horas. Foi você?`,
      '',
      'Se foi você (senha digitada errada), pode ignorar este e-mail.',
      '',
      'Se NÃO foi você, alguém pode estar tentando adivinhar a sua senha. Troque-a agora: na tela de entrada, use ' +
        '"Esqueci minha senha" e crie uma senha nova e longa. Ao trocar, os outros aparelhos conectados são desconectados.',
      '',
      `Você recebe este aviso no máximo uma vez por dia. ${marca.nome}`,
    ].join('\n'),
  };
}

/**
 * Envia sem nunca lançar: devolve true se enviou, false se não (sem enviador configurado ou falha). Um e-mail de aviso
 * que falha NÃO pode derrubar nem atrasar o login. O log leva o rótulo do aviso e a causa, nunca o destinatário.
 */
export async function tentarEnviar(enviador: EnviadorDeEmail | null, mensagem: MensagemDeEmail, rotulo: string): Promise<boolean> {
  if (!enviador) {
    console.error(`aviso-login (${rotulo}): nenhum enviador de e-mail configurado; aviso não enviado.`);
    return false;
  }
  try {
    await enviador.enviar(mensagem);
    return true;
  } catch (e) {
    const causa = e instanceof Error ? e.message.split(mensagem.para).join('<destinatário>') : 'erro desconhecido';
    console.error(`aviso-login (${rotulo}): falha ao enviar o e-mail: ${causa}`);
    return false;
  }
}
