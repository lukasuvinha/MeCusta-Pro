# DECISÕES — MeCusta Pro

> Formato: **decisão** — motivo — data. Decisões novas entram no fim da seção certa.
> Para mudar uma decisão, não apague: marque como ~~substituída~~ e registre a nova com o motivo.

## Produto e escopo
- **O app substitui a planilha de precificação da <CONFEITARIA-PILOTO>**, mantendo a lógica dela — a planilha funciona e é o gabarito — 2026-12-01
- **Feito para o <USUARIO>, projetado como produto** (padrão profissional, podendo ser vendido ou só ficar como vitrine) — é a referência real de uso e também um portfólio — 2026-12-01
- ~~**Repositório público no GitHub** — vitrine do trabalho; por isso nenhum segredo no código e README de produto — 2026-12-01~~ → substituída em 2026-12-01 (abaixo)
- **Repositório privado no GitHub por enquanto; público (vitrine) só quando o Lukas decidir abrir** — com o repo privado dá para versionar o planejamento (`Claude-Outputs/`) e o Claude Desktop/backup acessarem tudo pelo git; a regra de nenhum segredo no código e o README de produto continuam valendo, para que abrir seja só uma checagem — 2026-12-01
- **`Claude-Outputs/` versionado enquanto o repo for privado; volta ao `.gitignore` antes de abrir** — planejamento e relatórios são internos e não fazem parte da vitrine — 2026-12-01
- **Só confeitaria no MVP**; outros nichos depois — mesmo critério usado no cardápio — 2026-12-01
- **Fora do MVP:** estoque, encomendas, clientes, pagamentos, multiusuário por confeitaria, offline completo — manter o escopo pequeno — 2026-12-01
- **Objetivo nº 1 é aprender** (SQL/Postgres/segurança); as Fases 1–2 são o próprio roteiro de estudo de banco — "build to learn" antes de "build to earn" — 2026-12-01

- **Nome: MeCusta Pro (repositório `mecusta-pro`)** — versão completa da calculadora grátis MeCusta; uma marca alimenta a outra — 2026-12-01
- **Marca isolada em `src/config/marca.ts` e identificadores internos neutros**, com checklist de renomeação no ESCOPO (seção 8) — o nome pode mudar e renomear tem que ser trivial, sem migration — 2026-12-01

## Stack e infraestrutura
- **Supabase (Postgres + Auth) em desenvolvimento e produção** — o Lukas não quer stack diferente online; o Supabase CLI roda os mesmos componentes da nuvem em Docker — 2026-12-01
- **Desenvolvimento e testes no servidor** (Supabase CLI); **produção no Supabase Cloud + Cloudflare** — a Cloudflare não hospeda Postgres; entre os ambientes só mudam as variáveis de ambiente — 2026-12-01
- **Front em Astro SSR + ilhas Svelte na Cloudflare Workers** — mesma base do cardápio e do MeCusta — 2026-12-01
- **Acesso a dados via `supabase-js` (+ `@supabase/ssr`) com o token da usuária**, e não Hyperdrive — o RLS decide no banco, mesmo que front ou Worker errem; Hyperdrive conecta como "servidor" e facilita escapar do RLS — 2026-12-01
- **Schema só por migrations versionadas**; nada alterado direto no painel da nuvem — garante que local e produção sejam iguais e reproduzíveis — 2026-12-01
- **O servidor nunca serve produção nem fica exposto na internet** — homelab é laboratório; expor contraria a defesa em profundidade — 2026-12-01
- **Plano Free do Supabase no início** — uso semanal do <USUARIO> evita a pausa por inatividade; Pro (US$ 25/mês) só se virar produto — 2026-12-01
- **Backup próprio por `pg_dump` agendado no servidor** — não depender do plano grátis — 2026-12-01

