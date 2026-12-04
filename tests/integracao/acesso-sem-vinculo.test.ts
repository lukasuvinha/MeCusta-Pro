// Integração pela API REST de verdade (supabase-js → Kong → PostgREST → Postgres com RLS), sem mock.
//
// Pergunta que estes testes respondem: alguém que NÃO pertence a nenhuma confeitaria consegue ver ou mexer
// em algum dado? Duas personas:
//   - visitante (chave anon, sem login);
//   - usuária autenticada SEM vínculo (fez login, mas não é membro de nenhuma confeitaria).
// Para cada uma: SELECT, INSERT, UPDATE e DELETE em todas as 9 tabelas e 5 views de `public` (e, à parte, o registro de correção de preço).
//
// Duas causas diferentes de "não vê nada" (Fase 2):
//   - o VISITANTE está barrado pelo PRIVILÉGIO (GRANT): a migration grants_base tirou tudo do anon,
//     então a resposta é ERRO 42501 (HTTP 401), e não uma lista vazia. O teste exige o erro;
//   - a AUTENTICADA SEM VÍNCULO tem o privilégio, mas o RLS esconde as linhas: resposta 200 com
//     lista vazia, sem erro. Escrever em `membro` (autoinscrição na confeitaria A) é barrado por
//     privilégio (ninguém do app tem INSERT/UPDATE/DELETE em membro; só o admin cria vínculo).
//
// Como provar que o "não vê nada" é por causa do RLS (e não porque a tabela estava vazia):
//   1) antes, a service_role confirma que CADA relação tem linhas;
//   2) as tentativas de INSERT usam dados válidos (ids reais do seed): se passassem pelo RLS, gravariam;
//   3) no fim, uma "foto" de todas as tabelas tirada antes e depois precisa ser idêntica.
import { randomBytes, randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { clienteAdmin, clienteAnon, limpar } from './ambiente';

const A = '00000000-0000-0000-0000-00000000000a'; // "Minha Confeitaria" do seed

const TABELAS = [
  'confeitaria', 'categoria', 'ingrediente', 'ingrediente_preco',
  'receita', 'receita_ingrediente', 'custo_fixo', 'produto', 'membro',
] as const;
// Tabelas em que `authenticated` TEM privilégio de DELETE (D4: a composição da receita e o custo fixo a dona apaga;
// nada aponta para elas). A lista é essa e não a inversa de propósito: tabela nova nasce SEM DELETE e, em todas
// as que não estão aqui, a autenticada sem vínculo precisa receber 42501 do GRANT (e não "0 linhas" do RLS: a
// causa mais forte vence). Nas daqui a resposta é 200 com 0 linhas e sem erro: o RLS esconde o alvo.
// Quem prova a lista contra o catálogo é o meta-teste do 72_policies; aqui ela prova o comportamento pela API real.
const TABELAS_COM_DELETE = ['receita_ingrediente', 'custo_fixo'] as const;
const VIEWS = ['v_ingrediente_custo_atual', 'v_custo_fixo_unitario', 'v_receita_custo', 'v_produto_preco',
  'v_ingrediente_impacto'] as const;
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
// Usuária DESCARTÁVEL dona do vínculo-alvo de `membro` (criada pela service_role; nunca é uma das personas).
let idDonaAlvo = '';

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
  // O registro de correção não está em TABELAS (ver o describe dele), mas entra na foto: nenhuma tentativa
  // pode ter gravado linha nele.
  const { count, error } = await admin.from('ingrediente_preco_correcao').select('*', { count: 'exact', head: true });
  if (error) throw error;
  partes.push(`ingrediente_preco_correcao:${count}`);
  return partes.join('\n');
}

// Uma linha válida (e sem conflito de chave/índice) por tabela: se o RLS deixasse, o INSERT gravaria.
function linhaValida(t: Tabela): Record<string, unknown> {
  switch (t) {
    case 'confeitaria': return { nome: rotulo(), producao_mensal_estimada: 10 };
    case 'categoria': return { confeitaria_id: A, nome: rotulo() };
    case 'ingrediente': return { confeitaria_id: A, nome: rotulo(), unidade: 'g' };
    case 'ingrediente_preco':
      // Data FUTURA e única por chamada (agora + 1 dia + até ~11 dias aleatórios), por desenho (D6, plano 02-06):
      // com data passada, o INSERT da autenticada sem vínculo seria recusado pela regra de vigente_desde (23514,
      // trigger BEFORE) ANTES de chegar ao RLS, e o teste deixaria de provar o RLS (esperaríamos 42501 e viria
      // outro erro). A data aleatória evita colidir com o unique (ingrediente_id, vigente_desde) entre chamadas.
      return { confeitaria_id: A, ingrediente_id: apoio.ingrediente, qtd_embalagem: 1, preco_embalagem: 0.01,
        vigente_desde: new Date(Date.now() + 864e5 + Math.floor(Math.random() * 1e9)).toISOString() };
    case 'receita': return { confeitaria_id: A, nome: rotulo(), rendimento_informado: 10 };
    case 'receita_ingrediente':
      return { confeitaria_id: A, receita_id: apoio.receita, ingrediente_id: ingredienteSeed, quantidade: 1 };
    case 'custo_fixo': return { confeitaria_id: A, nome: rotulo(), valor_mensal: 1, percentual_confeitaria: 0.01 };
    case 'produto': return { confeitaria_id: A, receita_id: apoio.receita, nome: rotulo(), preco_praticado: 0.01 };
    // A3 (tomada de confeitaria) pela API: a persona tenta se colocar como dona da A.
    // `idUsuaria` é a autenticada sem vínculo; para o visitante vale o mesmo payload (a recusa vem do GRANT).
    case 'membro': return { confeitaria_id: A, user_id: idUsuaria, papel: 'dona' };
  }
}

