// Testes de UNIDADE da checagem de licenças: a função pura que decide se uma licença (expressão SPDX)
// é compatível com a AGPL-3.0-only, e a varredura de um projeto falso montado em pasta temporária.
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { avaliarLicenca, COMPATIVEIS, verificarProjeto } from '../../scripts/verificar-licencas.mjs';

describe('avaliarLicenca: caminho feliz', () => {
  it.each(['MIT', 'ISC', 'Apache-2.0', 'BSD-3-Clause', 'BSD-2-Clause', '0BSD', 'MPL-2.0', 'CC0-1.0',
    'LGPL-3.0-or-later', 'LGPL-2.1-or-later', 'OFL-1.1'])(
    '%s é compatível', (l) => expect(avaliarLicenca(l).ok).toBe(true));

  it('OFL-1.1 (licença das fontes @fontsource, Q7) entra na allowlist', () => {
    expect(COMPATIVEIS.has('OFL-1.1')).toBe(true);
  });

  it('expressões SPDX: OR basta uma compatível; AND exige todas; parênteses', () => {
    expect(avaliarLicenca('(MIT OR GPL-2.0-only)').ok).toBe(true);
    expect(avaliarLicenca('MIT AND Apache-2.0').ok).toBe(true);
    expect(avaliarLicenca('(MIT AND (BSD-3-Clause OR GPL-2.0-only))').ok).toBe(true);
  });

  it('exceção WITH é aceita quando a licença base é compatível', () => {
    expect(avaliarLicenca('Apache-2.0 WITH LLVM-exception').ok).toBe(true);
  });

  it('formato antigo { type } e lista de licenças (todas valem)', () => {
    expect(avaliarLicenca({ type: 'MIT' }).ok).toBe(true);
    expect(avaliarLicenca([{ type: 'MIT' }, { type: 'Apache-2.0' }]).ok).toBe(true);
  });
});

describe('avaliarLicenca: incompatíveis e entradas ruins', () => {
  it.each(['GPL-2.0-only', 'GPL-2.0', 'SSPL-1.0', 'BUSL-1.1', 'CC-BY-NC-4.0', 'Commons-Clause'])(
    '%s é recusada', (l) => expect(avaliarLicenca(l).ok).toBe(false));

  // Q11 (2026-12-04): dupla licença. Dependência GPL/AGPL embutida impediria licenciar o produto como
  // proprietário para um cliente, então saem da allowlist (todas as grafias de GPL-2.0+/3.0 e AGPL).
  it.each(['GPL-2.0-or-later', 'GPL-2.0+', 'GPL-3.0', 'GPL-3.0+', 'GPL-3.0-only', 'GPL-3.0-or-later',
    'AGPL-3.0', 'AGPL-3.0-only', 'AGPL-3.0-or-later'])(
    '%s (família GPL/AGPL) é recusada como dependência', (l) => expect(avaliarLicenca(l).ok).toBe(false));

  it('licença dupla com uma opção permissiva continua valendo (OR); só GPL/AGPL não', () => {
    expect(avaliarLicenca('(MIT OR GPL-3.0-only)').ok).toBe(true);
    expect(avaliarLicenca('GPL-3.0-or-later OR AGPL-3.0-only').ok).toBe(false);
    expect(avaliarLicenca('MIT AND GPL-3.0-only').ok).toBe(false);
  });

  it.each([undefined, null, '', '   ', 'UNLICENSED', 'SEE LICENSE IN LICENSE.txt', 'Proprietária'])(
    'sem licença reconhecível (%s) é recusada', (l) => expect(avaliarLicenca(l).ok).toBe(false));

  it('AND com uma incompatível é recusado; OR com todas incompatíveis também', () => {
    expect(avaliarLicenca('MIT AND GPL-2.0-only').ok).toBe(false);
    expect(avaliarLicenca('GPL-2.0-only OR SSPL-1.0').ok).toBe(false);
  });

  it('expressão malformada é recusada (sem lançar erro)', () => {
    for (const l of ['(MIT', 'MIT OR', 'AND MIT', 'MIT) OR (ISC', '(()']) expect(avaliarLicenca(l).ok).toBe(false);
  });

  it('texto gigante é recusado sem travar', () => {
    expect(avaliarLicenca('MIT OR '.repeat(10_000) + 'X').ok).toBe(false);
  });

  it('lista com uma incompatível é recusada', () => {
    expect(avaliarLicenca([{ type: 'MIT' }, { type: 'GPL-2.0-only' }]).ok).toBe(false);
  });
});

describe('verificarProjeto (pasta falsa com package-lock + node_modules)', () => {
  let raiz = '';
  afterEach(() => raiz && rmSync(raiz, { recursive: true, force: true }));

  function montar(pacotes: Record<string, { license?: unknown; instalado?: boolean; optional?: boolean }>) {
    raiz = mkdtempSync(join(tmpdir(), 'licencas-'));
    const lock: Record<string, unknown> = { '': { name: 'raiz' } };
    for (const [nome, p] of Object.entries(pacotes)) {
      const caminho = `node_modules/${nome}`;
      lock[caminho] = { version: '1.0.0', ...(p.optional ? { optional: true } : {}) };
      if (p.instalado !== false) {
        mkdirSync(join(raiz, caminho), { recursive: true });
        writeFileSync(join(raiz, caminho, 'package.json'), JSON.stringify({ name: nome, license: p.license }));
      }
    }
    writeFileSync(join(raiz, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: lock }));
    return raiz;
  }

  it('tudo compatível: nenhum problema, contagem por licença', () => {
    const r = verificarProjeto(montar({ a: { license: 'MIT' }, b: { license: 'MIT' }, '@x/c': { license: 'ISC' } }));
    expect(r.problemas).toEqual([]);
    expect(r.porLicenca).toEqual({ MIT: 2, ISC: 1 });
  });

  it('GPL-2.0-only e pacote sem licença viram problemas, com o nome do pacote', () => {
    const r = verificarProjeto(montar({ bom: { license: 'MIT' }, ruim: { license: 'GPL-2.0-only' }, mudo: {} }));
    expect(r.problemas.map((p) => p.pacote).sort()).toEqual(['mudo', 'ruim']);
  });

  it('o próprio projeto (pacote raiz, AGPL-3.0-only) fica fora da checagem; a mesma licença numa dependência reprova', () => {
    montar({ ok: { license: 'MIT' } });
    // a raiz do lock ('') é o projeto: mesmo declarando AGPL no package.json dele, não vira problema
    const lock = JSON.parse(readFileSync(join(raiz, 'package-lock.json'), 'utf8'));
    lock.packages[''] = { name: 'raiz', license: 'AGPL-3.0-only' };
    writeFileSync(join(raiz, 'package-lock.json'), JSON.stringify(lock));
    writeFileSync(join(raiz, 'package.json'), JSON.stringify({ name: 'raiz', license: 'AGPL-3.0-only' }));
    expect(verificarProjeto(raiz).problemas).toEqual([]);
    const dep = verificarProjeto(montar({ ok: { license: 'MIT' }, copyleft: { license: 'AGPL-3.0-only' } }));
    expect(dep.problemas.map((p) => p.pacote)).toEqual(['copyleft']);
  });

  it('opcional não instalado (binário de outra plataforma) é ignorado; obrigatório ausente é problema', () => {
    const r = verificarProjeto(montar({
      'bin-mac': { instalado: false, optional: true },
      essencial: { instalado: false },
    }));
    expect(r.ignorados).toBe(1);
    expect(r.problemas.map((p) => p.pacote)).toEqual(['essencial']);
  });
});