## Dados
- **Multi-confeitaria desde o início** (`confeitaria_id` em todas as tabelas de negócio) — barato agora, caro de mudar depois — 2026-12-01
- **FKs compostas `(confeitaria_id, id)`** — impedem ligar dados de confeitarias diferentes — 2026-12-01
- **Cálculos em views SQL, não em colunas gravadas** — fonte única da verdade e prática de SQL — 2026-12-01
- **Views com `security_invoker = true`** — senão elas ignoram o RLS — 2026-12-01
- **Calcular sem arredondar; arredondar só na exibição (2 casas)** — é o que a planilha faz (sugerido do brigadeiro = R$ 4,15, não R$ 4,16) — 2026-12-01
- **Dinheiro em `numeric`, nunca `float`** — float acumula erro de centavos — 2026-12-01
- **Venda guarda snapshot de preço, custo e taxa, preenchido por trigger no banco** — corrige o lucro retroativo da planilha e impede venda forjada pelo front — 2026-12-01
- **Histórico de preço dos ingredientes** (`ingrediente_preco`) — substitui o "Atualizado em" manual — 2026-12-01
- **Arquivar em vez de apagar; FKs `ON DELETE RESTRICT`** — não quebrar receitas e vendas antigas — 2026-12-01
- **Unidades base só g, ml e un** — evita erro de conversão nos cálculos — 2026-12-01
- **Rendimento por peso arredonda para baixo** (⌊massa ÷ peso⌋) — igual à planilha (510 g ÷ 18 g = 28) — 2026-12-01
- **Combos sem limite de itens** (`combo_item`) — a planilha limitava a 3 — 2026-12-01

- **Decisões do modelo da Fase 1 (plano 001, D1–D12, aprovadas pelo Lukas)** — 2026-12-01:
  - D1 PK `uuid` com `gen_random_uuid()` — não adivinhável, não revela volume.
  - D2 markup é fração **sem** teto de 1 (0 a 10 = até 1000%); taxa do cartão e % de custo fixo em 0..1 (taxa < 1).
  - D3 views sem `round()` nem cast para `numeric(x,y)`; precisão total, arredondar só na tela.
  - D4 FKs `RESTRICT`, exceto `CASCADE` em composição→receita e preço→ingrediente (partes do pai).
  - D5 caixa opcional (unidades e desconto os dois nulos = não vende em caixa).
  - D6 preço com `vigente_desde` futuro é permitido e só vale quando a data chega.
  - D7 trigger `impedir_troca_de_confeitaria` em toda tabela de negócio.
  - D9 domínios (`dinheiro`, `quantidade`, `fracao`, `markup`, `nome_curto`, `texto_longo`), todos recusando `NaN`.
  - D10 nome único por confeitaria, sem diferenciar maiúsculas, só entre ativos (índice único parcial).
  - D11 receita com ingrediente sem preço → custo NULL + contador `qtd_ingredientes_sem_preco`.
  - D12 grants padrão mantidos na Fase 1 (RLS sem policy bloqueia); revisão na Fase 2 (ver auditoria 004, A1/A2/A7).
  - (D8 virou as decisões de rede da seção Segurança.)

## Segurança
- **Nunca confiar no frontend**; validação em 3 camadas (front = conforto, Worker = formato, banco = garantia) — lição do vídeo hacker vs vibecoders — 2026-12-01
- **Supabase Auth; cadastro público desativado no MVP** (contas por convite) — auth pronta e sem criação de contas em massa — 2026-12-01
- **`service_role` nunca no navegador nem em rotas da usuária** — essa chave ignora o RLS — 2026-12-01
- **Cada caso de abuso do ESCOPO (seção 6) vira teste**; auditoria "aja como atacante" no fim de cada fase — 2026-12-01

- **Credenciais diferentes por ambiente** — o Supabase local usa senha e chaves padrão públicas (iguais em toda instalação); a produção usa as do Supabase Cloud, guardadas só em `.env`/secrets — 2026-12-01
- **Portas do Supabase local (54320–54329) fechadas para a LAN e o Tailscale**, por regra de firewall no servidor (`raw/PREROUTING` IPv4 e IPv6 + `DOCKER-USER`; v2, em `infra/dev/servidor/`); acesso de outro PC só por túnel SSH — o Docker publica em todas as interfaces e passa por cima do UFW, e com credenciais públicas isso seria um banco aberto na rede — 2026-12-01
- **No servidor só dados fictícios** (seed); nunca dados reais do <USUARIO> no ambiente de desenvolvimento — 2026-12-01

