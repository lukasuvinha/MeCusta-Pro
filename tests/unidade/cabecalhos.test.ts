// Unidade: cabeçalhos de segurança e opções do cookie de sessão (as funções puras; a prova pela rede real está em
// tests/integracao/sessao.test.ts).
import { describe, expect, it } from 'vitest';
import { cabecalhosDeSeguranca, hashesDaCspDoAstro, politicaCsp } from '../../src/lib/seguranca/cabecalhos';
import { opcoesDoCookie } from '../../src/lib/supabase/cookies';

describe('politicaCsp', () => {
  const csp = politicaCsp();
  const diretivas = Object.fromEntries(
    csp.split(';').map((d) => {
      const [nome, ...valores] = d.trim().split(/\s+/);
      return [nome, valores];
    }),
  );

  it('não permite eval nem script/estilo inline', () => {
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toContain("'unsafe-inline'");
    expect(diretivas['script-src']).toEqual(["'self'"]);
    expect(diretivas['style-src']).toEqual(["'self'"]);
  });

  it('impede ser embutido em outro site e fecha base, objeto e envio de formulário', () => {
    expect(diretivas['frame-ancestors']).toEqual(["'none'"]);
    expect(diretivas['base-uri']).toEqual(["'none'"]);
    expect(diretivas['object-src']).toEqual(["'none'"]);
    expect(diretivas['form-action']).toEqual(["'self'"]);
  });

  it('o navegador só fala com o próprio app (connect-src self), sem o Supabase', () => {
    expect(diretivas['connect-src']).toEqual(["'self'"]);
    expect(diretivas['default-src']).toEqual(["'none'"]);
  });
});

describe('politicaCsp na tela de entrada (Turnstile, plano 03-04)', () => {
  const analisar = (csp: string) =>
    Object.fromEntries(
      csp.split(';').map((d) => {
        const [nome, ...valores] = d.trim().split(/\s+/);
        return [nome, valores];
      }),
    );
  const estrita = analisar(politicaCsp());
  const entrada = analisar(politicaCsp({ turnstile: true }));

  it('a política padrão (todas as outras páginas) NÃO conhece a Cloudflare: continua estrita', () => {
    expect(politicaCsp()).not.toContain('cloudflare');
    expect(estrita['frame-src']).toBeUndefined(); // sem frame-src, cai no default-src 'none': nenhum iframe
  });

  it('a da entrada acrescenta SÓ o domínio do Turnstile, em script-src e frame-src', () => {
    expect(entrada['script-src']).toEqual(["'self'", 'https://challenges.cloudflare.com']);
    expect(entrada['frame-src']).toEqual(['https://challenges.cloudflare.com']);
  });

  it('e nada além disso: sem unsafe-inline, sem unsafe-eval, sem curinga, o resto idêntico à estrita', () => {
    const csp = politicaCsp({ turnstile: true });
    expect(csp).not.toContain("'unsafe-inline'");
    expect(csp).not.toContain("'unsafe-eval'");
    expect(csp).not.toMatch(/\*/);
    for (const nome of Object.keys(estrita)) {
      if (nome === 'script-src') continue;
      expect(entrada[nome], nome).toEqual(estrita[nome]);
    }
    expect(Object.keys(entrada).sort()).toEqual([...Object.keys(estrita), 'frame-src'].sort());
  });

  it('cabecalhosDeSeguranca usa a política da entrada só quando pedido', () => {
    expect(cabecalhosDeSeguranca({ https: true })['Content-Security-Policy']).toBe(politicaCsp());
    expect(cabecalhosDeSeguranca({ https: true, turnstile: true })['Content-Security-Policy']).toBe(politicaCsp({ turnstile: true }));
  });
});

describe('cabecalhosDeSeguranca', () => {
  it('traz CSP, nosniff, Referrer-Policy, Permissions-Policy e proibição de moldura', () => {
    const h = cabecalhosDeSeguranca({ https: true });
    expect(h['Content-Security-Policy']).toBe(politicaCsp());
    expect(h['X-Content-Type-Options']).toBe('nosniff');
    expect(h['Referrer-Policy']).toBe('strict-origin-when-cross-origin');
    expect(h['Permissions-Policy']).toContain('camera=()');
    expect(h['X-Frame-Options']).toBe('DENY');
  });

  it('HSTS só em https (em http de desenvolvimento não faz sentido e prende o navegador)', () => {
    expect(cabecalhosDeSeguranca({ https: true })['Strict-Transport-Security']).toMatch(/max-age=\d+/);
    expect(cabecalhosDeSeguranca({ https: false })['Strict-Transport-Security']).toBeUndefined();
  });
});

