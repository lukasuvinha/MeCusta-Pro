#!/usr/bin/env node
// Check do compilador do Astro, rodado pelo npm antes de `dev` e de `build` (predev/prebuild).
// Uso: node scripts/verificar-compilador.mjs   (sai com 1 se o compilador não carregar; nunca falha por causa de rede)
//
// Por que existe (achado de 2026-12-04, DECISOES): o binário nativo do compilador do Astro 7 na versão 0.5.3 tem
// instruções BMI2 e, em CPU anterior a 2013, o kernel mata o processo com SIGILL ("Illegal instruction") no momento em
// que o arquivo .node é carregado. Sem este check, o `astro build` morre sem explicar nada. O projeto fixa a 0.5.2
// (`overrides` no package.json), que roda em qualquer x86-64; este script confere que isso continua valendo.
//
// Por que um PROCESSO FILHO: o SIGILL não é uma exceção do JavaScript, é o kernel matando o processo inteiro. `try/catch`
// não pega. Carregando o compilador num filho, só ele morre, e este script lê como ele morreu e explica.
//
// Duas tarefas:
//   1. carregar o compilador do jeito que o Astro carrega (resolvendo a partir do pacote `astro`, porque o pino faz o npm
//      aninhar o pacote em node_modules/astro/node_modules) e compilar um .astro mínimo;
//   2. se o pino ainda estiver no package.json, perguntar ao registry do npm se a 0.5.4 (a versão com a correção) já
//      saiu, e avisar que é hora de cumprir a condição de saída. Essa consulta tem tempo-limite curto, não envia nada
//      além do nome do pacote e, offline ou com erro, segue em silêncio. Desligável com VERIFICAR_COMPILADOR_SEM_REDE=1.
// Sem dependência nova: só módulos do Node.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const ACHADO = 'Claude-Outputs/achado-2026-12-04-cpu-sem-avx2-astro.md';
export const PLANO_B = 'infra/dev/compilador-astro-wasm.sh';
export const VERSAO_CORRIGIDA = '0.5.4';
const PACOTE_PINADO = '@astrojs/compiler-rs';
const URL_REGISTRY = 'https://registry.npmjs.org/@astrojs%2Fcompiler-binding/latest';
const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const LIMITE_STDERR = 2_000;

// Código do filho (CommonJS, via `node -e`). Compila um .astro de verdade: carregar o binding sem usar não provaria que
// ele compila. Se o resultado vier vazio, a promessa rejeita e o filho sai com 1 (erro comum, não SIGILL).
export const CODIGO_FILHO = `
const { createRequire } = require('node:module');
const { pathToFileURL } = require('node:url');
const rAstro = createRequire(require.resolve('astro/package.json'));
import(pathToFileURL(rAstro.resolve('@astrojs/compiler-rs')).href).then((c) => {
  const r = c.transform('---\\nconst a = 1;\\n---\\n<p>{a}</p>', { filename: '/verificacao.astro' });
  if (typeof r.code !== 'string' || r.code.length === 0) throw new Error('o compilador devolveu código vazio');
});
`;

const SEMVER = /^(\d{1,6})\.(\d{1,6})\.(\d{1,6})$/;

