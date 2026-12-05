# Escopo do projeto — MeCusta Pro

> Versão 1.0 — 2026-12-01 · Autor: Lukas (planejamento com Claude)
> Documento de referência do projeto. Mudanças de escopo entram aqui **e** em `DECISOES.md`.

---

## 1. Visão geral

### O que é
Um app web que transforma a planilha de precificação da <CONFEITARIA-PILOTO> em software com banco de dados:
cadastro de ingredientes, receitas, custos fixos e produtos; cálculo automático de custo, preço sugerido,
lucro e markup; combos; registro de vendas e acompanhamento da meta do mês.

### Para quem
- **Agora:** o <USUARIO> (uma confeitaria, uma usuária), no celular e no PC.
- **Depois (talvez):** outras confeitarias, como produto vendável. Por isso o projeto nasce
  **multi-confeitaria** e com padrão profissional, mesmo que nunca seja vendido.
- **Vitrine:** repositório público no GitHub do Lukas desde 2026-12-02 (AGPL-3.0-only), com o desenvolvimento visível,
  inclusive `Claude-Outputs/` (ver DECISOES, 2026-12-02 e 2026-12-03).

### Objetivos (em ordem de prioridade)
1. **Aprender** SQL, Postgres, modelagem de dados e segurança de aplicações ("build to learn").
2. Entregar para o <USUARIO> uma ferramenta **mais confiável que a planilha** (sem fórmulas quebradas,
   com histórico de preços e vendas que não mudam retroativamente).
3. Ter uma base pronta para virar produto, sem precisar reescrever.

### Fora do escopo do MVP
- Controle de estoque, lista de compras, encomendas e cadastro de clientes.
- Mais de um usuário por confeitaria (o modelo já permite; a tela, não).
- Pagamentos, assinatura, cobrança.
- Outros nichos (salgados, pizza). Ficam para depois, como no cardápio.
- Funcionamento offline completo (o PWA do MVP é "instalável", não offline-first).
- Polimento visual e animações elaboradas (fase final, depois do backend sólido).

---

## 2. O que a planilha faz hoje (referência funcional)

A planilha `Planilha_Precificacao_Confeitaria_Venda_v1` tem 8 abas. Cada uma vira um módulo do app.

| Aba | O que faz | Vira no app |
|---|---|---|
| Início | Ajustes (markup padrão, taxa da maquininha, produção estimada/mês, meta de lucro) e painel do mês | Configurações + Painel |
| Ingredientes | Embalagem e preço → custo por g/ml/un | Ingredientes (com histórico de preço) |
| Receitas | Rendimento (informado ou por peso) → custo da receita e por unidade | Receitas |
| Composição | Ingredientes e quantidades de cada receita | Composição (dentro da receita) |
| Custos Fixos | Contas da casa × % da confeitaria → custo fixo por unidade | Custos fixos |
| Precificação | Custo total, preço sugerido, preço praticado, lucro, markup real, preço no cartão, caixa | Produtos |
| Kits e Combos | Até 3 produtos por combo; desconto por quantidade | Combos (sem limite de itens) |
| Vendas do Mês | Uma linha por venda; faturamento, custo, taxa, lucro | Vendas |

### Problemas da planilha que o app resolve
- **Vendas mudam retroativamente:** se o preço de um ingrediente muda, o lucro de vendas antigas muda junto.
  No app, a venda guarda uma "foto" (snapshot) do preço e do custo no momento do registro.
- **Combos limitados a 3 produtos.**
- **"Atualizado em" manual e sem histórico de preço.**
- **Fórmulas que podem ser apagadas ou quebradas** pela usuária.
- Uso ruim no celular.

---

## 3. Regras de cálculo (fonte da verdade)

> Todas conferidas contra os números da planilha v1. São o **gabarito dos testes** (seção 9).
> **Regra de ouro: calcular sempre sem arredondar; arredondar só na exibição (2 casas).**
> Ex.: custo total do Brigadeiro Tradicional = 2,07595… (exibe R$ 2,08); preço sugerido = 2,07595… × 2 = 4,15190… (exibe R$ 4,15, não R$ 4,16).

