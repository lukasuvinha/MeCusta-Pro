// Integração pela API REST de verdade (supabase-js → Kong → PostgREST → Postgres com RLS), sem mock.
//
// Pergunta que estes testes respondem: alguém que NÃO pertence a nenhuma confeitaria consegue ver ou mexer
// em algum dado? Duas personas:
//   - visitante (chave anon, sem login);
//   - usuária autenticada SEM vínculo (fez login, mas não é membro de nenhuma confeitaria).
// Para cada uma: SELECT, INSERT, UPDATE e DELETE em todas as 8 tabelas e 4 views de `public`.
//
// Como provar que o "não vê nada" é por causa do RLS (e não porque a tabela estava vazia):
//   1) antes, a service_role confirma que CADA relação tem linhas;
//   2) as tentativas de INSERT usam dados válidos (ids reais do seed): se passassem pelo RLS, gravariam;
//   3) no fim, uma "foto" de todas as tabelas tirada antes e depois precisa ser idêntica.
import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteAdmin, clienteAnon } from './ambiente';

const A = '00000000-0000-0000-0000-00000000000a'; // "Minha Confeitaria" do seed

const TABELAS = [
  'confeitaria', 'categoria', 'ingrediente', 'ingrediente_preco',
  'receita', 'receita_ingrediente', 'custo_fixo', 'produto',
] as const;
const VIEWS = ['v_ingrediente_custo_atual', 'v_custo_fixo_unitario', 'v_receita_custo', 'v_produto_preco'] as const;
type Tabela = (typeof TABELAS)[number];
type Filtro = Record<string, string>;

const admin = clienteAdmin();
const rotulo = () => `Alvo ${randomUUID().slice(0, 8)}`;
let fotoAntes: string;

// ALVOS: uma linha por tabela, criada pela service_role, SEM nada que dependa dela. Os ataques de UPDATE e
// DELETE miram estes alvos pela chave. Por quê: se mirassem dados do seed, um UPDATE de nome bateria no índice
// único e um DELETE bateria na FK com RESTRICT — o ataque falharia por constraint, não por segurança, e um furo
// de RLS passaria despercebido (as mutações da Fase 1.2 mostraram isso; ver relatório).
// "Apoio" = linhas que só existem para os alvos-filhos apontarem (ingrediente_preco, receita_ingrediente, produto).
const alvo = {} as Record<Tabela, Filtro>;
const apoio = { ingrediente: '', receita: '' };
let ingredienteSeed = '';

async function criar(t: string, linha: Record<string, unknown>): Promise<Record<string, string>> {
  const { data, error } = await admin.from(t).insert(linha).select().single();
  if (error) throw error;
  return data;
}

// Foto determinística de todas as tabelas (ordenada por JSON), lida com a service_role.
async function fotografar(): Promise<string> {
  const partes: string[] = [];
  for (const t of TABELAS) {
    const { data, error } = await admin.from(t).select('*');
    if (error) throw error;
    partes.push(`${t}:${JSON.stringify((data ?? []).map((l) => JSON.stringify(l)).sort())}`);
  }
  return partes.join('\n');
}

// Uma linha válida (e sem conflito de chave/índice) por tabela: se o RLS deixasse, o INSERT gravaria.
function linhaValida(t: Tabela): Record<string, unknown> {
  switch (t) {
    case 'confeitaria': return { nome: rotulo(), producao_mensal_estimada: 10 };
    case 'categoria': return { confeitaria_id: A, nome: rotulo() };
    case 'ingrediente': return { confeitaria_id: A, nome: rotulo(), unidade: 'g' };
    case 'ingrediente_preco':
      return { confeitaria_id: A, ingrediente_id: apoio.ingrediente, qtd_embalagem: 1, preco_embalagem: 0.01,
        vigente_desde: new Date(Date.now() - Math.floor(Math.random() * 1e9)).toISOString() };
    case 'receita': return { confeitaria_id: A, nome: rotulo(), rendimento_informado: 10 };
    case 'receita_ingrediente':
      return { confeitaria_id: A, receita_id: apoio.receita, ingrediente_id: ingredienteSeed, quantidade: 1 };
    case 'custo_fixo': return { confeitaria_id: A, nome: rotulo(), valor_mensal: 1, percentual_confeitaria: 0.01 };
    case 'produto': return { confeitaria_id: A, receita_id: apoio.receita, nome: rotulo(), preco_praticado: 0.01 };
  }
}

