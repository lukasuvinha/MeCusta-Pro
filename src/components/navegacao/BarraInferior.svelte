<script lang="ts">
  // Navegação do CELULAR (< 600 px): barra inferior de 80 px na cor sf-low, com o indicador do destino atual em pílula
  // 64 x 32 na cor s-c (design system). Sem JavaScript: o servidor já marca o item atual (aria-current) e o CSS escolhe
  // qual dos três componentes aparece em cada largura.
  import { destinos, type ItemAtivo } from './destinos';
  import Icone from './Icone.svelte';

  let { ativo }: { ativo: ItemAtivo | null } = $props();
</script>

<nav class="barra" data-navegacao="barra-inferior" aria-label="Principal">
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
</nav>

<style>
  .barra {
    position: fixed;
    inset: auto 0 0 0;
    height: 80px;
    background: var(--color-sf-low);
    z-index: 20;
  }
  /* Trilho (600-1199) e menu lateral (>= 1200) assumem a partir daqui. */
  @media (min-width: 600px) {
    .barra {
      display: none;
    }
  }
  ul {
    display: flex;
    height: 100%;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li {
    flex: 1;
    min-width: 0;
  }
  a {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-1);
    height: 100%;
    color: var(--color-on-sf-v);
    text-decoration: none;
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
  /* State layer do Material (8% no hover, 14% pressionado): uma camada na cor do texto, só com opacidade. */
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
