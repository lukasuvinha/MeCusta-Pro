// E2E da navegação adaptativa (Fase 3, plano 03-07, APP-03), nos 6 projetos: 390 / 768 / 1366 px x claro / escuro.
//
// O que só o navegador mostra: QUAL componente aparece em cada largura (barra inferior < 600, trilho 600-1199, menu lateral
// >= 1200), que o item da página atual leva aria-current="page" e o indicador em pílula, que clicar leva à rota, que
// Configurações muda de lugar, e que cada página vazia dá uma instrução (nunca "Sem dados").
import { type Page } from '@playwright/test';
import { expect, test } from './base';
import { corDoToken, entrar, temaDe } from './sessao';

type Componente = 'barra-inferior' | 'trilho' | 'menu-lateral';
const componenteDaLargura = (largura: number): Componente =>
  largura < 600 ? 'barra-inferior' : largura < 1200 ? 'trilho' : 'menu-lateral';

const ROTAS = [
  { rotulo: 'Início', rota: '/' },
  { rotulo: 'Vendas', rota: '/vendas' },
  { rotulo: 'Cardápio', rota: '/cardapio' },
  { rotulo: 'Cadastros', rota: '/cadastros' },
] as const;

/** A navegação principal visível agora (as outras duas existem no HTML, mas estão com display:none). */
const navVisivel = (page: Page) => page.locator('nav[data-navegacao]:visible');