## Visual
- **Celular e PC são igualmente importantes** — o <USUARIO> usa os dois — 2026-12-01
- ~~**Começar com Material You básico (tokens do cardápio) e polir só no fim**, com o backend sólido — funcionalidade e segurança primeiro — 2026-12-01~~ → substituída em 2026-12-02: a referência de tokens passa a ser a do MeCusta (abaixo); "polir só no fim" (Fase 9) continua valendo
- **Identidade visual = a do MeCusta**: Material You, cor de ação framboesa `#D6204F` (token `cta`), Outfit nos números e títulos + Roboto na interface, **tema claro e escuro desde o início**. Referência única: `Claude-Outputs/design-system/` (`README.md` + `tokens.json`) — o Pro é a versão completa da calculadora grátis e as duas marcas se reforçam; um só sistema evita o retrabalho visual do MeCusta e do cardápio — 2026-12-02
- **Protótipo aprovado** das telas de navegação e de lançar venda; os componentes descritos no README do design system seguem esse protótipo — 2026-12-02
- **Navegação com 4 destinos**: Início · Vendas · Cardápio (abas Produtos | Combos) · Cadastros (Receitas, Ingredientes, Custos fixos). Configurações e conta no topo (celular) ou no rodapé do menu (PC). Barra inferior < 600 px, trilho 600–1199 px, menu lateral ≥ 1200 px (Material 3 adaptativo) — os mesmos destinos em qualquer tela; o que a dona faz todo dia (vender, ver a meta) fica a um toque — 2026-12-02
- **Venda lançada em lista**: uma ou várias vendas no mesmo fluxo, gravadas numa **transação única** com **uma chave de idempotência por lote** — no fim do dia o <USUARIO> lança várias vendas de uma vez; tudo-ou-nada evita lote pela metade, e a chave por lote evita duplicar o lote inteiro num duplo toque/reenvio — 2026-12-02

## Pendências (decidir na fase indicada)
- [x] ~~Nome do projeto e do repositório~~ → resolvido em 2026-12-01 (MeCusta Pro, `mecusta-pro`)
- [ ] **Venda no cartão:** o faturamento registra o preço praticado (como a planilha) ou o preço no cartão quando ela repassa a taxa? — Fase 6
- [ ] **Editar venda antiga:** pode? recalcula o snapshot ou mantém? — Fase 6
- [ ] **Lucro médio do painel:** média simples (planilha) ou ponderada pelas vendas? — Fase 6
- [ ] **Desconto por quantidade:** faixas globais da confeitaria ou por combo? — Fase 7
- [ ] **Embalagem:** valor fixo por produto (planilha) ou item com custo próprio? — Fase 5 (MVP: valor fixo)
- [ ] **Fuso das datas de venda:** gravar com `America/Sao_Paulo` para "o mês" não virar à meia-noite UTC — Fase 6
- [ ] **Testar o front no celular sem reabrir o banco:** o celular só precisa alcançar o `astro dev`, mas o navegador dele também chama a API do Supabase (54321), que está fechada. Opções a avaliar: o Astro SSR fazer as chamadas ao Supabase no servidor (o navegador nunca fala com a 54321), proxy do Astro, ou túnel/Tailscale — Fase 3
- [ ] **Grants padrão do Supabase:** `anon`/`authenticated` recebem todos os privilégios (inclusive `TRUNCATE`, `REFERENCES`, `TRIGGER`) em toda tabela nova; revisar e reduzir junto com as policies — Fase 2
- [ ] **Antes de abrir o repositório:** devolver `Claude-Outputs/` ao `.gitignore` (e `git rm -r --cached`), revisar o histórico inteiro (o commit `640ee11` tem IPs, interface e hostname reais da rede de casa no 002; limpar com `git filter-repo` + force push, só com pedido explícito) e conferir que nenhum segredo entrou no git — quando o Lukas decidir abrir
- [ ] **Lote de vendas:** coluna `lote_id` em `venda` (agrupa as vendas lançadas juntas; a chave de idempotência passa a ser do lote) e o **Desfazer** do snackbar após lançar (desfaz o lote inteiro? até quando? apaga ou marca como cancelada?) — Fase 6
- [ ] **ESCOPO desatualizado no visual:** seções 4 (tabela da stack) e 7 ainda citam "tokens do cardápio digital"; a referência agora é `Claude-Outputs/design-system/`. Não alterado na madrugada de 02/12 por estar fora do pedido — revisar com o Lukas
