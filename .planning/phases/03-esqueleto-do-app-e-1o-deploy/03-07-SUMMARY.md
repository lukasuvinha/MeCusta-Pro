---
phase: 03-esqueleto-do-app-e-1o-deploy
plan: 07
subsystem: casca-do-app
tags: [navegacao-adaptativa, material-3, aria-current, tema-cookie, view-transition, ilha-svelte, csp-hash, axe, xss-saida, container-api, playwright-visual]
status: complete

requires:
  - phase: 03-06
    provides: portão aal1 no middleware, /configuracoes/seguranca, e2e com login e capturas
  - phase: 03-02
    provides: middleware, sessão no servidor, Base.astro, tokens.css e CSP estrita
provides:
  - "Layout App.astro: navegação adaptativa (barra inferior < 600 px, trilho 600-1199, menu lateral 272 px >= 1200), barra do topo com o nome da confeitaria, 'pular para o conteúdo' e <h1>"
  - "Páginas Início, Vendas, Cardápio, Cadastros e Configurações, cada uma com estado vazio escrito como instrução"
  - "CSP das ilhas por HASH (security.csp do Astro + middleware que lê só hashes sha256 bem formados), sem unsafe-inline/unsafe-eval"
  - "Tema sistema/claro/escuro em cookie validado por allowlist, data-theme escrito no servidor, ilha SeletorTema com uma View Transition por vez"
  - "XSS na saída provado em 4 camadas (API, Container API, Chromium sem CSP, varredura de src/) e 2º projeto do Vitest ('astro')"
  - "visual.spec (capturas deviceScaleFactor 2), acessibilidade.spec (axe, teclado, alvos, rolagem) e artefato das capturas no CI"
affects: [03-08, 03-09]

actuals:
  tokens: 260000
  tasks: 3
  commits: 5
plan_head_before: bd87d6f53306145e5fc93bf874a5ffa2c79deb5d
plan_head_after: 0a1c75e6d0654af33a249bea45c3d6bdd301c6ed

tech-stack:
  added:
    - "@lucide/svelte 1.87.0 (ISC): ícones, importados um a um"
    - "@axe-core/playwright 4.14.1 (MPL-2.0, só dev)"
  patterns:
    - "Hash de CSP calculado pelo Astro no build; o app só aceita hashes bem formados e continua dono da política"
    - "Três navegações no HTML e CSS que mostra uma por largura (sem JavaScript, sem layout que pula)"
    - "Cookie como entrada não confiável: allowlist exata, texto nunca copiado para o HTML"
    - "Teste de XSS em camadas: banco guarda texto, Astro escapa, navegador sem CSP prova que nada executa"

key-files:
  created:
    - src/layouts/App.astro
    - src/components/BarraTopo.astro
    - src/components/EstadoVazio.astro
    - src/components/SeletorTema.svelte
    - src/components/navegacao/destinos.ts
    - src/components/navegacao/Icone.svelte
    - src/components/navegacao/BarraInferior.svelte
    - src/components/navegacao/Trilho.svelte
    - src/components/navegacao/MenuLateral.svelte
    - src/lib/tema.ts
    - src/pages/vendas.astro
    - src/pages/cardapio.astro
    - src/pages/cadastros.astro
    - src/pages/configuracoes.astro
    - vitest.astro.config.ts
    - tests/fixtures/ObservacaoAmostra.astro
    - tests/unidade/destinos.test.ts
    - tests/unidade/tema.test.ts
    - tests/integracao/ilhas-csp-tema.test.ts
    - tests/integracao/xss-saida.test.ts
    - tests/e2e/sessao.ts
    - tests/e2e/navegacao.spec.ts
    - tests/e2e/tema.spec.ts
    - tests/e2e/visual.spec.ts
    - tests/e2e/acessibilidade.spec.ts
    - Claude-Outputs/capturas/fase3/ (30 PNG)
  modified:
    - astro.config.mjs
    - src/middleware.ts
    - src/lib/seguranca/cabecalhos.ts
    - src/layouts/Base.astro
    - src/pages/index.astro
    - src/styles/base.css
    - vitest.config.ts
    - .github/workflows/ci.yml
    - .gitignore
    - package.json
    - package-lock.json
    - tests/unidade/cabecalhos.test.ts
    - tests/integracao/protecao-login.test.ts
    - tests/integracao/sessao.test.ts
    - tests/integracao/mfa.test.ts
    - tests/e2e/login.spec.ts
    - tests/e2e/mfa.spec.ts
    - CLAUDE.md
    - Claude-Outputs/CLAUDE.md
    - Claude-Outputs/DECISOES.md

