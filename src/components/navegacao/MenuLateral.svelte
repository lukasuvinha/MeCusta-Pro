<script lang="ts">
  // Navegação do PC (>= 1200 px): menu lateral aberto de 272 px. Cadastros mostra os subitens (Receitas, Ingredientes,
  // Custos fixos) e Configurações fica no rodapé. O nome da marca vem de marca.ts (nunca escrito aqui).
  import { marca } from '../../config/marca';
  import { destinoConfiguracoes, destinos, type ItemAtivo } from './destinos';
  import Icone from './Icone.svelte';

  let { ativo }: { ativo: ItemAtivo | null } = $props();
</script>

<nav class="menu" data-navegacao="menu-lateral" aria-label="Principal">
  <p class="marca">{marca.nome}</p>
  <ul class="destinos">
    {#each destinos as d (d.id)}
      <li>
        <a href={d.rota} data-destino={d.id} aria-current={ativo === d.id ? 'page' : undefined}>
          <span class="indicador">
            <Icone nome={d.icone} />
            <span class="rotulo">{d.rotulo}</span>
          </span>
        </a>
        {#if d.subitens}
          <ul class="subitens">
            {#each d.subitens as s (s.rota)}
              <li><a class="sub" href={s.rota}>{s.rotulo}</a></li>
            {/each}
          </ul>
        {/if}
      </li>
    {/each}
  </ul>
  <a
    class="config"
    href={destinoConfiguracoes.rota}
    data-config
    aria-current={ativo === destinoConfiguracoes.id ? 'page' : undefined}
  >
    <span class="indicador">
      <Icone nome={destinoConfiguracoes.icone} />
      <span class="rotulo">{destinoConfiguracoes.rotulo}</span>
    </span>
  </a>
</nav>

<style>
  .menu {
    position: fixed;
    inset: 0 auto 0 0;
    display: none;
    flex-direction: column;
    width: 272px;
    padding: var(--space-6) var(--space-3) var(--space-4);
    background: var(--color-sf-low);
    z-index: 20;
  }
  @media (min-width: 1200px) {
    .menu {
      display: flex;
    }
  }
  .marca {
    margin: 0 0 var(--space-6);
    padding: 0 var(--space-4);
    font-family: var(--type-title-lg-family);
    font-size: var(--type-title-lg-size);
    line-height: var(--type-title-lg-line);
    font-weight: var(--type-title-lg-weight);
    color: var(--color-cta-text);
  }
  ul {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .destinos {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
  }
  a {
    display: block;
    color: var(--color-on-sf-v);
    text-decoration: none;
  }
  /* A linha inteira é o indicador em pílula (56 px de altura, como no drawer do Material). */
  .indicador {
    position: relative;
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 56px;
    padding: 0 var(--space-4);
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
  a:hover .indicador::before,
  .sub:hover::before {
    opacity: 0.08;
  }
  a:active .indicador::before,
  .sub:active::before {
    opacity: 0.14;
  }
  .rotulo {
    font-family: var(--type-label-lg-family);
    font-size: var(--type-label-lg-size);
    line-height: var(--type-label-lg-line);
    font-weight: var(--type-label-lg-weight);
  }
  a[aria-current='page'] {
    color: var(--color-on-sf);
  }
  a[aria-current='page'] .indicador {
    background: var(--color-s-c);
    color: var(--color-on-s-c);
  }
  .subitens {
    margin: var(--space-1) 0 var(--space-2) var(--space-8);
  }
  .sub {
    position: relative;
    display: flex;
    align-items: center;
    min-height: 44px; /* alvo de toque do design system */
    padding: 0 var(--space-4);
    border-radius: var(--radius-pill);
    font-family: var(--type-body-md-family);
    font-size: var(--type-body-md-size);
    line-height: var(--type-body-md-line);
  }
  .sub::before {
    content: '';
    position: absolute;
    inset: 0;
    border-radius: inherit;
    background: currentColor;
    opacity: 0;
  }
  .config {
    margin-top: auto;
  }
</style>
