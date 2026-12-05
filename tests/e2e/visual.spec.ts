// Capturas de tela de referência das páginas do app (Fase 3, plano 03-07), nos 6 projetos: 390 / 768 / 1366 px x claro / escuro.
//
// Duas funções:
//   1. GERAR as capturas (deviceScaleFactor 2, nítidas) para o relatório e para os artefatos do CI. Vão para a pasta
//      CAPTURAS_DIR (padrão: capturas-e2e/, ignorada pelo git); para o relatório da fase usa-se
//      CAPTURAS_DIR=Claude-Outputs/capturas/fase3.
//   2. COMPARAR com a referência de pixel, mas SÓ no CI e SÓ se a referência existir (decisão do Lukas, DECISOES 2026-12-04):
//      a referência de pixel é a gerada pelo job do CI contra o build no workerd. Pixel muda de máquina para máquina
//      (fonte, antialiasing), então no servidor de dev diferença só de pixel NÃO é falha: o teste roda e salva, e pronto.
//      Enquanto a pasta de referência não existir no repositório, o CI também só captura (ver "Pendente" do 03-07-SUMMARY:
//      gerar a baseline no CI com `--update-snapshots` e commitá-la).
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './base';
import { entrar, esperarFontes } from './sessao';

const PASTA_DA_BASELINE = 'tests/e2e/visual.spec.ts-snapshots';
const comparar = Boolean(process.env.CI) && existsSync(PASTA_DA_BASELINE);

// Nítido para o relatório (e para a referência do CI: todo mundo no mesmo fator).
test.use({ deviceScaleFactor: 2 });

const PAGINAS = [
  { nome: 'inicio', rota: '/' },
  { nome: 'vendas', rota: '/vendas' },
  { nome: 'cardapio', rota: '/cardapio' },
  { nome: 'cadastros', rota: '/cadastros' },
  { nome: 'configuracoes', rota: '/configuracoes' },
] as const;

for (const pagina of PAGINAS) {
  test(`captura de ${pagina.nome}`, async ({ page }, info) => {
    const dir = process.env.CAPTURAS_DIR ?? 'capturas-e2e';
    mkdirSync(dir, { recursive: true });
    await entrar(page, pagina.rota);
    await esperarFontes(page);
    if (pagina.rota === '/configuracoes') await expect(page.locator('astro-island')).not.toHaveAttribute('ssr', /.*/); // ilha pronta
    const arquivo = join(dir, `${pagina.nome}-${info.project.name}.png`);
    await page.screenshot({ path: arquivo, fullPage: true, animations: 'disabled' });
    expect(statSync(arquivo).size, 'a captura não pode sair vazia').toBeGreaterThan(5_000);
    if (comparar) {
      await expect(page).toHaveScreenshot(`${pagina.nome}.png`, { fullPage: true, animations: 'disabled', maxDiffPixelRatio: 0.01 });
    }
  });
}
