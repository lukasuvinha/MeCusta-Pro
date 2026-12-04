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
import { clienteAdmin, clienteAnon, limpar } from './ambiente';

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
  // As FKs de `membro` são RESTRICT: o vínculo sai antes da usuária.
  await limpar([
    produtoDaB ? ['produto da B', () => admin.from('produto').delete().eq('id', produtoDaB)] : null,
    idAna ? ['vínculo da Ana', () => admin.from('membro').delete().eq('user_id', idAna)] : null,
    idAna ? ['usuária Ana', () => admin.auth.admin.deleteUser(idAna)] : null,
  ]);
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

// ---------------------------------------------------------------------------------------------------
// B3 (auditoria 010, Fase 2.1): nome fora da lista de permitidos é recusado pela API real.
//
// A prova completa, code point por code point, mora no pgTAP (00_dominios e 73). Aqui só provamos que a
// regra do domínio chega até a API de verdade (supabase-js -> Kong -> PostgREST -> Postgres) com o
// código e a mensagem certos. Só INSERT. Se o banco aceitar o que devia recusar (o estado RED), o id da
// linha criada volta no `.select('id')` e o afterAll abaixo a apaga: é a rede de segurança para este
// teste nunca deixar ingrediente para trás (o outro describe conta 14 ingredientes da A).
// Confere `toContain` do nome da constraint, nunca a mensagem inteira (o texto exato do PostgREST não é
// garantido; o nome da constraint é).
// ---------------------------------------------------------------------------------------------------
describe('B3: nome fora da lista de permitidos é recusado pela API real', () => {
  const criados: string[] = [];

  afterAll(async () => {
    if (criados.length > 0) {
      await limpar([['ingredientes criados no describe', () => admin.from('ingrediente').delete().in('id', criados)]]);
    }
  });

  async function inserir(nome: string) {
    const r = await ana.from('ingrediente').insert({ confeitaria_id: A, nome, unidade: 'un' }).select('id');
    for (const linha of r.data ?? []) criados.push(linha.id);
    return r;
  }

  it('recusa "Ovo" + U+2003 (o payload da auditoria): 23514 nome_curto_permitidos', async () => {
    const r = await inserir('Ovo\u2003');
    expect(r.error?.code).toBe('23514');
    expect(r.error?.message).toContain('nome_curto_permitidos');
  });

  it('recusa dois espaços seguidos: 23514 nome_curto_sem_espaco_duplo', async () => {
    const r = await inserir('Ovo  azul');
    expect(r.error?.code).toBe('23514');
    expect(r.error?.message).toContain('nome_curto_sem_espaco_duplo');
  });

  it('recusa emoji: 23514 nome_curto_permitidos', async () => {
    const r = await inserir('Bolo \u{1F382}');
    expect(r.error?.code).toBe('23514');
    expect(r.error?.message).toContain('nome_curto_permitidos');
  });

  it('controle: nome legítimo com apóstrofo é aceito (e apagado no fim)', async () => {
    const r = await inserir(`Pão d'água ${randomUUID().slice(0, 8)}`);
    expect(r.error).toBeNull();
    expect(r.data).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------------------------------
// B5 (auditoria 010, Fase 2.1): vigente_desde sem infinito e no máximo 1 ano à frente, pela API real.
//
// Regra de ouro deste arquivo para preço: NUNCA fazer UPDATE em ingrediente_preco. Corrigir qtd/preço
// cria uma linha imutável em ingrediente_preco_correcao que nenhum afterAll consegue apagar. Aqui só há
// INSERT, e toda linha que entrar (o controle positivo e, durante o RED, os ataques aceitos) é apagada
// pelo admin no afterAll, junto com o ingrediente-alvo criado pelo próprio teste.
// A fronteira EXATA de 1 ano fica no pgTAP (18_vigente_desde): o relógio do cliente difere do do
// servidor, então por HTTP só se usa margem grande (+11 meses passa, +13 meses falha).
// ---------------------------------------------------------------------------------------------------
describe('B5: vigente_desde sem infinito e no máximo 1 ano à frente pela API real', () => {
  let alvo = '';
  const DIA = 864e5;

  beforeAll(async () => {
    const r = await admin
      .from('ingrediente')
      .insert({ confeitaria_id: A, nome: `Alvo preço ${randomUUID().slice(0, 8)}`, unidade: 'g' })
      .select('id')
      .single();
    if (r.error) throw r.error;
    alvo = r.data.id;
  });

  afterAll(async () => {
    if (!alvo) return;
    // Os preços saem primeiro: a FK de ingrediente_preco para ingrediente é RESTRICT no apagar do alvo
    // (e o admin apaga pelo ingrediente_id, como o acesso-sem-vinculo.test.ts).
    await limpar([
      ['preços do alvo do B5', () => admin.from('ingrediente_preco').delete().eq('ingrediente_id', alvo)],
      ['ingrediente-alvo do B5', () => admin.from('ingrediente').delete().eq('id', alvo)],
    ]);
  });

  function lancar(vigente_desde: string) {
    return ana
      .from('ingrediente_preco')
      .insert({ confeitaria_id: A, ingrediente_id: alvo, qtd_embalagem: 1, preco_embalagem: 1, vigente_desde });
  }

  it("recusa 'infinity' (payload da auditoria): 23514 pela mensagem do teto", async () => {
    const r = await lancar('infinity');
    expect(r.error?.code).toBe('23514');
    expect(r.error?.message).toContain('posterior a 1 ano');
  });

  it("recusa '294276-01-01' (payload da auditoria): 23514 pela mensagem do teto", async () => {
    const r = await lancar('294276-01-01');
    expect(r.error?.code).toBe('23514');
    expect(r.error?.message).toContain('posterior a 1 ano');
  });

  it('recusa data 13 meses à frente: 23514 pela mensagem do teto', async () => {
    const r = await lancar(new Date(Date.now() + 395 * DIA).toISOString());
    expect(r.error?.code).toBe('23514');
    expect(r.error?.message).toContain('posterior a 1 ano');
  });

  it('controle: data 11 meses à frente (reajuste agendado) é aceita', async () => {
    const r = await lancar(new Date(Date.now() + 330 * DIA).toISOString());
    expect(r.error).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------------
// N5 (Fase 2.1): o nome único trata ’ (U+2019) como ' e – (U+2013) como -, pela API real.
//
// Efeito do ajuste da P1 (’ e – passaram a ser aceitos): sem tratamento, "Pão d'água" e "Pão d’água" seriam
// dois ingredientes ativos quase iguais na tela. O índice único usa lower(translate(nome, ...)), e guarda o
// texto original. Só INSERT; os ids que voltarem (o controle e, durante o RED, o ataque aceito) são
// apagados pelo admin no afterAll, para não deixar ingrediente para trás (o outro describe conta 14).
// ---------------------------------------------------------------------------------------------------
describe('N5: apóstrofo curvo colide com o reto no nome único, pela API real', () => {
  const criados: string[] = [];

  afterAll(async () => {
    if (criados.length > 0) {
      await limpar([['ingredientes criados no describe', () => admin.from('ingrediente').delete().in('id', criados)]]);
    }
  });

  async function inserir(nome: string) {
    const r = await ana.from('ingrediente').insert({ confeitaria_id: A, nome, unidade: 'un' }).select('id');
    for (const linha of r.data ?? []) criados.push(linha.id);
    return r;
  }

  it('cria "Pão d\'água <sufixo>" e recusa a versão com ’: 23505 ingrediente_nome_unico_ativo', async () => {
    const sufixo = randomUUID().slice(0, 8);
    const reto = await inserir(`Pão d'água ${sufixo}`);
    expect(reto.error).toBeNull(); // controle: o primeiro entra
    const curvo = await inserir(`Pão d’água ${sufixo}`);
    expect(curvo.error?.code).toBe('23505');
    expect(curvo.error?.message).toContain('ingrediente_nome_unico_ativo');
  });
});

// ---------------------------------------------------------------------------------------------------
// C1 (auditoria 013, Fase 2.1): arquivado_em sem infinito, pela API real.
//
// A dona arquiva preenchendo `arquivado_em`; 'infinity' era aceito (mesma forma de dado ruim do B5). A prova
// completa (4 tabelas, postgres, Bia, catálogo) mora no pgTAP 19_arquivado_em. Aqui: a regra chega até a API.
// O alvo é criado pelo admin e apagado no fim; o afterAll lança se a limpeza falhar (resíduo silencioso
// quebraria a contagem de 14 ingredientes do primeiro describe).
// ---------------------------------------------------------------------------------------------------
describe('C1: arquivado_em = infinity é recusado pela API real', () => {
  let alvo = '';

  beforeAll(async () => {
    const r = await admin.from('ingrediente')
      .insert({ confeitaria_id: A, nome: `Alvo arquivo ${randomUUID().slice(0, 8)}`, unidade: 'g' })
      .select('id').single();
    if (r.error) throw r.error;
    alvo = r.data.id;
  });

  afterAll(async () => {
    if (!alvo) return;
    await limpar([['ingrediente-alvo do C1', () => admin.from('ingrediente').delete().eq('id', alvo)]]);
  });

  it('recusa arquivar com infinity: 23514 ingrediente_arquivado_em_finito', async () => {
    const r = await ana.from('ingrediente').update({ arquivado_em: 'infinity' }).eq('id', alvo).select('id');
    expect(r.error?.code).toBe('23514');
    expect(r.error?.message).toContain('ingrediente_arquivado_em_finito');
  });

  it('controle: arquivar com a data de agora funciona e desarquivar também', async () => {
    const arquivar = await ana.from('ingrediente').update({ arquivado_em: new Date().toISOString() }).eq('id', alvo).select('id');
    expect(arquivar.error).toBeNull();
    expect(arquivar.data).toHaveLength(1);
    const desarquivar = await ana.from('ingrediente').update({ arquivado_em: null }).eq('id', alvo).select('id');
    expect(desarquivar.error).toBeNull();
    expect(desarquivar.data).toHaveLength(1);
  });
});