// Uma alteração válida por tabela (valor único, dentro das constraints).
function alteracao(t: Tabela): Record<string, unknown> {
  if (t === 'ingrediente_preco') return { preco_embalagem: 0.02 };
  if (t === 'receita_ingrediente') return { quantidade: 2 };
  return { nome: `Invadido ${randomUUID().slice(0, 8)}` };
}

beforeAll(async () => {
  const { data: ing } = await admin.from('ingrediente').select('id').eq('confeitaria_id', A).limit(1).single();
  ingredienteSeed = ing!.id;

  const conf = await criar('confeitaria', { nome: rotulo(), producao_mensal_estimada: 10 });
  alvo.confeitaria = { id: conf.id };
  alvo.categoria = { id: (await criar('categoria', { confeitaria_id: A, nome: rotulo() })).id };
  alvo.ingrediente = { id: (await criar('ingrediente', { confeitaria_id: A, nome: rotulo(), unidade: 'g' })).id };
  alvo.receita = { id: (await criar('receita', { confeitaria_id: A, nome: rotulo(), rendimento_informado: 10 })).id };
  alvo.custo_fixo = { id: (await criar('custo_fixo',
    { confeitaria_id: A, nome: rotulo(), valor_mensal: 1, percentual_confeitaria: 0.01 })).id };

  apoio.ingrediente = (await criar('ingrediente', { confeitaria_id: A, nome: rotulo(), unidade: 'g' })).id;
  apoio.receita = (await criar('receita', { confeitaria_id: A, nome: rotulo(), rendimento_informado: 10 })).id;
  alvo.ingrediente_preco = { id: (await criar('ingrediente_preco',
    { confeitaria_id: A, ingrediente_id: apoio.ingrediente, qtd_embalagem: 1, preco_embalagem: 1 })).id };
  await criar('receita_ingrediente',
    { confeitaria_id: A, receita_id: apoio.receita, ingrediente_id: apoio.ingrediente, quantidade: 1 });
  alvo.receita_ingrediente = { receita_id: apoio.receita, ingrediente_id: apoio.ingrediente };
  alvo.produto = { id: (await criar('produto',
    { confeitaria_id: A, receita_id: apoio.receita, nome: rotulo(), preco_praticado: 1 })).id };

  fotoAntes = await fotografar();
});

// Limpeza na ordem inversa das FKs (filhos antes dos pais): o banco volta ao seed.
afterAll(async () => {
  await admin.from('produto').delete().eq('receita_id', apoio.receita);
  await admin.from('receita_ingrediente').delete().eq('receita_id', apoio.receita);
  await admin.from('ingrediente_preco').delete().eq('ingrediente_id', apoio.ingrediente);
  await admin.from('receita').delete().in('id', [apoio.receita, alvo.receita?.id].filter(Boolean));
  await admin.from('ingrediente').delete().in('id', [apoio.ingrediente, alvo.ingrediente?.id].filter(Boolean));
  if (alvo.categoria) await admin.from('categoria').delete().eq('id', alvo.categoria.id);
  if (alvo.custo_fixo) await admin.from('custo_fixo').delete().eq('id', alvo.custo_fixo.id);
  if (alvo.confeitaria) await admin.from('confeitaria').delete().eq('id', alvo.confeitaria.id);
});

describe('pré-condição: há dados em todas as relações (senão "não vê nada" não provaria o RLS)', () => {
  it.each([...TABELAS, ...VIEWS])('%s tem linhas para a service_role', async (rel) => {
    const { count, error } = await admin.from(rel).select('*', { count: 'exact', head: true });
    expect(error).toBeNull();
    expect(count).toBeGreaterThan(0);
  });
});

