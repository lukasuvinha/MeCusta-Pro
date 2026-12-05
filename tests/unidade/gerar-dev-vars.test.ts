// Unidade: as funções puras do gerador de `.dev.vars` (a leitura do `supabase status` é coberta pelos testes de integração,
// que dependem dela para subir o app).
import { describe, expect, it } from 'vitest';
import { mesclarVariaveis, urlEhLocal } from '../../scripts/gerar-dev-vars.mjs';

describe('urlEhLocal: o .dev.vars só aceita o stack local', () => {
  it.each(['http://127.0.0.1:54321', 'http://localhost:54321', 'http://[::1]:54321'])('aceita %s', (u) => {
    expect(urlEhLocal(u)).toBe(true);
  });
  it.each([
    'https://abcdefgh.supabase.co',
    'http://192.0.2.10:54321', // outra máquina da rede (192.0.2.0/24 é faixa de documentação, RFC 5737): não é "local"
    'http://127.0.0.1.exemplo.test:54321', // host que só COMEÇA parecido
    'não é url',
    '',
  ])('recusa %s', (u) => {
    expect(urlEhLocal(u)).toBe(false);
  });
});

describe('mesclarVariaveis: troca só as variáveis pedidas e preserva o resto', () => {
  it('cria o conteúdo quando o arquivo está vazio', () => {
    expect(mesclarVariaveis('', { A: '1', B: '2' })).toBe('A=1\nB=2\n');
  });
  it('troca o valor antigo e mantém as outras linhas (ex.: segredos de outros planos) na ordem', () => {
    const antes = 'OUTRA=x\nA=velho\nTURNSTILE=y\n';
    expect(mesclarVariaveis(antes, { A: 'novo', B: '2' })).toBe('OUTRA=x\nA=novo\nTURNSTILE=y\nB=2\n');
  });
  it('não confunde nomes que só começam igual (A vs AB)', () => {
    expect(mesclarVariaveis('AB=1\n', { A: '2' })).toBe('AB=1\nA=2\n');
  });
  it('é idempotente', () => {
    const uma = mesclarVariaveis('X=1\n', { A: '2' });
    expect(mesclarVariaveis(uma, { A: '2' })).toBe(uma);
  });
});
