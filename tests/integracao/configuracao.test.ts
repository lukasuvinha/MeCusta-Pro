// Integração da CONFIGURAÇÃO do Supabase (supabase/config.toml) provada por HTTP contra o stack local.
//
// Por que testar configuração: o config.toml não é código que o compilador confere. Um erro de
// digitação, ou um `supabase start` com o arquivo errado, deixaria o cadastro público aberto sem
// nenhum teste de banco perceber. Aqui a pergunta é feita à porta de verdade (Kong -> Auth), como um
// atacante faria.
//
// O que é provado (decisões D8, D9, D14 da Fase 2):
//   - cadastro público fechado: /auth/v1/settings diz disable_signup = true e signUp com a chave anon é recusado
//     (caso de abuso 12/14: criação de contas em massa);
//   - política de senha: mínimo 12 CARACTERES e teto de 72 BYTES (limite do bcrypt, que o Auth usa),
//     contando bytes UTF-8 (a letra "é" ocupa 2 bytes: 37 "é" = 74 bytes passam do teto);
//   - trocar senha exige reautenticação (variável do container de Auth);
//   - o token de acesso emitido dura 900 s = 15 min (B4, Fase 3): exp - iat = 900 no JWT e expires_in = 900;
//   - /graphql/v1 não responde 200 (o schema graphql_public saiu da API);
//   - todo serviço que o config.toml mantém LIGADO tem o motivo comentado ("Ligado (D14)").
//
// IMPORTANTE: o config.toml só vale depois de `npx supabase stop && npx supabase start` (o
// `db reset` NÃO recria os containers). Se este arquivo falhar logo após editar o config.toml,
// a primeira suspeita é um stack que ainda roda a configuração antiga.
//
// Cuidados: senhas aqui são só 'a' e 'é' repetidos (nunca realistas, nunca gravadas em log);
// e-mails são @exemplo.test descartáveis; toda usuária criada é apagada no afterAll.
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterAll, describe, expect, it } from 'vitest';
import { ambienteLocal, clienteAdmin, clienteAnon, limpar, loginDeTeste, statusLocal, urlEhLocal } from './ambiente';

const admin = clienteAdmin();
const { url, anonKey } = ambienteLocal();
const criadas: string[] = []; // ids das usuárias descartáveis, apagadas no fim

const email = () => `config-${randomUUID()}@exemplo.test`;
const bytes = (texto: string) => new TextEncoder().encode(texto).length;

// Cria pelo caminho do admin (não depende de enable_signup) e guarda o id para a limpeza.
async function criarComSenha(senha: string) {
  const r = await admin.auth.admin.createUser({ email: email(), password: senha, email_confirm: true });
  if (r.data?.user) criadas.push(r.data.user.id);
  return r;
}

afterAll(async () => {
  await limpar(criadas.map((id) => [`usuária ${id}`, () => admin.auth.admin.deleteUser(id)] as const));
});

describe('cadastro público fechado (D8, caso 14)', () => {
  it('GET /auth/v1/settings informa disable_signup = true', async () => {
    const resposta = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anonKey } });
    expect(resposta.status).toBe(200);
    const config = (await resposta.json()) as { disable_signup?: boolean };
    expect(config.disable_signup).toBe(true);
  });

  it('signUp pela chave anon é recusado e não cria usuária', async () => {
    const endereco = email();
    const r = await clienteAnon().auth.signUp({ email: endereco, password: 'a'.repeat(16) });
    // Se a configuração estiver errada e o cadastro passar, apaga a usuária para não sujar o banco.
    if (r.data?.user) criadas.push(r.data.user.id);
    expect(r.error).not.toBeNull();
    expect(r.data?.user ?? null).toBeNull();
    // Confere com a service_role que nada foi criado com esse e-mail (um erro sem efeito colateral).
    const lista = await admin.auth.admin.listUsers({ perPage: 1000 });
    expect(lista.data.users.some((u) => u.email === endereco)).toBe(false);
  });
});