// As duas personas. A autenticada é criada aqui e apagada no fim.
const personas: { nome: string; cliente: () => SupabaseClient }[] = [];
let autenticada: SupabaseClient;
let idUsuaria: string;

personas.push({ nome: 'visitante (anon)', cliente: () => clienteAnon() });
personas.push({ nome: 'autenticada sem vínculo', cliente: () => autenticada });

beforeAll(async () => {
  const email = `integracao-${randomUUID()}@exemplo.test`;
  const senha = randomBytes(18).toString('base64url'); // 24 caracteres aleatórios, nunca reutilizada
  const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
  if (error) throw error;
  idUsuaria = data.user.id;
  autenticada = clienteAnon();
  const login = await autenticada.auth.signInWithPassword({ email, password: senha });
  if (login.error) throw login.error;
});

afterAll(async () => {
  if (idUsuaria) await admin.auth.admin.deleteUser(idUsuaria);
});

describe.each(personas)('$nome', ({ cliente }) => {
  it.each([...TABELAS, ...VIEWS])('SELECT em %s não devolve nenhuma linha', async (rel) => {
    const { data } = await cliente().from(rel).select('*');
    expect(data ?? []).toHaveLength(0);
  });

  // Duas formas de cada ataque: pedindo as linhas de volta (.select(), que exige também permissão de leitura)
  // e "às cegas" (sem retorno). A forma às cegas é a que pega um furo só de escrita; quando ela não tem o que
  // afirmar pela resposta, quem confere é a foto final, tirada pela service_role.
  // Sem filtro nenhum, o próprio Supabase recusa UPDATE/DELETE (extensão pg_safeupdate).
  it.each(TABELAS)('INSERT em %s é recusado pelo RLS (42501)', async (t) => {
    const comRetorno = await cliente().from(t).insert(linhaValida(t)).select();
    expect(comRetorno.error?.code).toBe('42501'); // "new row violates row-level security policy"
    expect(comRetorno.data).toBeNull();
    const asCegas = await cliente().from(t).insert(linhaValida(t));
    expect(asCegas.error?.code).toBe('42501');
  });

  it.each(TABELAS)('UPDATE em %s não altera nenhuma linha', async (t) => {
    const ler = async () => (await admin.from(t).select('*').match(alvo[t]).single()).data;
    const antes = await ler();
    const { data } = await cliente().from(t).update(alteracao(t)).match(alvo[t]).select();
    expect(data ?? []).toHaveLength(0);
    await cliente().from(t).update(alteracao(t)).match(alvo[t]);
    expect(await ler()).toEqual(antes); // o alvo, lido pela service_role, ficou idêntico
  });

  it.each(TABELAS)('DELETE em %s não apaga nenhuma linha', async (t) => {
    const { data } = await cliente().from(t).delete().match(alvo[t]).select();
    expect(data ?? []).toHaveLength(0);
    await cliente().from(t).delete().match(alvo[t]);
    const { count } = await admin.from(t).select('*', { count: 'exact', head: true }).match(alvo[t]);
    expect(count).toBe(1); // o alvo continua lá
  });

  it.each(VIEWS)('INSERT/UPDATE/DELETE na view %s falham', async (v) => {
    const c = cliente();
    const ins = await c.from(v).insert({ confeitaria_id: A }).select();
    const upd = await c.from(v).update({ confeitaria_id: A }).eq('confeitaria_id', A).select();
    const del = await c.from(v).delete().eq('confeitaria_id', A).select();
    for (const r of [ins, upd, del]) expect(r.error !== null || (r.data ?? []).length === 0).toBe(true);
    expect(ins.error).not.toBeNull(); // view com join/agregação não aceita INSERT
  });
});

describe('depois de todos os ataques', () => {
  it('nenhuma tabela mudou (foto antes = foto depois, lida pela service_role)', async () => {
    expect(await fotografar()).toBe(fotoAntes);
  });
});
