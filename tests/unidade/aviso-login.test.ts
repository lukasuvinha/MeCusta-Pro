// Avisos de tentativa de login (Fase 3, plano 03-05, opção B): o mascaramento do e-mail do alerta ao administrador e o
// texto dos dois e-mails. O alerta vai a um endereço fixo (o administrador) e cita a conta MASCARADA: o administrador
// reconhece a conta sem que o e-mail inteiro viaje (ex.: "a***@dominio").
//
// A regra do mascaramento: mostra a 1ª letra do nome SÓ se o nome tiver 2 letras ou mais (com 1 letra, mostrar
// entregaria o nome inteiro); sempre 3 asteriscos (o tamanho do nome não vaza); o domínio aparece (é o que identifica a
// confeitaria) mas só com letras, números, ponto e hífen (nada de quebra de linha nem caractere de controle no corpo do
// e-mail). Entrada que não parece e-mail vira "***".
import { describe, expect, it } from 'vitest';
import { marca } from '../../src/config/marca';
import { mascararEmail, mensagemAlertaAdmin, mensagemAlertaTetoGlobal, mensagemAvisoDona, tentarEnviar } from '../../src/lib/email/aviso-login';
import type { EnviadorDeEmail } from '../../src/lib/email/enviar';

describe('mascararEmail', () => {
  it('mostra a 1ª letra, 3 asteriscos e o domínio', () => {
    expect(mascararEmail('ana@dominio.example')).toBe('a***@dominio.example');
    expect(mascararEmail('Maria.Silva@Doces.Example')).toBe('M***@Doces.Example');
  });

  it('nome de 1 letra: não mostra nada do nome (mostrar a letra entregaria o nome inteiro)', () => {
    expect(mascararEmail('a@x.example')).toBe('***@x.example');
  });

  it('o tamanho do nome não aparece: nome curto e nome comprido dão o mesmo número de asteriscos', () => {
    expect(mascararEmail('ab@x.example')).toBe('a***@x.example');
    expect(mascararEmail(`${'b'.repeat(60)}@x.example`)).toBe('b***@x.example');
  });

  it('sem "@", vazio ou só o "@": "***" (nada do texto original)', () => {
    expect(mascararEmail('isto-nao-e-email')).toBe('***');
    expect(mascararEmail('')).toBe('***');
    expect(mascararEmail('@')).toBe('***');
    expect(mascararEmail('@dominio.example')).toBe('***');
    expect(mascararEmail('nome@')).toBe('***');
  });

  it('gigante (acima de 254 caracteres): "***", sem devolver o texto', () => {
    const gigante = `${'a'.repeat(300)}@x.example`;
    expect(mascararEmail(gigante)).toBe('***');
    expect(mascararEmail('a'.repeat(100_000))).toBe('***');
  });

  it('unicode: letra acentuada aparece; emoji, símbolo e caractere invisível como 1º caractere não', () => {
    expect(mascararEmail('éclair@doces.example')).toBe('é***@doces.example');
    expect(mascararEmail('😀ana@doces.example')).toBe('***@doces.example');
    expect(mascararEmail('\u200Bana@doces.example')).toBe('***@doces.example');
    expect(mascararEmail('.ana@doces.example')).toBe('***@doces.example');
    expect(mascararEmail('日本語@doces.example')).toBe('日***@doces.example');
  });

  it('o domínio só leva letras, números, ponto e hífen: quebra de linha, espaço e controle viram "?"', () => {
    expect(mascararEmail('ana@do\nces.example')).toBe('a***@do?ces.example');
    expect(mascararEmail('ana@do ces.example')).toBe('a***@do?ces.example');
    expect(mascararEmail('ana@<script>.example')).toBe('a***@?script?.example');
    expect(mascararEmail('ana@x\u0000.example')).toBe('a***@x?.example');
  });

  it('com vários "@", o domínio é o que vem depois do ÚLTIMO', () => {
    expect(mascararEmail('ana@casa@doces.example')).toBe('a***@doces.example');
  });

  it('nunca devolve o nome inteiro: o resultado não contém o nome além da 1ª letra', () => {
    const r = mascararEmail('segredo.longo@doces.example');
    expect(r).not.toContain('egredo');
    expect(r).not.toContain('longo');
  });

  it('valor que não é texto (undefined, null, número) vira "***" em vez de quebrar', () => {
    expect(mascararEmail(undefined as unknown as string)).toBe('***');
    expect(mascararEmail(null as unknown as string)).toBe('***');
    expect(mascararEmail(42 as unknown as string)).toBe('***');
  });
});

