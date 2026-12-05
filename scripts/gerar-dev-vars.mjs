// Gera o `.dev.vars` (variáveis locais do Worker) a partir do `supabase status` do stack LOCAL.
//
// Por que existe: o app lê SUPABASE_URL e SUPABASE_ANON_KEY no servidor (cloudflare:workers). Em desenvolvimento essas
// variáveis vêm do `.dev.vars`, que é gitignored. As chaves do Supabase local são lidas em tempo de execução, nunca
// escritas em arquivo versionado (mesma regra de tests/integracao/ambiente.ts), então este script as copia do
// `supabase status` para o `.dev.vars` toda vez que o app local sobe (`npm run dev`, testes, Playwright).
//
// Segurança:
//   - só aceita URL local (127.0.0.1/localhost): um `supabase link` apontando para a nuvem nunca vira `.dev.vars`;
//   - só a chave `anon` (pública por definição, protegida pelo RLS) entra. A service_role NUNCA vai para o app;
//   - as outras linhas do `.dev.vars` (ex.: segredos de Turnstile dos próximos planos) são preservadas.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const ARQUIVO = '.dev.vars';

/** Aceita só endereços de máquina local. Qualquer outro host é recusado (nada de apontar o app local para a nuvem). */
export function urlEhLocal(url) {
  try {
    const { hostname } = new URL(url);
    return ['127.0.0.1', 'localhost', '::1', '[::1]'].includes(hostname);
  } catch {
    return false;
  }
}

/** Troca (ou acrescenta) as linhas NOME=valor em `conteudo`, mantendo todas as outras linhas como estavam. */
export function mesclarVariaveis(conteudo, variaveis) {
  const linhas = conteudo === '' ? [] : conteudo.replace(/\n$/, '').split('\n');
  const pendentes = new Map(Object.entries(variaveis));
  const resultado = linhas.map((linha) => {
    const nome = linha.split('=')[0];
    if (pendentes.has(nome)) {
      const valor = pendentes.get(nome);
      pendentes.delete(nome);
      return `${nome}=${valor}`;
    }
    return linha;
  });
  for (const [nome, valor] of pendentes) resultado.push(`${nome}=${valor}`);
  return `${resultado.join('\n')}\n`;
}

export function gerarDevVars(arquivo = ARQUIVO) {
  const saida = execFileSync('npx', ['supabase', 'status', '-o', 'json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });
  const status = JSON.parse(saida);
  if (!status.API_URL || !status.ANON_KEY) {
    throw new Error('`supabase status` não trouxe API_URL/ANON_KEY. O Supabase local está rodando?');
  }
  if (!urlEhLocal(status.API_URL)) {
    throw new Error('Recusado: o Supabase do `supabase status` não é local; o .dev.vars só aceita o stack local.');
  }
  const atual = existsSync(arquivo) ? readFileSync(arquivo, 'utf8') : '';
  const novo = mesclarVariaveis(atual, { SUPABASE_URL: status.API_URL, SUPABASE_ANON_KEY: status.ANON_KEY });
  if (novo !== atual) writeFileSync(arquivo, novo, { mode: 0o600 });
  return { url: status.API_URL };
}

// Execução direta (`node scripts/gerar-dev-vars.mjs`). Nunca imprime a chave.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = gerarDevVars();
  console.log(`.dev.vars atualizado para o Supabase local (${url}).`);
}
