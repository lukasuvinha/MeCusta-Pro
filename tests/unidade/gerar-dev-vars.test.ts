// Unidade: as funções puras do gerador de `.dev.vars` (a leitura do `supabase status` é coberta pelos testes de integração,
// que dependem dela para subir o app).
import { describe, expect, it } from 'vitest';
import { lerVariavel, mesclarVariaveis, provaConfere, provaOk, sqlDaProva, SENHA_VAZADA_URL_LOCAL, variaveisDaSenha, variaveisDoAviso, variaveisDoLogin, urlEhLocal } from '../../scripts/gerar-dev-vars.mjs';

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

describe('lerVariavel', () => {
  it('lê o valor de uma linha NOME=valor (e só dela)', () => {
    expect(lerVariavel('AB=1\nA=2\n', 'A')).toBe('2');
    expect(lerVariavel('A=x=y\n', 'A')).toBe('x=y');
    expect(lerVariavel('B=1\n', 'A')).toBeUndefined();
    expect(lerVariavel('', 'A')).toBeUndefined();
  });
});

describe('variaveisDoLogin: segredo do HMAC e chave do site do Turnstile no .dev.vars (plano 03-04)', () => {
  const longo = 'z'.repeat(40);

  it('gera um segredo ALEATÓRIO de 64 hexadecimais quando não há nenhum (cada máquina o seu; nunca igual em dois lugares)', () => {
    const a = variaveisDoLogin('', {});
    const b = variaveisDoLogin('', {});
    expect(a.LOGIN_HMAC_SEGREDO).toMatch(/^[0-9a-f]{64}$/);
    expect(a.LOGIN_HMAC_SEGREDO).not.toBe(b.LOGIN_HMAC_SEGREDO);
  });

  it('mantém o segredo que já está no arquivo (senão os contadores em andamento perderiam o dono a cada `npm run dev`)', () => {
    expect(variaveisDoLogin(`LOGIN_HMAC_SEGREDO=${longo}\n`, {}).LOGIN_HMAC_SEGREDO).toBe(longo);
  });

  it('a variável de ambiente manda (é o que o CI usa), desde que tenha tamanho decente (>= 32)', () => {
    expect(variaveisDoLogin(`LOGIN_HMAC_SEGREDO=${longo}\n`, { LOGIN_HMAC_SEGREDO: 'y'.repeat(32) }).LOGIN_HMAC_SEGREDO).toBe('y'.repeat(32));
    // curto demais: ignora e não usa um segredo fraco
    expect(variaveisDoLogin('', { LOGIN_HMAC_SEGREDO: 'curto' }).LOGIN_HMAC_SEGREDO).toMatch(/^[0-9a-f]{64}$/);
  });

  it('a chave do site vem do ambiente ou do arquivo; sem nenhuma das duas, não é inventada', () => {
    expect(variaveisDoLogin('', { TURNSTILE_SITE_KEY: 'chave-de-exemplo' }).TURNSTILE_SITE_KEY).toBe('chave-de-exemplo');
    expect(variaveisDoLogin('TURNSTILE_SITE_KEY=do-arquivo\n', {}).TURNSTILE_SITE_KEY).toBe('do-arquivo');
    expect(variaveisDoLogin('', {}).TURNSTILE_SITE_KEY).toBeUndefined();
  });

  it('chave do site com espaço ou quebra de linha é recusada (quebraria o arquivo NOME=valor e deixaria injetar outra variável)', () => {
    expect(variaveisDoLogin('', { TURNSTILE_SITE_KEY: 'a b' }).TURNSTILE_SITE_KEY).toBeUndefined();
    expect(variaveisDoLogin('', { TURNSTILE_SITE_KEY: 'a\nB=1' }).TURNSTILE_SITE_KEY).toBeUndefined();
  });
});

describe('variaveisDoAviso: MAILPIT_URL e ADMIN_ALERT_EMAIL no .dev.vars (plano 03-05)', () => {
  const status = { MAILPIT_URL: 'http://127.0.0.1:54324' };

  it('o endereço do Mailpit vem do `supabase status`, e só se for local', () => {
    expect(variaveisDoAviso('', status, {}).MAILPIT_URL).toBe('http://127.0.0.1:54324');
    expect(variaveisDoAviso('', { MAILPIT_URL: 'https://mail.exemplo.test' }, {}).MAILPIT_URL).toBeUndefined();
    expect(variaveisDoAviso('', {}, {}).MAILPIT_URL).toBeUndefined();
  });

  it('o destinatário do alerta ao administrador: ambiente > arquivo > um endereço FICTÍCIO de @example.com (nunca um real)', () => {
    expect(variaveisDoAviso('', status, { ADMIN_ALERT_EMAIL: 'admin@example.org' }).ADMIN_ALERT_EMAIL).toBe('admin@example.org');
    expect(variaveisDoAviso('ADMIN_ALERT_EMAIL=do-arquivo@example.org\n', status, {}).ADMIN_ALERT_EMAIL).toBe('do-arquivo@example.org');
    expect(variaveisDoAviso('', status, {}).ADMIN_ALERT_EMAIL).toMatch(/^[a-z0-9.-]+@example\.com$/);
  });

  it('valor com espaço, quebra de linha ou sem formato de e-mail é ignorado (quebraria o NOME=valor e injetaria outra variável)', () => {
    for (const ruim of ['a b@example.com', 'a@example.com\nX=1', 'sem-arroba', '@example.com', 'a@', '']) {
      expect(variaveisDoAviso('', status, { ADMIN_ALERT_EMAIL: ruim }).ADMIN_ALERT_EMAIL).toMatch(/@example\.com$/);
    }
  });
});