// Uma alteração válida por tabela (valor único, dentro das constraints).
function alteracao(t: Tabela): Record<string, unknown> {
  if (t === 'ingrediente_preco') return { preco_embalagem: 0.02 };
  if (t === 'receita_ingrediente') return { quantidade: 2 };
  if (t === 'membro') return { papel: 'dona' }; // mesmo valor já gravado: se o UPDATE passasse, só o grant o impediria
  return { nome: `Invadido ${randomUUID().slice(0, 8)}` };
}

// Uma coluna protegida por tabela (nunca atualizável por authenticated/anon): `id` onde existe; na composição, que tem
// chave composta e não tem `id`, `criado_em`; em `membro`, `user_id` (o vínculo não se reatribui).
function colunaProtegida(t: Tabela): Record<string, unknown> {
  if (t === 'receita_ingrediente') return { criado_em: '2000-01-01T00:00:00Z' };
  if (t === 'membro') return { user_id: randomUUID() };
  return { id: randomUUID() };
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

  // Alvo de `membro`: um vínculo entre a confeitaria-alvo (descartável, criada acima) e uma usuária descartável.
  // Não mira a A nem o seed: assim o ataque de UPDATE/DELETE nunca "falha" por constraint.
  const dona = await admin.auth.admin.createUser({
    email: `alvo-${randomUUID()}@exemplo.test`,
    password: randomBytes(18).toString('base64url'), // nunca escrita em arquivo nem em log
    email_confirm: true,
  });
  if (dona.error) throw dona.error;
  idDonaAlvo = dona.data.user.id;
  await criar('membro', { confeitaria_id: alvo.confeitaria.id, user_id: idDonaAlvo, papel: 'dona' });
  alvo.membro = { confeitaria_id: alvo.confeitaria.id, user_id: idDonaAlvo };

  fotoAntes = await fotografar();
});

// Limpeza na ordem inversa das FKs (filhos antes dos pais): o banco volta ao seed.
// As FKs de `membro` são RESTRICT: o vínculo-alvo sai ANTES da confeitaria-alvo e da usuária descartável.
afterAll(async () => {
  await limpar([
    alvo.membro ? ['vínculo-alvo', () => admin.from('membro').delete().match(alvo.membro)] : null,
    ['produtos de apoio', () => admin.from('produto').delete().eq('receita_id', apoio.receita)],
    ['composição de apoio', () => admin.from('receita_ingrediente').delete().eq('receita_id', apoio.receita)],
    ['preços de apoio', () => admin.from('ingrediente_preco').delete().eq('ingrediente_id', apoio.ingrediente)],
    ['receitas', () => admin.from('receita').delete().in('id', [apoio.receita, alvo.receita?.id].filter(Boolean))],
    ['ingredientes', () => admin.from('ingrediente').delete().in('id', [apoio.ingrediente, alvo.ingrediente?.id].filter(Boolean))],
    alvo.categoria ? ['categoria-alvo', () => admin.from('categoria').delete().eq('id', alvo.categoria.id)] : null,
    alvo.custo_fixo ? ['custo fixo-alvo', () => admin.from('custo_fixo').delete().eq('id', alvo.custo_fixo.id)] : null,
    alvo.confeitaria ? ['confeitaria-alvo', () => admin.from('confeitaria').delete().eq('id', alvo.confeitaria.id)] : null,
    idDonaAlvo ? ['dona-alvo', () => admin.auth.admin.deleteUser(idDonaAlvo)] : null,
  ]);
});