| Grandeza | Fórmula |
|---|---|
| Custo por unidade do ingrediente | preço da embalagem ÷ quantidade na embalagem |
| Custo da receita | Σ (quantidade usada × custo por unidade do ingrediente) |
| Rendimento usado | se massa pronta **e** peso por doce preenchidos: ⌊massa ÷ peso⌋ (arredonda para baixo); senão: rendimento informado |
| Custo por unidade da receita | custo da receita ÷ rendimento usado |
| Custo fixo mensal | Σ (valor mensal × % usado na confeitaria) |
| Custo fixo por unidade | custo fixo mensal ÷ produção estimada por mês |
| Custo total do produto | custo por unidade da receita + embalagem + mão de obra + custo fixo por unidade |
| Markup aplicado | markup desejado do produto; se vazio, markup padrão da confeitaria |
| Preço sugerido | custo total × (1 + markup aplicado) |
| Lucro por unidade | preço praticado − custo total |
| Markup real | lucro por unidade ÷ custo total |
| Preço no cartão | preço praticado ÷ (1 − taxa da maquininha) |
| Preço da caixa | unidades por caixa × preço praticado − desconto da caixa |
| Custo da caixa | unidades por caixa × custo total |
| Markup da caixa | (preço da caixa − custo da caixa) ÷ custo da caixa |
| Preço avulso do combo | Σ (qtd × preço praticado do produto) |
| Custo do combo | Σ (qtd × custo total do produto) |
| Economia do cliente | preço avulso − preço do combo (negativo = combo mais caro, alerta) |
| Lucro / markup do combo | preço do combo − custo; lucro ÷ custo |
| Desconto por quantidade | preço final = n × preço do combo × (1 − %); lucro = preço final − n × custo do combo |
| Venda: faturamento | quantidade × preço unitário (unidade, caixa ou combo, conforme o formato) |
| Venda: custo | quantidade × custo unitário do formato |
| Venda: taxa do cartão | faturamento × taxa (só se pagamento = cartão) |
| Venda: lucro | faturamento − custo − taxa |
| Painel: meta atingida | lucro do mês ÷ meta |
| Painel: falta para a meta | meta − lucro do mês (mínimo 0) |
| Painel: lucro médio por unidade | média simples do lucro por unidade dos produtos ativos |
| Painel: ≈ doces a vender | falta para a meta ÷ lucro médio (arredonda para cima) |

**Cores de status (como na planilha):** verde = markup real ≥ desejado · amarelo = lucra, mas abaixo · vermelho = prejuízo.

---

## 4. Arquitetura e stack

```
 Celular / PC (navegador, PWA)
        │  HTTPS
        ▼
 Cloudflare Workers ── Astro SSR (+ ilhas Svelte)
        │  supabase-js com o token da usuária logada
        ▼
 Supabase ── Auth (login) · PostgREST (API) · Postgres (dados + RLS + views + triggers)
```

| Camada | Tecnologia | Por quê |
|---|---|---|
| Banco | Postgres (via Supabase) | É o que o Lukas está estudando; RLS e constraints garantem as regras no próprio banco |
| Autenticação | Supabase Auth | Auth pronta e mantida por uma equipe (lição do vídeo: nunca fazer auth na mão) |
| Acesso a dados | `supabase-js` + `@supabase/ssr` | O token da usuária chega ao banco e o **RLS decide** o que ela vê |
| Front/servidor | Astro SSR + ilhas Svelte, adaptador Cloudflare | Mesma base do cardápio e do MeCusta |
| Hospedagem do front | Cloudflare Workers | Mesma casa dos outros projetos |
| Visual | Material You básico (tokens do cardápio digital) | Funcional primeiro; polimento no fim |
| Testes | pgTAP (`supabase test db`), Vitest, Playwright | Banco, lógica de front e fluxos de ponta a ponta |

### Ambientes (mesma stack nos dois)