// Fase 3.1, F1: a prova de origem das RPCs login_* (o mesmo valor no .dev.vars e no Vault do banco local).
describe('LOGIN_PROVA_SEGREDO: prova de origem (Fase 3.1, F1)', () => {
  const prova = 'ab'.repeat(32);

  it('gera 64 hexadecimais aleatórios quando não há valor, e mantém o do arquivo nas próximas vezes', () => {
    const a = variaveisDoLogin('', {}).LOGIN_PROVA_SEGREDO;
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(variaveisDoLogin('', {}).LOGIN_PROVA_SEGREDO).not.toBe(a);
    expect(variaveisDoLogin(`LOGIN_PROVA_SEGREDO=${prova}\n`, {}).LOGIN_PROVA_SEGREDO).toBe(prova);
    expect(variaveisDoLogin(`LOGIN_PROVA_SEGREDO=${prova}\n`, { LOGIN_PROVA_SEGREDO: 'cd'.repeat(32) }).LOGIN_PROVA_SEGREDO).toBe('cd'.repeat(32));
  });

  it('valor fora do formato (maiúsculo, curto, com aspa, com quebra de linha) é ignorado, nunca usado', () => {
    for (const ruim of ['AB'.repeat(32), 'ab'.repeat(31), `${'a'.repeat(63)}'`, `${'a'.repeat(63)}\n`, "x'; drop table x; --"]) {
      expect(provaOk(ruim), JSON.stringify(ruim)).toBe(false);
      const gerado = variaveisDoLogin('', { LOGIN_PROVA_SEGREDO: ruim }).LOGIN_PROVA_SEGREDO;
      expect(gerado).not.toBe(ruim);
      expect(gerado).toMatch(/^[0-9a-f]{64}$/);
    }
  });

  it('o SQL do Vault só aceita prova no formato (não há como fechar a aspa) e usa o nome que o banco lê', () => {
    const sql = sqlDaProva(prova);
    expect(sql).toContain(`'${prova}'`);
    expect(sql).toContain("'login_prova_worker'");
    expect(sql).toMatch(/vault\.create_secret/);
    expect(sql).toMatch(/vault\.update_secret/);
    expect(() => sqlDaProva("a'); select 1; --")).toThrow(/formato/);
    expect(() => sqlDaProva('')).toThrow(/formato/);
  });

  it('provaConfere pergunta a login_situacao com a prova e hashes aleatórios, e só 2xx conta como "confere"', async () => {
    const pedidos: { url: string; corpo: Record<string, string> }[] = [];
    const responde = (status: number) => async (url: string, init: { body: string }) => {
      pedidos.push({ url, corpo: JSON.parse(init.body) });
      return new Response(null, { status });
    };
    expect(await provaConfere('http://127.0.0.1:54321', 'chave', prova, responde(200) as never)).toBe(true);
    expect(await provaConfere('http://127.0.0.1:54321', 'chave', prova, responde(401) as never)).toBe(false);
    expect(pedidos[0].url).toBe('http://127.0.0.1:54321/rest/v1/rpc/login_situacao');
    expect(pedidos[0].corpo.p_prova).toBe(prova);
    expect(pedidos[0].corpo.p_email_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(pedidos[0].corpo.p_email_hash).not.toBe(pedidos[1].corpo.p_email_hash);
  });
});

describe('variaveisDaSenha: SENHA_VAZADA_URL sempre local (Fase 3.1, F12)', () => {
  it('sem nada no ambiente: o servidor falso local (nenhuma senha de teste sai da máquina)', () => {
    expect(variaveisDaSenha({})).toEqual({ SENHA_VAZADA_URL: SENHA_VAZADA_URL_LOCAL });
    expect(urlEhLocal(SENHA_VAZADA_URL_LOCAL)).toBe(true);
  });
  it('ambiente com outra URL local: aceita', () => {
    expect(variaveisDaSenha({ SENHA_VAZADA_URL: 'http://127.0.0.1:9999/range' }).SENHA_VAZADA_URL).toBe('http://127.0.0.1:9999/range');
  });
  it('ambiente com o serviço real ou com quebra de linha: ignora e fica no falso local', () => {
    expect(variaveisDaSenha({ SENHA_VAZADA_URL: 'https://api.pwnedpasswords.com/range' }).SENHA_VAZADA_URL).toBe(SENHA_VAZADA_URL_LOCAL);
    expect(variaveisDaSenha({ SENHA_VAZADA_URL: 'http://127.0.0.1:1/range\nX=1' }).SENHA_VAZADA_URL).toBe(SENHA_VAZADA_URL_LOCAL);
  });
});
