<script lang="ts">
  // Ícones Lucide (traço 2, 24 px: o padrão do pacote é exatamente o do design system). Importa cada ícone pelo caminho
  // próprio para o build levar só os 5 usados, e não o pacote inteiro. O ícone é enfeite: o nome do destino vem do
  // texto ao lado (ou do aria-label do link), por isso aria-hidden.
  import House from '@lucide/svelte/icons/house';
  import ShoppingBag from '@lucide/svelte/icons/shopping-bag';
  import CakeSlice from '@lucide/svelte/icons/cake-slice';
  import ClipboardList from '@lucide/svelte/icons/clipboard-list';
  import Settings from '@lucide/svelte/icons/settings';
  import type { NomeIcone } from './destinos';

  let { nome }: { nome: NomeIcone } = $props();

  const icones = {
    inicio: House,
    vendas: ShoppingBag,
    cardapio: CakeSlice,
    cadastros: ClipboardList,
    configuracoes: Settings,
  } as const;
  const Desenho = $derived(icones[nome]);
</script>

<Desenho aria-hidden="true" />
