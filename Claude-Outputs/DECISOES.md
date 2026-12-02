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
- **Começar com Material You básico (tokens do cardápio) e polir só no fim**, com o backend sólido — funcionalidade e segurança primeiro — 2026-12-01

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
