// Testes de UNIDADE do helper `limpar` (tests/integracao/ambiente.ts), criado pelo IN-02 da revisão da
// Fase 2.1: a limpeza dos testes de integração tem de FALHAR alto quando um delete falha, em vez de deixar
// resíduo em silêncio. Aqui não há banco: os passos são funções falsas que devolvem `{ error }` como o
// supabase-js devolve. (Importar o módulo não chama o `supabase status`: isso só acontece ao criar cliente.)
import { describe, expect, it } from 'vitest';
import { limpar } from '../integracao/ambiente';

const ok = () => Promise.resolve({ error: null });
const falha = (message: string) => () => Promise.resolve({ error: { message } });

describe('limpar: caminho feliz', () => {
  it('roda todos os passos, na ordem dada, e não lança', async () => {
    const ordem: string[] = [];
    const passo = (nome: string) => [nome, () => { ordem.push(nome); return ok(); }] as const;
    await expect(limpar([passo('filho'), passo('pai')])).resolves.toBeUndefined();
    expect(ordem).toEqual(['filho', 'pai']);
  });

  it('ignora entradas null (passo que não se aplica) e lista vazia', async () => {
    await expect(limpar([null, ['único', ok], null])).resolves.toBeUndefined();
    await expect(limpar([])).resolves.toBeUndefined();
  });
});

describe('limpar: falha alto (IN-02)', () => {
  it('lança quando um passo devolve { error }, citando o passo e a mensagem do banco', async () => {
    await expect(limpar([['ingredientes', falha('violates foreign key constraint')]]))
      .rejects.toThrow(/ingredientes: violates foreign key constraint/);
  });

  it('tenta todos os passos mesmo depois de uma falha e lista todas as falhas', async () => {
    let rodouOUltimo = false;
    const erro = limpar([
      ['primeiro', falha('erro A')],
      ['segundo', falha('erro B')],
      ['último', () => { rodouOUltimo = true; return ok(); }],
    ]);
    await expect(erro).rejects.toThrow(/primeiro: erro A \| segundo: erro B/);
    expect(rodouOUltimo).toBe(true);
  });

  it('também lança quando o passo rejeita a promessa (erro de rede, por exemplo)', async () => {
    await expect(limpar([['usuária', () => Promise.reject(new Error('fetch failed'))]]))
      .rejects.toThrow(/usuária: fetch failed/);
  });
});