describe('política de senha: mínimo 12 caracteres, teto de 72 bytes (D9, SEC-09)', () => {
  it('11 caracteres é recusada', async () => {
    const r = await criarComSenha('a'.repeat(11));
    expect(r.error).not.toBeNull();
  });

  it('12 caracteres é aceita', async () => {
    const r = await criarComSenha('a'.repeat(12));
    expect(r.error).toBeNull();
  });

  it('73 bytes é recusada', async () => {
    const senha = 'a'.repeat(73);
    expect(bytes(senha)).toBe(73);
    const r = await criarComSenha(senha);
    expect(r.error).not.toBeNull();
  });

  it('72 bytes é aceita', async () => {
    const senha = 'a'.repeat(72);
    expect(bytes(senha)).toBe(72);
    const r = await criarComSenha(senha);
    expect(r.error).toBeNull();
  });

  it('o teto conta BYTES UTF-8: 37 "é" (74 bytes) é recusada', async () => {
    const senha = 'é'.repeat(37);
    expect(senha.length).toBe(37); // 37 letras...
    expect(bytes(senha)).toBe(74); // ...mas 74 bytes
    const r = await criarComSenha(senha);
    expect(r.error).not.toBeNull();
  });

  it('o teto conta BYTES UTF-8: 36 "é" (72 bytes) é aceita', async () => {
    const senha = 'é'.repeat(36);
    expect(bytes(senha)).toBe(72);
    const r = await criarComSenha(senha);
    expect(r.error).toBeNull();
  });
});

