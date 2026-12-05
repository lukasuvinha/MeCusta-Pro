<script lang="ts">
  // Navegação do TABLET / janela média (600-1199 px): trilho lateral de 80 px (navigation rail). Os 4 destinos em cima,
  // Configurações no rodapé. Mesma lista e mesmo indicador em pílula da barra inferior.
  import { destinoConfiguracoes, destinos, type ItemAtivo } from './destinos';
  import Icone from './Icone.svelte';

  let { ativo }: { ativo: ItemAtivo | null } = $props();
</script>

<nav class="trilho" data-navegacao="trilho" aria-label="Principal">
  <ul>
    {#each destinos as d (d.id)}
      <li>
        <a href={d.rota} data-destino={d.id} aria-current={ativo === d.id ? 'page' : undefined}>
          <span class="indicador"><Icone nome={d.icone} /></span>
          <span class="rotulo">{d.rotulo}</span>
        </a>
      </li>
    {/each}
  </ul>
  <a
    class="config"
    href={destinoConfiguracoes.rota}
    data-config
    aria-current={ativo === destinoConfiguracoes.id ? 'page' : undefined}
  >
    <span class="indicador"><Icone nome={destinoConfiguracoes.icone} /></span>
    <span class="rotulo">{destinoConfiguracoes.rotulo}</span>
  </a>
</nav>

<style>
  .trilho {
    position: fixed;
    inset: 0 auto 0 0;
    display: none;
    flex-direction: column;
    width: 80px;
    padding: var(--space-4) 0;
    background: var(--color-sf-low);
    z-index: 20;
  }
  @media (min-width: 600px) and (max-width: 1199px) {
    .trilho {
      display: flex;
    }
  }
  ul {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin: 0;
    padding: 0;
    list-style: none;
  }
  a {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: var(--space-1);
    padding: var(--space-1) 0;
    color: var(--color-on-sf-v);
    text-decoration: none;
  }
  /* Configurações fica no rodapé do trilho. */
  .config {
    margin-top: auto;
  }
  .indicador {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 64px;
    height: 32px;
    border-radius: var(--radius-pill);
  }
  .indicador::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: currentColor;
    opacity: 0;
    transition: opacity 0.15s cubic-bezier(0.2, 0, 0, 1);
  }
  a:hover .indicador::before {
    opacity: 0.08;
  }
  a:active .indicador::before {
    opacity: 0.14;
  }
  .rotulo {
    font-family: var(--type-label-sm-family);
    font-size: var(--type-label-sm-size);
    line-height: var(--type-label-sm-line);
    font-weight: var(--type-label-sm-weight);
  }
  a[aria-current='page'] {
    color: var(--color-on-sf);
  }
  a[aria-current='page'] .indicador {
    background: var(--color-s-c);
    color: var(--color-on-s-c);
  }
</style>
