// Acessibilidade das páginas do app (Fase 3, plano 03-07), nos 6 projetos: 390 / 768 / 1366 px x claro / escuro.
//
// Regras do design system (README, "Regras para quem implementa" 3, 4 e 5):
//   - axe-core sem violação (WCAG 2.x A e AA, incluindo contraste de texto) nas duas cores;
//   - o Tab percorre TODOS os controles visíveis, e cada um mostra o anel de foco (2 px na cor de ação);
//   - alvos de toque >= 44 px;
//   - nenhuma barra de rolagem horizontal (e nada de rolagem aninhada vazando).
import AxeBuilder from '@axe-core/playwright';
import { type Page } from '@playwright/test';
import { expect, test } from './base';
import { corDoToken, entrar, esperarFontes, temaDe } from './sessao';

const PAGINAS = ['/', '/vendas', '/cardapio', '/cadastros', '/configuracoes'] as const;

/** Espera a página e a ilha (se houver) ficarem prontas, para o axe e o Tab verem o estado final. */
async function pronta(page: Page, rota: string) {
  await page.goto(rota);
  await page.waitForLoadState('load');
  await esperarFontes(page);
  if (rota === '/configuracoes') await expect(page.locator('astro-island')).not.toHaveAttribute('ssr', /.*/);
}

test.describe('axe-core (WCAG 2 A e AA)', () => {
  for (const rota of PAGINAS) {
    test(`${rota} não tem violação`, async ({ page }) => {
      await entrar(page);
      await pronta(page, rota);
      const resultado = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      const resumo = resultado.violations.map((v) => ({ regra: v.id, impacto: v.impact, alvos: v.nodes.map((n) => n.target.join(' ')).slice(0, 5) }));
      expect(resumo, JSON.stringify(resumo, null, 2)).toEqual([]);
      // Um teste de acessibilidade que não olhou nada não prova nada: confere que o axe de fato avaliou regras.
      expect(resultado.passes.length).toBeGreaterThan(10);
    });
  }

  test('a tela de entrada também não tem violação (a fronteira pública)', async ({ page }) => {
    await page.goto('/entrar');
    await page.waitForLoadState('load');
    const resultado = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
    expect(resultado.violations.map((v) => v.id)).toEqual([]);
  });
});

test.describe('teclado', () => {
  for (const rota of PAGINAS) {
    test(`${rota}: o Tab alcança todos os controles visíveis e cada um mostra o foco`, async ({ page }, info) => {
      await entrar(page);
      await pronta(page, rota);
      const tema = temaDe(info);
      // Todo controle visível que o Tab deve alcançar (o radio do seletor é invisível por opacidade, mas é focável). Num grupo
      // de radios o Tab para em UM só (o marcado); os outros se alcançam com as setas, e o spec do tema prova isso.
      const esperados = await page.evaluate(() => {
        const todos = [...document.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), select, textarea, [tabindex]:not([tabindex="-1"])')].filter(
          (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
        );
        return todos
          .filter((el) => {
            if (!(el instanceof HTMLInputElement) || el.type !== 'radio') return true;
            const grupo = todos.filter((o): o is HTMLInputElement => o instanceof HTMLInputElement && o.type === 'radio' && o.name === el.name);
            return el === (grupo.find((o) => o.checked) ?? grupo[0]);
          })
          .map((el) => el.outerHTML.slice(0, 80));
      });
      expect(esperados.length).toBeGreaterThan(3);

      const alcancados = new Set<string>();
      const anel = corDoToken('cta', tema);
      for (let i = 0; i < esperados.length + 2; i++) {
        await page.keyboard.press('Tab');
        const foco = await page.evaluate((corAnel) => {
          const el = document.activeElement as HTMLElement | null;
          if (!el || el === document.body) return null;
          // O anel pode estar no próprio controle ou no desenho que o acompanha (o radio do seletor é invisível e o
          // anel fica no rótulo ao lado).
          const candidatos = [el, ...(el.parentElement ? [...el.parentElement.querySelectorAll<HTMLElement>('*')] : [])];
          const comAnel = candidatos.some((c) => {
            const s = getComputedStyle(c);
            return s.outlineStyle === 'solid' && s.outlineWidth === '2px' && s.outlineColor === corAnel;
          });
          return { id: el.outerHTML.slice(0, 80), comAnel };
        }, anel);
        if (!foco) continue;
        expect(foco.comAnel, `sem anel de foco em: ${foco.id}`).toBe(true);
        alcancados.add(foco.id);
      }
      for (const e of esperados) expect([...alcancados], `o Tab não chegou em: ${e}`).toContain(e);
    });
  }
});

test.describe('alvos de toque e rolagem', () => {
  for (const rota of PAGINAS) {
    test(`${rota}: links, botões e campos visíveis têm >= 44 px e a página não rola na horizontal`, async ({ page }) => {
      await entrar(page);
      await pronta(page, rota);
      const pequenos = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('a[href], button, input:not([type="hidden"]), select, textarea')]
          .filter((el) => {
            const s = getComputedStyle(el);
            return el.getClientRects().length > 0 && s.visibility !== 'hidden';
          })
          .map((el) => ({ el: el.outerHTML.slice(0, 70), r: el.getBoundingClientRect() }))
          // Link dentro de texto corrido é exceção do WCAG; aqui não há nenhum, então vale para todos.
          .filter(({ r }) => r.width < 44 || r.height < 44)
          .map(({ el, r }) => `${el} -> ${Math.round(r.width)}x${Math.round(r.height)}`),
      );
      expect(pequenos, 'alvo menor que 44 px').toEqual([]);

      const { rolagem, janela } = await page.evaluate(() => ({ rolagem: document.documentElement.scrollWidth, janela: window.innerWidth }));
      expect(rolagem, 'rolagem horizontal da página').toBeLessThanOrEqual(janela);
      // Nada de rolagem aninhada: nenhum elemento do app cria uma segunda barra de rolagem.
      const aninhadas = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>('body *')]
          .filter((el) => {
            const o = getComputedStyle(el);
            return (o.overflowX === 'auto' || o.overflowX === 'scroll' || o.overflowY === 'auto' || o.overflowY === 'scroll') && (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1);
          })
          .map((el) => el.tagName.toLowerCase() + '.' + el.className),
      );
      expect(aninhadas, 'rolagem aninhada vazando').toEqual([]);
    });
  }
});

test.describe('estrutura (landmarks)', () => {
  for (const rota of PAGINAS) {
    test(`${rota}: um <main>, um <h1>, um banner e uma navegação principal visível`, async ({ page }) => {
      await entrar(page);
      await pronta(page, rota);
      await expect(page.getByRole('main')).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByRole('banner')).toHaveCount(1);
      await expect(page.getByRole('navigation', { name: 'Principal' })).toHaveCount(1);
    });
  }
});