describe('troca de senha exige reautenticação (D9)', () => {
  it('o container de Auth sobe com a reautenticação ligada', () => {
    // O ambiente do container tem SEGREDOS: nada dele é impresso nem entra em mensagem de erro.
    // Só se conta quantas linhas são exatamente a variável esperada (o `expect` vê só o número).
    const nome = execFileSync('docker', ['ps', '--filter', 'name=supabase_auth_', '--format', '{{.Names}}'], {
      encoding: 'utf8',
    }).split('\n')[0].trim();
    expect(nome).not.toBe('');
    const ambiente = execFileSync(
      'docker', ['inspect', nome, '--format', '{{range .Config.Env}}{{println .}}{{end}}'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    );
    const ligadas = ambiente
      .split('\n')
      .filter((linha) => linha === 'GOTRUE_SECURITY_UPDATE_PASSWORD_REQUIRE_REAUTHENTICATION=true').length;
    expect(ligadas).toBe(1);
  });
});

describe('token de acesso curto: 15 minutos (B4, Fase 3)', () => {
  it('o JWT emitido no login tem exp - iat = 900 e a resposta diz expires_in = 900', async () => {
    // Por que 900 s: o logout revoga o refresh token, mas o access token já emitido continua válido até expirar
    // (o JWT é conferido pela assinatura, sem consultar o banco). Quanto menor a vida dele, menor a janela em que
    // um token roubado ou "logado fora" ainda funciona. O app renova sozinho no servidor (middleware), então a
    // dona não percebe o prazo curto.
    const endereco = email();
    const senha = 'k'.repeat(16); // só neste teste; o usuário é apagado no afterAll
    const criada = await admin.auth.admin.createUser({ email: endereco, password: senha, email_confirm: true });
    expect(criada.error).toBeNull();
    if (criada.data.user) criadas.push(criada.data.user.id);

    const r = await loginDeTeste(clienteAnon(), endereco, senha);
    expect(r.error).toBeNull();
    const sessao = r.data.session!;
    expect(sessao.expires_in).toBe(900);

    // O payload do JWT é a parte do meio (base64url). Lê-lo não prova assinatura; aqui só interessa o prazo.
    const payload = JSON.parse(Buffer.from(sessao.access_token.split('.')[1], 'base64url').toString('utf8')) as {
      exp: number;
      iat: number;
    };
    expect(payload.exp - payload.iat).toBe(900);
  });
});

describe('CAPTCHA nativo do Auth (Q1, Fase 3 plano 03-04)', () => {
  it('config.toml liga [auth.captcha] com Turnstile e o segredo vem de variável de ambiente, nunca escrito no arquivo', () => {
    const texto = readFileSync('supabase/config.toml', 'utf8');
    const bloco = texto.match(/^\[auth\.captcha\]\n((?:(?!\[).*\n)*)/m)?.[1] ?? '';
    expect(bloco).toMatch(/^enabled = true$/m);
    expect(bloco).toMatch(/^provider = "turnstile"$/m);
    // O valor tem que ser uma referência `env(NOME)`: um segredo literal acabaria no git (repositório público).
    expect(bloco).toMatch(/^secret = "env\([A-Z_]+\)"$/m);
  });
});

describe('GraphQL fora da API (D14)', () => {
  it('POST /graphql/v1 com a chave anon não responde 200', async () => {
    const resposta = await fetch(`${url}/graphql/v1`, {
      method: 'POST',
      headers: { apikey: anonKey, 'content-type': 'application/json' },
      body: JSON.stringify({ query: '{ __typename }' }),
    });
    expect(resposta.status).not.toBe(200);
  });
});

describe('config.toml: todo serviço ligado tem o motivo comentado (D14)', () => {
  it('cada linha "enabled = true" tem "# Ligado (D14):" na linha de cima', () => {
    const linhas = readFileSync('supabase/config.toml', 'utf8').split('\n');
    const ligados = linhas.map((l, i) => ({ l, i })).filter(({ l }) => l === 'enabled = true');
    expect(ligados.length).toBeGreaterThanOrEqual(7);
    const semMotivo = ligados.filter(({ i }) => !/^# Ligado \(D14\):/.test(linhas[i - 1] ?? ''));
    // Mostra o número da linha (não o conteúdo) de quem ficou sem motivo.
    expect(semMotivo.map(({ i }) => i + 1)).toEqual([]);
  });

  it('storage.s3_protocol e storage.vector seguem desligados', () => {
    const texto = readFileSync('supabase/config.toml', 'utf8');
    for (const secao of ['storage.s3_protocol', 'storage.vector']) {
      const padrao = new RegExp(`^\\[${secao.replace('.', '\\.')}\\]\\nenabled = false$`, 'm');
      expect(texto, `seção [${secao}]`).toMatch(padrao);
    }
  });
});

describe('e-mail local e recuperação de senha (Fase 3, plano 03-05)', () => {
  const texto = readFileSync('supabase/config.toml', 'utf8');
  const secao = (nome: string) => texto.match(new RegExp(`^\\[${nome.replace(/\./g, '\\.')}\\]\n((?:(?!\\[).*\\n)*)`, 'm'))?.[1] ?? '';

  it('o Mailpit ([local_smtp]) está LIGADO, com o motivo comentado, e a API dele responde', async () => {
    expect(secao('local_smtp')).toMatch(/^# Ligado \(D14\):.+\nenabled = true$/m);
    const { MAILPIT_URL } = statusLocal();
    expect(MAILPIT_URL, '`supabase status` precisa listar MAILPIT_URL (stop/start depois de mudar o config.toml)').toBeTruthy();
    const r = await fetch(`${MAILPIT_URL}/api/v1/info`);
    expect(r.status).toBe(200);
  });

  // Descompasso config.toml x CI (achado de 2026-12-10): o 03-05 religou o [local_smtp], mas o ci.yml continuou subindo o
  // Supabase com `-x ...,mailpit,...` (exclusão herdada da Fase 2). Localmente tudo passava; no CI faltava o MAILPIT_URL e os
  // testes de e-mail caíam. Este teste lê os DOIS arquivos e reprova a combinação "Mailpit ligado aqui, excluído lá".
  it('se o [local_smtp] está ligado, nenhum `supabase start` do CI exclui o mailpit (-x)', () => {
    const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
    const ligado = /^enabled = true$/m.test(secao('local_smtp'));
    // Cada `supabase start` do workflow e a lista do `-x` dele (o YAML quebra o comando em duas linhas com `>-`).
    const starts = [...ci.matchAll(/npx supabase start(?:\s+-x\s+([\w,-]+))?/g)].map((m) => (m[1] ?? '').split(','));
    expect(starts.length, 'o ci.yml deveria subir o Supabase pelo menos uma vez').toBeGreaterThan(0);
    if (ligado) {
      starts.forEach((excluidos, i) => expect(excluidos, `supabase start nº ${i + 1} do ci.yml`).not.toContain('mailpit'));
    }
  });

  it('site_url e additional_redirect_urls só apontam para o app LOCAL (nada de endereço de nuvem no arquivo versionado)', () => {
    const auth = secao('auth');
    const siteUrl = auth.match(/^site_url = "(.+)"$/m)?.[1] ?? '';
    expect(urlEhLocal(siteUrl)).toBe(true);
    const lista = auth.match(/^additional_redirect_urls = \[(.*)\]$/m)?.[1] ?? '';
    const urls = [...lista.matchAll(/"([^"]+)"/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThan(0);
    for (const u of urls) expect(urlEhLocal(u), u).toBe(true);
  });

  it('o template de recuperação está configurado e o Auth o usa (o e-mail leva o nosso link, não o padrão)', () => {
    expect(secao('auth.email.template.recovery')).toMatch(/^content_path = "\.\/supabase\/templates\/recuperacao\.html"$/m);
  });
});
