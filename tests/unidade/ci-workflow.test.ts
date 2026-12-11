// Unidade: coerência do .github/workflows/ci.yml com o que a suíte precisa (achado de 2026-12-10).
//
// Por que existe: o CI ficou vermelho desde o 3565c68 por duas faltas de AMBIENTE, não de código. Uma delas: o projeto
// "astro" do Vitest (tests/integracao/xss-saida.test.ts, plano 03-07) abre um Chromium de verdade (`chromium.launch()`),
// e só o job `app` instalava o navegador. Localmente o Chromium já estava instalado, então nada acusava. Este teste lê o
// workflow como texto (sem dependência de parser de YAML) e reprova: um job que roda o Vitest sem instalar o Chromium ANTES.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const ci = readFileSync('.github/workflows/ci.yml', 'utf8');

/** Texto de cada job (do `  nome:` com 2 espaços até o próximo job ou o fim do arquivo). */
function jobs(): Map<string, string> {
  const corpo = ci.slice(ci.indexOf('\njobs:\n') + '\njobs:\n'.length);
  const partes = corpo.split(/^(?= {2}[a-z][\w-]*:\s*$)/m);
  return new Map(partes.map((p) => [p.match(/^ {2}([a-z][\w-]*):/)?.[1] ?? '', p]));
}

describe('ci.yml: o que a suíte precisa está instalado no job que a roda', () => {
  it('encontra os 3 jobs (seguranca, testes, app)', () => {
    expect([...jobs().keys()].sort()).toEqual(['app', 'seguranca', 'testes']);
  });

  it('todo job que roda o Vitest (test:js, test:cobertura ou npm test) instala o Chromium do Playwright ANTES', () => {
    const vitest = /npm (?:run test:js|run test:cobertura|test)\b/;
    const instala = /npx playwright install(?: --with-deps)? chromium/;
    const comVitest = [...jobs()].filter(([, texto]) => vitest.test(texto));
    expect(comVitest.length, 'algum job deveria rodar o Vitest').toBeGreaterThan(0);
    for (const [nome, texto] of comVitest) {
      const posInstala = texto.search(instala);
      expect(posInstala, `job ${nome}: falta "npx playwright install ... chromium"`).toBeGreaterThanOrEqual(0);
      expect(posInstala, `job ${nome}: o Chromium precisa ser instalado ANTES do Vitest`).toBeLessThan(texto.search(vitest));
    }
  });

  it('o job testes roda o teste "CAPTCHA recusado" DEPOIS da suíte, com o Auth reiniciado no segredo que sempre falha (A1 da 022)', () => {
    const testes = jobs().get('testes') ?? '';
    const passo = testes.slice(testes.indexOf('- name: CAPTCHA recusado não conta'));
    expect(testes.indexOf('- name: CAPTCHA recusado não conta'), 'falta o passo do CAPTCHA recusado').toBeGreaterThan(testes.search(/npm run test:cobertura/));
    // o segredo "sempre falha" da Cloudflare começa com 2x; o "sempre passa", com 1x
    expect(passo).toMatch(/TURNSTILE_SECRET_AUTH: 2x0{31}AA/);
    expect(passo.indexOf('npx supabase stop')).toBeLessThan(passo.indexOf('npx supabase start'));
    expect(passo.indexOf('npx supabase start')).toBeLessThan(passo.indexOf('vitest.captcha-recusado.config.ts'));
  });
});
