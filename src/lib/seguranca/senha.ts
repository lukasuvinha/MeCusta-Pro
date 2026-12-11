// Regras da NOVA senha, conferidas no servidor ANTES de chamar o Auth (Fase 3, plano 03-05).
//
// Por que conferir aqui se o Auth já confere: (1) a tela explica o problema em português, em vez de repassar uma mensagem
// técnica; (2) texto gigante nem chega ao Auth (nada de mandar 1 MB de "senha" por uma rota pública); (3) o teto é em
// BYTES, e quem digita acentos estoura sem perceber.
//
// 12 caracteres no mínimo: o comprimento protege mais que regra de símbolo (DECISOES, D9). 72 BYTES no máximo: o Supabase
// Auth guarda a senha com bcrypt, que só olha os 72 primeiros bytes; passar disso é erro, não "senha mais forte".
// UTF-8: "a" = 1 byte, "é" = 2, um emoji = 4. Por isso 37 letras "é" (74 bytes) não cabem e 36 (72 bytes) cabem.

export const MIN_CARACTERES_DA_SENHA = 12;
export const MAX_BYTES_DA_SENHA = 72;

const codificador = new TextEncoder();

export function bytesUtf8(texto: string): number {
  return codificador.encode(texto).length;
}

import { marca } from '../../config/marca';

export type ProblemaDaSenha = 'vazia' | 'curta' | 'longa' | 'comum' | 'diferente';

/** O que dizer à dona para cada problema (texto direto; o teto de 72 bytes aparece em palavras de gente). */
export const MENSAGENS_DA_SENHA: Record<ProblemaDaSenha, string> = {
  vazia: 'Escolha a nova senha.',
  curta: `A senha precisa ter pelo menos ${MIN_CARACTERES_DA_SENHA} caracteres.`,
  longa: `A senha é grande demais: o limite é ${MAX_BYTES_DA_SENHA} bytes (letras com acento valem 2). Use uma frase mais curta.`,
  comum: 'Essa senha é fácil de adivinhar (sequência, repetição, palavra comum, o seu e-mail ou o nome do app). Prefira uma frase com 4 ou mais palavras.',
  diferente: 'As duas senhas digitadas não são iguais.',
};

// ---------------------------------------------------------------------------------------------------------------------
// Senhas fáceis de adivinhar (Fase 3.1, F12 da auditoria 019, decisão P9). A regra era só de tamanho, e "123456789012" ou
// "aaaaaaaaaaaa" passavam. Um atacante com uma lista de senhas tenta primeiro exatamente isto: sequências, repetições,
// linhas do teclado, palavras comuns com números no fim, o próprio e-mail e o nome do serviço. A lista é curta de
// propósito: o filtro largo é a checagem de senha VAZADA (senha-vazada.ts), que cobre milhões de senhas reais.
// ---------------------------------------------------------------------------------------------------------------------

/** Sequências conhecidas (em minúsculas). Uma senha que é um pedaço delas (em qualquer sentido) é sequência. */
const SEQUENCIAS = [
  '01234567890123456789',
  'abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz',
  'qwertyuiopasdfghjklçzxcvbnm',
  'qwertyuiop', 'asdfghjklç', 'asdfghjkl', 'zxcvbnm', '1qaz2wsx3edc4rfv', 'qazwsxedcrfv',
];

/** Palavras que encabeçam as listas de senhas vazadas (em português e em inglês). */
const PALAVRAS_COMUNS = [
  'password', 'senha', 'qwerty', 'admin', 'welcome', 'letmein', 'iloveyou', 'teamo', 'monkey', 'dragon', 'abc', 'futebol',
  'brasil', 'flamengo', 'corinthians', 'palmeiras', 'saopaulo', 'vasco', 'gremio', 'cruzeiro', 'mudar', 'trocar', 'acesso',
  'login', 'entrar', 'confeitaria', 'mudar123',
];

/** Só letras e dígitos, em minúsculas: "Pass-word 12" e "password12" são a mesma tentativa para quem chuta. */
function essencia(texto: string): string {
  return texto.toLowerCase().normalize('NFC').replace(/[^\p{L}\p{N}]/gu, '');
}

/** O texto inteiro é um pedaço de uma sequência conhecida, lida para a frente ou para trás? */
function ehSequencia(t: string): boolean {
  if (t.length < 4) return false;
  const invertido = [...t].reverse().join('');
  return SEQUENCIAS.some((seq) => seq.includes(t) || seq.includes(invertido));
}

/** Também pega "qwertyuiop12" e "asdfghjklçç1": sequência de 8 ou mais com até 3 caracteres quaisquer antes ou depois. */
function quaseSequencia(t: string): boolean {
  for (let antes = 0; antes <= 3; antes++) {
    for (let depois = 0; antes + depois <= 3; depois++) {
      const miolo = t.slice(antes, t.length - depois);
      if (miolo.length >= 8 && ehSequencia(miolo)) return true;
    }
  }
  return false;
}

/** A senha é fácil de adivinhar? `email` (opcional): a parte antes do "@" não pode estar dentro da senha. */
function ehComum(senha: string, email?: string): boolean {
  const t = essencia(senha);
  if (t.length === 0) return false;
  // Poucos caracteres diferentes: "aaaaaaaaaaaa", "abababababab", "112211221122".
  if (new Set(t).size < 4) return true;
  if (ehSequencia(t) || quaseSequencia(t)) return true;
  // Palavra comum cercada só de dígitos ou sequência: "password1234", "1234senha", "senha1234567".
  const semNumeros = t.replace(/^\d+|\d+$/g, '');
  if (PALAVRAS_COMUNS.includes(semNumeros)) return true;
  // O nome do serviço (lido de marca.ts) e a parte local do e-mail, com 4 ou mais caracteres.
  const proibidos = [essencia(marca.nome), essencia(marca.nomeCurto)];
  if (email) proibidos.push(essencia(email.split('@')[0] ?? ''));
  return proibidos.some((p) => p.length >= 4 && t.includes(p));
}

/** `null` = a senha serve. Senão, o primeiro problema, na ordem: vazia, longa, curta, comum, diferente. */
export function validarNovaSenha(senha: string, confirmacao: string, contexto: { email?: string } = {}): ProblemaDaSenha | null {
  if (senha === '') return 'vazia';
  // O teto vem antes do mínimo para texto gigante não gastar nem a contagem de caracteres. Conta bytes de verdade.
  if (bytesUtf8(senha) > MAX_BYTES_DA_SENHA) return 'longa';
  if (Array.from(senha).length < MIN_CARACTERES_DA_SENHA) return 'curta';
  if (ehComum(senha, contexto.email)) return 'comum';
  if (senha !== confirmacao) return 'diferente';
  return null;
}