key-decisions:
  - "CSP das ilhas por hash (security.csp do Astro), nunca unsafe-inline; o middleware só aceita hashes sha256 bem formados"
  - "Tema em cookie `tema` validado por allowlist; sistema não escreve data-theme; uma View Transition por vez"
  - "Ícones com @lucide/svelte 1.87.0 (o lucide-svelte do README está congelado), como o RESEARCH já registrava"
  - "Sair e Segurança da conta saem do Início e vão para /configuracoes; subitens de Cadastros são âncoras de /cadastros"
  - "Comparação de pixel só no CI e só com baseline gerada no CI; nenhuma baseline commitada"

requirements-completed: [APP-03]
---

# Phase 3 Plan 07: Casca do app, tema, ilhas e XSS na saída (APP-03) Summary

Navegação adaptativa em três componentes (barra inferior, trilho, menu lateral) lendo uma lista única de destinos, tema claro/escuro/sistema em cookie escrito pelo servidor, a primeira ilha Svelte hidratando sob CSP estrita (por hash, sem `unsafe-inline`) e a prova, em quatro camadas, de que texto da usuária sai escapado.

## Tarefa 1: layout, navegação e páginas vazias (commit `a265016`)

- **`destinos.ts`**: lista única (Início, Vendas, Cardápio, Cadastros), Configurações à parte, subitens de Cadastros e `itemAtivo()` (prefixo só vale até a barra: `/vendasx` não marca nada).
- **Três navegações no HTML, uma por largura via CSS**: barra inferior 80 px `sf-low` com indicador `s-c` em pílula 64×32; trilho de 80 px; menu lateral de 272 px com Receitas · Ingredientes · Custos fixos sob Cadastros e Configurações no rodapé. Sem JavaScript: o servidor já marca `aria-current="page"`. State layer de 8%/14% só com opacidade (sem `color-mix`, que o teste de valor solto proíbe).
- **`App.astro`**: lê o nome da confeitaria pela API com o token da dona (RLS), mostra aviso se a conta não está ligada a uma confeitaria ou se a leitura falhou, "Pular para o conteúdo" como 1º Tab e `<h1>` único por página. `BarraTopo.astro` mostra o nome (escapado) e o ícone de Configurações só no celular.
- **Páginas** com `EstadoVazio` (instrução, nunca "Sem dados"). Subitens do menu lateral levam a âncoras de `/cadastros` (seções com `id`), para não apontar para rota que daria 404.
- **Ajuste de testes antigos** (não afrouxados): o nome da confeitaria agora está no `banner` e o `<h1>` do Início é "Início"; "Sair" e "Segurança da conta" foram para `/configuracoes`. Rotas protegidas e portão aal1 passaram a cobrir `/configuracoes`.
- **Teste de unidade** `destinos.test.ts` nasceu vermelho (módulo inexistente) e ficou verde. O `navegacao.spec.ts` foi escrito antes do código, mas a 1ª execução já foi contra o código novo (não registrei o vermelho do e2e).

## Tarefa 2: tema, ilha e CSP (commit `e84a76f`) + capturas e acessibilidade (commit `14946ff`)

- **CSP das ilhas (alerta do 03-02)**: confirmado que o Astro emite `<script>` e `<style>` inline para a ilha. `security.csp: true` faz o Astro calcular os SHA-256 no build e devolvê-los no cabeçalho; o middleware lê **só** os tokens `'sha256-<43 base64>='` de `script-src`/`style-src` (`hashesDaCspDoAstro`) e os junta à `politicaCsp`, que segue a única CSP da resposta. Fontes, URLs e `unsafe-*` vindos daquele cabeçalho são descartados. O Turnstile continua só em `/entrar` e `/esqueci-a-senha`.
- **Tema**: `lib/tema.ts` (allowlist exata; valor fora da lista = `sistema`; `sistema` não escreve `data-theme`), `Base.astro` escreve `data-theme` no `<html>` no servidor, `SeletorTema.svelte` (radios nativos, cookie `SameSite=Lax` de 1 ano, `Secure` em HTTPS, uma View Transition por vez e nenhuma sob `prefers-reduced-motion`). `base.css` zera as pseudo-camadas da transição sob reduced-motion.
- **`visual.spec.ts`**: 5 páginas × 6 projetos com `deviceScaleFactor: 2`, salvas em `CAPTURAS_DIR` (padrão `capturas-e2e/`, ignorado pelo git). Compara pixel (`toHaveScreenshot`) **só** com `CI` definido e com a pasta de baseline existente; hoje não existe, então o CI só captura.
- **`acessibilidade.spec.ts`**: axe (WCAG 2 A/AA, 2.1 A/AA, 2.2 AA) em 5 páginas + `/entrar`, Tab por todos os controles visíveis com anel de foco de 2 px, alvos ≥ 44 px, sem rolagem horizontal nem aninhada, landmarks.
- **CI**: passo `actions/upload-artifact` fixado por SHA `cf430e030ddbb5b0abf93d22962f4752f3646cd9` (v7.0.2, confirmado por `gh api` no release mais recente, na tag e no commit), `if: always()`, `retention-days: 7`, pasta `capturas-e2e/`.