| | Desenvolvimento | Produção |
|---|---|---|
| Onde | servidor de desenvolvimento (homelab) | Supabase Cloud + Cloudflare |
| Banco/Auth | Supabase CLI (`supabase start`, Docker) | Projeto no Supabase Cloud |
| Front | `astro dev` (acessível na LAN para testar no celular) | Worker na Cloudflare |
| O que muda | Só variáveis de ambiente (`.env` / secrets do Worker) | idem |

**Como o banco chega à produção:** toda mudança de schema é uma *migration* em `supabase/migrations/`,
versionada no git. `supabase db reset` recria o banco local do zero (migrations + seed) e prova que o
projeto é reproduzível. `supabase db push` aplica as mesmas migrations na nuvem.
**Nada é alterado direto no painel da nuvem.**

### Restrições conhecidas
- **Plano Free do Supabase pausa o projeto após ~7 dias sem atividade** e limita a 2 projetos ativos.
  Para o <USUARIO> (uso semanal) é aceitável. Se virar produto, o plano Pro (US$ 25/mês por projeto) entra no preço.
- **Backup:** não contar com o plano grátis. Fazer `pg_dump` agendado a partir do servidor (bom exercício de DevOps).
- **O servidor de desenvolvimento nunca serve produção** nem fica exposto na internet. O Studio local só funciona na LAN.

---

## 5. Modelo de dados

> Desenho inicial. Vai ser discutido e refinado na Fase 1, com o Lukas entendendo cada tabela
> (é o centro do estudo de modelagem).

### Princípios
- **Toda tabela de negócio tem `confeitaria_id`** e RLS ligado desde a criação.
- **FKs compostas `(confeitaria_id, id)`** para impedir ligações cruzadas entre confeitarias
  (ex.: receita da A com ingrediente da B).
- **Valores calculados ficam em views**, sem coluna gravada (fonte única da verdade).
  Exceção: os snapshots da venda.
- **Views com `security_invoker = true`.** Sem isso, a view roda com as permissões do dono e ignora o RLS.
- **Dinheiro em `numeric`**, nunca `float`. Custos por unidade com mais casas (ex.: `numeric(14,6)`).
- **Nada se apaga se estiver em uso:** FKs `ON DELETE RESTRICT` e coluna `arquivado_em` para "tirar da lista".
- **Unidades base:** só `g`, `ml` e `un`. Quem compra em kg converte no cadastro.
- **Constraints de sanidade:** quantidades > 0, preços ≥ 0, percentuais entre 0 e 1, textos com tamanho máximo.

### Tabelas

| Tabela | Campos principais | Observações |
|---|---|---|
| `confeitaria` | nome, markup_padrao, taxa_cartao, producao_mensal_estimada, meta_lucro_mensal | Aba Início |
| `membro` | confeitaria_id, user_id (auth.users), papel | MVP: só papel `dona` |
| `ingrediente` | nome, unidade (g/ml/un), observacoes, arquivado_em | |
| `ingrediente_preco` | ingrediente_id, qtd_embalagem, preco_embalagem, vigente_desde | Histórico; o preço atual é o mais recente |
| `categoria` | nome | Ex.: Brigadeiros, Brownies |
| `receita` | nome, categoria_id, massa_pronta_g, peso_por_doce_g, rendimento_informado, arquivado_em | Check: precisa ter rendimento por peso ou informado |
| `receita_ingrediente` | receita_id, ingrediente_id, quantidade | Aba Composição (N:N) |
| `custo_fixo` | nome, valor_mensal, percentual_confeitaria | |
| `produto` | nome, receita_id, custo_embalagem, custo_mao_de_obra, markup_desejado (opcional), preco_praticado, unidades_por_caixa, desconto_caixa, arquivado_em | |
| `combo` | nome, preco, arquivado_em | |
| `combo_item` | combo_id, produto_id, quantidade | Sem limite de itens |
| `desconto_quantidade` | quantidade, percentual | Faixas de pacote (escopo exato a decidir na Fase 7) |
| `venda` | data, formato (unidade/caixa/combo), produto_id **ou** combo_id, quantidade, pagamento (pix/dinheiro/cartão), **preco_unitario, custo_unitario, taxa_cartao** (snapshots), chave_idempotencia, criado_por, criado_em | Snapshots preenchidos **por trigger no banco**, nunca pelo front |

