// Testes de UNIDADE do check do compilador do Astro (scripts/verificar-compilador.mjs), que roda no predev/prebuild.
// Ele existe por causa do achado de 2026-12-04: o compilador 0.5.3 morre com SIGILL em CPU sem BMI2 (DECISOES).
// Aqui ficam as partes puras (comparar versões, ler o resultado do processo filho, decidir o aviso do pino) e o
// processo filho de verdade com código controlado. O SIGILL é SIMULADO (objeto com signal 'SIGILL'): provocar um de
// verdade geraria core dump na máquina; o caso real é o que o achado documenta (saída 132).
import { describe, expect, it } from 'vitest';
import {
  ACHADO,
  CODIGO_FILHO,
  PLANO_B,
  VERSAO_CORRIGIDA,
  compararVersoes,
  deveAvisarPino,
  interpretarFilho,
  verificarCarga,
  versaoPublicada,
} from '../../scripts/verificar-compilador.mjs';

describe('compararVersoes', () => {
  it('caminho feliz: maior, menor e igual', () => {
    expect(compararVersoes('0.5.4', '0.5.3')).toBe(1);
    expect(compararVersoes('0.5.2', '0.5.4')).toBe(-1);
    expect(compararVersoes('0.5.4', '0.5.4')).toBe(0);
  });

  it('compara número a número, não texto ("0.10.0" > "0.9.9" e "1.0.0" > "0.99.99")', () => {
    expect(compararVersoes('0.10.0', '0.9.9')).toBe(1);
    expect(compararVersoes('1.0.0', '0.99.99')).toBe(1);
  });

  it.each([
    ['vazio', ''],
    ['sem patch', '0.5'],
    ['texto', 'latest'],
    ['pré-lançamento (não conta como versão publicada estável)', '0.5.4-beta.1'],
    ['gigante', '9'.repeat(500) + '.0.0'],
    ['não string', 54 as unknown as string],
    ['nulo', null as unknown as string],
  ])('entrada ruim (%s) → null, sem lançar', (_nome, v) => {
    expect(compararVersoes(v, '0.5.4')).toBeNull();
    expect(compararVersoes('0.5.4', v)).toBeNull();
  });
});

describe('interpretarFilho: leitura do processo que carrega o compilador', () => {
  it('saída 0 → ok', () => {
    expect(interpretarFilho({ status: 0, signal: null }).tipo).toBe('ok');
  });

  it('morto por SIGILL (sinal) → sigill, com mensagem que explica a causa e aponta o achado e o plano B', () => {
    const r = interpretarFilho({ status: null, signal: 'SIGILL' });
    expect(r.tipo).toBe('sigill');
    expect(r.mensagem).toContain('SIGILL');
    expect(r.mensagem).toContain(ACHADO);
    expect(r.mensagem).toContain(PLANO_B);
  });

  it('saída 132 (128 + 4, SIGILL visto por um shell) → sigill', () => {
    expect(interpretarFilho({ status: 132, signal: null }).tipo).toBe('sigill');
  });

  it('outro erro (pacote ausente, exceção) → erro, sem culpar a CPU', () => {
    const r = interpretarFilho({ status: 1, signal: null, stderr: 'Cannot find module' });
    expect(r.tipo).toBe('erro');
    expect(r.mensagem).not.toContain('SIGILL');
    expect(r.mensagem).toContain('Cannot find module');
  });

  it('outro sinal (SIGKILL, ex.: falta de memória) → erro, não sigill', () => {
    expect(interpretarFilho({ status: null, signal: 'SIGKILL' }).tipo).toBe('erro');
  });

  it('stderr gigante é cortado na mensagem (não despeja megabytes no terminal)', () => {
    const r = interpretarFilho({ status: 1, signal: null, stderr: 'x'.repeat(100_000) });
    expect(r.mensagem.length).toBeLessThan(3_000);
  });
});

describe('deveAvisarPino: aviso de que a correção saiu', () => {
  const comPino = { overrides: { '@astrojs/compiler-rs': '0.5.2' } };

  it(`pino presente e ${VERSAO_CORRIGIDA} publicada → avisa`, () => {
    expect(deveAvisarPino(comPino, VERSAO_CORRIGIDA)).toBe(true);
    expect(deveAvisarPino(comPino, '0.6.0')).toBe(true);
  });

  it('pino presente e só a 0.5.3 publicada → não avisa', () => {
    expect(deveAvisarPino(comPino, '0.5.3')).toBe(false);
  });

  it('sem pino → não avisa (a condição de saída já foi cumprida)', () => {
    expect(deveAvisarPino({}, '0.9.0')).toBe(false);
    expect(deveAvisarPino({ overrides: {} }, '0.9.0')).toBe(false);
  });

  it('versão publicada desconhecida (offline) ou inválida → não avisa', () => {
    expect(deveAvisarPino(comPino, null)).toBe(false);
    expect(deveAvisarPino(comPino, 'lixo')).toBe(false);
  });
});

describe('versaoPublicada: consulta ao registry nunca derruba o build', () => {
  const resposta = (corpo: unknown, ok = true) =>
    (async () => ({ ok, json: async () => corpo })) as unknown as typeof fetch;

  it('caminho feliz: devolve a versão do dist-tag latest', async () => {
    expect(await versaoPublicada({ fetchImpl: resposta({ version: '0.5.4' }) })).toBe('0.5.4');
  });

  it('erro de rede (offline) → null', async () => {
    const falha = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    expect(await versaoPublicada({ fetchImpl: falha })).toBeNull();
  });

  it('tempo esgotado → null, dentro do limite', async () => {
    const lento = ((_url: string, init: { signal: AbortSignal }) =>
      new Promise((_res, rej) => init.signal.addEventListener('abort', () => rej(init.signal.reason)))) as unknown as typeof fetch;
    const inicio = Date.now();
    expect(await versaoPublicada({ fetchImpl: lento, timeoutMs: 50 })).toBeNull();
    expect(Date.now() - inicio).toBeLessThan(2_000);
  });

  it.each([
    ['HTTP de erro', { version: '0.5.4' }, false],
    ['sem version', {}, true],
    ['version não é texto', { version: 54 }, true],
    ['version com lixo (injeção no terminal)', { version: '0.5.4\u001b[2J' }, true],
    ['corpo nulo', null, true],
  ])('resposta ruim (%s) → null', async (_nome, corpo, ok) => {
    expect(await versaoPublicada({ fetchImpl: resposta(corpo, ok as boolean) })).toBeNull();
  });
});

describe('verificarCarga: processo filho de verdade', () => {
  it('código que termina bem → ok', () => {
    expect(verificarCarga({ codigo: 'process.exit(0)' }).tipo).toBe('ok');
  });

  it('código que lança → erro, com o motivo vindo do stderr do filho', () => {
    const r = verificarCarga({ codigo: 'throw new Error("binding sumiu")' });
    expect(r.tipo).toBe('erro');
    expect(r.mensagem).toContain('binding sumiu');
  });

  it('o código padrão do filho carrega o compilador a partir do astro e compila um .astro mínimo', () => {
    expect(CODIGO_FILHO).toContain('astro/package.json');
    expect(CODIGO_FILHO).toContain('@astrojs/compiler-rs');
    expect(CODIGO_FILHO).toContain('transform');
  });
});
