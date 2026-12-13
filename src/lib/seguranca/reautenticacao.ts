// O código de reautenticação que a dona digita (Fase 3.1, plano 10, D8 da 022).
//
// O Auth manda ao e-mail um código de 6 dígitos (`reauthenticate()`), e a troca de senha de uma sessão com mais de 24 h só
// passa com ele (`updateUser({ ..., nonce })`). Aqui se confere só o FORMATO, antes de ir ao Auth: texto mal formado é
// recusado sem gastar uma tentativa da dona (não é palpite: nem tem a forma de um código). Só os dígitos ASCII 0-9 valem
// (`\d` do JavaScript com a flag `u` não inclui outros alfabetos, mas a lista explícita deixa isso óbvio); espaços comuns
// são aceitos e removidos (a dona pode copiar "123 456"), quebra de linha e tabulação não. O tamanho é conferido antes da
// expressão regular, para um texto gigante não custar nada.

const SO_DIGITOS = /^[0-9]{6}$/;

export function lerCodigoDeReautenticacao(texto: unknown): string | null {
  if (typeof texto !== 'string' || texto.length > 32) return null;
  const limpo = texto.trim().replace(/ /g, '');
  return SO_DIGITOS.test(limpo) ? limpo : null;
}
