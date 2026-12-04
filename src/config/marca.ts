// FONTE ÚNICA DA MARCA. O nome do produto mora só aqui (CLAUDE.md, "Marca e renomeação").
// Interface, <title>, metadados, e-mails e manifest do PWA leem deste objeto; testes também.
// Renomear o produto = mudar este arquivo + o checklist da seção 8 do ESCOPO, sem refatorar nada.
//
// URL e e-mail de contato são marcadores até o endereço do app ser decidido (03-09); valores reais ficam
// em configuração de ambiente, não aqui, porque este arquivo é versionado e público.
export const marca = {
  nome: 'MeCusta Pro',
  nomeCurto: 'MeCusta',
  slogan: 'Precificação, vendas e metas para a sua confeitaria.',
  url: 'https://app.invalid',
  emailContato: 'contato@app.invalid',
} as const;

export type Marca = typeof marca;
