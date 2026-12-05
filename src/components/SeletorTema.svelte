<script lang="ts">
  // Seletor de tema (Sistema | Claro | Escuro): a PRIMEIRA ilha Svelte do app (`client:load`). Segmented button do Material:
  // três <input type="radio"> de verdade (teclado, leitor de tela e agrupamento de graça) com o rótulo estilizado por cima.
  //
  // O que acontece ao escolher:
  //   1. grava o cookie `tema` (o servidor o lerá em toda requisição e já escreverá o data-theme certo, sem piscar);
  //   2. troca o data-theme do <html> NA HORA, sem esperar recarregar;
  //   3. se o navegador sabe e a usuária não pediu menos movimento, a troca roda dentro de UMA View Transition (esmaecer
  //      de um tema para o outro). Se uma transição ainda está rodando, a nova troca é aplicada direto: nunca duas ao
  //      mesmo tempo (foi o que travou a troca de tema no MeCusta original).
  import Check from '@lucide/svelte/icons/check';
  import { PREFERENCIAS, dataThemeDe, textoDoCookie, type Preferencia } from '../lib/tema';

  // `inicial` vem do servidor (cookie já validado): o HTML do servidor e o da hidratação nascem iguais.
  let { inicial }: { inicial: Preferencia } = $props();
  // svelte-ignore state_referenced_locally
  let escolha = $state<Preferencia>(inicial);

  const rotulos: Record<Preferencia, string> = { sistema: 'Sistema', claro: 'Claro', escuro: 'Escuro' };
  let transicaoEmAndamento = false;

  function aplicarNoHtml(p: Preferencia) {
    const valor = dataThemeDe(p);
    if (valor) document.documentElement.setAttribute('data-theme', valor);
    else document.documentElement.removeAttribute('data-theme');
  }

  function escolher(p: Preferencia) {
    escolha = p;
    document.cookie = textoDoCookie(p, location.protocol === 'https:');
    const menosMovimento = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!document.startViewTransition || menosMovimento || transicaoEmAndamento) {
      aplicarNoHtml(p);
      return;
    }
    transicaoEmAndamento = true;
    const transicao = document.startViewTransition(() => aplicarNoHtml(p));
    transicao.finished.finally(() => {
      transicaoEmAndamento = false;
    });
  }
</script>

<fieldset class="seletor">
  <legend class="legenda">Tema</legend>
  <div class="opcoes">
    {#each PREFERENCIAS as p (p)}
      <label class="opcao">
        <input class="radio" type="radio" name="tema" value={p} checked={escolha === p} onchange={() => escolher(p)} />
        <span class="conteudo">
          <Check class="marca" size={18} aria-hidden="true" />
          {rotulos[p]}
        </span>
      </label>
    {/each}
  </div>
</fieldset>

<style>
  .seletor {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  .legenda {
    padding: 0;
    margin-bottom: var(--space-2);
    color: var(--color-on-sf-v);
    font-size: var(--type-label-lg-size);
    line-height: var(--type-label-lg-line);
    font-weight: var(--type-label-lg-weight);
  }
  .opcoes {
    display: flex;
    border: 1px solid var(--color-ol);
    border-radius: var(--radius-pill);
    overflow: hidden;
  }
  .opcao {
    position: relative;
    flex: 1;
    display: flex;
  }
  .opcao + .opcao {
    border-inline-start: 1px solid var(--color-ol);
  }
  /* O radio de verdade cobre a opção inteira e fica invisível: o clique, o foco e as setas do teclado são dele. */
  .radio {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    margin: 0;
    opacity: 0;
    cursor: pointer;
  }
  .conteudo {
    flex: 1;
    display: flex;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    min-height: 48px; /* alvo de toque >= 44 */
    padding: 0 var(--space-4);
    color: var(--color-on-sf);
    font-family: var(--type-label-lg-family);
    font-size: var(--type-label-lg-size);
    line-height: var(--type-label-lg-line);
    font-weight: var(--type-label-lg-weight);
    transition: background 0.15s cubic-bezier(0.2, 0, 0, 1);
  }
  .radio:hover + .conteudo {
    background: var(--color-sf-high);
  }
  /* Opção ativa: fundo s-c E o "visto": a seleção nunca depende só da cor. */
  .radio:checked + .conteudo {
    background: var(--color-s-c);
    color: var(--color-on-s-c);
  }
  .conteudo :global(.marca) {
    display: none;
  }
  .radio:checked + .conteudo :global(.marca) {
    display: block;
  }
  /* Foco visível por teclado: o mesmo anel de 2 px na cor de ação do resto do app, por dentro para o overflow não cortar. */
  .radio:focus-visible + .conteudo {
    outline: 2px solid var(--color-cta);
    outline-offset: -4px;
    border-radius: var(--radius-pill);
  }
</style>