test.describe('navegação adaptativa', () => {
  test('mostra SÓ o componente da largura: barra inferior, trilho ou menu lateral', async ({ page }) => {
    await entrar(page);
    const largura = page.viewportSize()?.width ?? 0;
    const esperado = componenteDaLargura(largura);
    await expect(navVisivel(page)).toHaveCount(1);
    await expect(navVisivel(page)).toHaveAttribute('data-navegacao', esperado);
    // Os outros dois existem no HTML e não aparecem (nem para leitor de tela: display:none).
    for (const outro of (['barra-inferior', 'trilho', 'menu-lateral'] as const).filter((c) => c !== esperado)) {
      await expect(page.locator(`nav[data-navegacao="${outro}"]`)).toBeHidden();
    }
    const caixa = await navVisivel(page).boundingBox();
    if (esperado === 'barra-inferior') {
      expect(caixa?.height).toBe(80);
      expect(caixa?.width).toBe(largura);
      // colada embaixo da janela
      expect((caixa?.y ?? 0) + (caixa?.height ?? 0)).toBe(page.viewportSize()?.height);
    }
    if (esperado === 'menu-lateral') expect(caixa?.width).toBe(272);
    if (esperado === 'trilho') expect(caixa?.width).toBe(80);
  });

  test('os 4 destinos, com rótulo visível, na ordem do design system', async ({ page }) => {
    await entrar(page);
    const links = navVisivel(page).locator('a[data-destino]');
    await expect(links).toHaveText(ROTAS.map((r) => r.rotulo));
    for (const r of ROTAS) {
      const link = navVisivel(page).getByRole('link', { name: r.rotulo, exact: true });
      await expect(link).toHaveAttribute('href', r.rota);
      // Ícone é enfeite: o nome do link vem do texto, e o SVG fica fora da árvore de acessibilidade.
      await expect(link.locator('svg')).toHaveAttribute('aria-hidden', 'true');
    }
  });

  for (const destino of ROTAS) {
    test(`clicar em ${destino.rotulo} leva a ${destino.rota}, marca aria-current e mostra o indicador em pílula`, async ({ page }, info) => {
      await entrar(page);
      await expect(navVisivel(page)).toHaveCount(1); // espera o CSS valer: só uma navegação visível
      await navVisivel(page).getByRole('link', { name: destino.rotulo, exact: true }).click();
      await expect(page).toHaveURL(new RegExp(`${destino.rota === '/' ? '/' : destino.rota}$`));
      const atual = navVisivel(page).locator('[aria-current="page"]');
      await expect(atual).toHaveCount(1);
      await expect(atual).toHaveText(destino.rotulo);
      // Indicador do item ativo: pílula na cor s-c (design system). Na barra inferior mede 64 x 32.
      const indicador = atual.locator('.indicador');
      const estilo = await indicador.evaluate((el) => {
        const s = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return { fundo: s.backgroundColor, largura: Math.round(r.width), altura: Math.round(r.height) };
      });
      expect(estilo.fundo).toBe(corDoToken('s-c', temaDe(info)));
      if ((page.viewportSize()?.width ?? 0) < 1200) expect([estilo.largura, estilo.altura]).toEqual([64, 32]);
      // Os outros itens NÃO têm a marca.
      await expect(navVisivel(page).locator('a[data-destino]:not([aria-current])')).toHaveCount(3);
      await expect(page.getByRole('heading', { level: 1 })).toHaveText(destino.rotulo);
    });
  }

  test('Configurações: ícone no topo no celular, rodapé do menu no trilho e no menu lateral', async ({ page }) => {
    await entrar(page);
    const largura = page.viewportSize()?.width ?? 0;
    const link = page.getByRole('link', { name: 'Configurações', exact: true });
    await expect(link).toHaveCount(1); // um só visível: o outro lugar está display:none
    if (largura < 600) {
      await expect(page.getByRole('banner').getByRole('link', { name: 'Configurações' })).toBeVisible();
    } else {
      await expect(navVisivel(page).getByRole('link', { name: 'Configurações' })).toBeVisible();
    }
    const caixa = await link.boundingBox();
    expect(caixa?.width ?? 0).toBeGreaterThanOrEqual(44);
    expect(caixa?.height ?? 0).toBeGreaterThanOrEqual(44);
    await link.click();
    await expect(page).toHaveURL(/\/configuracoes$/);
    await expect(page.getByRole('link', { name: 'Configurações', exact: true })).toHaveAttribute('aria-current', 'page');
    // Estando em Configurações, nenhum dos 4 destinos fica marcado.
    await expect(navVisivel(page).locator('a[data-destino][aria-current]')).toHaveCount(0);
  });

  test('só o menu lateral (>= 1200) mostra Receitas, Ingredientes e Custos fixos sob Cadastros', async ({ page }) => {
    await entrar(page);
    const largura = page.viewportSize()?.width ?? 0;
    for (const nome of ['Receitas', 'Ingredientes', 'Custos fixos']) {
      const sub = page.getByRole('link', { name: nome, exact: true });
      if (largura >= 1200) {
        await expect(sub).toBeVisible();
        await expect(sub).toHaveAttribute('href', new RegExp(`^/cadastros#`));
      } else {
        await expect(sub).toHaveCount(0); // nem visível nem na árvore de acessibilidade
      }
    }
  });

  test('a barra do topo mostra o nome da confeitaria (lido pela API com o token da dona)', async ({ page }) => {
    await entrar(page);
    await expect(page.getByRole('banner')).toContainText(process.env.E2E_CONFEITARIA ?? '(sem nome)');
  });

  test('cada página sem dados dá uma instrução (estado vazio), nunca "Sem dados"', async ({ page }) => {
    await entrar(page);
    for (const r of ROTAS) {
      await page.goto(r.rota);
      const vazios = page.locator('[data-estado-vazio]');
      expect(await vazios.count(), `${r.rota} precisa de pelo menos um estado vazio`).toBeGreaterThan(0);
      for (const texto of await vazios.allInnerTexts()) {
        expect(texto.trim().length, `${r.rota}: instrução curta demais`).toBeGreaterThan(30);
        expect(texto, `${r.rota}: estado vazio genérico`).not.toMatch(/sem dados|nenhum dado|vazio/i);
      }
    }
  });

  test('o "pular para o conteúdo" é o primeiro Tab e leva ao <main>', async ({ page }) => {
    await entrar(page);
    await page.keyboard.press('Tab');
    const pular = page.getByRole('link', { name: 'Pular para o conteúdo' });
    await expect(pular).toBeFocused();
    await expect(pular).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#conteudo$/);
  });

  test('a tela de entrada NÃO tem navegação (só quem tem sessão vê o app)', async ({ page }) => {
    await page.goto('/entrar');
    await expect(page.locator('nav[data-navegacao]')).toHaveCount(0);
  });
});
