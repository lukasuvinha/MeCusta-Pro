// O e-mail de recuperação de senha e a marca (Fase 3, plano 03-05).
//
// O Auth do Supabase lê o template direto do disco: ele NÃO enxerga src/config/marca.ts. Por isso o nome do produto está
// escrito no assunto (config.toml) e no HTML (supabase/templates/recuperacao.html), e este teste os confere contra a
// marca. Renomeou o produto em marca.ts e esqueceu o e-mail? O teste fica vermelho. (O CLAUDE.md pede "nunca escrever o
// nome solto em teste": aqui o nome vem sempre de marca.ts.)
//
// Também guarda o que torna o fluxo seguro (B1): o link leva o token_hash ao NOSSO servidor, nunca o link pronto do Auth.
// E a armadilha que descobrimos na prática: o Auth lê o arquivo INTEIRO como template, comentário HTML inclusive; uma
// marcação de dupla chave dentro de um comentário quebra o template e o Auth cai, sem avisar, no e-mail padrão dele
// (sem o nosso link). O teste proíbe.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { marca } from '../../src/config/marca';

const config = readFileSync('supabase/config.toml', 'utf8');
const bloco = config.match(/^\[auth\.email\.template\.recovery\]\n((?:(?!\[).*\n)*)/m)?.[1] ?? '';
const caminho = bloco.match(/^content_path = "\.\/(.+)"$/m)?.[1] ?? '';
const assunto = bloco.match(/^subject = "(.+)"$/m)?.[1] ?? '';
const html = caminho ? readFileSync(caminho, 'utf8') : '';

describe('e-mail de recuperação de senha', () => {
  it('o config.toml aponta para um template que existe', () => {
    expect(caminho).toBe('supabase/templates/recuperacao.html');
    expect(existsSync(caminho)).toBe(true);
  });

  it('o assunto e o HTML levam o nome da marca (marca.ts)', () => {
    expect(assunto).toContain(marca.nome);
    expect(html).toContain(marca.nome);
  });

  it('o link leva o token_hash ao servidor do app (/auth/confirmar), nunca o link pronto do Auth', () => {
    expect(html).toContain('{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&amp;type=recovery');
    expect(html).not.toContain('ConfirmationURL'); // o link do Auth devolveria a sessão no "#" (JavaScript no navegador)
    expect(html).not.toMatch(/\{\{\s*\.Token\s*\}\}/); // o código de 6 dígitos não vai no corpo
    const links = [...html.matchAll(/href="([^"]*)"/g)].map((m) => m[1]);
    expect(links).toHaveLength(1);
    expect(links[0]).not.toContain('#'); // nada de fragmento: a sessão não viaja na parte "#" do endereço
  });

  it('só usa as marcações .SiteURL e .TokenHash (nada de dado da dona: e-mail, IP, localização)', () => {
    const marcacoes = [...html.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)].map((m) => m[1]);
    expect(marcacoes.sort()).toEqual(['.SiteURL', '.TokenHash']);
  });

  it('nenhuma marcação de dupla chave dentro de comentário HTML (o Auth leria como template e cairia no e-mail padrão)', () => {
    const comentarios = [...html.matchAll(/<!--([\s\S]*?)-->/g)].map((m) => m[1]);
    expect(comentarios.length).toBeGreaterThan(0); // o aviso está mesmo lá
    for (const c of comentarios) expect(c).not.toMatch(/\{\{|\}\}/);
  });
});