describe('pré-condição: há dados em todas as relações (senão "não vê nada" não provaria o RLS)', () => {
  it.each([...TABELAS, ...VIEWS])('%s tem linhas para a service_role', async (rel) => {
    const { count, error } = await admin.from(rel).select('*', { count: 'exact', head: true });
    expect(error).toBeNull();
    expect(count).toBeGreaterThan(0);
  });
});

// As duas personas. A autenticada é criada aqui e apagada no fim.
// `semPrivilegio`: o GRANT recusa tudo (o visitante); a resposta esperada é o erro 42501, não uma lista vazia.
const personas: { nome: string; semPrivilegio: boolean; cliente: () => SupabaseClient }[] = [];
let autenticada: SupabaseClient;
let idUsuaria: string;

personas.push({ nome: 'visitante (anon)', semPrivilegio: true, cliente: () => clienteAnon() });
personas.push({ nome: 'autenticada sem vínculo', semPrivilegio: false, cliente: () => autenticada });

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
  await limpar([idUsuaria ? ['usuária sem vínculo', () => admin.auth.admin.deleteUser(idUsuaria)] : null]);
});

describe.each(personas)('$nome', ({ semPrivilegio, cliente }) => {
  it.each([...TABELAS, ...VIEWS])('SELECT em %s não devolve nenhuma linha', async (rel) => {
    const { data, error } = await cliente().from(rel).select('*');
    expect(data ?? []).toHaveLength(0);
    // Visitante: erro de privilégio (HTTP 401). Autenticada sem vínculo: 200 e lista vazia, SEM erro
    // (o privilégio existe; é o RLS que esconde as linhas, e prova que não é erro mascarado).
    if (semPrivilegio) expect(error?.code).toBe('42501');
    else expect(error).toBeNull();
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
    const { data, error } = await cliente().from(t).update(alteracao(t)).match(alvo[t]).select();
    expect(data ?? []).toHaveLength(0);
    if (semPrivilegio) expect(error?.code).toBe('42501');
    const asCegas = await cliente().from(t).update(alteracao(t)).match(alvo[t]);
    if (semPrivilegio) expect(asCegas.error?.code).toBe('42501');
    expect(await ler()).toEqual(antes); // o alvo, lido pela service_role, ficou idêntico
  });

  it.each(TABELAS)('DELETE em %s não apaga nenhuma linha', async (t) => {
    const { data, error } = await cliente().from(t).delete().match(alvo[t]).select();
    expect(data ?? []).toHaveLength(0);
    const semGrantDeDelete = semPrivilegio || !(TABELAS_COM_DELETE as readonly string[]).includes(t);
    const asCegas = await cliente().from(t).delete().match(alvo[t]);
    if (semGrantDeDelete) {
      expect(error?.code).toBe('42501');
      expect(error?.message).toMatch(/permission denied/); // do GRANT, não de policy
      expect(asCegas.error?.code).toBe('42501');
    } else {
      // Tem o grant: o RLS esconde o alvo, então o comando "funciona" e afeta 0 linhas, sem erro.
      expect(error).toBeNull();
      expect(asCegas.error).toBeNull();
    }
    const { count } = await admin.from(t).select('*', { count: 'exact', head: true }).match(alvo[t]);
    expect(count).toBe(1); // o alvo continua lá
  });

  // Colunas protegidas (D7, A6, A10) pela API real. A causa tem de ser o GRANT por coluna ("permission denied"),
  // e não só o RLS: com o RLS escondendo a linha, um UPDATE de `id` de um grant aberto por engano viraria "0 linhas
  // sem erro" para a autenticada (é exatamente o que o furo `grant update (id)` produz), e para o INSERT a policy
  // também responderia 42501, mas com outra mensagem. Por isso conferimos código E mensagem.
  it.each(TABELAS)('UPDATE de coluna protegida em %s é recusado pelo GRANT (42501)', async (t) => {
    const ler = async () => (await admin.from(t).select('*').match(alvo[t]).single()).data;
    const antes = await ler();
    const protegida = colunaProtegida(t);
    const r = await cliente().from(t).update(protegida).match(alvo[t]).select();
    expect(r.error?.code).toBe('42501');
    expect(r.error?.message).toMatch(/permission denied/);
    const asCegas = await cliente().from(t).update(protegida).match(alvo[t]);
    expect(asCegas.error?.code).toBe('42501');
    expect(await ler()).toEqual(antes); // a coluna protegida do alvo não mudou
  });

  it.each(TABELAS.filter((t) => t !== 'receita_ingrediente' && t !== 'membro'))(
    'INSERT em %s escolhendo o id é recusado pelo GRANT (42501)', async (t) => {
      const r = await cliente().from(t).insert({ ...linhaValida(t), id: randomUUID() }).select();
      expect(r.error?.code).toBe('42501');
      expect(r.error?.message).toMatch(/permission denied/); // do GRANT; a policy diria "row-level security"
      expect(r.data).toBeNull();
    });

  it.each(VIEWS)('INSERT/UPDATE/DELETE na view %s falham', async (v) => {
    const c = cliente();
    const ins = await c.from(v).insert({ confeitaria_id: A }).select();
    const upd = await c.from(v).update({ confeitaria_id: A }).eq('confeitaria_id', A).select();
    const del = await c.from(v).delete().eq('confeitaria_id', A).select();
    for (const r of [ins, upd, del]) expect(r.error !== null || (r.data ?? []).length === 0).toBe(true);
    expect(ins.error).not.toBeNull(); // view com join/agregação não aceita INSERT
    // Não afirmamos o código aqui: estas views têm join/agregação, então o Postgres recusa a escrita (55000,
    // "cannot insert into view") ANTES de olhar privilégio. Quem prova "views sem escrita por GRANT" é o meta-teste
    // do catálogo em 71_grants.test.sql.
  });
});

