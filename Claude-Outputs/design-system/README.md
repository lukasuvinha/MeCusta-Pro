# MeCusta Pro

Sistema visual do MeCusta Pro, o app de precificação e vendas para confeitarias. É a versão completa da calculadora grátis MeCusta e usa **a mesma identidade dela**: Material You com o framboesa `cta`, Outfit nos números e títulos, Roboto na interface, claro e escuro desde o primeiro dia.

Este documento é a referência que o Claude Code segue ao construir as telas. **Nenhuma cor, fonte, raio, espaçamento ou sombra fora dos tokens.**

## Para quem e em que tom

- **Quem usa:** a dona da confeitaria, no celular (na cozinha, entregando, no fim do dia) e no PC (cadastros e análise). Os dois são igualmente importantes.
- **Tom:** direto, simpático e sem jargão. É "Lançar venda", não "Registrar transação"; "Quanto falta para a meta", não "Delta da meta".
- **Idioma:** português do Brasil. Dinheiro `R$ 1.234,56`, percentual `3,5%`, data `01/12/2026` ou "Hoje, 01/12".
- **Valores calculados** são exibidos com 2 casas e calculados sem arredondar (o banco calcula; o front só formata).
- **Estimativa é dita como estimativa:** o total na tela de lançamento é "Total estimado", porque o valor oficial vem do snapshot gravado pelo banco.

## Fundamentos visuais

### Cor
- **Superfícies:** `sf` (fundo) → `sf-low` (navegação, cartões secundários, linha escura da zebra) → `sf-high` (cabeçalho de tabela, seletor) → `card` (campos, linha clara da zebra).
- **Texto:** `on-sf` (principal) e `on-sf-v` (secundário). Nunca cinza inventado.
- **Ação:** `cta` com `on-cta` só na ação principal da tela (uma por tela). Links e texto colorido usam `cta-text`.
- **Destaque do painel:** `hero` / `on-hero` no cartão do lucro do mês e no cartão de preço sugerido.
- **Status do produto (mesmo significado da planilha):** verde `ok-c` = markup real ≥ desejado · amarelo `t-c` = lucra, mas abaixo · vermelho `err-c` = prejuízo. O status **sempre** vem com texto ou ícone também ("Abaixo da meta", "Prejuízo"): cor nunca é a única pista.
- **Tabelas longas:** linhas alternadas `card` / `sf-low`, cabeçalho `sf-high`.
- **Snackbar:** `inv-sf` / `on-inv-sf`, botão de texto `inv-cta`.

### Tipografia
- `display` (Outfit): números grandes (`display-num`) e títulos de página (`headline`, `title-lg`).
- `sans` (Roboto): todo o resto (`title-md`, `body-*`, `label-*`).
- Números em tabelas e somas usam `font-variant-numeric: tabular-nums`.
- **Fontes hospedadas no próprio app** com `@fontsource/outfit` e `@fontsource/roboto`, nunca Google Fonts (privacidade e um terceiro a menos).

### Forma e espaço
- Raios: chip 12 · campo 14 · FAB 16 · cartão 24 · folha 28 · bloco 32 · pílula para botões, seletor, stepper e indicador da navegação.
- Espaçamento em passos de 4 (`space-1` … `space-8`). Margem lateral 16 no celular, 32 no PC.
- **Alvos de toque ≥ 44 px** (o stepper − / + tem 40 × 44 de área).

### Movimento
- Curvas do MeCusta: `cubic-bezier(.2,0,0,1)` (padrão), `cubic-bezier(.05,.7,.1,1)` (entrada) e a mola `cubic-bezier(.34,1.56,.64,1)` no aperto dos botões (`scale(.96)`).
- State layer de 8% (hover) e 14% (pressionado) em botões, chips e itens de lista.
- Folha de baixo sobe com a curva de entrada; linha nova da venda entra deslizando de leve.
- **Sempre** respeitar `prefers-reduced-motion` (troca por fade curto ou nada).
- **Uma View Transition por vez.** Nunca disparar uma enquanto outra roda (foi o que travou a troca de tema no MeCusta).
- Animações elaboradas ficam para a Fase 9; até lá, só as acima.

### Iconografia
Ícones de traço, 24 px, traço 2, cantos arredondados (o estilo do protótipo). Usar um conjunto único (Lucide via `lucide-svelte`); nunca emoji. Botão só com ícone leva `aria-label`.

## Layout e navegação

Quatro destinos, os mesmos em qualquer tela; muda só o componente (Material 3 adaptativo):

| Largura | Componente | Observação |
|---|---|---|
| < 600 px (celular) | barra inferior, 80 px, `sf-low` | indicador ativo `s-c` em pílula 64 × 32 |
| 600–1199 px | trilho lateral (*navigation rail*) | |
| ≥ 1200 px (PC) | menu lateral aberto, 272 px | Cadastros mostra Receitas · Ingredientes · Custos fixos |

- **Início:** painel do mês (lucro, meta, falta, ≈ doces a vender, últimas vendas).
- **Vendas:** lista do mês + lançar.
- **Cardápio:** abas Produtos | Combos, com preço sugerido, praticado e status.
- **Cadastros:** Receitas, Ingredientes, Custos fixos.
- **Configurações e conta:** ícone na barra do topo (celular) ou no rodapé do menu (PC).

## Componentes (do protótipo aprovado)

- **FAB estendido "Lançar venda":** `cta`, raio 16, `shadow-fab`. No Início e em Vendas, no celular. No PC vira o painel fixo à direita da tela de Vendas.
- **Folha de lançamento (celular) / painel (PC):** data no topo ("Hoje, 01/12", toca para mudar), seletor de pagamento padrão (Pix · Dinheiro · Cartão, lembra o último), chips dos mais vendidos + Buscar, lista de linhas, rodapé com "Total estimado" e o botão "Lançar N vendas" (desabilitado com "Adicione um item" quando vazio).
- **Linha de venda:** nome, formato (unidade · caixa · combo), chip de pagamento da linha (`s-c`, troca com um toque), stepper − / + em pílula, subtotal, remover. Linhas zebradas.
- **Snackbar após lançar:** "3 vendas lançadas · Desfazer".
- **Seletor segmentado:** contorno `ol`, opção ativa em `s-c`.
- **Chips de produto:** `card` com borda `ol-v`, raio 12, prefixo "+".
- **Cartão do lucro do mês:** `hero`, raio 32, valor em `display-num`, barra de progresso da meta.
- **Estados vazios** escritos como instrução ("Nenhum item ainda. Toque num produto acima para começar."), nunca só "Sem dados".

## Regras para quem implementa (evitar o retrabalho do MeCusta e do cardápio)

1. Os tokens viram variáveis CSS num arquivo só (`src/styles/tokens.css`), com claro em `:root` e escuro em `:root[data-theme="dark"]` + `prefers-color-scheme`. **Proibido hex, rgb, px de raio ou fonte soltos em componente.**
2. Todo componente nasce testado em **390 px e 1366 px, claro e escuro**. Captura de antes e depois em toda mudança visual.
3. Contraste AA nos dois temas (texto 4,5:1; contornos de controle, foco e ícones 3:1). Foco visível no teclado em todo controle.
4. HTML semântico: `<button>`, `<a href>`, `<input>` com `<label>`. Nada de `onclick` em `div`.
5. Sem barra de rolagem vazando: só a área da lista rola, nunca a folha inteira ou a página atrás dela.
6. Nenhum dado da usuária com `set:html` ou `{@html}`.
7. Sem bibliotecas de UI prontas que tragam outro visual; componentes próprios em Svelte sobre estes tokens.
