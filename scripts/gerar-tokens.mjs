#!/usr/bin/env node
// Gera src/styles/tokens.css a partir de Claude-Outputs/design-system/tokens.json (a fonte única do design system).
// Uso: npm run tokens   (reescreve o CSS)      ·      node scripts/gerar-tokens.mjs --check   (só confere)
//
// Por que gerar em vez de copiar à mão: o JSON é o que o design aprova; o CSS é consequência. Gerado, os dois nunca
// divergem sem um teste ficar vermelho (tests/unidade/gerar-tokens.test.ts). Sem dependências: é só texto.
//
// Fronteira de confiança: o JSON vira CSS. Valor com `;`, `{`, `}`, `<` ou `url(` poderia fechar a declaração e
// injetar regras (ou uma tag </style>), então tudo passa por uma lista do que é permitido antes de virar texto.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const NOME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
// Valores aceitos: números, unidades, #hex, rgb()/rgba(), listas de fontes com aspas, vírgulas, espaços e sinais.
// Fora da lista: ; { } < > \ @ ! e qualquer "(" que não seja rgb/rgba (bloqueia url(), expression(), var() externo).
const VALOR = /^[A-Za-z0-9#%.,\s"'()+\-]+$/;

function valido(valor, onde) {
  if (typeof valor !== 'string' && typeof valor !== 'number') throw new Error(`${onde}: valor ausente`);
  const texto = String(valor).trim();
  if (texto === '' || texto.length > 200 || !VALOR.test(texto)) throw new Error(`${onde}: valor não permitido`);
  for (const m of texto.matchAll(/([A-Za-z-]*)\(/g)) {
    if (!['rgb', 'rgba'].includes(m[1])) throw new Error(`${onde}: função não permitida (${m[1] || 'parêntese solto'})`);
  }
  return texto;
}

function nomeValido(nome, onde) {
  if (typeof nome !== 'string' || !NOME.test(nome)) throw new Error(`${onde}: nome de token inválido`);
  return nome;
}

function lista(obj, caminho, rotulo) {
  const v = caminho.reduce((o, k) => (o && typeof o === 'object' ? o[k] : undefined), obj);
  if (!Array.isArray(v)) throw new Error(`${rotulo}: seção ausente no JSON`);
  return v;
}

/** Converte o JSON do design system em texto CSS. Lança Error se algo estiver malformado ou perigoso. */
export function gerarCss(json) {
  if (!json || typeof json !== 'object') throw new Error('tokens.json inválido');
  const vistos = new Set();
  const unico = (nome) => {
    if (vistos.has(nome)) throw new Error(`nome repetido: ${nome}`);
    vistos.add(nome);
  };

  // Cores: um par claro/escuro por token.
  const cores = lista(json, ['color', 'tokens'], 'color.tokens').map((t) => {
    const nome = nomeValido(t?.name, 'cor');
    unico(`color-${nome}`);
    return {
      nome,
      claro: valido(t.value?.light, `cor ${nome} (claro)`),
      escuro: valido(t.value?.dark, `cor ${nome} (escuro)`),
    };
  });

  // Todo o resto vale para os dois temas, então fica só em :root.
  const comuns = [];
  const familias = json.type?.families;
  if (!familias || typeof familias !== 'object') throw new Error('type.families: seção ausente no JSON');
  for (const [nome, valor] of Object.entries(familias)) {
    nomeValido(nome, 'família');
    unico(`font-${nome}`);
    comuns.push([`--font-${nome}`, valido(valor, `família ${nome}`)]);
  }
  for (const g of lista(json, ['type', 'groups'], 'type.groups')) {
    nomeValido(g?.family, 'grupo de texto');
    for (const s of g.styles ?? []) {
      const n = nomeValido(s?.name, 'estilo de texto');
      unico(`type-${n}`);
      comuns.push(
        [`--type-${n}-family`, `var(--font-${g.family})`],
        [`--type-${n}-size`, valido(s.fontSize, `${n} fontSize`)],
        [`--type-${n}-line`, valido(s.lineHeight, `${n} lineHeight`)],
        [`--type-${n}-weight`, valido(s.fontWeight, `${n} fontWeight`)],
      );
    }
  }
  for (const [secao, rotulo] of [['spacing', 'espaço'], ['radius', 'raio'], ['shadow', 'sombra']]) {
    for (const t of lista(json, [secao, 'tokens'], `${secao}.tokens`)) {
      const n = nomeValido(t?.name, rotulo);
      unico(n);
      comuns.push([`--${n}`, valido(t.value, `${rotulo} ${n}`)]);
    }
  }

  const linhasCor = (tema) => cores.map((c) => `    --color-${c.nome}: ${c[tema]};`);
  return [
    '/* GERADO por scripts/gerar-tokens.mjs a partir de Claude-Outputs/design-system/tokens.json.',
    '   NÃO edite à mão: rode `npm run tokens`. Um teste falha se este arquivo divergir do JSON. */',
    '',
    ':root {',
    '  color-scheme: light;',
    ...linhasCor('claro').map((l) => l.slice(2)),
    ...comuns.map(([k, v]) => `  ${k}: ${v};`),
    '}',
    '',
    '/* Escolha explícita do tema escuro (cookie de tema, aplicado no servidor). */',
    ':root[data-theme="dark"] {',
    '  color-scheme: dark;',
    ...linhasCor('escuro').map((l) => l.slice(2)),
    '}',
    '',
    '/* Sem escolha explícita: segue o sistema. Quem escolheu "claro" à mão não é afetado. */',
    '@media (prefers-color-scheme: dark) {',
    '  :root:not([data-theme="light"]) {',
    '    color-scheme: dark;',
    ...linhasCor('escuro'),
    '  }',
    '}',
    '',
  ].join('\n');
}

const JSON_PATH = 'Claude-Outputs/design-system/tokens.json';
const CSS_PATH = 'src/styles/tokens.css';

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const css = gerarCss(JSON.parse(readFileSync(JSON_PATH, 'utf8')));
  if (process.argv.includes('--check')) {
    const atual = readFileSync(CSS_PATH, 'utf8');
    if (atual !== css) {
      console.error(`${CSS_PATH} está diferente do que ${JSON_PATH} gera. Rode: npm run tokens`);
      process.exit(1);
    }
    console.log(`${CSS_PATH} confere com ${JSON_PATH}.`);
  } else {
    writeFileSync(CSS_PATH, css);
    console.log(`${CSS_PATH} gerado (${css.split('\n').length} linhas).`);
  }
}
