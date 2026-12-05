// Unidade: cabeçalhos de segurança e opções do cookie de sessão (as funções puras; a prova pela rede real está em
// tests/integracao/sessao.test.ts).
import { describe, expect, it } from 'vitest';
import { cabecalhosDeSeguranca, politicaCsp } from '../../src/lib/seguranca/cabecalhos';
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
