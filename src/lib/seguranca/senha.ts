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

export type ProblemaDaSenha = 'vazia' | 'curta' | 'longa' | 'diferente';

/** O que dizer à dona para cada problema (texto direto; o teto de 72 bytes aparece em palavras de gente). */
export const MENSAGENS_DA_SENHA: Record<ProblemaDaSenha, string> = {
  vazia: 'Escolha a nova senha.',
  curta: `A senha precisa ter pelo menos ${MIN_CARACTERES_DA_SENHA} caracteres.`,
  longa: `A senha é grande demais: o limite é ${MAX_BYTES_DA_SENHA} bytes (letras com acento valem 2). Use uma frase mais curta.`,
  diferente: 'As duas senhas digitadas não são iguais.',
};

/** `null` = a senha serve. Senão, o primeiro problema, na ordem: vazia, longa, curta, diferente. */
export function validarNovaSenha(senha: string, confirmacao: string): ProblemaDaSenha | null {
  if (senha === '') return 'vazia';
  // O teto vem antes do mínimo para texto gigante não gastar nem a contagem de caracteres. Conta bytes de verdade.
  if (bytesUtf8(senha) > MAX_BYTES_DA_SENHA) return 'longa';
  if (Array.from(senha).length < MIN_CARACTERES_DA_SENHA) return 'curta';
  if (senha !== confirmacao) return 'diferente';
  return null;
}
