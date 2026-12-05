// Peças da recuperação de senha que precisam ser testáveis sem subir o app (Fase 3, plano 03-05).

/**
 * Parece um e-mail? Só um filtro grosseiro para NÃO chamar o Auth com lixo (texto gigante, espaços, aspas, "<script>"):
 * a conferência de verdade é do Auth. Não depende de a conta existir, então responder diferente aqui não revela nada.
 * 254 é o limite de tamanho de um endereço de e-mail.
 */
export function emailPareceValido(email: string): boolean {
  return email.length <= 254 && /^[^\s@<>'"`;,()[\]\\]+@[^\s@<>'"`;,()[\]\\]+\.[^\s@<>'"`;,()[\]\\]+$/.test(email);
}

/**
 * O `token_hash` do link: texto opaco, só letras, números, "_" e "-" (o prefixo "pkce_" tem sublinhado). Qualquer outra
 * coisa nem chega ao Auth. O formato exato (hexadecimal de 56 caracteres hoje) é decisão do Auth e pode mudar, por isso
 * a regra aqui é só "cara de token", não o tamanho certo.
 */
export function tokenHashValido(valor: string): boolean {
  return /^[A-Za-z0-9_-]{8,128}$/.test(valor);
}

/** O único tipo de link que /auth/confirmar aceita. Magic link, convite, cadastro e troca de e-mail NÃO passam por ali. */
export const TIPO_DO_LINK_DE_RECUPERACAO = 'recovery';

/** Para onde /auth/confirmar manda quando o link não serve (vencido, já usado, adulterado): sempre o mesmo destino. */
export const DESTINO_DO_LINK_INVALIDO = '/esqueci-a-senha?erro=link';