/** Compara duas versões x.y.z estáveis, número a número. Devolve 1, 0 ou -1; null se alguma for inválida. */
export function compararVersoes(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return null;
  const pa = SEMVER.exec(a);
  const pb = SEMVER.exec(b);
  if (!pa || !pb) return null; // inclui pré-lançamento ("0.5.4-beta.1"): não conta como correção publicada
  for (let i = 1; i <= 3; i++) {
    const d = Number(pa[i]) - Number(pb[i]);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Lê como o filho terminou. tipo: 'ok' | 'sigill' | 'erro', com a mensagem a mostrar. */
export function interpretarFilho({ status, signal, stderr = '' }) {
  if (status === 0 && !signal) return { tipo: 'ok', mensagem: '' };
  // 132 = 128 + 4: é como um shell informa um filho morto pelo sinal 4 (SIGILL).
  if (signal === 'SIGILL' || status === 132) {
    return {
      tipo: 'sigill',
      mensagem: [
        'ERRO: o compilador do Astro morreu com SIGILL ("Illegal instruction").',
        'A CPU desta máquina não tem uma instrução que o binário nativo do compilador usa (BMI2/AVX2, CPUs de 2013 em diante).',
        'Causa conhecida: @astrojs/compiler-binding 0.5.3. O package.json deveria fixar a 0.5.2 em "overrides":',
        '  confira com `npm ls @astrojs/compiler-rs @astrojs/compiler-binding` (as duas em 0.5.2).',
        `Diagnóstico completo: ${ACHADO}`,
        `Plano B de emergência (só local, ver o cabeçalho do script): ${PLANO_B}`,
      ].join('\n'),
    };
  }
  const motivo = signal ? `sinal ${signal}` : `saída ${status}`;
  const detalhe = String(stderr).slice(-LIMITE_STDERR).trim();
  return {
    tipo: 'erro',
    mensagem: `ERRO: o compilador do Astro não carregou (${motivo}).${detalhe ? `\n${detalhe}` : ''}`,
  };
}

/** Avisar que a correção saiu? Só se o pino ainda estiver no package.json e a versão publicada for >= 0.5.4. */
export function deveAvisarPino(pacoteJson, publicada) {
  const pino = pacoteJson?.overrides?.[PACOTE_PINADO];
  if (!pino) return false;
  const c = compararVersoes(publicada, VERSAO_CORRIGIDA);
  return c !== null && c >= 0;
}

/** Versão `latest` do compiler-binding no registry. Nunca lança: qualquer problema (rede, tempo, resposta estranha) = null. */
export async function versaoPublicada({ fetchImpl = globalThis.fetch, timeoutMs = 1_500 } = {}) {
  try {
    const resp = await fetchImpl(URL_REGISTRY, { signal: AbortSignal.timeout(timeoutMs) });
    if (!resp?.ok) return null;
    const corpo = await resp.json();
    const v = corpo?.version;
    // Só aceita x.y.z: o valor vai para o terminal, e texto livre poderia trazer sequência de controle.
    return typeof v === 'string' && SEMVER.test(v) ? v : null;
  } catch {
    return null;
  }
}

/** Roda o código num processo filho (na raiz do projeto) e interpreta o fim dele. */
export function verificarCarga({ codigo = CODIGO_FILHO } = {}) {
  const r = spawnSync(process.execPath, ['-e', codigo], { cwd: RAIZ, encoding: 'utf8', timeout: 60_000 });
  return interpretarFilho({ status: r.status, signal: r.signal, stderr: r.stderr ?? '' });
}

export async function main() {
  const carga = verificarCarga();
  if (carga.tipo !== 'ok') {
    console.error(carga.mensagem);
    return 1;
  }
  console.log('OK: o compilador do Astro carrega e compila nesta CPU.');

  // A partir daqui nada derruba o build: é só um lembrete.
  try {
    const pacote = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    if (pacote?.overrides?.[PACOTE_PINADO] && process.env.VERIFICAR_COMPILADOR_SEM_REDE !== '1') {
      const publicada = await versaoPublicada();
      if (deveAvisarPino(pacote, publicada)) {
        console.warn(
          `AVISO: @astrojs/compiler-binding ${publicada} já foi publicado (a correção do SIGILL saiu em ${VERSAO_CORRIGIDA}).\n` +
            `O pino em 0.5.2 ("overrides" no package.json) pode sair: siga a condição de saída no DECISOES e em ${ACHADO}.`,
        );
      }
    }
  } catch {
    // package.json ilegível aqui não é problema deste check: o npm já teria falhado antes.
  }
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main();
}