describe('opcoesDoCookie: o cookie de sessão', () => {
  it('é HttpOnly, SameSite=Lax e vale para o site todo', () => {
    const o = opcoesDoCookie(new URL('https://app.exemplo.test/'));
    expect(o).toMatchObject({ httpOnly: true, sameSite: 'lax', path: '/' });
  });

  it('é Secure fora do localhost', () => {
    expect(opcoesDoCookie(new URL('https://app.exemplo.test/')).secure).toBe(true);
    expect(opcoesDoCookie(new URL('http://app.exemplo.test/')).secure).toBe(true); // nunca confiar no esquema
  });

  it('não é Secure no localhost (http local não guardaria o cookie)', () => {
    expect(opcoesDoCookie(new URL('http://127.0.0.1:4321/')).secure).toBe(false);
    expect(opcoesDoCookie(new URL('http://localhost:4321/')).secure).toBe(false);
    expect(opcoesDoCookie(new URL('http://[::1]:4321/')).secure).toBe(false);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Ilhas Svelte (plano 03-07): o Astro põe <script> e <style> inline na página para hidratar a ilha. A CSP estrita os
// bloqueava; a saída é HASH (a impressão digital do conteúdo exato), nunca 'unsafe-inline'.
// ---------------------------------------------------------------------------------------------------------------------
const H1 = "sha256-xIb/Pa7FUshAu4ihwjchYcQpyCI8eS8kt40GpOAYCz8=";
const H2 = "sha256-1BvDVWLr3QCC20uHhUDi27eDFVJpk1uMQJGIWKUks2I=";
const HS = "sha256-vv9IoKo7BSLbWcUHr3tNmfNVmm5L/9Cfn2H6LMk7/ow=";
const diretivasDe = (csp: string) =>
  Object.fromEntries(
    csp.split(';').map((d) => {
      const [nome, ...valores] = d.trim().split(/\s+/);
      return [nome, valores];
    }),
  );

describe('hashesDaCspDoAstro: lê só os hashes da CSP que o Astro gerou no build', () => {
  const doAstro = `script-src 'self' '${H1}' '${H2}'; style-src 'self' '${HS}';`;

  it('separa os hashes de script e de estilo', () => {
    expect(hashesDaCspDoAstro(doAstro)).toEqual({ script: [H1, H2], style: [HS] });
  });

  it('sem cabeçalho, vazio ou lixo: nenhum hash (a política segue estrita)', () => {
    for (const entrada of [null, undefined, '', 'lixo', ';;;']) expect(hashesDaCspDoAstro(entrada)).toEqual({ script: [], style: [] });
  });

  it("ignora TUDO que não seja hash bem formado: 'unsafe-inline', URL, 'self', curinga, hash torto, outro algoritmo", () => {
    const hostil =
      "script-src 'unsafe-inline' 'unsafe-eval' https://site-mau.test * 'self' 'sha256-curto' 'sha1-AAAAAAAAAAAAAAAAAAAAAAAAAAA=' " +
      `'${H1}'; style-src 'unsafe-inline' data: '${HS}'; img-src 'sha256-${'A'.repeat(43)}='`;
    expect(hashesDaCspDoAstro(hostil)).toEqual({ script: [H1], style: [HS] });
  });

  it('hash repetido entra uma vez só', () => {
    expect(hashesDaCspDoAstro(`script-src '${H1}' '${H1}';`).script).toEqual([H1]);
  });
});

describe('politicaCsp com hashes (ilhas)', () => {
  const hashes = { script: [H1, H2], style: [HS] };
  const csp = politicaCsp({ hashes });
  const d = diretivasDe(csp);

  it("script-src e style-src ganham SÓ os hashes ('self' continua): nada de unsafe-inline nem unsafe-eval", () => {
    expect(d['script-src']).toEqual(["'self'", `'${H1}'`, `'${H2}'`]);
    expect(d['style-src']).toEqual(["'self'", `'${HS}'`]);
    expect(csp).not.toContain('unsafe-');
    expect(csp).not.toContain('*');
  });

  it('o resto da política é idêntico à estrita (os hashes não abrem mais nada)', () => {
    const estrita = diretivasDe(politicaCsp());
    for (const nome of Object.keys(estrita).filter((n) => n !== 'script-src' && n !== 'style-src')) expect(d[nome]).toEqual(estrita[nome]);
  });

  it('com o Turnstile (entrada) soma o domínio da Cloudflare E os hashes, só em script-src', () => {
    const e = diretivasDe(politicaCsp({ turnstile: true, hashes }));
    expect(e['script-src']).toEqual(["'self'", 'https://challenges.cloudflare.com', `'${H1}'`, `'${H2}'`]);
    expect(e['style-src']).toEqual(["'self'", `'${HS}'`]);
    expect(e['frame-src']).toEqual(['https://challenges.cloudflare.com']);
  });

  it('um hash torto passado direto também é descartado (a função não confia no chamador)', () => {
    const torto = diretivasDe(politicaCsp({ hashes: { script: ["'unsafe-inline'", 'sha256-x', H1], style: ['*', HS] } }));
    expect(torto['script-src']).toEqual(["'self'", `'${H1}'`]);
    expect(torto['style-src']).toEqual(["'self'", `'${HS}'`]);
  });

  it('sem hashes a política é a de sempre (as páginas sem ilha e as respostas do próprio middleware)', () => {
    expect(politicaCsp({ hashes: { script: [], style: [] } })).toBe(politicaCsp());
  });

  it('cabecalhosDeSeguranca repassa os hashes para a CSP', () => {
    const c = cabecalhosDeSeguranca({ https: false, hashes });
    expect(c['Content-Security-Policy']).toContain(`'${H1}'`);
  });
});