// F8 + P2 (Fase 3.1): no máximo 1 alerta por hora, com o que se acumulou somado no próximo; o teto global tem alerta próprio.
describe('resumo do alerta agrupado por hora (F8)', () => {
  it('sem acumulado: nenhuma linha de resumo, e o rodapé diz o limite de 1 por hora', () => {
    const m = mensagemAlertaAdmin('admin@example.com', 'a***@doces.example');
    expect(m.texto).not.toContain('E mais');
    expect(m.texto).toContain('no máximo 1 alerta por hora');
  });

  it('com outras contas: "E mais N contas" (singular com 1), só o número, nenhuma conta citada', () => {
    expect(mensagemAlertaAdmin('a@example.com', 'x***@d.example', { outrasContas: 5, tetoGlobal: 0 }).texto)
      .toContain('E mais 5 contas chegaram ao limite de tentativas desde o último alerta.');
    expect(mensagemAlertaAdmin('a@example.com', 'x***@d.example', { outrasContas: 1, tetoGlobal: 0 }).texto)
      .toContain('E mais 1 conta chegou ao limite');
  });

  it('teto global acumulado aparece no resumo de conta', () => {
    expect(mensagemAlertaAdmin('a@example.com', 'x***@d.example', { outrasContas: 0, tetoGlobal: 1 }).texto)
      .toContain('limite GERAL de tentativas de entrada foi atingido desde o último alerta (1 vez)');
  });

  it('valores estranhos (negativo, NaN, fração) nunca viram texto estranho', () => {
    const t = mensagemAlertaAdmin('a@example.com', 'x***@d.example', { outrasContas: -3, tetoGlobal: Number.NaN }).texto;
    expect(t).not.toContain('E mais');
    expect(t).not.toContain('NaN');
    expect(mensagemAlertaAdmin('a@example.com', 'x***@d.example', { outrasContas: 2.7, tetoGlobal: 0 }).texto).toContain('E mais 2 contas');
  });

  it('teto global: assunto próprio com a marca, explica que o login SEGUE com a contagem reduzida, e soma as contas', () => {
    const m = mensagemAlertaTetoGlobal('admin@example.com', { outrasContas: 3, tetoGlobal: 1 });
    expect(m.para).toBe('admin@example.com');
    expect(m.assunto).toContain(marca.nome);
    expect(m.assunto).toContain('limite geral');
    // D2 (plano 08, A1 da 022): o teto não derruba mais o login. O texto antigo ("ninguém consegue entrar") seria falso.
    expect(m.texto).toContain('O login continua funcionando');
    expect(m.texto).not.toContain('ninguém consegue entrar');
    expect(m.texto).toContain('E mais 3 contas');
    expect(m.texto).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
  });
});

describe('mensagemAlertaAdmin (vai ao administrador)', () => {
  const m = mensagemAlertaAdmin('admin@example.com', 'a***@doces.example');

  it('vai para o endereço dado, com a marca de marca.ts no assunto e a conta mascarada no texto', () => {
    expect(m.para).toBe('admin@example.com');
    expect(m.assunto).toContain(marca.nome);
    expect(m.texto).toContain('a***@doces.example');
  });

  it('diz que o alerta não prova que a conta exista, e não leva IP nem localização', () => {
    expect(m.texto).toMatch(/n[ãa]o (quer dizer|significa|prova)/i);
    expect(m.texto).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    expect(m.texto.toLowerCase()).not.toContain('localiza');
  });
});

describe('mensagemAvisoDona (vai à dona)', () => {
  it('conta as tentativas e fala no singular quando é 1', () => {
    expect(mensagemAvisoDona('dona@example.com', 1).texto).toMatch(/1 tentativa\b/);
    expect(mensagemAvisoDona('dona@example.com', 7).texto).toMatch(/7 tentativas/);
  });

  it('o assunto leva a marca; o texto pergunta "foi você?" e indica a saída (esqueci minha senha); sem IP nem local', () => {
    const m = mensagemAvisoDona('dona@example.com', 3);
    expect(m.para).toBe('dona@example.com');
    expect(m.assunto).toContain(marca.nome);
    expect(m.texto).toMatch(/foi voc[êe]/i);
    expect(m.texto).toMatch(/esqueci minha senha/i);
    expect(m.texto).not.toMatch(/\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b/);
    expect(m.texto.toLowerCase()).not.toContain('localiza');
  });

  it('número estranho (0, negativo, NaN, fração) vira pelo menos 1, nunca "NaN tentativas"', () => {
    for (const n of [0, -4, Number.NaN, 2.7]) {
      const texto = mensagemAvisoDona('dona@example.com', n).texto;
      expect(texto).not.toMatch(/NaN|-\d/);
    }
    expect(mensagemAvisoDona('dona@example.com', 2.7).texto).toMatch(/2 tentativas/);
    expect(mensagemAvisoDona('dona@example.com', 0).texto).toMatch(/1 tentativa\b/);
  });
});

describe('tentarEnviar: um envio que falha nunca derruba o login', () => {
  const msg = { para: 'x@example.com', assunto: 'a', texto: 't' };

  it('devolve true quando o enviador envia', async () => {
    const enviados: string[] = [];
    const ok: EnviadorDeEmail = { enviar: async (m) => void enviados.push(m.para) };
    expect(await tentarEnviar(ok, msg, 'teste')).toBe(true);
    expect(enviados).toEqual(['x@example.com']);
  });

  it('devolve false (sem lançar) quando o enviador falha, e o log não leva o destinatário', async () => {
    const falha: EnviadorDeEmail = { enviar: async () => Promise.reject(new Error('caiu')) };
    const erros: string[] = [];
    const original = console.error;
    console.error = (...a: unknown[]) => void erros.push(a.join(' '));
    try {
      expect(await tentarEnviar(falha, msg, 'teste')).toBe(false);
    } finally {
      console.error = original;
    }
    expect(erros.join(' ')).toContain('teste');
    expect(erros.join(' ')).not.toContain('x@example.com');
  });

  it('sem enviador configurado: false e um aviso no log (nada é enviado)', async () => {
    const avisos: string[] = [];
    const original = console.error;
    console.error = (...a: unknown[]) => void avisos.push(a.join(' '));
    try {
      expect(await tentarEnviar(null, msg, 'teste')).toBe(false);
    } finally {
      console.error = original;
    }
    expect(avisos.length).toBe(1);
  });
});
