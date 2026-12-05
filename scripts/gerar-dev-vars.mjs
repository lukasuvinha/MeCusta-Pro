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
//   - as outras linhas do `.dev.vars` são preservadas;
//   - além do Supabase, o `.dev.vars` leva as duas variáveis da proteção de login (plano 03-04): LOGIN_HMAC_SEGREDO
//     (gerado ALEATÓRIO na 1ª vez, depois mantido) e TURNSTILE_SITE_KEY (vem do ambiente; nunca inventada);
//   - e as dos avisos de login (plano 03-05): MAILPIT_URL (do `supabase status`, só local) e ADMIN_ALERT_EMAIL (fictício
//     por padrão; o real só por variável de ambiente).
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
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

/** O valor de `NOME=valor` no conteúdo de um .dev.vars (tudo depois do 1º "="), ou undefined se a linha não existe. */
export function lerVariavel(conteudo, nome) {
  for (const linha of conteudo.split('\n')) {
    const i = linha.indexOf('=');
    if (i > 0 && linha.slice(0, i) === nome) return linha.slice(i + 1);
  }
  return undefined;
}

/**
 * As variáveis da proteção de login que o `.dev.vars` precisa ter.
 *  - LOGIN_HMAC_SEGREDO: ambiente (CI) > o que já está no arquivo > um aleatório novo (32 bytes em hexadecimal). Só o
 *    tamanho mínimo (32 caracteres) é exigido: segredo curto é ignorado, nunca usado. Mantê-lo entre execuções evita
 *    que cada `npm run dev` troque o segredo e deixe os contadores em andamento sem dono.
 *  - TURNSTILE_SITE_KEY: ambiente > arquivo; se não houver, fica de fora (a tela de entrada avisa que falta) em vez de
 *    cair num valor inventado. Aceita só caracteres de chave (sem espaço nem quebra de linha): o valor é gravado numa
 *    linha NOME=valor, e um "\n" nele injetaria outra variável.
 */
export function variaveisDoLogin(conteudoAtual, ambiente = process.env) {
  const segredoOk = (v) => typeof v === 'string' && v.length >= 32 && /^[^\s]+$/.test(v);
  const chaveOk = (v) => typeof v === 'string' && /^[A-Za-z0-9._-]{1,200}$/.test(v);
  const variaveis = {
    LOGIN_HMAC_SEGREDO: [ambiente.LOGIN_HMAC_SEGREDO, lerVariavel(conteudoAtual, 'LOGIN_HMAC_SEGREDO')].find(segredoOk) ?? randomBytes(32).toString('hex'),
  };
  const chave = [ambiente.TURNSTILE_SITE_KEY, lerVariavel(conteudoAtual, 'TURNSTILE_SITE_KEY')].find(chaveOk);
  if (chave) variaveis.TURNSTILE_SITE_KEY = chave;
  return variaveis;
}

/** Destinatário FICTÍCIO do alerta ao administrador no desenvolvimento local (domínio reservado para exemplos, RFC 2606). */
export const ADMIN_ALERT_EMAIL_LOCAL = 'alerta-admin-local@example.com';

/**
 * As variáveis dos avisos de login (plano 03-05) que o `.dev.vars` precisa ter.
 *  - MAILPIT_URL: vem do `supabase status` (a caixa de e-mail de desenvolvimento) e SÓ se for um endereço local. Sem ela
 *    o app não envia aviso nenhum (o enviador de e-mail fica desligado).
 *  - ADMIN_ALERT_EMAIL: para onde vai o alerta imediato de "conta no teto de tentativas". Ambiente (CI ou a sua máquina) >
 *    o que já está no arquivo > um endereço FICTÍCIO de example.com. Um e-mail real nunca é escrito em arquivo versionado:
 *    este .dev.vars é gitignored, e o valor real só entra por variável de ambiente. Valor com espaço, quebra de linha ou
 *    sem cara de e-mail é ignorado (a linha NOME=valor deixaria injetar outra variável).
 */
export function variaveisDoAviso(conteudoAtual, status = {}, ambiente = process.env) {
  const emailOk = (v) => typeof v === 'string' && v.length <= 254 && /^[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/.test(v);
  const variaveis = {
    ADMIN_ALERT_EMAIL: [ambiente.ADMIN_ALERT_EMAIL, lerVariavel(conteudoAtual, 'ADMIN_ALERT_EMAIL')].find(emailOk) ?? ADMIN_ALERT_EMAIL_LOCAL,
  };
  if (typeof status.MAILPIT_URL === 'string' && urlEhLocal(status.MAILPIT_URL)) variaveis.MAILPIT_URL = status.MAILPIT_URL;
  return variaveis;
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
  const novo = mesclarVariaveis(atual, {
    SUPABASE_URL: status.API_URL,
    SUPABASE_ANON_KEY: status.ANON_KEY,
    ...variaveisDoLogin(atual),
    ...variaveisDoAviso(atual, status),
  });
  if (novo !== atual) writeFileSync(arquivo, novo, { mode: 0o600 });
  return { url: status.API_URL };
}

// Execução direta (`node scripts/gerar-dev-vars.mjs`). Nunca imprime a chave.
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { url } = gerarDevVars();
  console.log(`.dev.vars atualizado para o Supabase local (${url}).`);
  if (!lerVariavel(readFileSync(ARQUIVO, 'utf8'), 'TURNSTILE_SITE_KEY')) {
    console.warn('AVISO: falta TURNSTILE_SITE_KEY (variável de ambiente ou linha no .dev.vars): sem ela ninguém consegue entrar. Ver .env.example.');
  }
}
