// Sobe o APP de verdade para os testes de integração: compila (se preciso) e roda `astro preview`, que executa o
// Worker no workerd (o runtime da Cloudflare), com o Supabase LOCAL por trás. Sem mock: a resposta HTTP é a que o
// navegador receberia.
//
// Por que um helper e não um globalSetup: só os testes que falam com o app precisam do servidor. Um globalSetup
// compilaria o app até para os testes de unidade.
//
// Compilar só quando o código mudou: o build leva alguns segundos e vários arquivos de teste sobem o app. Se nada em
// src/, public/ ou nos arquivos de configuração é mais novo que dist/server/entry.mjs, o dist/ existente serve.
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gerarDevVars, lerVariavel, sincronizarProvaNoBanco } from '../../scripts/gerar-dev-vars.mjs';

const ENTRADA_DO_BUILD = join('dist', 'server', 'entry.mjs');
// O que, se mudar, exige compilar de novo.
const FONTES = ['src', 'public', 'astro.config.mjs', 'wrangler.jsonc', 'package.json', 'package-lock.json', 'tsconfig.json'];

function maisNovoMtime(caminho: string): number {
  if (!existsSync(caminho)) return 0;
  const info = statSync(caminho);
  if (!info.isDirectory()) return info.mtimeMs;
  return Math.max(0, ...readdirSync(caminho).map((nome) => maisNovoMtime(join(caminho, nome))));
}

function buildEstaAtual(): boolean {
  if (!existsSync(ENTRADA_DO_BUILD)) return false;
  const buildFeitoEm = statSync(ENTRADA_DO_BUILD).mtimeMs;
  return FONTES.every((f) => maisNovoMtime(f) <= buildFeitoEm);
}

/** Compila o Worker (npm run build) se o dist/ estiver desatualizado. */
export function compilarSeNecessario(): void {
  if (buildEstaAtual()) return;
  execFileSync('npm', ['run', 'build'], { stdio: 'pipe', timeout: 180_000 });
}

/**
 * Valor de uma variável do `.dev.vars` (o que o Worker enxerga). Existe para o teste calcular os MESMOS hashes que o
 * servidor (precisa do LOGIN_HMAC_SEGREDO) e conferir a chave do site no HTML. Nunca imprima o valor.
 */
export function lerDevVar(nome: string): string {
  const valor = lerVariavel(readFileSync('.dev.vars', 'utf8'), nome);
  if (!valor) throw new Error(`${nome} ausente no .dev.vars (rode scripts/gerar-dev-vars.mjs; ver .env.example).`);
  return valor;
}

/**
 * A prova de origem das RPCs login_* (Fase 3.1, F1): garante o `.dev.vars` e o MESMO valor no Vault do banco local, e devolve
 * o valor para o teste chamar as funções como o Worker chama. Nunca imprima o valor.
 */
export async function provaDoLogin(): Promise<string> {
  gerarDevVars();
  await sincronizarProvaNoBanco();
  return lerDevVar('LOGIN_PROVA_SEGREDO');
}

export interface AppNoAr {
  base: string;
  parar: () => void;
}

export async function subirApp(porta: number): Promise<AppNoAr> {
  gerarDevVars(); // SUPABASE_URL e SUPABASE_ANON_KEY do stack local, para o workerd ler
  await sincronizarProvaNoBanco(); // a prova do .dev.vars também no Vault do banco local (F1); o db reset a apaga
  compilarSeNecessario();
  const base = `http://127.0.0.1:${porta}`;
  let saida = '';
  // Node direto (e não `npx`): o npx é um processo intermediário, e matá-lo deixaria o astro e o workerd órfãos.
  // `--ignore-lock`: sob agente de IA o Astro 7 joga o preview para segundo plano; com a flag ele fica em primeiro plano.
  const servidor: ChildProcess = spawn(
    process.execPath,
    ['node_modules/astro/bin/astro.mjs', 'preview', '--ignore-lock', '--host', '127.0.0.1', '--port', String(porta)],
    { stdio: ['ignore', 'pipe', 'pipe'] },
  );
  servidor.stdout?.on('data', (d) => (saida += d));
  servidor.stderr?.on('data', (d) => (saida += d));

  const limite = Date.now() + 40_000;
  for (;;) {
    try {
      const r = await fetch(`${base}/`, { redirect: 'manual' });
      if (r.status > 0) break;
    } catch {
      /* ainda subindo */
    }
    if (Date.now() > limite) {
      servidor.kill('SIGTERM');
      throw new Error(`astro preview não respondeu a tempo. Saída:\n${saida}`);
    }
    await new Promise((ok) => setTimeout(ok, 300));
  }
  return { base, parar: () => servidor.kill('SIGTERM') };
}
