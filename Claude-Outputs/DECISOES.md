# DECISÕES — MeCusta Pro

> Formato: **decisão** — motivo — data. Decisões novas entram no fim da seção certa.
> Para mudar uma decisão, não apague: marque como ~~substituída~~ e registre a nova com o motivo.

## Produto e escopo
- **O app substitui a planilha de precificação da <CONFEITARIA-PILOTO>**, mantendo a lógica dela — a planilha funciona e é o gabarito — 2026-12-01
- **Feito para o <USUARIO>, projetado como produto** (padrão profissional, podendo ser vendido ou só ficar como vitrine) — é a referência real de uso e também um portfólio — 2026-12-01
- ~~**Repositório público no GitHub** — vitrine do trabalho; por isso nenhum segredo no código e README de produto — 2026-12-01~~ → substituída em 2026-12-01 (abaixo)
- ~~**Repositório privado no GitHub por enquanto; público (vitrine) só quando o Lukas decidir abrir** — com o repo privado dá para versionar o planejamento (`Claude-Outputs/`) e o Claude Desktop/backup acessarem tudo pelo git; a regra de nenhum segredo no código e o README de produto continuam valendo, para que abrir seja só uma checagem — 2026-12-01~~ → substituída em 2026-12-02: repositório público (ver "Processo e ferramentas")
- ~~**`Claude-Outputs/` versionado enquanto o repo for privado; volta ao `.gitignore` antes de abrir** — planejamento e relatórios são internos e não fazem parte da vitrine — 2026-12-01~~ → substituída em 2026-12-02 (desenvolvimento visível) e tornada permanente em 2026-12-03 (ver "Processo e ferramentas")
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
- **O servidor de desenvolvimento nunca serve produção nem fica exposto na internet** — homelab é laboratório; expor contraria a defesa em profundidade — 2026-12-01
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