// REGISTRO DE CORREÇÃO DE PREÇO (D5, plano 02-06): fora de TABELAS de propósito. As tabelas de TABELAS têm uma linha-alvo
// que o teste cria e apaga; o registro é IMUTÁVEL (trigger recusa UPDATE/DELETE/TRUNCATE para todos), então não existe
// "alvo descartável" e o afterAll não conseguiria limpar nada que o teste gravasse. Por isso vale a regra:
// NENHUM TESTE VITEST CORRIGE PREÇO (UPDATE de qtd_embalagem/preco_embalagem com mudança de valor, nem pela
// service_role), e o registro tem de continuar com 0 linhas depois da suíte (conferido no fim deste arquivo).
// Consequência honesta: com o registro vazio, "0 linhas" para a autenticada sem vínculo NÃO prova o RLS desta tabela
// (a lista estaria vazia de qualquer jeito). Quem prova o RLS dele, com linhas reais, é o 79_ataque_historico (pgTAP).
// Aqui a prova pela API real é a dos PRIVILÉGIOS: ninguém do app escreve (INSERT, UPDATE, DELETE = 42501 do GRANT) e o
// visitante nem lê.
let precoSeed = '';
beforeAll(async () => {
  const { data, error } = await admin.from('ingrediente_preco').select('id').eq('confeitaria_id', A).limit(1).single();
  if (error) throw error;
  precoSeed = data.id;
});

describe.each(personas)('registro de correção de preço — $nome', ({ semPrivilegio, cliente }) => {
  const payload = () => ({
    confeitaria_id: A, ingrediente_preco_id: precoSeed, qtd_antiga: 1, preco_antigo: 1, qtd_nova: 1, preco_novo: 2,
    corrigido_por: idUsuaria, // forjar "quem corrigiu"
  });

  it('SELECT: visitante recebe 42501; autenticada sem vínculo, 200 e 0 linhas', async () => {
    const { data, error } = await cliente().from('ingrediente_preco_correcao').select('*');
    expect(data ?? []).toHaveLength(0);
    if (semPrivilegio) expect(error?.code).toBe('42501');
    else expect(error).toBeNull();
  });

  it('INSERT (inclusive forjando corrigido_por) é recusado pelo GRANT (42501)', async () => {
    const r = await cliente().from('ingrediente_preco_correcao').insert(payload()).select();
    expect(r.error?.code).toBe('42501');
    expect(r.error?.message).toMatch(/permission denied/); // do GRANT; a policy diria "row-level security"
    expect(r.data).toBeNull();
    const asCegas = await cliente().from('ingrediente_preco_correcao').insert(payload());
    expect(asCegas.error?.code).toBe('42501');
    expect(asCegas.error?.message).toMatch(/permission denied/);
  });

  it('UPDATE e DELETE são recusados pelo GRANT (42501), nem chegam a olhar linha', async () => {
    const upd = await cliente().from('ingrediente_preco_correcao').update({ preco_novo: 1 }).eq('confeitaria_id', A);
    expect(upd.error?.code).toBe('42501');
    expect(upd.error?.message).toMatch(/permission denied/);
    const del = await cliente().from('ingrediente_preco_correcao').delete().eq('confeitaria_id', A);
    expect(del.error?.code).toBe('42501');
    expect(del.error?.message).toMatch(/permission denied/);
  });
});

describe('depois de todos os ataques', () => {
  it('nenhuma tabela mudou (foto antes = foto depois, lida pela service_role)', async () => {
    expect(await fotografar()).toBe(fotoAntes);
  });

  it('o registro de correção de preço continua com 0 linhas (nenhum teste Vitest corrige preço nem forja linha)', async () => {
    const { count, error } = await admin.from('ingrediente_preco_correcao').select('*', { count: 'exact', head: true });
    expect(error).toBeNull();
    expect(count).toBe(0);
  });
});
