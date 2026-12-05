// Lista ÚNICA dos destinos da navegação. A barra inferior (celular), o trilho (tablet) e o menu lateral (PC) leem esta
// mesma lista: um destino novo ou renomeado muda aqui e nos três componentes ao mesmo tempo (Material 3 adaptativo: os
// quatro destinos são os mesmos em qualquer tela, só muda o componente que os desenha).
//
// Configurações NÃO é um dos quatro: o design system a põe no topo (celular) ou no rodapé do menu (trilho e PC).

/** Nome do ícone Lucide de cada destino. O componente Icone.svelte traduz o nome para o desenho (um lugar só). */
export type NomeIcone = 'inicio' | 'vendas' | 'cardapio' | 'cadastros' | 'configuracoes';

export type IdDestino = 'inicio' | 'vendas' | 'cardapio' | 'cadastros';

export interface SubItem {
  rotulo: string;
  rota: string;
}

export interface Destino {
  id: IdDestino;
  rota: string;
  rotulo: string;
  icone: NomeIcone;
  /** Só o menu lateral (>= 1200 px) mostra os subitens. */
  subitens?: readonly SubItem[];
}

export const destinos: readonly Destino[] = [
  { id: 'inicio', rota: '/', rotulo: 'Início', icone: 'inicio' },
  { id: 'vendas', rota: '/vendas', rotulo: 'Vendas', icone: 'vendas' },
  { id: 'cardapio', rota: '/cardapio', rotulo: 'Cardápio', icone: 'cardapio' },
  {
    id: 'cadastros',
    rota: '/cadastros',
    rotulo: 'Cadastros',
    icone: 'cadastros',
    // As telas de cadastro de verdade chegam nas fases seguintes. Até lá, os subitens levam à seção correspondente da
    // página /cadastros (âncora), e não a uma rota que ainda não existe e daria 404.
    subitens: [
      { rotulo: 'Receitas', rota: '/cadastros#receitas' },
      { rotulo: 'Ingredientes', rota: '/cadastros#ingredientes' },
      { rotulo: 'Custos fixos', rota: '/cadastros#custos-fixos' },
    ],
  },
];

export const destinoConfiguracoes = {
  id: 'configuracoes',
  rota: '/configuracoes',
  rotulo: 'Configurações',
  icone: 'configuracoes',
} as const;

export type ItemAtivo = IdDestino | typeof destinoConfiguracoes.id;

/** `/vendas/` e `/vendas` são a mesma página para o Astro: compara sem a barra final. */
function semBarraFinal(caminho: string): string {
  return caminho.length > 1 ? caminho.replace(/\/+$/, '') || '/' : caminho;
}

/**
 * Qual item da navegação representa a página atual (vira `aria-current="page"` e o indicador em pílula).
 * O destino vale para a própria rota e para o que vem DEPOIS de uma barra (`/vendas/nova`), nunca para um nome que só
 * começa igual (`/vendasx`). "/" é o Início só quando é exatamente "/".
 */
export function itemAtivo(caminho: string): ItemAtivo | null {
  const limpo = semBarraFinal(caminho);
  if (limpo === '/') return 'inicio';
  const candidatos = [...destinos.filter((d) => d.rota !== '/'), destinoConfiguracoes];
  const achado = candidatos.find((d) => limpo === d.rota || limpo.startsWith(`${d.rota}/`));
  return achado ? achado.id : null;
}