### Views previstas
`v_ingrediente_custo_atual` · `v_custo_fixo_unitario` · `v_receita_custo` · `v_produto_preco` ·
`v_combo_resultado` · `v_desconto_quantidade` · `v_vendas_mes` · `v_painel_mes`

---

## 6. Segurança

### Regras de acesso (quem pode o quê)

| Quem | Pode | Não pode |
|---|---|---|
| Visitante (sem login) | Ver a tela de login | Ver qualquer dado |
| Dona de uma confeitaria | Ler, criar, editar e arquivar tudo da **própria** confeitaria | Ver ou tocar dados de outra; mudar `confeitaria_id`, `criado_por` ou snapshots de venda |
| Admin do sistema (Lukas) | Operar via Supabase Studio/CLI | Não existe "superusuário" dentro do app |

- A chave `service_role` **nunca** vai para o navegador nem para rotas que atendem a usuária.
- A chave `anon` é pública por natureza. Quem protege os dados é o RLS.
- Cadastro público **desativado** no MVP. Contas são criadas pelo Lukas (convite).
- Cookies de sessão `HttpOnly`, `Secure`, `SameSite`. O logout invalida a sessão de verdade.

### Defesa em profundidade
1. **Front:** valida para dar conforto (mensagens claras). Não é uma barreira.
2. **Servidor (Worker):** valida o formato (ex.: Zod) e repassa o token da usuária.
3. **Banco:** RLS, constraints, FKs compostas, triggers e transações. **É aqui que a regra é garantida.**

### Casos de abuso conhecidos (cada um vira teste)
1. **IDOR:** trocar o ID na URL/requisição para ler a receita de outra confeitaria.
2. **Mover dado:** enviar o `confeitaria_id` de outra confeitaria num insert/update.
3. **Ligação cruzada:** composição com receita da A e ingrediente da B (vazaria custos da B).
4. **Venda forjada:** front enviando preço, custo ou lucro para inflar o faturamento.
5. **Valores absurdos:** preço negativo; quantidade 0, negativa ou gigante; percentual > 100%; texto enorme; `NaN`.
6. **Divisão por zero:** rendimento 0, produção estimada 0, embalagem 0, peso do doce 0.
7. **Venda duplicada:** duplo clique ou reenvio → chave de idempotência.
8. **Apagar o que está em uso:** ingrediente usado em receita; produto com vendas.
9. **View vazando:** view sem `security_invoker` ignorando o RLS.
10. **XSS:** nome de receita com `<script>`. Nunca usar `set:html` / `{@html}` com dado da usuária.
11. **Injeção em CSV:** nome começando com `=`, `+`, `-` ou `@` executando fórmula no Excel ao exportar.
12. **Cadastro em massa:** criação automática de contas ou confeitarias (cadastro fechado no MVP).
13. **Sessão:** token velho funcionando após o logout; cookie acessível por JavaScript.

---

## 7. Experiência e visual
- **Responsivo de verdade:** celular (cozinha, registrar venda rápido) e PC (cadastros e análise).
- **Fase inicial:** Material You básico, com os tokens/cores do cardápio digital. Componentes simples e acessíveis.
- **Fase final:** polimento, animações e efeitos (ver ROADMAP).
- **Acessibilidade mínima desde o início:** contraste, foco de teclado, alvos de toque ≥ 44 px.
- **Tabelas longas** com linhas alternadas (clara/escura) para o olho não se perder.
- **Números no padrão brasileiro:** R$ 1.234,56 · 3,5%.

---

