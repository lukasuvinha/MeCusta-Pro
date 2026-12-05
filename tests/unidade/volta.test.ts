// Unidade: `?volta=` do login só pode apontar para um caminho DENTRO do app (sem redirect aberto).
//
// O ataque: o atacante manda à dona o link `/entrar?volta=https://site-mau`. Ela entra de verdade (senha certa) e o
// app a joga para o site do atacante, que parece "a continuação do login" e pede a senha de novo. Por isso o valor é
// validado por uma lista do que é permitido (allowlist), e qualquer coisa fora dela vira "/".
import { describe, expect, it } from 'vitest';
import { caminhoDeVoltaSeguro } from '../../src/lib/seguranca/volta';

describe('caminhoDeVoltaSeguro: aceita só caminho interno', () => {
  it.each([
    ['/', '/'],
    ['/vendas', '/vendas'],
    ['/cardapio?pagina=2', '/cardapio?pagina=2'],
    ['/cadastros/ingredientes?busca=a%20b&ordem=nome', '/cadastros/ingredientes?busca=a%20b&ordem=nome'],
  ])('mantém %s', (entrada, esperado) => {
    expect(caminhoDeVoltaSeguro(entrada)).toBe(esperado);
  });

  it.each([
    ['dois barras (o navegador lê como outro host)', '//evil.example'],
    ['dois barras e caminho', '//evil.example/x'],
    ['URL absoluta https', 'https://evil.example'],
    ['URL absoluta http', 'http://evil.example/x'],
    ['barra invertida (o navegador troca por /)', '/\\evil.example'],
    ['duas barras invertidas', '\\\\evil.example'],
    ['barra invertida no meio', '/ok\\evil.example'],
    ['esquema javascript', 'javascript:alert(1)'],
    ['esquema data', 'data:text/html,<script>alert(1)</script>'],
    ['sem barra inicial', 'vendas'],
    ['vazio', ''],
    ['tabulação escondida (o navegador a remove e fica //)', '/\t/evil.example'],
    ['quebra de linha escondida', '/\n/evil.example'],
    ['retorno de carro', '/\r/evil.example'],
    ['espaço antes da barra', ' //evil.example'],
    ['caractere de controle', '/\u0000x'],
    ['texto gigante', `/${'a'.repeat(5000)}`],
    ['volta para a própria tela de entrada (laço)', '/entrar'],
    ['volta para o logout', '/sair'],
    ['volta para a tela do código do app autenticador (plano 03-06: depois de verificar, voltar para ela é laço)', '/entrar/verificar'],
    ['a tela do código com parâmetros', '/entrar/verificar?volta=%2F'],
    ['@ para fingir outro host depois de um caminho de aparência interna', '/@evil.example'],
  ])('troca por "/" quando é %s', (_nome, entrada) => {
    expect(caminhoDeVoltaSeguro(entrada)).toBe('/');
  });

  it('ausente, nulo ou de tipo estranho vira "/"', () => {
    expect(caminhoDeVoltaSeguro(null)).toBe('/');
    expect(caminhoDeVoltaSeguro(undefined)).toBe('/');
    expect(caminhoDeVoltaSeguro(42 as unknown as string)).toBe('/');
    expect(caminhoDeVoltaSeguro(['/vendas'] as unknown as string)).toBe('/');
  });

  it('o resultado nunca tem origem diferente da do app (conferência pelo parser de URL do navegador)', () => {
    const base = 'https://app.exemplo.test';
    const entradas = ['/', '//x.test', '/\\x.test', 'https://x.test', '/a/../../x', '/%2F%2Fx.test', '/%5Cx.test'];
    for (const e of entradas) {
      const resultado = caminhoDeVoltaSeguro(e);
      expect(new URL(resultado, base).origin, `entrada ${JSON.stringify(e)}`).toBe(base);
    }
  });
});
