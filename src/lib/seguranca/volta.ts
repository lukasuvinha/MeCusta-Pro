// `?volta=` da tela de entrada: para onde mandar a dona depois do login. É entrada do usuário (query string), então
// só passa o que a lista abaixo permite (allowlist); qualquer outra coisa vira "/".
//
// O ataque que isto fecha (redirect aberto): o atacante manda à dona `/entrar?volta=https://site-mau`. Ela digita a senha
// certa, o app a "devolve" ao site do atacante, que imita o app e pede a senha outra vez. O link começava no domínio
// verdadeiro, então a vítima confia. Truques conhecidos que a lista barra:
//   //site-mau        o navegador lê "//" como "mesmo esquema, outro host";
//   /\site-mau        o navegador troca "\" por "/" e cai no caso acima;
//   "/\t/site-mau"    tabulação e quebra de linha são REMOVIDAS pelo navegador, e "/" + "/" vira "//";
//   /@site-mau        caractere "@" em URLs com usuário (mantido fora da lista por precaução).
const TAMANHO_MAXIMO = 512;
// Começa com UMA barra e só tem letras, dígitos e pontuação comum de caminho e query. Fica de fora: "\", "@", "#", espaço,
// aspas, "<", ">" e qualquer caractere de controle (inclui tabulação, \r e \n).
const PERMITIDO = /^\/[A-Za-z0-9_\-.~/%=&?+:,]*$/;
// Telas que não fazem sentido como destino (voltar para o login ou para a tela do código depois de entrar, ou para o logout).
const SEM_VOLTA = new Set(['/entrar', '/entrar/verificar', '/sair']);

export function caminhoDeVoltaSeguro(valor: unknown): string {
  if (typeof valor !== 'string') return '/';
  if (valor.length === 0 || valor.length > TAMANHO_MAXIMO) return '/';
  if (!PERMITIDO.test(valor)) return '/';
  if (valor.startsWith('//')) return '/';
  const caminho = valor.split('?')[0].replace(/\/+$/, '');
  if (SEM_VOLTA.has(caminho)) return '/';
  return valor;
}
