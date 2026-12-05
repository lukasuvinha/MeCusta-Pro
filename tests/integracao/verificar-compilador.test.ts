// Integração do check do compilador do Astro: roda o script DE VERDADE, como o npm faz no predev/prebuild, contra o
// node_modules atual. Verde aqui prova que o compilador instalado (pino 0.5.2) carrega e compila nesta CPU, tanto no
// servidor de dev (sem BMI2) quanto no CI. A consulta ao registry pode falhar (sem rede) sem mudar o resultado.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('scripts/verificar-compilador.mjs no ambiente atual', () => {
  it('sai com código 0 e diz que o compilador carregou', () => {
    const r = spawnSync(process.execPath, ['scripts/verificar-compilador.mjs'], { encoding: 'utf8', timeout: 30_000 });
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toMatch(/compilador do Astro .*carrega/i);
  });

  it('o compilador instalado é o 0.5.2 do pino (npm ls)', () => {
    const saida = execFileSync('npm', ['ls', '@astrojs/compiler-binding', '--json'], { encoding: 'utf8' });
    const versoes = new Set<string>();
    const andar = (no: { version?: string; dependencies?: Record<string, unknown> }, nome = '') => {
      if (nome === '@astrojs/compiler-binding' && no.version) versoes.add(no.version);
      for (const [n, filho] of Object.entries(no.dependencies ?? {})) andar(filho as typeof no, n);
    };
    andar(JSON.parse(saida));
    expect([...versoes]).toEqual(['0.5.2']);
  });

  it('roda antes de dev e de build (predev/prebuild no package.json)', () => {
    const pacote = JSON.parse(readFileSync('package.json', 'utf8'));
    // O predev também gera o .dev.vars (plano 03-02): o check do compilador continua sendo o PRIMEIRO passo.
    expect(pacote.scripts.predev).toMatch(/^node scripts\/verificar-compilador\.mjs( && |$)/);
    expect(pacote.scripts.prebuild).toBe('node scripts/verificar-compilador.mjs');
  });

  it('com rede desligada por variável, não consulta o registry e continua com saída 0', () => {
    const r = spawnSync(process.execPath, ['scripts/verificar-compilador.mjs'], {
      encoding: 'utf8',
      timeout: 30_000,
      env: { ...process.env, VERIFICAR_COMPILADOR_SEM_REDE: '1' },
    });
    expect(r.status, r.stderr).toBe(0);
  });
});