- **Decisões da Fase 2 (plano 005, D1–D16), fechadas pelo Lukas com o Claude do chat** — 2026-12-02:
  - **Aprovadas como no plano 005:** D1 policies com subconsulta direta em `membro`, sem `SECURITY DEFINER`; D2 `membro`
    criado só pelo admin; D3 dona sem INSERT/DELETE em `confeitaria`; D6 `vigente_desde` futuro livre e passado até 1 dia;
    D7 grants mínimos (anon sem nada; sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN; UPDATE por coluna; INSERT sem `id`/`criado_em`);
    D8 `enable_signup = false`; D10 `papel in ('dona')`; D11 usuária em N confeitarias; D12 helpers de teste próprios;
    D13 `nome_curto` em NFC e sem caracteres invisíveis; D15 ataques em pgTAP agora, HTTP na Fase 3; D16 só migrations novas.
  - **D4 (ajustada) — arquivar em vez de apagar; nome único só entre os NÃO arquivados**, sem diferenciar maiúsculas
    (índice único parcial `(confeitaria_id, lower(nome)) where arquivado_em is null`), em `ingrediente`, `receita`, `produto`
    e `categoria`. Estado verificado em 02/12: os três primeiros **já** estão assim desde a Fase 1; `categoria` **não tem**
    `arquivado_em` e o índice `categoria_nome_unico` vale para todas as linhas → migration nova na Fase 2 (coluna + troca do
    índice). Na tela (Fase 4): criar um nome que já existe arquivado → oferecer **restaurar**; restaurar quando já existe um
    ativo com o mesmo nome → recusado pelo índice, com mensagem clara (o banco devolve 23505; a tela traduz).
    DELETE para a dona: só `receita_ingrediente` e `custo_fixo` (`custo_fixo` não tem arquivamento nem nada aponta para ele;
    continua com nome único em todas as linhas). `categoria` passou de "DELETE permitido" (plano) para "só arquivar" por entrar
    na lista de arquivamento — **aprovado pelo Lukas em 2026-12-02**.
    Motivo: apagar quebra histórico; nome único só entre ativos deixa reaproveitar o nome de algo arquivado.
  - **D5 (substituída) — preço PODE ser editado, com registro de correções imutável.** Cada UPDATE em `ingrediente_preco`
    grava, por trigger, uma linha em `ingrediente_preco_correcao` (valor antigo, valor novo, quem = `auth.uid()`, quando = `now()`),
    preenchida só pelo banco. A FK de `ingrediente_preco_correcao` para o ingrediente/preço é **`RESTRICT`** (ingrediente com
    correção nunca é apagado, só arquivado) — **aprovado pelo Lukas em 2026-12-02**. Ninguém edita nem apaga esse registro: sem grant/policy de UPDATE/DELETE para `authenticated` e
    trigger que recusa UPDATE, DELETE e TRUNCATE para todos. Antes de salvar, a tela mostra o impacto ("muda o custo de X receitas
    e Y produtos"), lido de uma view com `security_invoker`. **Desfazer** pela tela por 30 dias (Fase 4) = nova correção de volta
    ao valor antigo (também registrada); o registro fica para sempre. Vendas já lançadas **não mudam**: a venda guarda o snapshot
    de preço/custo/taxa por trigger (decisão de 01/12); teste disso entra na Fase 6, quando `venda` existir.
    Plano anterior ("só SELECT e INSERT; corrigir = lançar outro preço") descartado — o registro de correções dá a mesma
    rastreabilidade (fecha A5) sem obrigar a dona a entender histórico para consertar um erro de digitação.
  - **D9 (ajustada) — senha mínima de 12 caracteres, SEM exigir tipos de caractere** (`password_requirements = ""`).
    Teto: o pedido era 128, mas **o teto real é 72 bytes**, medido no Auth local (GoTrue v2.198.0) em 02/12: 72 bytes passa,
    73 é recusado com `Password cannot be longer than 72 characters` (o bcrypt só usa 72 bytes). A mensagem diz "characters",
    mas a conta é em **bytes UTF-8**: 36 "é" (72 bytes) passam e 37 "é" (74 bytes) são recusados. **Vale 72 bytes**; a tela
    (Fase 3/4) conta bytes, não letras, e avisa antes de enviar. Motivo: comprimento protege mais que regra de símbolo, e regra de
    símbolo empurra para senha previsível (recomendação atual do NIST SP 800-63B).
  - **D14 (aprovada) — GraphQL desligado** (tirar `graphql_public` de `[api] schemas`). **Regra geral: nenhuma porta ou API sem
    uso fica ligada** — cada serviço do `config.toml` ligado precisa de um motivo escrito ao lado. Motivo: superfície de ataque.

## Segurança
- **Nunca confiar no frontend**; validação em 3 camadas (front = conforto, Worker = formato, banco = garantia) — lição do vídeo hacker vs vibecoders — 2026-12-01
- **Supabase Auth; cadastro público desativado no MVP** (contas por convite) — auth pronta e sem criação de contas em massa — 2026-12-01
- **`service_role` nunca no navegador nem em rotas da usuária** — essa chave ignora o RLS — 2026-12-01
- **Cada caso de abuso do ESCOPO (seção 6) vira teste**; auditoria "aja como atacante" no fim de cada fase — 2026-12-01

- **Credenciais diferentes por ambiente** — o Supabase local usa senha e chaves padrão públicas (iguais em toda instalação); a produção usa as do Supabase Cloud, guardadas só em `.env`/secrets — 2026-12-01
- **Portas do Supabase local (54320–54329) fechadas para a LAN e o Tailscale**, por regra de firewall no servidor (`raw/PREROUTING` IPv4 e IPv6 + `DOCKER-USER`; v2, em `infra/dev/servidor/`); acesso de outro PC só por túnel SSH — o Docker publica em todas as interfaces e passa por cima do UFW, e com credenciais públicas isso seria um banco aberto na rede — 2026-12-01
- **No servidor só dados fictícios** (seed); nunca dados reais do <USUARIO> no ambiente de desenvolvimento — 2026-12-01
- **Auditoria 004 validada pelo Lukas; Fase 1.1 absorvida pela Fase 2** — A1–A10 são corrigidos dentro da Fase 2 (já cobertos
  por D1–D7 e D13; A8 por D1, sem `SECURITY DEFINER`), cada um com o teste do ataque antes. Motivo: evitar retrabalho nas
  mesmas tabelas, grants e policies que a Fase 2 cria. A Fase 1 passa a verificada — 2026-12-02
- **A11** (seed com UUIDs fixos) → checklist de deploy da Fase 3: nunca `db push --include-seed` — 2026-12-02
- **A12** (views recalculam tudo) → só observar, registrado em `.planning/codebase/CONCERNS.md` — 2026-12-02
- **A13** (`<script>` e fórmula aceitos nos nomes) → o banco guarda como veio; proteção na saída (Fase 3+: sem `set:html`/`{@html}`;
  Fase 8: CSV neutraliza `= + - @`). Os testes de front usam exatamente `<script>alert(1)</script>` e `=HYPERLINK("http://x")` — 2026-12-02
  - **Ajuste da Fase 2.1 (a decisão acima continua, mas a forma de testar muda):** desde a Fase 2.1 o `nome_curto` recusa os
    dois payloads (`<`, `>`, `=`, `"`, `;` e `@` ficam fora da lista de permitidos; nem o admin consegue gravar). Os testes de
    front (Fase 3+) os injetam no componente (props) ou os gravam num campo `texto_longo` (observações), que não tem lista de
    permitidos. A proteção na saída continua obrigatória. `+` e `-` seguem permitidos no nome, então um nome válido como `-2+3`
    ainda chega ao CSV e a Fase 8 precisa neutralizá-lo. Redação nova no `.planning/ROADMAP.md` (Fase 3, critério 6; Fase 8,
    critério 1) — 2026-12-03
- **Grants no Supabase Cloud** (item "não consegui testar" do 004): o plano da Fase 2 inclui um roteiro de conferência de
  A1/A2/A7 na nuvem; execução antes do 1º `db push` (Fase 3) — 2026-12-02

## Visual
- **Celular e PC são igualmente importantes** — o <USUARIO> usa os dois — 2026-12-01
- ~~**Começar com Material You básico (tokens do cardápio) e polir só no fim**, com o backend sólido — funcionalidade e segurança primeiro — 2026-12-01~~ → substituída em 2026-12-02: a referência de tokens passa a ser a do MeCusta (abaixo); "polir só no fim" (Fase 9) continua valendo
- **Identidade visual = a do MeCusta**: Material You, cor de ação framboesa `#D6204F` (token `cta`), Outfit nos números e títulos + Roboto na interface, **tema claro e escuro desde o início**. Referência única: `Claude-Outputs/design-system/` (`README.md` + `tokens.json`) — o Pro é a versão completa da calculadora grátis e as duas marcas se reforçam; um só sistema evita o retrabalho visual do MeCusta e do cardápio — 2026-12-02
- **Protótipo aprovado** das telas de navegação e de lançar venda; os componentes descritos no README do design system seguem esse protótipo — 2026-12-02
- **Navegação com 4 destinos**: Início · Vendas · Cardápio (abas Produtos | Combos) · Cadastros (Receitas, Ingredientes, Custos fixos). Configurações e conta no topo (celular) ou no rodapé do menu (PC). Barra inferior < 600 px, trilho 600–1199 px, menu lateral ≥ 1200 px (Material 3 adaptativo) — os mesmos destinos em qualquer tela; o que a dona faz todo dia (vender, ver a meta) fica a um toque — 2026-12-02
- **Venda lançada em lista**: uma ou várias vendas no mesmo fluxo, gravadas numa **transação única** com **uma chave de idempotência por lote** — no fim do dia o <USUARIO> lança várias vendas de uma vez; tudo-ou-nada evita lote pela metade, e a chave por lote evita duplicar o lote inteiro num duplo toque/reenvio — 2026-12-02

## Processo e ferramentas
- **GSD (`@opengsd/gsd-core` 1.24.0) como motor das fases**, instalado só neste projeto (`--claude --local`) — dá estrutura e
  comandos para discutir/planejar/executar/verificar cada fase; o `CLAUDE.md` da raiz continua sendo a fonte das REGRAS e
  prevalece sobre o GSD; `DECISOES.md` e os relatórios numerados continuam (material de estudo) — 2026-12-02
- **Fontes da verdade únicas:** fases/progresso → `.planning/ROADMAP.md`; posição atual → `.planning/STATE.md`; decisões →
  este arquivo; regras → `CLAUDE.md`. `Claude-Outputs/ROADMAP.md` virou apontador (conteúdo antigo comentado) e `STATUS.md`
  virou resumo humano que aponta para o `STATE.md` — dois arquivos editáveis sobre o mesmo assunto acabam divergindo — 2026-12-02
- **GSD sem commits nem tags automáticos** (`commit_docs: false`, `git.create_tag: false`, `branching_strategy: "none"`) —
  regra do Lukas: commit só com pedido explícito — 2026-12-02
- **Etapa C (correções da auditoria 004) virou a fase 1.1** do GSD (inserção decimal entre a 1 e a 2) — 2026-12-02
- **Instalação do GSD (`.claude/`) fora do git** (só `.planning/` é versionado) — são ~880 arquivos de terceiros (~18 MB),
  reinstaláveis com versão fixa e integridade conferida; contêm caminhos absolutos da máquina e o `settings.local.json` pessoal.
  **Aprovado pelo Lukas** — 2026-12-02
- **Node 24 como versão do projeto** (`.nvmrc` = `24`, `"engines": {"node": ">=24"}` no `package.json`) — alinhar com a
  Cloudflare, cujo Workers Builds usa Node 24 por padrão (informado pelo Lukas), e atender o mínimo do GSD. O Node do sistema
  continua 22 até o Lukas atualizar; o `engines` só gera aviso no `npm install`, não trava nada — 2026-12-02
- **Servidor de desenvolvimento chamado só de "servidor" nos arquivos versionados** (pasta `infra/dev/servidor/`, marcadores
  `<HOST_SERVIDOR>`, `<IP_LAN_SERVIDOR>`) — o repo será público e o nome antigo era igual ao hostname real da máquina. O serviço
  systemd já instalado no servidor não foi alterado (ver `infra/dev/servidor/README.md`); o histórico também foi limpo
  (ver abaixo) — 2026-12-02
- **Repositório público COM o desenvolvimento visível**, inclusive `Claude-Outputs/` (relatórios e auditorias) e
  `.planning/` — substitui o plano antigo de devolver `Claude-Outputs/` ao `.gitignore`. Motivo: o método (planejar, testar,
  auditar) é parte da vitrine. Consequência: tudo nesses arquivos é público (CLAUDE.md, "Armadilhas conhecidas") — 2026-12-02
- **Histórico do git reescrito com `git filter-repo`** (`--replace-text`, `--replace-message`, `--path-rename`): IPs de
  LAN/Tailscale, IPv6 privado, interface, hostname e dados pessoais trocados por marcadores em todos os commits; backup
  espelho fora do repo; arquivo de substituições fora do repo (contém os valores reais). Varredura final limpa. Detalhes e
  prova: `007-preparacao-repositorio-publico.md` — 2026-12-02
- **Pessoas e empresas reais citadas no projeto viram marcadores** `<USUARIO>` e `<CONFEITARIA-PILOTO>` (pedido do Lukas:
  genérico e profissional) — 2026-12-02
- **E-mail pessoal mantido nos metadados dos commits** (autor/committer) — decisão do Lukas; só listado no `007` — 2026-12-02
- **Seed e gabarito (planilha v1) são dados de exemplo/modelo**, não da cliente (confirmado pelo Lukas): ficam como estão — 2026-12-02
- **Publicar no mesmo repositório (`lukasuvinha/MeCusta-Pro`)**, enviando o histórico reescrito (`007`) por force push
  (`--force-with-lease`) na `main` e apagando as branches remotas antigas: só a `main` fica. Commits anteriores à reescrita
  podem continuar acessíveis pelo hash no GitHub — **risco avaliado e aceito pelo Lukas**. A visibilidade pública é ligada
  por ele, à mão. Motivo de manter o repositório: preservar URL e simplicidade (opção B do `007` descartada) — 2026-12-02
- **gitleaks como barreira contra segredo** (`.gitleaks.toml` com allowlist por valor exato só das chaves públicas do
  Supabase local + hook de pre-commit em `infra/git-hooks/`, falha fechada sem gitleaks) — 2026-12-02
- **Licença AGPL-3.0-only** (`LICENSE` oficial, `package.json`) — vitrine aberta (qualquer um lê, estuda e usa); proteção
  contra cópia fechada vendida como serviço (a AGPL obriga quem oferece versão modificada pela rede a abrir o código);
  **licença dupla possível** (AGPL + comercial) enquanto o código for todo do Lukas. "only" (e não "or-later") para a
  licença não mudar sozinha se a FSF publicar uma versão 4 — 2026-12-02
- **CLA obrigatório antes da 1ª contribuição externa** — base: Apache ICLA, adaptado ao direito brasileiro
  (Lei 9.610/98): o contribuidor **concede licença** ampla, perpétua, mundial, gratuita, irrevogável e sublicenciável
  (inclusive para licenciamento comercial), **em vez de cessão total** de direitos patrimoniais; **direitos morais não se
  cedem** (art. 27 da lei: são inalienáveis e irrenunciáveis), então o CLA só garante a atribuição; cláusula em que o
  contribuidor declara ter o **direito de enviar** o código, inclusive **sem conflito com empregador** ou contrato;
  **revisado por advogado antes de valer**; assinatura no próprio PR via **CLA Assistant**. Até lá, PR externo não é
  mesclado (`CONTRIBUTING.md`, template de PR) — 2026-12-02
- **DCO sozinho não basta** — o `Signed-off-by` só atesta o direito de enviar o código sob a licença do projeto
  (AGPL); não dá ao autor direito de relicenciar o código de terceiros sob licença comercial — 2026-12-02
- **`Claude-Outputs/` fica público e versionado PERMANENTEMENTE** (não volta ao `.gitignore`, nem antes nem depois de
  qualquer marco). Motivos: (1) levar o contexto inteiro do projeto entre estações de trabalho pelo próprio git (clonar = ter
  planos, relatórios, auditorias e decisões); (2) servir de exemplo real de como o projeto foi desenvolvido com IA (Claude
  Desktop planeja, Claude Code executa, GSD conduz as fases). Consequência: continua valendo a regra de só marcadores
  (CLAUDE.md, "Armadilhas conhecidas"). Confirma e torna definitiva a decisão de 2026-12-02 acima — 2026-12-03

## Plano da Fase 2 aprovado com ajustes (2026-12-02)

Planos `02-01` a `02-09` em `.planning/phases/02-multi-confeitaria-e-seguranca/`. Perguntas em aberto (OQ) resolvidas:

- **OQ1 — função SECURITY DEFINER do registro de correções fora de `public`.** A função do trigger fica no schema `interno`,
  que a API não expõe (`[api] schemas = ["public"]`), sem USAGE para `anon`/`authenticated` e sem EXECUTE da API. Motivo: uma
  função em `public` pode virar RPC por descuido; fora dela, não. Exceção à D1 (policies sem SECURITY DEFINER) aceita. Vigiado
  por meta-teste: o `71` proíbe SECURITY DEFINER em `public`; o `79` prova o schema fechado e a função não chamável. Sobrepõe
  o esboço do RESEARCH, que punha a função em `public` — 2026-12-02
- **OQ2 — caracteres invisíveis do `nome_curto`.** A faixa da D13 ganha U+00AD (hífen suave) e U+3164 (filler Hangul), porque
  os dois são invisíveis e burlariam o nome único. ~~NBSP (U+00A0) e U+2800 continuam aceitos, caracterizados nos testes~~ →
  substituída em 2026-12-03: U+2800 pelo Ajuste logo abaixo e NBSP pela P4 da Fase 2.1 (NBSP recusado pela lista de
  permitidos; ver "Fase 2.1: plano aprovado"). U+00AD e U+3164 seguem recusados — 2026-12-02
  - **Ajuste (pedido do Lukas ao iniciar a execução):** U+2800 (padrão Braille vazio) também entra na faixa recusada, pelo
    mesmo motivo do U+3164: é desenhado em branco, não conta como espaço para o `btrim`, e "Ovo" seguido dele passaria pelo
    índice único como um segundo "Ovo". ~~Só o NBSP (U+00A0) segue aceito e caracterizado.~~ → substituída em 2026-12-03 pela P4
    da Fase 2.1 (NBSP recusado pela lista de permitidos; o teste de caracterização virou recusa). Faixa final: U+00AD, U+200B–U+200F,
    U+2028–U+202F, U+2060–U+206F, U+2800, U+3164, U+FEFF. Plano `02-07` (Tarefa 1) atualizado — 2026-12-03
- **Portão "schema drift" do GSD pulado em todas as ondas da Fase 2.** O portão (execute:wave:post) bloqueia até rodar
  `supabase db push`, que manda as migrations para a produção. Ainda não existe produção, e `db push` é proibido sem
  pedido. Aqui o portão real é o local: `db reset` + pgTAP + Vitest. Pulado com `GSD_SKIP_SCHEMA_CHECK=true` em cada
  execução, **sem mudar o `config.json`**: a chave `workflow.schema_drift_gate=false` desligaria também o aviso de
  "codebase drift" nas ondas e no planejamento das próximas fases (efeito colateral). Rever no deploy (Fase 3) — 2026-12-03
- **OQ6 — teste HTTP da Ana.** Entra um smoke "Ana logada lê a A" por HTTP (`tests/integracao/acesso-logado.test.ts`, na
  tarefa 2 do `02-07`). É controle positivo (a Ana precisa ver as linhas da A), não ataque; ataques A × B por HTTP seguem para a
  Fase 3 — 2026-12-02
- **OQ3, OQ4, OQ5, OQ8, OQ9, OQ10, OQ11 (D14)** aprovadas como estão no plano (`02-01`, tabela de decisões) — 2026-12-02

## Fase 2: decisões confirmadas na aprovação e decisões técnicas da execução

Confirmadas pelo Lukas na aprovação dos planos (tabela "Decisões a confirmar" do `02-01-PLAN.md`), além das OQ1, OQ2 e OQ6 acima:

- **OQ3 — FK composta no registro de correções:** `(confeitaria_id, ingrediente_preco_id)` -> `ingrediente_preco (confeitaria_id, id)`,
  `ON DELETE RESTRICT`, com `unique (confeitaria_id, id)` novo em `ingrediente_preco`. Motivo: defesa em profundidade; o registro
  não pode apontar para preço de outra confeitaria nem sumir com o preço — 2026-12-02
- **OQ4 — `authenticated` sem NENHUM privilégio por padrão** (default privileges revogados) e grant explícito por coluna na
  migration de cada tabela. Motivo: privilégio de coluna é aditivo ao de tabela; só assim `id`, `criado_em`, `confeitaria_id` e
  `unidade` ficam fora do UPDATE (A6, A10). Consequência: DELETE sem grant dá 42501 (resultado mais forte que "0 linhas") — 2026-12-02
- **OQ5 — usuárias de teste (Ana, Bia, Caio) criadas dentro de cada arquivo pgTAP** com `tests.criar_usuaria`, sem senha, e nada
  no `seed.sql`. Motivo: repositório público (nenhuma credencial) e o rollback do arquivo apaga tudo — 2026-12-02
- **OQ8 — FKs de `membro` com `ON DELETE RESTRICT`:** o admin desfaz o vínculo antes de apagar a usuária ou a confeitaria.
  Motivo: mantém intacta a regra do `01_estrutura` (só as FKs "parte de" usam CASCADE; o resto é RESTRICT/NO ACTION), sem linha nova no `set_eq` — 2026-12-02
- **OQ9 e decisão 9 — "coluna estrutural não se edita; arquiva e recria":** a dona não muda `ingrediente.unidade`,
  `produto.receita_id`, `ingrediente_preco.ingrediente_id`/`vigente_desde` nem `receita_ingrediente.receita_id`/`ingrediente_id`.
  Motivo: trocar g por un reprecificaria todas as receitas com quantidade errada — 2026-12-02
- **OQ10 — `service_role` não é tocado** nesta fase (nunca no navegador, regra do CLAUDE.md) — 2026-12-02
- **OQ11 (decisão a confirmar 10) — "imutável" tem limite aceito:** o dono do banco (`postgres`) consegue desligar os triggers do
  registro de correções; eles barram `authenticated`, `service_role` e acidentes do `postgres`, não um ato deliberado do admin.
  Alternativa descartada: log de DDL/auditoria externa (fora do escopo) — 2026-12-02
- **D14 — serviços do `config.toml`:** `local_smtp` (Mailpit), `storage.s3_protocol` e `storage.vector` desligados (nada envia
  e-mail nem usa storage na Fase 2); GraphQL fora de `[api] schemas`; cada serviço ligado leva comentário `Ligado (D14): motivo`.
  Religar o `local_smtp` quando houver e-mail de convite — 2026-12-02

Técnicas, tomadas durante a execução (2026-12-03):

- **Ordem dos grants:** `revoke all` na tabela e só depois os grants por coluna, na mesma migration. Motivo: grants por coluna
  somam aos de tabela, e um `grant update` de tabela inteira esquecido reabre as colunas protegidas. Vigiado pelos meta-testes
  `71` e `72` — 2026-12-03
- **Forma única de policy (D1):** toda policy de negócio é `to authenticated` com subconsulta direta em `membro` e
  `(select auth.uid())`, sem SECURITY DEFINER. Motivo: uma forma só é auditável por meta-teste (`72` reprova qualquer policy
  fora dela) e o `select` em volta faz o Postgres calcular `auth.uid()` uma vez por consulta — 2026-12-03
- **Registro de correção imutável por trigger** (linha e comando TRUNCATE), e não só por falta de GRANT. Motivo: o GRANT não
  barra `service_role` nem um acidente do `postgres`; o trigger sim. A escrita no registro é só pelo trigger `SECURITY DEFINER`
  de `interno.registrar_correcao_de_preco()` (OQ1) — 2026-12-03
- **A regra da data do preço (D6) é função INVOKER** que lê `current_user`: em DEFINER o papel viraria `postgres` e a regra nunca
  se aplicaria à dona — 2026-12-03
- **Roteiro de conferência da nuvem em SQL puro de catálogo** (`infra/producao/conferir-grants-nuvem.sql`), em transação
  `read only`, uma linha `nome|OK/FALHA` por pergunta. Motivo: a nuvem não roda a suíte pgTAP; o roteiro faz ao catálogo as
  mesmas perguntas dos meta-testes, e o Postgres recusa qualquer escrita. Roda na Fase 3, só com pedido: PARTE 1 antes do 1º
  `db push`, PARTE 2 antes do 1º deploy — 2026-12-03
- **Ataques A × B por HTTP ficam para a Fase 3 (D15):** na Fase 2 os ataques entre confeitarias são em pgTAP (banco), e pela API
  só visitante, autenticada sem vínculo, o smoke da Ana e a configuração — 2026-12-02

## Auditoria 010 (Fase 2) validada pelo Lukas (2026-12-03)

Achados em `010-auditoria-fase2.md` (nenhum CRÍTICO/ALTO). Decisões:

- **B1 (MÉDIA, só dev) — porta 54321 aberta = admin do banco de dev.** Túnel SSH padrão **só com a 54323** (Studio); a 54321
  entra no túnel **só enquanto testar o front**. Documentado em `infra/dev/servidor/README.md` e no CLAUDE.md ("Armadilhas
  conhecidas"). Na **Fase 3 o front fala com o Supabase pelo servidor (Astro SSR)**, e o navegador não precisa da 54321.
  **Checklist de deploy da Fase 3:** chamar `/pg/query` (e `/pg/tables`) **na nuvem, sem chave**, e exigir 401 ou 404.
  Motivo: o pg-meta local roda SQL como `postgres` sem chave e com CORS `*`; com o túnel ligado, qualquer página aberta no
  navegador alcança essa porta pela loopback, e o firewall do servidor não protege contra isso — 2026-12-03
- **B2 (MÉDIA) — proteção de login na Fase 3, no servidor (SSR), testável no local e na nuvem.** Requisito da Fase 3
  (`AUTH-01`…`AUTH-07` em `.planning/REQUIREMENTS.md`):
  - contadores de falha **por e-mail E por IP**, em **janela deslizante**, guardados no **Postgres**;
  - **a partir de 4 falhas: CAPTCHA Turnstile obrigatório** (chaves de teste da Cloudflare no local e no CI);
  - **atraso progressivo por conta, com teto de 10 min; NUNCA bloqueio permanente**;
  - durante a pausa, **"Esqueci minha senha" sempre funciona** (`resetPasswordForEmail` do Supabase Auth);
  - ao atingir o limite: **e-mail de aviso à dona**;
  - **login certo zera os contadores**;
  - camadas extras: regra de **rate limit da Cloudflare** na rota de login + **limites nativos do Auth**; **MFA TOTP opcional depois**.
  - **Recuperação de senha e SMTP entram na Fase 3.**
  - **Repetir o teste de logins errados na nuvem só com pedido do Lukas.**
  Motivo: o local não aplicou o `sign_in_sign_ups = 30` (300 senhas erradas, zero 429); controlar no servidor da app é
  testável nos dois ambientes e não depende de um limite por IP que pode não funcionar. Teto de 10 min e "esqueci a senha"
  sempre disponível evitam que um atacante tranque a dona fora da própria conta (negação de serviço) — 2026-12-03
- **B3 + B5 (BAIXAS) — corrigidos AGORA, na Fase 2.1 (inserção decimal do GSD)** → corrigidos na Fase 2.1 (ver seção "Fase 2.1:
  correções da auditoria 010, executadas"). B3: `nome_curto` passa de lista de
  proibidos para **lista de PERMITIDOS** (sem emoji) e **sem espaços duplos**. B5: `vigente_desde` **sem `infinity`** e **no
  máximo 1 ano à frente** para `authenticated`. Método: teste do ataque antes (os códigos da auditoria), skill
  `migration-tdd`, validação por mutação. O plano é aprovado pelo Lukas antes de executar. Motivo: são regras de dado que
  moram no banco e ficam mais caras de mudar quando as telas da Fase 4 existirem — 2026-12-03
- **B4 (BAIXA) — `jwt_expiry = 900` (15 min) na Fase 3, com renovação da sessão no servidor.** Motivo: o access token é um
  JWT assinado e continua valendo no PostgREST até expirar mesmo depois do logout; 15 min reduz a janela de um token roubado
  de 1 h para 15 min, e a renovação no SSR não pede login de novo à dona — 2026-12-03
- **I3 — o Lukas protege a `main` (PR + CI verde) pelo GitHub.** O Claude não mexe em configuração do GitHub — 2026-12-03
- **I1 (volume sem limite na escrita), I2 (LOCK residual só por SQL direto) e I4 (RLS pressupõe que a usuária não tem SQL
  direto): aceitos como estão** (observar; I4 volta a ser avaliado se surgir conexão SQL direta para usuárias) — 2026-12-03
- **Fase 2 marcada como concluída no GSD** após a validação da auditoria; **antes de planejar a 2.1, `/gsd-map-codebase`**
  (critério 8 da Fase 2) — 2026-12-03

## Fase 2.1: plano aprovado (2026-12-03)

Planos em `.planning/phases/02.1-correcoes-da-auditoria-010/` (tabela "Decisões a confirmar" no topo do `02.1-01-PLAN.md`).

- **P1 (aprovada com ajuste) — lista de permitidos do `nome_curto`:** letras `A-Z a-z`, dígitos `0-9`, Latin-1 acentuado
  `À-Ö Ø-ö ø-ÿ` (sem `×` e `÷`), **`º` `ª` `’` `–`**, espaço ASCII e `. , ' ( ) / % + & ! ? : -`. Regex por code point
  (independe da colação): `U&'^[A-Za-z0-9\00AA\00BA\00C0-\00D6\00D8-\00F6\00F8-\00FF\2013\2019 .,''()/%+&!?:-]+$'`.
  Motivo do ajuste: todos são visíveis, e `’` e `–` vêm da correção automática do teclado do celular; recusá-los atrapalharia a
  dona sem ganho de segurança. `°` (grau) fica fora por ser quase igual a `º`. Sem dois espaços seguidos (`nome_curto_sem_espaco_duplo`) — 2026-12-03
- **P2 — `vigente_desde` infinito recusado para todos os papéis** (CHECK `isfinite`, que é IMMUTABLE); **teto de 1 ano só para
  `authenticated`** (no trigger INVOKER, porque depende de `now()` e de quem chama) — 2026-12-03
- **P3 — fronteira:** exatamente +1 ano passa; +1 ano e 1 segundo é recusado — 2026-12-03
- **P4 — NBSP (U+00A0) passa a ser recusado.** ~~OQ2 (NBSP aceito e caracterizado)~~ → substituída por esta decisão. O teste de
  caracterização vai de aceite para recusa: endurecimento por decisão do Lukas, não afrouxamento — 2026-12-03
- **P5 — as constraints da D13 ficam** (`nome_curto_nfc`, `nome_curto_sem_invisiveis`), mesmo redundantes com a lista — 2026-12-03
- **N1–N4 aprovados:** nomes `nome_curto_permitidos`, `nome_curto_sem_espaco_duplo`, `ingrediente_preco_vigente_finito`; duas
  migrations (uma por achado); mensagem do teto `vigente_desde não pode ser posterior a 1 ano à frente`; consequência para a A13
  (os payloads `<script>alert(1)</script>` e `=HYPERLINK("http://x")` deixam de poder ser gravados como nome; testes de front
  injetam no componente; proteção na saída continua obrigatória; `-2+3` ainda chega ao CSV) — 2026-12-03
- **Fase 4 (anotação): a tela troca NBSP por espaço comum antes de enviar** (além de NFC, trim e colapsar espaços seguidos). Motivo:
  NBSP vem de texto colado de planilha; o banco recusa (P4), e a tela converte para a dona não ver um erro sem explicação — 2026-12-03
- **`/gsd-validate-phase` e `/gsd-secure-phase` da Fase 2: pulados.** Motivo: a auditoria de atacante `010` (validada) e o
  `02-VERIFICATION.md` (17 furos reabertos, testes vermelhos) cobriram o que esses comandos verificariam. Os avisos do GSD ao
  fechar a Fase 2 ficam aceitos — 2026-12-03
- **N5 (aprovada) — nome único compara `’` como `'` e `–` como `-`:** os índices únicos de nome de `ingrediente`, `receita`,
  `produto` e `categoria` (parciais, `where arquivado_em is null`) e o de `custo_fixo` (total) passam de `lower(nome)` para
  `lower(translate(nome, '’–', '''-'))`. O banco **guarda o texto original** que a dona digitou (nada é trocado em silêncio);
  só a comparação de "já existe" trata os pares como o mesmo nome. Motivo: o ajuste da P1 aceitou `’` e `–` (teclado do
  celular), o que deixaria "Pão d'água" e "Pão d’água" coexistirem, quase iguais na tela (reabria o B3 para esses 2 pares).
  Entra como **Tarefa 3 do plano 02.1-01**, em migration própria (`nome_unico_equivalencia`), com o teste do ataque escrito
  antes (RED) e mutação (M8, M9). Os índices mantêm o nome; o teste `17` passa a conferir a expressão nova — 2026-12-03

## Fase 2.1: correções da auditoria 010, executadas (B3 e B5)

Os valores aprovados (P1–P5, N1–N5) estão na seção anterior, "Fase 2.1: plano aprovado"; aqui só o que a execução confirmou e
o que muda para as próximas fases. Detalhe em `.planning/phases/02.1-correcoes-da-auditoria-010/02.1-01-SUMMARY.md` e `02.1-02-SUMMARY.md`.

- **Executado com os valores aprovados, sem desvio de regra:** P1 (lista por code point, base estrita), P2 (CHECK `isfinite` para
  todos; teto só para `authenticated` no trigger INVOKER), P3 (exatamente +1 ano passa) e P5 (constraints da D13 mantidas,
  redundantes). **A P4 substitui a OQ2:** o NBSP (U+00A0) passa a ser recusado, e os testes #43–#46 do `00_dominios` viram
  recusa (endurecimento por decisão do Lukas, não afrouxamento). As frases da OQ2 que diziam "NBSP aceito" ficam tachadas, com
  "→ substituída em"; U+00AD, U+3164 e U+2800 continuam recusados — 2026-12-03
- **Migrations: 3, não 2.** `nome_curto_permitidos` (B3), `vigente_desde_finito_e_teto` (B5) e `nome_unico_equivalencia`
  (N5, aprovada depois do plano original). Nenhuma migration antiga foi editada, apagada ou renomeada (D16); total 22 — 2026-12-03
- **Nota de mutação (P5):** derrubar SÓ a `nome_curto_sem_invisiveis` não deixa mais nenhum teste de comportamento vermelho,
  porque a `nome_curto_permitidos` recusa os mesmos code points e vem antes na ordem alfabética das constraints. Só o `set_eq`
  de existência das constraints da D13 fica vermelho. Não é teste enfraquecido: é a redundância aceita na P5 — 2026-12-03
- **Consequência para a A13 (N4):** ver o "Ajuste da Fase 2.1" na própria A13 (em "Segurança") e a redação nova no
  `.planning/ROADMAP.md` (Fase 3 critério 6, Fase 8 critério 1) — 2026-12-03
- **CLAUDE.md ganhou 3 armadilhas** (ordem alfabética das constraints de domínio; domínio conferido antes de trigger e RLS;
  `create or replace function` troca os atributos SET/SECURITY) e a armadilha do índice único parcial ganhou a regra da N5
  (`’`/`'` e `–`/`-` contam como o mesmo nome). Espelho em `Claude-Outputs/CLAUDE.md` idêntico — 2026-12-03

## Auditoria 013 e revisão de código da Fase 2.1 validadas pelo Lukas (2026-12-04)

Executado no plano `02.1-04` (`.planning/phases/02.1-correcoes-da-auditoria-010/02.1-04-SUMMARY.md`).

- **C1 corrigido só no infinito:** CHECK `<tabela>_arquivado_em_finito` (`isfinite(arquivado_em)`) em `ingrediente`, `categoria`,
  `receita` e `produto`, para **qualquer papel**, igual à parte do B5 que barra infinito. NULL continua "ativo". **Não** entram
  teto de data nem trigger que fixa `now()` (não pedidos): data finita estranha (1970, ano 294276) segue aceita e fica
  caracterizada no `19_arquivado_em` como resíduo conhecido. Migration nova `20261204143559_arquivado_em_finito` (23ª) — 2026-12-04
- **C2 vai para o checklist de deploy da Fase 3** (critério 5 no `.planning/ROADMAP.md`): antes do 1º `db push`, conferir na nuvem
  (só leitura) `datctype`/`datcollate`, `server_encoding = UTF8` e `lower('PÃO D’ÁGUA') = 'pão d’água'`. Em locale `C`, parar e
  decidir antes do deploy. Nada foi rodado na nuvem — 2026-12-04
- **Revisão de código: WR-01, IN-01, IN-02 e IN-03 corrigidos.** O IN-02 virou o helper `limpar()` (`tests/integracao/ambiente.ts`)
  em **todos** os arquivos de integração, não só nos 3 `afterAll` citados — 2026-12-04
- **`/gsd-validate-phase` e `/gsd-secure-phase` pulados** na Fase 2.1 por decisão do Lukas: a auditoria 013 cobre — 2026-12-04
- **Regra de escrita:** caractere invisível nunca colado, nem em teste nem em documento: `U&'\XXXX'` no SQL, `'\uXXXX'` no TS e o
  texto `\uXXXX` nos `.md` (os docs da Fase 2.1 foram limpos; o `004` antigo ainda tem, não alterado) — 2026-12-04
- **PR #2 aberta** (`fase-2/multi-confeitaria` → `main`, Fases 2 e 2.1, 53 commits): o merge fica com o Lukas — 2026-12-04
- **Regra nova: PR sobe com a documentação atualizada** (pedido do Lukas). Antes de abrir ou de pedir o merge de uma PR, conferir
  e atualizar README, STATUS, DECISOES, STATE, ROADMAP, PROJECT, REQUIREMENTS, o mapa `.planning/codebase/` e o CLAUDE.md (+ espelho).
  Registrada em "Regras específicas deste projeto" do CLAUDE.md. Motivo: a PR é o que fica para quem chega ao repositório
  público, e documento velho contradiz o código — 2026-12-04

## Pendências (decidir na fase indicada)
- [x] ~~**N5 (Fase 2.1) — pares quase iguais `'`/`’` e `-`/`–`**~~ → **decidida em 2026-12-03** (ver "Fase 2.1: plano aprovado")
- [ ] **Redigir o CLA + revisão jurídica** (base Apache ICLA adaptado à Lei 9.610/98, ver decisão acima) e configurar o
  CLA Assistant — antes de aceitar a 1ª contribuição externa
- [x] ~~Nome do projeto e do repositório~~ → resolvido em 2026-12-01 (MeCusta Pro, `mecusta-pro`)
- [ ] **Venda no cartão:** o faturamento registra o preço praticado (como a planilha) ou o preço no cartão quando ela repassa a taxa? — Fase 6
- [ ] **Editar venda antiga:** pode? recalcula o snapshot ou mantém? — Fase 6
- [ ] **Lucro médio do painel:** média simples (planilha) ou ponderada pelas vendas? — Fase 6
- [ ] **Desconto por quantidade:** faixas globais da confeitaria ou por combo? — Fase 7
- [ ] **Embalagem:** valor fixo por produto (planilha) ou item com custo próprio? — Fase 5 (MVP: valor fixo)
- [ ] **Fuso das datas de venda:** gravar com `America/Sao_Paulo` para "o mês" não virar à meia-noite UTC — Fase 6
- [x] ~~**Testar o front no celular sem reabrir o banco:** o celular só precisa alcançar o `astro dev`, mas o navegador dele também chama a API do Supabase (54321), que está fechada. Opções a avaliar: o Astro SSR fazer as chamadas ao Supabase no servidor (o navegador nunca fala com a 54321), proxy do Astro, ou túnel/Tailscale — Fase 3~~ → **decidido em 2026-12-03 (B1):** o Astro SSR faz as chamadas ao Supabase no servidor; o navegador nunca fala com a 54321
- [ ] **Grants padrão do Supabase** (Fase 2 local; nuvem conferida antes do 1º deploy): `anon`/`authenticated` recebem todos os privilégios (inclusive `TRUNCATE`, `REFERENCES`, `TRIGGER`) em toda tabela nova; revisar e reduzir junto com as policies — Fase 2
  - **Local resolvido na Fase 2** (2026-12-03: grants mínimos + default privileges revogados, provados em pgTAP). **Falta só a conferência na nuvem** com `infra/producao/conferir-grants-nuvem.sql` — Fase 3
- [x] ~~Limpar o histórico antes de abrir~~ → feito em 2026-12-02 (`007`): histórico local reescrito e varrido (gitleaks + busca própria, limpos)
- [x] ~~Publicar: escolher A ou B~~ → **A** (mesmo repositório), decidido em 2026-12-02; envio registrado no `008`
- [x] ~~Achados A1–A13 da auditoria 004~~ → validados em 2026-12-02 (ver "Segurança": A1–A10 na Fase 2, A11 Fase 3, A12 observar, A13 saída)
- [ ] **Lote de vendas:** coluna `lote_id` em `venda` (agrupa as vendas lançadas juntas; a chave de idempotência passa a ser do lote) e o **Desfazer** do snackbar após lançar (desfaz o lote inteiro? até quando? apaga ou marca como cancelada?) — Fase 6
- [ ] **ESCOPO desatualizado no visual:** seções 4 (tabela da stack) e 7 ainda citam "tokens do cardápio digital"; a referência agora é `Claude-Outputs/design-system/`. Não alterado na madrugada de 02/12 por estar fora do pedido — revisar com o Lukas
- [x] ~~D4 — `categoria` sem DELETE~~ → **aprovado** em 2026-12-02: categoria só se arquiva (ver D4 em "Dados")
- [x] ~~D5 — FK do registro de correções~~ → **aprovado** em 2026-12-02: `RESTRICT` (ver D5 em "Dados")
- [x] ~~GSD — versionar `.claude/`?~~ → **aprovado** em 2026-12-02: fica fora do git
- [x] ~~Node 24/npm 10~~ → resolvido em 2026-12-02: projeto declara Node 24 (`.nvmrc` + `engines`); **atualizar o Node do sistema fica com o Lukas**
- [x] ~~Hostname do servidor nos arquivos~~ → resolvido em 2026-12-02: trocado por "servidor" (texto e caminhos); falta só o histórico (pendência de abertura acima) — *nota de 2026-12-03: o histórico também já foi reescrito (`007`) e publicado (`008`); nada pendente*
- [x] ~~Serviço systemd do firewall após a troca de pasta~~ → nada a fazer agora: o serviço instalado roda as **cópias** em `/usr/local/sbin/` e `/etc/systemd/system/`, não os arquivos do repo. Só se o script mudar é preciso reinstalar, já a partir de `infra/dev/servidor/` (README de lá) — 2026-12-02
- [ ] **Proteções do GitHub ainda desligadas** (conferido em 2026-12-03): a `main` não tem branch protection nem ruleset, e o
  Dependabot security updates está desligado. Já ligados: Secret scanning, Push protection e criação de PR só por colaboradores
  ("Collaborators only"). Decidir se liga proteção da `main` e Dependabot — Lukas, antes de aceitar contribuição externa
  - **2026-12-03 (I3):** o Lukas vai proteger a `main` (exigir PR + CI verde) pelo GitHub; o Claude não mexe. Dependabot de
    segurança: sem decisão registrada ainda.

## Fase 3: plano (2026-12-04)

- **Q1 — CAPTCHA nativo do Supabase Auth (Turnstile) sempre ligado**, em modo gerenciado (`interaction-only`); o SSR mantém
  contadores e espera e força o desafio visível a partir de 4 falhas. Ajusta o B2 (antes: CAPTCHA só a partir de 4 falhas, no SSR).
  Motivo: a API do Auth é pública e o SSR sozinho não pega quem chama `/auth/v1/token` direto; o hook de verificação de senha
  só existe no plano Team. Plano: `017-fase3-plano.md` — 2026-12-04
- **Q5 (provedor de e-mail) e Q6 (domínio do app) adiadas para o plano 03-09** (deploy): o Lukas analisa os provedores e cria as
  contas com calma; inclinação por `app.<DOMINIO>` (o domínio do MeCusta, para unificar site, cardápio e SaaS no futuro). A Fase 3
  segue normalmente e **para antes de qualquer passo do 03-09 que dependa de e-mail ou domínio**. Sem e-mail configurado, a dona
  piloto não usa o app em produção — 2026-12-04
- **Q7 — OFL-1.1 entra na allowlist de licenças** (fontes `@fontsource`): não conflita com a AGPL nem com a dupla licença
  proprietária futura (projeto 100% do Lukas; contribuições só com CLA) — 2026-12-04
- **MFA TOTP opcional desde o 1º deploy** (pedido do Lukas): plano 03-06, `aal2` exigido no banco por policy restritiva para
  quem ativar. Passkey opcional: **fase 3.2** (Q10, decidida; era 3.1 até 2026-12-05, quando a 3.1 virou a fase de correções da auditoria 019), depois de fixar o domínio (o `rp_id` do passkey é o domínio) — 2026-12-04
- **Q11 — GPL e AGPL saem da allowlist de licenças de dependências** (GPL-2.0-or-later, GPL-3.0-only/-or-later, AGPL-3.0-only/-or-later),
  para proteger a dupla licença (AGPL + proprietária para cliente). Ficam permissivas, MPL-2.0, LGPL e OFL-1.1. Executado no 03-01 — 2026-12-04
- **Compilador do Astro fixado em 0.5.2 por `overrides`, com o Astro mantido em 7.4.14** (inserido no 03-01). Motivo: o
  `@astrojs/compiler-rs`/`compiler-binding` 0.5.3 traz instrução BMI2 compilada no mimalloc (issue withastro/compiler-rs#220;
  correção no PR #223, ainda não publicada) e morre com SIGILL em CPU anterior a 2013, como a do servidor de dev. A 0.5.2 roda
  nativa em todo lugar (local, CI e produção), sem diferença entre ambientes. O Astro fica em 7.4.14 porque é a versão que
  corrige GHSA-3285-4h5r-3q5x, GHSA-r7x2-725f-h4m9 e GHSA-c335-jqf9-8wmc, que valem para um app SSR com login.
  Diagnóstico completo: `achado-2026-12-04-cpu-sem-avx2-astro.md` — 2026-12-04
  - **Check no `predev`/`prebuild`** (`scripts/verificar-compilador.mjs`): carrega o binding num processo filho e, se ele morrer
    com SIGILL, explica a causa e sai com erro. Também avisa (sem nunca derrubar o build) quando a 0.5.4 já estiver publicada e o
    pino continuar no `package.json`.
  - **Contorno WASM** (`infra/dev/compilador-astro-wasm.sh`) fica só como **plano B de emergência**, fora de qualquer `npm run`
    e nunca junto com o pino.
  - **Condição de saída:** quando sair o `@astrojs/compiler-binding` 0.5.4 ou maior, remover o `overrides`, rodar `npm install`
    e o check no servidor (saída 0, não 132), rodar `npm run build`, comparar o `dist/` com `ASTRO_KEY` fixa e aposentar o script
    WASM e o aviso de versão.
  - **Astro 6 descartado** como alternativa: sem atualização desde 17/06/2026 e com falhas graves (como o RCE
    GHSA-26w7-cxv4-gfx2) corrigidas só no 7.
  - **Comparação visual vale no CI:** a referência das capturas do Playwright é a do job do CI, rodando contra o build no workerd
    (`astro preview`). No servidor os mesmos testes rodam, e diferença só de pixel no local não é falha.
  - Os outros projetos (calculadora e cardápios) não entram agora.
- **Limite do B4 medido no 03-02 (não é decisão nova, é a consequência do B4 aprovado em 2026-12-03):** o middleware autoriza
  com `getClaims()`, que confere a assinatura do JWT sem consultar o Auth. Por isso um access token de uma sessão já encerrada
  continua aceito até vencer, em no máximo 15 minutos. O logout revoga o refresh token na hora. Fechar essa janela exigiria
  `getUser()`, que faz uma consulta ao Auth a cada requisição. Isso fica como está, e reavaliar só com pedido do Lukas. O
  limite está documentado no teste `LIMITE CONHECIDO` de `sessao.test.ts` e no CLAUDE.md — 2026-12-04
- **Escolhas técnicas da execução do 03-04, que o Lukas pode ajustar** — 2026-12-04:
  - **Turnstile como widget implícito** (`<div class="cf-turnstile">` mais o script externo), sem ilha Svelte. A CSP da página
    `/entrar` libera só `https://challenges.cloudflare.com` em `script-src` e `frame-src`, sem `unsafe-inline` nem
    `unsafe-eval`. As outras páginas continuam com a CSP estrita. A CSP das ilhas (hash ou nonce) fica para o 03-07.
  - **Rate limit de 20 POSTs de login por minuto por IP**, pelo binding `ratelimits` do Workers. É um valor provisório, porque
    nenhuma regra fixava o número. Fica acima do contador do B2, que já pede desafio na 4ª falha.
  - **Falha fechada:** sem o segredo do HMAC, sem o binding ou com a RPC fora do ar, `/entrar` responde 503 e não deixa logar
    sem proteção.
  - **Token do CAPTCHA ausente ou recusado não conta como falha de senha.** A senha nem chegou a ser conferida, e contar
    deixaria qualquer um empurrar a dona para a espera sem tentar senha nenhuma.
  - **Chaves de teste públicas da Cloudflare** ("sempre passa") vão no `env:` do CI e no `supabase/.env` e `.dev.vars` locais,
    que ficam no `.gitignore`. A chave de produção vai só no painel do Supabase e da Cloudflare (03-09). A allowlist do
    gitleaks não foi tocada.
- **Escolhas técnicas da execução do 03-05 (recuperação de senha), que o Lukas pode ajustar** — 2026-12-05:
  - **Link do e-mail com `token_hash` para `/auth/confirmar`** (o servidor confere com `verifyOtp`), no lugar do link pronto do Auth. Motivo:
    o link pronto devolve a sessão no `#` do endereço, lida por JavaScript no navegador, que contraria o B1.
  - **A tela de "esqueci minha senha" engole o 429 do Auth e todo 4xx** e responde sempre igual. O Auth só devolve esse 429 para conta que
    existe; repassá-lo seria um jeito de listar contas. Efeito colateral: se o limite global de e-mails do Auth estourar, a dona vê
    "enviamos" sem e-mail algum (fica só no log do servidor). Rever no 03-09, com o provedor real.
  - **`/esqueci-a-senha` também tem o widget do Turnstile e a CSP com a Cloudflare** (o Auth exige o token em `/recover`). Rate limit
    reaproveita o binding do login, com chave própria.
  - **Qualquer sessão abre `/redefinir-senha`**, não só a nascida do link: o Auth só exige "login recente" para trocar a senha. Uma tela
    de "trocar senha" para quem já está dentro deve pedir a senha atual (fase futura).
  - **`token_verifications = 300` só no local** (o Auth enxerga todas as conferências vindas do IP do app). Na nuvem vale o painel.
- **Aviso de tentativas de login (03-05, Tarefa 2): opção B com um acréscimo** (decisão do Lukas, 2026-12-05). O plano dizia
  "avisar a dona ao chegar ao teto, só se a conta existir". Com a chave anon, que é pública, qualquer função que responda "a
  conta existe?" vira um oráculo de enumeração. Por isso:
  - **Aviso à dona no login certo:** se houve falhas nas últimas 24 h, ela recebe "houve N tentativas falhas, foi você?",
    no máximo 1 a cada 24 h. A existência da conta já está provada pelo próprio login, então não há oráculo.
  - **Alerta imediato ao administrador no teto de tentativas:** vai para um e-mail fixo, guardado como segredo
    (`ADMIN_ALERT_EMAIL`, só em variável de ambiente), com o e-mail da conta mascarado (ex.: `a***@dominio`), no máximo 1 por
    e-mail a cada 24 h. O destinatário é sempre o administrador, então não há enumeração e o alerta sai exista a conta ou não.
  - **Prova obrigatória:** teste de ataque mostrando que nenhuma resposta ao visitante (status, corpo, cabeçalhos) muda
    conforme a conta existe ou não.
  - Descartadas: (A) função que confirma a existência da conta (oráculo); (C) `resetPasswordForEmail` no teto (pede novo
    CAPTCHA e gasta a cota global de e-mails do Auth); (D) adiar.
  - **Como ficou (execução do 03-05, escolhas técnicas que o Lukas pode ajustar), 2026-12-05:**
    - **Teto = 11 falhas do e-mail na última hora** (a falha em que a escada de espera chega aos 600 s). O alerta é conferido sempre que a
      resposta é "espera" (`responderComEspera`), não só na falha que cruza o teto: pela tela só se chega à 11ª falha depois de 8 min de
      espera, e assim o alerta também sai se alguém insistir numa conta já no teto.
    - **A marca de "já avisei" é gravada ANTES do envio** (`interno.aviso_login`, por hash e tipo, 24 h). Se o envio falhar, aquele aviso se
      perde por 24 h (vai ao log). Desfazer a marca exigiria uma 3ª função chamável por `anon`, que serviria para reabrir o alerta em loop.
    - **Sem `ADMIN_ALERT_EMAIL` ou sem enviador, nem a marca é gravada** (o servidor confere a configuração antes de chamar o banco) e o log
      avisa. Na nuvem, até o 03-09 trazer o provedor, o alerta e o aviso à dona NÃO saem (só log).
    - **O aviso à dona vai para o endereço da conta** (o devolvido pelo Auth), não para o texto digitado.
    - **`.dev.vars` local** ganha `ADMIN_ALERT_EMAIL` fictício (`@example.com`) e `MAILPIT_URL` (do `supabase status`). Endereço real só por variável de ambiente.
    - **Resíduos conhecidos, para a auditoria:** (a) muitos e-mails diferentes no teto geram muitos alertas ao administrador (1 por e-mail e
      24 h), sem teto global (não decidido, não inventado); (b) quem tem o hash de um e-mail consome o aviso dele, e uma dona logada lê o N de
      qualquer hash que conheça (o banco não sabe de quem é o hash; mesmo resíduo do 03-03); (c) o domínio do e-mail digitado aparece
      (sanitizado) no alerta, então um atacante escolhe até uns 250 caracteres de texto `[letras, números, ponto, hífen]` no corpo do alerta.
- **MFA TOTP: como ficou (03-06, execução), 2026-12-05.** Escolhas técnicas que o Lukas pode ajustar:
  - **O banco exige o aal2, por policy RESTRITIVA em toda tabela de dados** (`<tabela>_exige_aal2`, `as restrictive for all to authenticated`).
    Restritiva = o AND das outras: não dá para uma policy permissiva futura "abrir" o que a restritiva fecha. Quem tem fator TOTP
    **verificado** só acessa dado com o claim `aal = aal2`; quem não tem fator segue em aal1 (MFA é opcional). A função
    `interno.aal_exigido()` (SECURITY DEFINER, `search_path` vazio, só EXECUTE) responde "esta usuária tem fator verificado?"; o
    cliente nunca a vê. Um meta-teste (`72`) reprova tabela nova sem a policy.
  - **Fator não confirmado não exige aal2** (senão quem lê o QR e abandona a ativação ficaria trancada fora dos próprios dados).
  - **Contador de códigos errados no banco** (`interno.tentativa_login` com `chave_tipo = 'mfa'`), mesma escada do login (30 s na 6ª falha,
    dobrando, teto 600 s, nunca bloqueio permanente). A chave é calculada **no banco** a partir de `auth.uid()`, e as 3 funções
    `mfa_*` não têm parâmetro: não existe valor que o cliente informe para mexer no contador de outra pessoa (o resíduo do contador de
    senha some por construção). Código mal formado (não são 6 dígitos ASCII) é recusado com 400 e **não conta**.
  - **Sem Turnstile na tela do código:** o Auth só confere o token do CAPTCHA no login, e o Worker não tem o segredo do Turnstile para
    conferir sozinho. O freio é a espera. **Limite conhecido:** quem fala direto com a API do Auth (`/factors/<id>/verify`) não passa
    pelo nosso contador (só o rate limit do Auth, por IP); o único jeito de o banco decidir esse caminho é o "MFA verification hook"
    (plano pago do Supabase), fora do escopo. O atacante precisa antes da senha e do CAPTCHA do login.
  - **Até 2 aparelhos confirmados** ("Aparelho principal" e "Aparelho de reserva"). `max_enrolled_factors = 3` no `config.toml` inclui
    1 fator em ativação. Sem recuperação automática: perdeu os aparelhos, o administrador remove o fator pelo Studio.
  - **QR code como `<img src="data:image/svg+xml;base64,...">`, refeito por nós** (`src/lib/supabase/qr.ts`): o SVG do Auth é lido com
    gramática estreita (só retângulos/caminhos numéricos, tamanho e lados limitados) e um SVG NOVO é gerado (fundo branco + um caminho
    preto). Nada de `{@html}`/`set:html`; imagem em `<img>` não executa script. QR é preto sobre branco nos dois temas (leitor não lê
    invertido). A CSP já tinha `img-src 'self' data:`; nenhuma exceção nova.
  - **Redefinir senha de conta com TOTP exige o código antes de gravar a nova senha** (o link do e-mail cria só aal1; o Auth recusa
    `insufficient_aal`, e o middleware leva ao código antes de abrir `/redefinir-senha`).
  - **Auth local:** `[auth.mfa.totp] enroll_enabled = true` e `verify_enabled = true` (mudou o `config.toml`: `stop && start`).
- **Resíduos do MFA para a auditoria (03-06):** (a) caminho direto à API do Auth não passa pelo contador (acima); (b) o Auth aceita o
  mesmo código TOTP mais de uma vez dentro da janela (sem proteção contra repetição); (c) a dica barata do middleware (`nextLevel` no
  cookie) pode estar velha, mas é conferida ao vivo no Auth e, de qualquer modo, quem barra os dados é o banco; (d) se o Auth ficar
  fora do ar, o middleware não trava o app (o banco continua barrando os dados em aal1).
- **Navegação, tema, ilhas e XSS na saída (03-07, execução), 2026-12-05.** Escolhas técnicas que o Lukas pode ajustar:
  - **CSP das ilhas por hash, nunca `unsafe-inline`.** Uma ilha `client:load` faz o Astro escrever `<script>` e `<style>` inline (o alerta do 03-02
    se confirmou). `security.csp: true` faz o Astro calcular, no build, o SHA-256 desses blocos; o middleware lê do cabeçalho da resposta só os hashes
    bem formados (`'sha256-` + 43 caracteres base64 + `='`) e os junta à política do app. Fontes, URLs e `unsafe-*` que viessem naquele cabeçalho são
    descartados. Efeito colateral aceito: o Astro devolve a MESMA lista de hashes em toda página (a dos 5 diretivos de cliente e da ilha), então uma
    página sem ilha também aceita esses blocos conhecidos do Astro (não contêm dado nenhum). Regra nova: nada de `style="..."`/`style:prop` em componente.
  - **Tema em cookie `tema`, validado por allowlist no servidor** (`sistema`/`claro`/`escuro`; qualquer outro valor vira `sistema`, e o texto do cookie
    nunca vai ao HTML). `sistema` não escreve `data-theme`; o CSS segue `prefers-color-scheme`. A ilha grava o cookie (não é HttpOnly, é só aparência;
    `SameSite=Lax`, 1 ano, `Secure` em HTTPS) e troca o atributo na hora com UMA View Transition por vez (nenhuma sob `prefers-reduced-motion`).
  - **Ícones: `@lucide/svelte` 1.87.0** (o RESEARCH já registrava que o `lucide-svelte` do README do design system está congelado; o pacote mantido é este).
    Importados um a um (`@lucide/svelte/icons/<nome>`) para o build levar só os 5 usados. Também entrou `@axe-core/playwright` 4.14.1 (MPL-2.0, só dev).
  - **Navegação sem JavaScript:** os 3 componentes (barra inferior, trilho, menu lateral) existem no HTML e o CSS mostra um por largura; o item atual
    sai marcado pelo servidor (`aria-current="page"`). Lista única em `destinos.ts`. Os subitens de Cadastros (menu lateral) são âncoras de `/cadastros`
    até as telas existirem (decisão minha, para não linkar rota que daria 404).
  - **"Sair" e o atalho "Segurança da conta" saíram do Início e foram para `/configuracoes`** (o design system põe conta em Configurações). Os e2e que
    clicavam em "Sair" a partir do Início agora abrem `/configuracoes` antes. O `<h1>` do Início virou "Início"; o nome da confeitaria fica na barra do topo.
  - **`/configuracoes/seguranca` (03-06) continua no layout de cartão centralizado, sem a navegação.** Passá-la para o `App.astro` pede refazer o
    cartão e as capturas do 03-06; ficou para a limpeza visual. Tem o link "Voltar para o início".
  - **Comparação visual:** `visual.spec.ts` sempre captura e só compara pixel no CI e com baseline commitada (pasta `tests/e2e/visual.spec.ts-snapshots`).
    A baseline tem que nascer no runner do CI (`--update-snapshots`), nunca da máquina de dev (decisão de 2026-12-04). Hoje o CI só captura e sobe o artefato.
  - **XSS na saída provado em 4 camadas** (API grava, Container API renderiza, Chromium sem CSP abre, varredura do código). Isso exigiu um 2º projeto no
    Vitest (`vitest.astro.config.ts`, com `getViteConfig`) só para o arquivo que renderiza `.astro`.
- **Auditoria 019 validada pelo Lukas (2026-12-05).** Plano da Fase 3.1 aprovado no mesmo dia (`.planning/phases/03.1-correcoes-da-auditoria-019/`).
  - **Corrigir na Fase 3.1, antes do 03-09:** F1, F2, F3, F4, F8, F10, F12 e F13, com teste do ataque antes e mutação.
  - **Vão para o 03-09:**
    - F5: bloquear `/auth/v1/otp` e `/auth/v1/signup` no WAF do domínio da API, o que depende da Q6;
    - F6: medir na nuvem os limites de verificação MFA do Auth;
    - F14: repetir com o Turnstile real e os limites do Auth na nuvem.
  - **Aceitos:**
    - F9: quem sabe o e-mail trava a dona por até 10 min. É inerente a qualquer atraso por conta, nunca é permanente, e
      "Esqueci minha senha" funciona durante a espera.
    - F11: o limite do B4 (até 15 min depois do logout), já decidido em 2026-12-04.
    - F15: informativos, sem ação.
  - **F7:** o Lukas confere o firewall do servidor de dev a partir de outro PC.
  - **AUTH-05:** o texto reflete a opção B (feito no `06d701a`); a 3.1 acrescenta o agrupamento por hora do F8.
  - **Passkey:** passa a ser a Fase 3.2, depois do 03-09.
- **Fase 3.1, propostas P1 a P10 aprovadas como estão (2026-12-05).** Detalhes no `03.1-CONTEXT.md`.
  - **P1, prova de origem:** segredo no Vault, comparado por SHA-256; segredo ausente = falha fechada.
  - **P2, teto global:**
    - 20 000 linhas na última hora;
    - linhas de IP vivem 1 h e as de e-mail 24 h;
    - no teto, o login responde 503;
    - **acréscimo do Lukas:** teto atingido gera alerta imediato ao administrador, pelo canal do F8 e respeitando o agrupamento
      por hora.
  - **P3:** a prova vale para as 3 funções chamadas por `anon`.
  - **P4, reserva da tentativa:** trava por e-mail, e o login certo apaga a linha de IP da própria reserva.
  - **P5, e-mail fora de ASCII:** não chega ao Auth e cai num balde único, então **as contas precisam ter e-mail ASCII**.
  - **P6, tempo mínimo:** 800 ms + jitter de 0 a 200 ms, remedido na nuvem no 03-09.
  - **P7, alertas:** no máximo 1 e-mail por hora ao administrador, sem cron; as contas acumuladas vão no próximo.
  - **P8:** `mfa_pendente()` no banco no lugar da dica do cookie.
  - **P9, senha:** lista proibida por regras e senha vazada por k-anonimato (HIBP, falha aberta); `password_requirements` continua
    vazio.
  - **P10:** `require_current_password = true` no Auth, e a tela dispensa a senha atual só com recuperação de menos de 15 min.
- **CI acompanha o que a suíte usa: Mailpit ligado nos dois jobs e Chromium no job `testes` (2026-12-10).**
  - **Contexto:** o CI estava vermelho desde o `3565c68`; o último verde foi o `37f780b`, antes do 03-05. O app não tinha bug; havia
    duas faltas de ambiente no runner.
  - **Mailpit:**
    - o `ci.yml` subia o Supabase com `-x ...,mailpit,...`, exclusão herdada da Fase 2, quando a D14 deixava o `[local_smtp]`
      desligado;
    - o 03-05 religou o `[local_smtp]` (D14: sem e-mail não há recuperação de senha), e os testes de aviso de login, recuperação
      de senha, MFA e configuração passaram a ler o `MAILPIT_URL`;
    - sem o Mailpit, faltava a variável, a recuperação de senha respondia 503 e a limpeza dos testes falhava;
    - **decisão:** tirar o `mailpit` do `-x` nos dois jobs. O `app` também precisa, porque o `tests/e2e/recuperacao.spec.ts` lê o
      e-mail de recuperação no Mailpit.
    - Continua valendo a regra da D14: cada serviço ligado tem o motivo comentado, agora no `config.toml` e no `ci.yml`.
  - **Chromium:**
    - o projeto "astro" do Vitest (`xss-saida.test.ts`, 03-07) abre um Chromium, mas só o job `app` instalava o navegador;
    - **decisão:** o job `testes` ganha o passo "Instalar o Chromium do Playwright" (`npx playwright install --with-deps
      chromium`) antes do Vitest.
  - **Vigia contra a volta do descompasso:**
    - `tests/integracao/configuracao.test.ts` reprova se o `[local_smtp]` estiver ligado e algum `supabase start` do `ci.yml`
      excluir o mailpit;
    - `tests/unidade/ci-workflow.test.ts` reprova se um job rodar o Vitest sem instalar o Chromium antes;
    - os dois foram vistos vermelhos antes da correção.
  - Relatório `020`.
- **03.1-02 (F2 e F3 da 019), executado em 2026-12-11. Decisões e desvios conscientes do plano:**
  - **Contas só com e-mail ASCII** (P5):
    - `^[A-Za-z0-9._+@-]{3,254}$` depois do `trim`;
    - qualquer outro e-mail vai para o balde `email:invalido` e não chega ao Auth;
    - quem cria as contas é o administrador, então ele não cria conta fora disso;
    - o Auth já recusava e-mail fora de ASCII no `/recover` (400 `validation_failed`, conferido), mas aceitava no login.
  - **`login_registrar_falha` não foi apagada** (o plano a apagava):
    - o app não a usa mais;
    - os testes precisam de 11 falhas seguidas para chegar ao alerta do administrador, e a reserva não passa da 6ª sem esperar;
    - continua exigindo a prova do Worker (F1) e respeitando o teto, então não há porta nova.
  - **`login_registrar_sucesso` recebe também o hash do IP**, além do id da reserva (o plano previa só o id):
    - os ids são sequenciais;
    - sem o hash, uma dona logada chutaria ids e apagaria linhas de IP alheias;
    - os dois parâmetros novos são opcionais, e a chamada antiga, só com o e-mail, continua valendo (recuperação de senha, MFA).
  - **`login_aviso_dona_devido` ganha `p_reserva_email`** (não estava no plano):
    - a suíte mostrou que o login certo também reserva;
    - sem descontar essa linha, uma dona sem falha nenhuma receberia "houve 1 tentativa falha".
  - **Erro do Auth que não é senha errada continua contado** (CAPTCHA recusado, 429, 5xx), como o P4 previa. O envio sem token,
    que nem chega ao Auth, continua sem contar.
- **03.1-03 (F4, F8 e o alerta do teto global), executado em 2026-12-11:**
  - **Tempo mínimo:**
    - piso de 800 ms + jitter de 0 a 200 ms em todo POST de `/entrar` e `/esqueci-a-senha` que não seja login certo;
    - constante única em `src/lib/seguranca/tempo-minimo.ts`;
    - o teste fixa o requisito (800) em vez de importar a constante, para que baixar o piso no código reprove;
    - o piso é remedido na nuvem no 03-09.
  - **Alertas ao administrador agrupados por hora**, em duas funções em vez de uma (desvio consciente do plano):
    - `login_alerta_admin_devido` continua respondendo "esta conta merece alerta?";
    - `login_alerta_admin_agrupar` responde "posso mandar e-mail agora?": no máximo 1 por hora, sob trava global;
    - o teto global usa só a segunda (não tem conta) e é anotado no máximo 1 vez por hora, para a tabela de eventos não crescer
      como a do F1;
    - eventos e envios são apagados depois de 7 dias.
- **03.1-04 (F10), executado em 2026-12-11:**
  - **Quem decide é o banco.** O portão do 2º fator pergunta a `public.mfa_pendente()`, que usa o claim `aal` do JWT e os fatores
    verificados; erro do banco dá 503.
  - **O cookie não decide mais nada.** O `user` que o `@supabase/ssr` guarda nele é só conforto de tela.
  - **Testes instáveis desde o F4 (03.1-03), ajustados:**
    - `enumeracao-tempo`: 20 amostras e limite de 80 ms, porque com 12 e 60 ms o jitter dava falso alarme em ~4% das rodadas;
    - `recuperacao-senha`: o 2º pedido sai 300 ms depois do 1º.
  - **Achado para a 022:** o próprio Auth manda 2 e-mails de recuperação quando os 2 pedidos chegam no mesmo instante (corrida no
    `max_frequency`).
- **03.1-05 (F12 e F13), executado em 2026-12-11:**
  - **Senha fácil:** lista local (sequência, repetição, palavra comum, parte local do e-mail, nome da marca).
  - **Senha vazada:** checagem por k-anonimato; do Worker sai só o prefixo de 5 hex do SHA-1.
    - Serviço fora do ar: a troca segue. Bloquear a dona por causa de terceiros seria pior; fica o aviso no log.
    - No local, sempre o servidor falso (nenhuma senha de teste sai da máquina).
  - **Senha atual na troca:** `require_current_password = true` no Auth. A tela dispensa a senha atual só para sessão criada por
    código enviado ao e-mail (`amr` `otp`/`recovery`) com menos de 15 min.
    - Medido: o link de recuperação pelo `verifyOtp` gera `amr` `otp`, não `recovery`.
    - O Auth não tem prazo para essa dispensa; o prazo de 15 min é só da tela (resíduo aceito no plano).
  - **Teste ajustado:** o de rate limit da recuperação passou a fazer os 21 pedidos em paralelo (o piso do F4 fazia a sequência
    cruzar a janela de 60 s).
- **03.1-06 (verificação e auditoria 022), 2026-12-11:**
  - **Fase executada:** suíte do zero duas vezes verde (pgTAP 1121, Vitest 1008, Playwright 378).
  - **Resíduos registrados (dos planos):**
    - o prazo de 15 min da sessão de recuperação é só da tela (o Auth isenta a sessão `otp` sem prazo: ver A5 da 022);
    - o caminho direto ao Auth não passa pela lista de senhas fáceis nem pela checagem de senha vazada (exige a senha atual);
    - o resumo de alertas espera o próximo evento (sem cron até a Q5);
    - o piso é remedido na nuvem.
  - **Auditoria 022 aguardando validação:** A1 ALTA (teto global acionável com CAPTCHA falso), A2 e A3 MÉDIAS, A4 a A7 BAIXAS, A8
    INFO. Nada corrigido.
- **Auditoria 022 validada e plano de correções aprovado (2026-12-11, relatório `023`).** Depois da avaliação com pesquisa (OWASP
  Authentication e Credential Stuffing; docs e código do Supabase Auth), o Lukas aprovou:
  - **D1 (A1, A2):** desfazer a reserva só quando o Auth responder `captcha_failed` (lista fechada; muda o P4 só para o CAPTCHA).
    Três testes (unidade, contrato do código com o Auth, ponta a ponta com o segredo que sempre recusa, num passo extra do CI).
    Se o desfazer falhar, a tentativa continua contada.
  - **D2 (A1):** teto em dois níveis. No teto (20 000 linhas na última hora), a escada por e-mail continua e só param as linhas
    de IP. No teto duro (500 000 linhas de e-mail guardadas, a confirmar pela medida do 08), o login segue sem gravar. O login
    nunca mais dá 503 por causa do teto. Motivo: (a)/(c) seguiam derrubáveis por fazenda de CAPTCHA; a (b) pura tirava a escada
    por conta, e o limite do próprio Auth vê todo pedido vindo do IP do Worker.
  - **D3 (A1, A3):** limite por IP em níveis: IPv6 /64 (20/min), /56 (60), /48 (200) e IPv4 /24 (60), em `/entrar`,
    `/esqueci-a-senha` e `/redefinir-senha`. Camada de atrito (na nuvem conta por data center; proxies residenciais passam).
  - **D4 (A3):** contador da senha atual na tela + limite por IP + código de reautenticação. O Auth só exige o código para sessão
    criada há mais de 24 h (fixo no código do Auth), por isso o A3 passou com sessão nova. WAF para `PUT /auth/v1/user` no 03-09.
  - **D5 (A4):** o primeiro alerta de teto global da hora sai sempre, fora do agrupamento.
  - **D6 (A5):** troca vinda da recuperação termina com `signOut({ scope: 'global' })` e nova entrada; a troca normal segue com
    `'others'` (que já existia).
  - **D7 (A6):** esperar o `svgo`/Astro; `css-what` fica como pendência. **A7:** aceito (o limite por IP segura).
  - **D8 (novo):** a tela de troca de senha ganha o passo do código de reautenticação (hoje, sessão com mais de 24 h só troca a
    senha pelo "esqueci a senha").
  - **Numeração:** 023 plano, 024 relatório, 025 auditoria; o plano da Fase 4 vira 026.
- **Teto duro fixado em 300 000 linhas de e-mail (2026-12-11, plano 03.1-08, tarefa 08-1).** Medido no Postgres local, numa
  tabela temporária com a mesma estrutura e os 3 índices de `interno.tentativa_login`, com hashes aleatórios (como os HMACs de
  verdade): **500 000 linhas = 147 MB** (56 MB de tabela + 91 MB de índices); **300 000 = 88 MB**. O plano 023 mandava baixar o
  número se passasse de 100 MB (o plano grátis do Supabase tem 500 MB de banco inteiro). Contar 300 000 linhas pelo índice leva
  ~50 ms, só durante um ataque (no dia a dia a tabela é pequena). O teto duro vale sozinho, mesmo com o ritmo da última hora
  abaixo do teto de 20 000 (enxurrada lenta ao longo do dia). Preço aceito em D2: no teto duro, palpites novos contra uma conta
  não sobem a escada (quem já estava em espera continua); segura o limite por IP (plano 09) e o alerta ao administrador.