## Tarefa 3: XSS na saída (commit `a3422e6`)

`tests/integracao/xss-saida.test.ts` (67 testes) no novo projeto Vitest **"astro"** (`vitest.astro.config.ts`, `getViteConfig` sem adaptador, Container API):
1. a Ana grava pela API `<script>alert(1)</script>`, `=HYPERLINK("http://x")`, um atributo quebrado e `<img onerror>` em `ingrediente.observacoes` e lê de volta idêntico (a defesa está na saída);
2. `BarraTopo`, `EstadoVazio` e um componente de amostra renderizados com o texto lido da API e como prop: `&lt;script&gt;`, `title="&quot;..."`, nenhuma tag ou atributo `on*` na estrutura;
3. o HTML abre num Chromium **sem CSP**: nenhum `dialog`, texto literal, 0 `<script>`, 0 atributos `on*`;
4. varredura de `src/` por `set:html`, `{@html}`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function` (comentários ignorados, detector com testes de controle).

## Testes (final do plano)

| Suíte | Início do plano | Fim |
|---|---|---|
| pgTAP | 1042 | 1042 (nenhuma migration neste plano) |
| Vitest | 31 arquivos / 742 | 35 arquivos / 890 (destinos, tema, ilhas-csp-tema, xss-saida novos; cabecalhos ampliado) |
| Playwright | 96 | 372 (navegacao 12, tema 8, acessibilidade 21, visual 5 por projeto, mais os anteriores) |

`npm test` verde duas vezes seguidas no estado final (pgTAP 1042; Vitest 35/35 arquivos, 890/890 nas duas); `npm run e2e` verde (372); `npm run licencas` OK; `npm audit --audit-level=high` com 0 vulnerabilidades; grep de caractere invisível vazio; gitleaks limpo nos 5 commits; resíduos conferidos: ingredientes `Xss*`, `ingrediente_preco_correcao` e vínculos de dona com contagem 0.

## Mutações (todas desfeitas)

| Mutação | Resultado |
|---|---|
| M1: middleware ignora os hashes do Astro | vermelho: 2 (página com ilha sem hashes; bloco inline sem hash) |
| M2: `'unsafe-inline'` em `script-src` | vermelho: 10 (unidade e integração) |
| M3: tema sem allowlist (usa o cookie cru) | vermelho: 10 (9 de unidade e o do cookie hostil na integração) |
| M4: `set:html` no nome da `BarraTopo` | vermelho: 8 (camadas 2, 3 com dialog do Chromium, e 4) |

A ilha hidratar de verdade (e a CSP não gerar aviso no console) é conferida pelo `tema.spec` nos 6 projetos; sem os hashes a ilha não hidratava (confirmado no spike).

## Deviations from Plan

### Auto-fixed Issues

**1. [Rule 3 - Blocking] Pacote de ícones**: o README do design system cita `lucide-svelte`, mas o RESEARCH fixa `@lucide/svelte` 1.87.0 (o outro está congelado). Usei o do RESEARCH.
**2. [Rule 1 - Bug] Teste antigo comparava a string exata de `script-src`** (`protecao-login.test.ts`); com os hashes das ilhas a string mudou. O teste passou a conferir as FONTES (`'self'` + Cloudflare) ignorando hashes; continua provando que nada além disso entrou.
**3. [Rule 1 - Bug] `:visible` do Playwright via 3 navegações** logo após o login (CSS ainda não valia): `entrar()` agora espera `load` e o spec espera `toHaveCount(1)` antes de agir.
**4. [Rule 1 - Bug] Teste do Tab exigia todos os radios**: num grupo de radios o Tab para num só (os outros vão por setas, provado no `tema.spec`); o spec passou a esperar um por grupo.
**5. [Rule 3] Sair e Segurança da conta movidos para `/configuracoes`** (o design system põe conta em Configurações): ajustei `login.spec`, `mfa.spec` e `mfa.test` sem afrouxar nada.
**6. [Escopo] Capturas extras do e2e antigo**: o run completo com `CAPTURAS_DIR` também gravou capturas de /entrar, recuperação etc.; mantive só as 30 das 5 páginas novas em `Claude-Outputs/capturas/fase3/`.

Nota: o pedido citava "Opus 5.5" nos trailers; os commits levam `Co-Authored-By: Claude Opus 5.5` como solicitado (o ambiente informava Sonnet 5.5).

## Known Stubs

As páginas Vendas, Cardápio, Cadastros e o painel do Início são **intencionalmente** só estados vazios; o conteúdo entra nas Fases 4 em diante. Os textos de instrução apontam para o caminho que existirá (Cadastros → Cardápio → Vendas).

## Threat Flags

Nenhum novo além do previsto: o cookie `tema` (entrada não confiável, allowlist) e a CSP com hashes (só hashes bem formados). Rotas novas (`/vendas`, `/cardapio`, `/cadastros`, `/configuracoes`) nascem protegidas e fora de `ROTAS_COM_AAL1` (testado).

## Resíduos para a auditoria

1. O Astro devolve a **mesma** lista de hashes em toda página (5 diretivos de cliente, a ilha e a versão de desenvolvimento dela), então páginas sem ilha também aceitam esses blocos conhecidos. Eles não carregam dado nenhum; um `<script>` do atacante tem outro hash e continua bloqueado.
2. `style="..."` e `style:prop` em componente são bloqueados pela CSP (o Svelte os emite no HTML do servidor): regra registrada no CLAUDE.md; nenhum componente atual os usa.
3. O cookie `tema` não é HttpOnly (a ilha precisa gravá-lo); é só preferência de aparência.
4. `/configuracoes/seguranca` (03-06) ficou no layout de cartão centralizado, **sem** a navegação (link "Voltar para o início"). Passá-la para `App.astro` pede refazer o cartão e as capturas do 03-06.
5. Flakes observados e **não** causados por este plano: (a) o teste de rate limit de `/entrar` (janela fixa de 60 s do limitador do workerd) falhou 2 vezes em 6 rodadas seguidas e passou sozinho; (b) 1 falha de e2e em que o widget do Turnstile não carregou (depende de rede até a Cloudflare).

## Conceitos para estudar

- **Material 3 adaptativo**: os mesmos destinos em qualquer tela; o que muda é o componente (barra inferior, trilho, menu lateral). Aqui o CSS escolhe, sem JavaScript.
- **`aria-current="page"` e navegação acessível**: marca o destino atual para o leitor de tela; `<nav aria-label>` cria um marco; o ícone é `aria-hidden` e o nome vem do texto. "Pular para o conteúdo" é o 1º foco.
- **axe-core**: motor de regras WCAG que roda na página real (contraste, rótulos, landmarks). Não substitui teste manual com leitor de tela; por isso há também o teste de teclado e de alvo de toque.
- **CSP com hash e por que ilhas precisam dele**: a ilha precisa de `<script>`/`<style>` inline; o hash libera só o bloco exato (impressão digital SHA-256). `unsafe-inline` liberaria qualquer bloco, inclusive o de um XSS.
- **XSS e escape de saída**: o banco guarda texto; quem protege é a saída, que transforma `<` em `&lt;`. `set:html`/`{@html}` desligam esse escape, por isso a varredura do código.
- **Container API do Astro**: renderiza um componente `.astro` para uma string de HTML dentro de um teste, sem subir o servidor.
- **Cookie como entrada não confiável**: o navegador (ou um atacante) escreve o que quiser; o servidor só aceita valores de uma lista fixa.
- **View Transition**: animação nativa do navegador entre dois estados do DOM; só uma por vez e nenhuma com `prefers-reduced-motion`.

## Pendente

- **Baseline visual do CI (decisão do Lukas, 2026-12-04):** a comparação de pixel (`toHaveScreenshot`) só liga com `CI` definido e com a pasta `tests/e2e/visual.spec.ts-snapshots` existente. Depois do 1º push (que depende do Lukas): rodar o job `app` uma vez com `npx playwright test visual --update-snapshots` (por exemplo numa branch temporária ou `workflow_dispatch`), baixar as imagens do runner e commitá-las. Nenhuma baseline gerada localmente foi commitada.
- Verificar no 1º push que o passo `upload-artifact` aparece com o artefato `capturas-e2e` (não executado: nada foi enviado ao GitHub).
- Relatório numerado `NNN-*.md` da Fase 3 (com as capturas de `Claude-Outputs/capturas/fase3/`), atualização de `README.md`, `STATUS.md` e mapa `.planning/codebase/` antes da PR: fim da fase (03-08/03-09).
- `/configuracoes/seguranca` na navegação (resíduo 4).
- Nada foi feito na nuvem.

## Self-Check: PASSED

Arquivos criados conferidos, 30 capturas em `Claude-Outputs/capturas/fase3/` e os 5 commits do plano (`a265016`, `e84a76f`, `a3422e6`, `14946ff`, `0a1c75e`) são ancestrais do HEAD.
