// Unidade: a lista ÚNICA dos destinos da navegação (barra inferior, trilho e menu lateral leem a mesma). Se um destino
// mudar de nome ou de rota, muda num lugar só, e este teste mostra o que a mudança afeta.
import { describe, expect, it } from 'vitest';
import { destinoConfiguracoes, destinos, itemAtivo } from '../../src/components/navegacao/destinos';

describe('destinos: os quatro do design system, na ordem', () => {
  it('Início, Vendas, Cardápio e Cadastros, cada um com rota própria', () => {
    expect(destinos.map((d) => d.rotulo)).toEqual(['Início', 'Vendas', 'Cardápio', 'Cadastros']);
    expect(destinos.map((d) => d.rota)).toEqual(['/', '/vendas', '/cardapio', '/cadastros']);
  });

  it('id, rota e ícone não se repetem (cada destino é reconhecível)', () => {
    const todos = [...destinos, destinoConfiguracoes];
    for (const campo of ['id', 'rota', 'icone', 'rotulo'] as const) {
      expect(new Set(todos.map((d) => d[campo])).size, `campo ${campo} repetido`).toBe(todos.length);
    }
  });

  it('Configurações NÃO é um dos quatro: mora no topo (celular) ou no rodapé do menu (PC)', () => {
    expect(destinos.map((d) => d.id)).not.toContain(destinoConfiguracoes.id);
    expect(destinoConfiguracoes.rota).toBe('/configuracoes');
    expect(destinoConfiguracoes.rotulo).toBe('Configurações');
  });

  it('só Cadastros tem subitens: Receitas, Ingredientes e Custos fixos, todos dentro da própria página de Cadastros', () => {
    const comSub = destinos.filter((d) => d.subitens);
    expect(comSub.map((d) => d.id)).toEqual(['cadastros']);
    expect(comSub[0].subitens?.map((s) => s.rotulo)).toEqual(['Receitas', 'Ingredientes', 'Custos fixos']);
    // Enquanto as telas de cadastro não existem (Fase 4 em diante), os subitens levam à seção da página /cadastros.
    for (const s of comSub[0].subitens ?? []) expect(s.rota).toMatch(/^\/cadastros#[a-z-]+$/);
  });

  it('rótulos em português, sem emoji e sem nome de marca solto', () => {
    for (const d of [...destinos, destinoConfiguracoes]) {
      expect(d.rotulo).toMatch(/^[\p{L} ]+$/u);
      expect(d.rotulo.toLowerCase()).not.toContain('mecusta');
    }
  });
});

describe('itemAtivo: qual item da navegação fica marcado (aria-current)', () => {
  it.each([
    ['/', 'inicio'],
    ['/vendas', 'vendas'],
    ['/vendas/', 'vendas'],
    ['/vendas/nova', 'vendas'],
    ['/cardapio', 'cardapio'],
    ['/cadastros', 'cadastros'],
    ['/cadastros/receitas', 'cadastros'],
    ['/configuracoes', 'configuracoes'],
    ['/configuracoes/seguranca', 'configuracoes'],
  ])('%s marca %s', (caminho, esperado) => {
    expect(itemAtivo(caminho)).toBe(esperado);
  });

  it.each([['/vendasx'], ['/entrar'], ['/entrar/verificar'], ['/qualquer-coisa'], ['/configuracoesx'], ['']])(
    '%s não marca nenhum (prefixo só vale até a barra, nunca no meio do nome)',
    (caminho) => {
      expect(itemAtivo(caminho)).toBeNull();
    },
  );
});
