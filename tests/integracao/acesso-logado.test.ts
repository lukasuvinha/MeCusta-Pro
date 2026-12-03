// Smoke HTTP "Ana logada lê a A" (controle positivo, não é teste de ataque).
//
// Por que existe: os outros testes de integração provam que quem NÃO deve ver, não vê (visitante e
// autenticada sem vínculo). Sem um teste do lado oposto, um RLS fechado demais (ninguém vê nada, nem a
// dona) passaria verde em todos eles. Este arquivo prova que a dona vê e só vê a PRÓPRIA confeitaria,
// pela API real (supabase-js -> Kong -> PostgREST -> Postgres com RLS), com login de verdade.
//
// Preparo: a usuária é criada pela service_role (o cadastro público está fechado, D8) e o vínculo com a
// confeitaria A também (no app, só o admin cria vínculo). A service_role é usada SÓ aqui, no teste.
// Contagens esperadas vêm do seed (como no 70/73): 14 ingredientes e 6 produtos na A.
import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteAdmin, clienteAnon } from './ambiente';

const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';

const admin = clienteAdmin();
let idAna = '';
let ana: SupabaseClient;
let produtoDaB = '';

beforeAll(async () => {
  const email = `ana-logada-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url'); // 24 caracteres, nunca escrita em arquivo nem em log
  const criada = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (criada.error || !criada.data.user) throw criada.error ?? new Error('usuária não criada');
  idAna = criada.data.user.id;

  const vinculo = await admin.from('membro').insert({ confeitaria_id: A, user_id: idAna, papel: 'dona' });
  if (vinculo.error) throw vinculo.error;

  ana = clienteAnon();
  const login = await ana.auth.signInWithPassword({ email, password: senha });
  if (login.error) throw login.error;

  // Produto da B criado pelo teste (o alvo do "vazio" abaixo; o da B no seed também existiria,
  // mas este é sabidamente da B e some no afterAll).
  const receitaB = await admin.from('receita').select('id').eq('confeitaria_id', B).limit(1).single();
  if (receitaB.error) throw receitaB.error;
  const p = await admin.from('produto')
    .insert({ confeitaria_id: B, receita_id: receitaB.data.id, nome: `Alvo ${randomUUID().slice(0, 8)}`, preco_praticado: 1 })
    .select('id').single();
  if (p.error) throw p.error;
  produtoDaB = p.data.id;
});

afterAll(async () => {
  if (produtoDaB) await admin.from('produto').delete().eq('id', produtoDaB);
  // As FKs de `membro` são RESTRICT: o vínculo sai antes da usuária.
  if (idAna) {
    await admin.from('membro').delete().eq('user_id', idAna);
    await admin.auth.admin.deleteUser(idAna);
  }
});

describe('Ana (dona da A) logada pela API real', () => {
  it('lê os 14 ingredientes da A e nenhum da B', async () => {
    const todos = await ana.from('ingrediente').select('confeitaria_id');
    expect(todos.error).toBeNull();
    expect(todos.data).toHaveLength(14);
    expect(todos.data!.every((l) => l.confeitaria_id === A)).toBe(true);
    const daB = await ana.from('ingrediente').select('id').eq('confeitaria_id', B);
    expect(daB.error).toBeNull();
    expect(daB.data).toEqual([]);
  });

  it('lê os 6 produtos da A e nenhum da B', async () => {
    const todos = await ana.from('produto').select('confeitaria_id');
    expect(todos.error).toBeNull();
    expect(todos.data).toHaveLength(6);
    expect(todos.data!.every((l) => l.confeitaria_id === A)).toBe(true);
  });

  it('o produto da B (existe, conferido pela service_role) volta vazio por id', async () => {
    const existe = await admin.from('produto').select('id').eq('id', produtoDaB);
    expect(existe.data).toHaveLength(1); // controle: o alvo existe de verdade
    const dela = await ana.from('produto').select('id').eq('id', produtoDaB);
    expect(dela.error).toBeNull();
    expect(dela.data).toEqual([]);
  });
});
