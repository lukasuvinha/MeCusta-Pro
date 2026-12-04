// Testes de UNIDADE do gerador de tokens: Claude-Outputs/design-system/tokens.json -> src/styles/tokens.css.
// O JSON é a fonte única do design system; o CSS é só um produto dele. Se alguém editar um dos dois à mão,
// estes testes ficam vermelhos (CLAUDE.md, "Visual", regra 1).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gerarCss } from '../../scripts/gerar-tokens.mjs';

const json = JSON.parse(readFileSync('Claude-Outputs/design-system/tokens.json', 'utf8'));
const css = gerarCss(json);

/** Corpo (entre chaves) do primeiro bloco cujo seletor começa com `seletor`. Aninhamento de 1 nível basta aqui. */
function corpo(texto: string, seletor: string): string {
  const inicio = texto.indexOf(seletor);
  if (inicio < 0) throw new Error(`bloco não encontrado: ${seletor}`);
  const abre = texto.indexOf('{', inicio);
  let nivel = 0;
  for (let i = abre; i < texto.length; i++) {
    if (texto[i] === '{') nivel++;
    if (texto[i] === '}' && --nivel === 0) return texto.slice(abre + 1, i);
  }
  throw new Error('bloco sem fechar');
}

const claro = corpo(css, ':root {');
const escuro = corpo(css, ':root[data-theme="dark"]');
const escuroAuto = corpo(corpo(css, '@media (prefers-color-scheme: dark)'), ':root:not([data-theme="light"])');

describe('gerarCss: caminho feliz', () => {
  it('cada cor do JSON vira --color-<nome>: valor claro em :root, valor escuro nos dois blocos escuros', () => {
    for (const t of json.color.tokens) {
      expect(claro, t.name).toContain(`--color-${t.name}: ${t.value.light};`);
      expect(escuro, t.name).toContain(`--color-${t.name}: ${t.value.dark};`);
      expect(escuroAuto, t.name).toContain(`--color-${t.name}: ${t.value.dark};`);
    }
  });

  it('o escuro automático (prefers-color-scheme) respeita quem escolheu o claro à mão', () => {
    expect(css).toMatch(/@media \(prefers-color-scheme: dark\) \{\s*:root:not\(\[data-theme="light"\]\) \{/);
  });

  it('o bloco escuro tem SÓ cores (nada de tipo/espaço duplicado)', () => {
    for (const bloco of [escuro, escuroAuto]) {
      const nomes = [...bloco.matchAll(/--([a-z0-9-]+):/g)].map((m) => m[1]);
      expect(nomes.length).toBeGreaterThan(0);
      expect(nomes.every((n) => n.startsWith('color-'))).toBe(true);
    }
  });

  it('famílias, estilos de texto, espaços, raios e sombras viram variáveis em :root', () => {
    expect(claro).toContain(`--font-display: ${json.type.families.display};`);
    expect(claro).toContain(`--font-sans: ${json.type.families.sans};`);
    for (const g of json.type.groups) {
      for (const s of g.styles) {
        expect(claro, s.name).toContain(`--type-${s.name}-size: ${s.fontSize};`);
        expect(claro, s.name).toContain(`--type-${s.name}-line: ${s.lineHeight};`);
        expect(claro, s.name).toContain(`--type-${s.name}-weight: ${s.fontWeight};`);
        expect(claro, s.name).toContain(`--type-${s.name}-family: var(--font-${g.family});`);
      }
    }
    for (const t of json.spacing.tokens) expect(claro).toContain(`--${t.name}: ${t.value};`);
    for (const t of json.radius.tokens) expect(claro).toContain(`--${t.name}: ${t.value};`);
    for (const t of json.shadow.tokens) expect(claro).toContain(`--${t.name}: ${t.value};`);
  });

  it('é determinístico: gerar duas vezes dá o mesmo texto, e traz o aviso de arquivo gerado', () => {
    expect(gerarCss(json)).toBe(css);
    expect(css).toMatch(/GERADO/);
  });
});

describe('o arquivo versionado não diverge do JSON', () => {
  it('src/styles/tokens.css é exatamente o que o gerador produz agora', () => {
    expect(readFileSync('src/styles/tokens.css', 'utf8')).toBe(css);
  });
});

describe('gerarCss: entradas ruins (o JSON vira CSS, então é fronteira de confiança)', () => {
  const copia = () => structuredClone(json);

  it('cor sem valor escuro é recusada, citando o token', () => {
    const j = copia();
    delete j.color.tokens[0].value.dark;
    expect(() => gerarCss(j)).toThrow(new RegExp(j.color.tokens[0].name));
  });

  it('valor que tenta escapar da declaração (; } {) é recusado: injeção de CSS', () => {
    for (const ruim of ['red; } body { display: none', '#fff}', 'url(https://x.invalid/a.png)', '</style><script>']) {
      const j = copia();
      j.color.tokens[0].value.light = ruim;
      expect(() => gerarCss(j), ruim).toThrow();
    }
  });

  it('nome de token fora de [a-z0-9-] é recusado', () => {
    const j = copia();
    j.spacing.tokens[0].name = 'space-1; x';
    expect(() => gerarCss(j)).toThrow();
  });

  it('JSON sem a seção de cores é recusado', () => {
    expect(() => gerarCss({})).toThrow();
    expect(() => gerarCss(null)).toThrow();
  });

  it('nome repetido é recusado (a 2ª declaração sobrescreveria a 1ª sem aviso)', () => {
    const j = copia();
    j.color.tokens.push(structuredClone(j.color.tokens[0]));
    expect(() => gerarCss(j)).toThrow(/repetido/);
  });
});