## 8. Estrutura do repositório (proposta)
```
/
├── CLAUDE.md
├── README.md                # apresentação do produto (vitrine)
├── .env.example             # variáveis documentadas, sem valores reais
├── supabase/
│   ├── config.toml
│   ├── migrations/          # todo o schema, versionado
│   ├── seed.sql             # dados de exemplo = planilha v1
│   └── tests/               # pgTAP (*.test.sql)
├── src/                     # Astro
│   ├── pages/
│   ├── components/
│   ├── config/marca.ts      # fonte única do nome/marca
│   ├── lib/supabase/        # clientes server/browser
│   └── styles/              # tokens Material You
├── tests/
│   ├── unit/                # Vitest
│   └── e2e/                 # Playwright
├── wrangler.jsonc
└── Claude-Outputs/          # planejamento, relatórios e auditorias: versionado e público de forma
                             # permanente (DECISOES, 2026-12-03)
```

### Marca e renomeação
**MeCusta Pro** é a versão completa da calculadora grátis MeCusta: a calculadora mostra que a pessoa
cobra barato, e o Pro resolve. O nome pode mudar, então a arquitetura isola a marca:

- **Uma fonte única:** `src/config/marca.ts` alimenta interface, títulos, metadados, manifest do PWA e e-mails.
- **Tudo interno é neutro:** banco, código, variáveis de ambiente e pastas não carregam a marca.
  Mudar o nome **não exige migration**.

**Checklist de renomeação** (os únicos lugares com o nome/slug; manter atualizado):
1. `src/config/marca.ts`
2. `package.json` → `name`
3. `wrangler.jsonc` → `name` do Worker (muda a URL `*.workers.dev`; o domínio próprio fica igual)
4. `supabase/config.toml` → `project_id` (só identifica os containers locais) e o `subject` do e-mail de recuperação;
   `supabase/templates/recuperacao.html` (o Auth do Supabase não lê `marca.ts`; `tests/unidade/email-marca.test.ts` confere)
5. `README.md`, `CLAUDE.md` e os títulos dos arquivos de `Claude-Outputs/`
6. `public/` → favicon, ícones do PWA e logo
7. Fora do código: nome do repositório no GitHub (o GitHub redireciona o antigo), nome do projeto
   no Supabase Cloud e no painel da Cloudflare, e o domínio, se houver

---

## 9. Estratégia de testes
- **Banco (pgTAP, via `supabase test db`):** o maior volume.
  - **Gabarito da planilha:** o seed reproduz a planilha v1, e os testes conferem os números
    (ex.: Brigadeiro Tradicional → custo R$ 2,08, sugerido R$ 4,15, lucro R$ 2,17, markup real 105%,
    cartão R$ 4,40; Kit Festa 50 → custo R$ 94,49, lucro R$ 95,51; painel → lucro do mês R$ 310,90, 188 doces).
  - **Constraints:** cada entrada ruim é recusada.
  - **RLS:** duas confeitarias de teste (A e B); B tenta ler, criar, editar e apagar dados de A por todos os caminhos.
- **Vitest:** formatação (moeda, %), validação de formulários, helpers.
- **Playwright:** login, cadastrar receita, registrar venda, ver o painel, no viewport de celular e no de PC.
- Teste que falha por bug real → corrige o código, **nunca** o teste.

---

## 10. Riscos
| Risco | Mitigação |
|---|---|
| Aprender tudo ao mesmo tempo e travar | Fases pequenas; Fases 1–2 só de banco (são o próprio estudo de SQL) |
| Ansiedade de ver tela logo | A Fase 3 entrega o esqueleto visual e o primeiro deploy cedo |
| Pausa do Supabase Free | Uso semanal; aviso por e-mail; Pro se virar produto |
| Perder dados | `pg_dump` agendado no servidor + exportação CSV |
| IA fazer sem o Lukas entender | Modo professor no CLAUDE.md; ele revisa e entende cada migration |
| Escopo crescer (estoque, encomendas…) | Tudo novo entra como pendência em DECISOES, fora do MVP |

---

## 11. Critério de pronto do MVP
O <USUARIO> consegue, sem ajuda e no celular, cadastrar ingredientes e receitas, ver o preço sugerido,
registrar as vendas do mês e acompanhar a meta. Os números batem com a planilha, todos os casos
de abuso da seção 6 têm teste passando e a auditoria final não tem achado CRÍTICO ou ALTO aberto.

Fases detalhadas: `ROADMAP.md`. Decisões e pendências: `DECISOES.md`.
