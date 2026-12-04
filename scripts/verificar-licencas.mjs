#!/usr/bin/env node
// Verifica se TODAS as dependências instaladas têm licença da allowlist (compatível com a AGPL-3.0-only do projeto
// e com a dupla licença: ver a lista abaixo).
// Uso: node scripts/verificar-licencas.mjs   (sai com código 1 se achar problema; o CI falha nesse caso)
//
// Por que um script próprio e não um pacote pronto: são ~100 linhas sem dependência nenhuma. Um pacote a
// mais seria mais uma coisa para auditar (e a própria licença dele para checar).
//
// De onde vem a licença: do package.json de cada pacote INSTALADO em node_modules (o que de fato vai para a
// máquina), listado pelo package-lock.json. O lock do npm 9 não grava a licença, por isso não basta lê-lo.
//
// Regra (política de allowlist, como pede o CLAUDE.md): só passa o que está na lista abaixo. Licença nova,
// desconhecida, ausente, "UNLICENSED" ou "SEE LICENSE IN ..." reprova — alguém tem de olhar e decidir.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

// Aceitas como DEPENDÊNCIA: permissivas, MPL-2.0 (copyleft fraco, por arquivo), LGPL (copyleft fraco, por biblioteca)
// e OFL-1.1 (licença das fontes @fontsource: permite empacotar a fonte com software sob qualquer licença).
//
// Ficam FORA, de propósito (Q11, aprovada em 2026-12-04): GPL-2.0-or-later, GPL-3.0 (em todas as grafias) e AGPL.
// Motivo: o projeto é AGPL-3.0-only, mas o autor pode licenciá-lo também de forma proprietária (dupla licença) para
// um cliente. Uma dependência GPL/AGPL embutida no app o obrigaria a seguir a (A)GPL e fecharia essa porta. O próprio
// projeto (pacote raiz do lock, AGPL-3.0-only) não passa por esta checagem: ela olha só as dependências.
// GPL-2.0-only também fica fora: incompatível com a (A)GPLv3.
export const COMPATIVEIS = new Set([
  'MIT', 'MIT-0', 'ISC', '0BSD', 'BSD-2-Clause', 'BSD-3-Clause', 'Apache-2.0', 'Zlib', 'Unlicense', 'CC0-1.0',
  'BlueOak-1.0.0', 'Python-2.0', 'MPL-2.0', 'OFL-1.1',
  'LGPL-2.1-or-later', 'LGPL-3.0-only', 'LGPL-3.0-or-later',
]);

const LIMITE = 500; // expressões SPDX reais têm poucas dezenas de caracteres; texto gigante é recusado direto

/** Avalia uma licença (string SPDX, objeto antigo {type} ou lista deles). Nunca lança: devolve {ok, motivo}. */
export function avaliarLicenca(licenca) {
  if (Array.isArray(licenca)) {
    if (licenca.length === 0) return { ok: false, motivo: 'lista de licenças vazia' };
    for (const l of licenca) {
      const r = avaliarLicenca(l);
      if (!r.ok) return r;
    }
    return { ok: true, motivo: '' };
  }
  if (licenca && typeof licenca === 'object') return avaliarLicenca(licenca.type);
  if (typeof licenca !== 'string' || licenca.trim() === '') return { ok: false, motivo: 'sem licença declarada' };
  if (licenca.length > LIMITE) return { ok: false, motivo: 'texto de licença longo demais' };
  try {
    const tokens = licenca.replace(/[()]/g, ' $& ').trim().split(/\s+/);
    const analisador = { tokens, pos: 0 };
    const ok = expressaoOu(analisador);
    if (analisador.pos !== tokens.length) throw new Error('sobrou texto');
    return ok ? { ok: true, motivo: '' } : { ok: false, motivo: `fora da allowlist de dependências: ${licenca}` };
  } catch {
    return { ok: false, motivo: `licença não reconhecida: ${licenca}` };
  }
}

// Gramática SPDX simplificada (descida recursiva): OR tem precedência menor que AND, como na especificação.
//   ou   := e ('OR' e)*
//   e    := item ('AND' item)*
//   item := '(' ou ')' | ID ('WITH' EXCECAO)?
function expressaoOu(a) {
  let ok = expressaoE(a);
  while (a.tokens[a.pos] === 'OR') { a.pos++; ok = expressaoE(a) || ok; }
  return ok;
}
function expressaoE(a) {
  let ok = item(a);
  while (a.tokens[a.pos] === 'AND') { a.pos++; ok = item(a) && ok; }
  return ok;
}
function item(a) {
  const t = a.tokens[a.pos++];
  if (t === '(') {
    const ok = expressaoOu(a);
    if (a.tokens[a.pos++] !== ')') throw new Error('parêntese aberto');
    return ok;
  }
  if (t === undefined || t === ')' || t === 'OR' || t === 'AND' || t === 'WITH') throw new Error('token inesperado');
  if (a.tokens[a.pos] === 'WITH') {
    a.pos++;
    if (a.tokens[a.pos++] === undefined) throw new Error('WITH sem exceção');
  }
  // "GPL-2.0" (sem -only/-or-later) é o nome antigo de GPL-2.0-only: cai fora da lista e é recusado.
  return COMPATIVEIS.has(t);
}

/** Varre package-lock.json + node_modules de um projeto. Não imprime nada: devolve o resultado. */
export function verificarProjeto(raiz) {
  const lock = JSON.parse(readFileSync(join(raiz, 'package-lock.json'), 'utf8'));
  const problemas = [];
  const porLicenca = {};
  let ignorados = 0;
  for (const [caminho, info] of Object.entries(lock.packages ?? {})) {
    if (caminho === '' || info.link) continue; // '' é o próprio projeto
    const pacote = caminho.slice(caminho.lastIndexOf('node_modules/') + 'node_modules/'.length);
    const arquivo = join(raiz, caminho, 'package.json');
    if (!existsSync(arquivo)) {
      // Binário opcional de outra plataforma (ex.: só para macOS) não é instalado aqui: não vai para a máquina.
      if (info.optional) { ignorados++; continue; }
      problemas.push({ pacote, motivo: 'listado no lock mas não instalado (rode npm ci)' });
      continue;
    }
    const manifesto = JSON.parse(readFileSync(arquivo, 'utf8'));
    const licenca = manifesto.license ?? manifesto.licenses;
    const r = avaliarLicenca(licenca);
    if (!r.ok) problemas.push({ pacote, motivo: r.motivo });
    const chave = typeof licenca === 'string' ? licenca : JSON.stringify(licenca ?? null);
    porLicenca[chave] = (porLicenca[chave] ?? 0) + 1;
  }
  return { problemas, porLicenca, ignorados };
}

// Executado direto pela linha de comando (e não importado pelos testes).
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const { problemas, porLicenca, ignorados } = verificarProjeto(process.cwd());
  const total = Object.values(porLicenca).reduce((s, n) => s + n, 0);
  console.log(`Licenças de ${total} pacotes instalados (${ignorados} opcionais de outras plataformas ignorados):`);
  for (const [l, n] of Object.entries(porLicenca).sort((x, y) => y[1] - x[1])) console.log(`  ${n}\t${l}`);
  if (problemas.length) {
    console.error(`\n${problemas.length} pacote(s) com licença fora da allowlist ou sem licença:`);
    for (const p of problemas) console.error(`  ${p.pacote}: ${p.motivo}`);
    process.exit(1);
  }
  console.log('\nOK: todas dentro da allowlist (compatíveis com AGPL-3.0-only e com a dupla licença).');
}
