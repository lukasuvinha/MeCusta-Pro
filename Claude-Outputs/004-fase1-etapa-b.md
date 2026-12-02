# 004 — Fase 1, Etapa B: fundação do banco — relatório

> Data: 2026-12-01 → 02 (noite, modo autônomo) · Plano: `001-fase1-plano.md` · Diário: `003-diario-noite.md`
> Pacote desta etapa: este relatório + `004-auditoria-fase1.md` + `004-fase1-aprendizado.md`.
> **Resultado: `npx supabase db reset` do zero + `npx supabase test db` → 10 arquivos, 193 testes, PASS.**
> Nada commitado.

## 1. O que foi feito

### Migrations (`supabase/migrations/`, 7 arquivos, todos comentados em português)

| # | Arquivo | Conteúdo |
|---|---|---|
| 1 | `…013805_dominios_e_funcoes.sql` | 6 domínios (`dinheiro`, `quantidade`, `fracao`, `markup`, `nome_curto`, `texto_longo`) com bloqueio de `NaN`; função de trigger `impedir_troca_de_confeitaria()` com `search_path` fixo |
| 2 | `…014003_confeitaria.sql` | `confeitaria` (taxa < 1, produção > 0) + RLS |
| 3 | `…014212_ingrediente.sql` | `ingrediente` (unidade g/ml/un, nome único entre ativos) e `ingrediente_preco` (histórico, FK composta, sem empate de data) + RLS + triggers |
| 4 | `…014216_receita.sql` | `categoria`, `receita` (4 checks de rendimento), `receita_ingrediente` (N:N, PK composta, 2 FKs compostas) + RLS + triggers |
| 5 | `…014219_custo_fixo.sql` | `custo_fixo` + RLS + trigger |
| 6 | `…014223_produto.sql` | `produto` (caixa opcional, desconto ≤ valor da caixa) + RLS + trigger |
| 7 | `…014227_views_custo.sql` | `v_ingrediente_custo_atual`, `v_custo_fixo_unitario`, `v_receita_custo`, `v_produto_preco`, todas `security_invoker = true`, sem arredondamento |

### Seed (`supabase/seed.sql`)
Minha Confeitaria = planilha v1 (14 ingredientes com preço, 2 categorias, 6 receitas, 30 linhas de composição, 4 custos fixos,
6 produtos; markup 100%, taxa 3,5%, produção 200, meta R$ 1.000,00) + Confeitaria Teste B (2 ingredientes, 1 receita, 1 produto,
1 custo fixo; tem um "Ovo" com o mesmo nome do da A, de propósito). IDs fixos só nas confeitarias (`…00a` e `…00b`).

### Testes (`supabase/tests/database/`, pgTAP)

| Arquivo | Testes | O que prova |
|---|---|---|
| `00_dominios` | 30 | cada domínio aceita o válido e recusa negativo, zero, `NaN`, `Infinity`, gigante, texto vazio/espaços/controle/longo |
| `01_estrutura` | 8 | meta-testes no catálogo: exatamente as 8 tabelas e 4 views; **toda** tabela com RLS; **toda** view com `security_invoker`; `confeitaria_id NOT NULL` + trigger em toda tabela de negócio; só 2 FKs CASCADE; `search_path` fixo |
| `10_confeitaria` | 12 | defaults; produção 0/negativa, taxa 100%/150%, markup negativo, meta NaN, nome nulo/81 caracteres |
| `11_ingrediente` | 24 | unidades inválidas, duplicata por maiúsculas, preço negativo/embalagem 0/NaN, empate de data, nome de arquivado reutilizável, preço A→ingrediente B, mover linha solta, CASCADE do histórico |
| `12_receita` | 29 | 4 regras de rendimento, duplicatas, quantidade 0/negativa, composição A×B (inclusive mentindo o `confeitaria_id`), categoria cruzada, mover receita/composição, apagar em uso, CASCADE da composição |
| `13_custo_fixo` | 9 | aluguel 0/0%, valor negativo, % fora de 0..1, NaN, duplicata, mover linha solta |
| `14_produto` | 16 | caixa opcional/incompleta/0 unidades, desconto > caixa (inclusive baixando o preço depois), produto A com receita B, mover produto, apagar receita/confeitaria em uso |
| `50_views` | 18 | preço vigente ignora antigo e futuro; ingrediente sem preço → custo NULL; receita vazia → 0; por peso tem prioridade e usa floor; markup padrão × desejado; cartão; caixa; produto sem caixa; custo total 0 sem erro |
| `60_gabarito` | 13 | **planilha v1**: contagens do seed, custo fixo 68,00/0,34, rendimento 28, custo exato 2,0760, "4,15 e não 4,16", os 6 produtos × 10 colunas, markup padrão aplicado, isolamento do "Ovo" A×B |
| `70_acesso` | 34 | `anon` e `authenticated` não leem nenhuma tabela nem view, não inserem (42501), UPDATE/DELETE afetam 0 linhas; **demonstração do caso 9**: view sem `security_invoker` vazou 7 produtos para o anon |
| **Total** | **193** | |

### Outros
- **Auditoria** (`004-auditoria-fase1.md`): 13 achados, todos reproduzidos; **nenhum corrigido** (espera sua validação).
- **Aprendizado** (`004-fase1-aprendizado.md`): 14 conceitos com trechos do nosso schema + 10 exercícios com respostas conferidas no banco.
- **ROADMAP**: FKs compostas, RLS ligado e `security_invoker` movidos da Fase 2 para a Fase 1.
- **DECISOES**: D1–D12 do plano registradas.
- **002**: evidência do firewall v2 registrada; T0 fechado.

## 2. Verificação dos critérios de pronto (plano 001, seção 7)

| # | Critério | Resultado |
|---|---|---|
| 1 | `db reset` do zero sem erro | OK (rodado ao fim de cada tarefa e na verificação final) |
| 2 | `test db` 100% verde, nada pulado | OK — 193/193, nenhum `skip`/`todo` |
| 3 | RLS em toda tabela, `security_invoker` em toda view | OK — meta-testes do `01_estrutura` (e checagem de mutação: eles falham com uma tabela sem RLS e uma view sem invoker) |
| 4 | Gabarito confere com `round(x, 2)` | OK — **bateu de primeira**, nenhuma fórmula precisou de ajuste |
| 5 | Nenhum nome de marca em tabela/coluna/função/view | OK — `grep` em migrations/seed/testes vazio; catálogo sem nomes com a marca. Único lugar com o slug: `supabase/config.toml` (`project_id`, previsto no checklist) |
| 6 | ROADMAP, DECISOES, STATUS; auditoria, aprendizado e relatório | OK (STATUS atualizado no fim da noite) |
| 7 | Nada commitado | OK |

## 3. Desvios do plano (e por quê)

- **Organização dos arquivos de teste:** o plano listava 6 arquivos por tipo (estrutura, gabarito, entradas ruins, integridade,
  views, acesso). Ficou um arquivo **por tabela** (entradas ruins + integridade daquela tabela) mais os transversais. Motivo: cada
  tarefa acrescenta um arquivo novo sem mexer na contagem `plan(n)` dos anteriores (TDD tarefa a tarefa). Todos os testes previstos existem.
- **Testes a mais que o plano:** `Infinity`, caracteres de controle, desconto inválido após baixar o preço, apagar confeitaria em uso,
  "mentir o confeitaria_id" na composição, demonstração do vazamento de view sem invoker, isolamento do preço do "Ovo".
- **Correção de teste (não de código):** em T3, um teste "movia" o ingrediente da B para a própria B (sem troca real). Corrigi o alvo (B→A);
  a regra testada não mudou. Nenhum teste foi afrouxado.
- **Numeração:** você fixou diário = 003 e relatório = 004; auditoria e aprendizado ficaram com 004 (mesma etapa).

## 4. Achados de ambiente durante a execução
- `npx supabase migration new <nome>` **trava sem terminal** (lê o conteúdo da migration pela entrada padrão). Em scripts: `… </dev/null`.
- O CLI já cria a extensão `pgtap` no banco de testes; mesmo assim cada arquivo faz `create extension if not exists` (independência).
- `supabase test db` roda o `pg_prove` num container próprio; funcionou normalmente com o firewall v2 ligado.

## 5. Pendente
- **Validar a auditoria** (A1–A13) e aprovar quais correções entram na Fase 2. As principais já estão no plano da Fase 2 (`005`).
- **Firewall (T0):** restart do Docker e Studio pelo túnel SSH, não testados.
- **Exercícios do aprendizado** (para você).
- Atualização do Supabase CLI (fixo em 3.2.0; há 3.5.0) — reavaliar no início da Fase 3.

## 6. Riscos e dúvidas
- **Grants padrão (auditoria A1/A2/A7):** hoje o único bloqueio do `anon` é a ausência de policies. Até a Fase 2 corrigir, **não ligar a
  produção** com estas migrations (não há deploy previsto antes disso).
- **Produção pode diferir do local** nos grants padrão — conferir no Supabase Cloud antes do 1º `db push`.
- **Unicode** (A9): nomes visualmente iguais passam pelo nome único. Baixo impacto, mas vale decidir antes das telas de cadastro (Fase 4).

## 7. Alterações no CLAUDE.md nesta etapa (tarefa B2, 2026-12-02)

Nenhuma durante a Fase 1 em si (migrations, seed, testes). Na tarefa (B) da noite, a pedido do Lukas:

| # | Onde | O que mudou | Por quê |
|---|---|---|---|
| 9 | "Decisões já tomadas", item Visual | "Material You básico agora" → "identidade do MeCusta (Material You, `#D6204F`, Outfit + Roboto, claro e escuro desde o início); polimento só no fim" | decisão nova do visual (DECISOES, 2026-12-02) |
| 10 | nova seção **"Visual"** (antes de "Estrutura de `Claude-Outputs/`") | aponta para `Claude-Outputs/design-system/README.md` + `tokens.json` e resume as 7 "Regras para quem implementa" do README | pedido B2: quem implementa a interface lê as regras sem abrir outro arquivo, mas o README continua sendo a fonte |
| 11 | árvore de "Estrutura de `Claude-Outputs/`" | + linha `design-system/` | documentar a pasta nova |

Espelho `Claude-Outputs/CLAUDE.md` atualizado e conferido com `cmp` (idênticos). Numeração continua a do histórico do `002`, seção 7.

Outras mudanças da tarefa (B): DECISOES (seção Visual: 1 decisão substituída + 4 novas; 2 pendências) e ROADMAP (Fase 3:
primeira tarefa = `tokens.css` + `@fontsource`; layout com a navegação de 4 destinos).

## Comandos para você verificar sozinho

```bash
cd ~/Projetos/MeCusta-Pro
npx supabase status                     # stack local de pé
npx supabase db reset                   # recria do zero: 7 migrations + seed
npx supabase test db                    # esperado: Files=10, Tests=193, Result: PASS
ls supabase/migrations supabase/tests/database
grep -rniE 'me ?custa' supabase/migrations supabase/seed.sql supabase/tests   # esperado: nada

# os números da planilha, direto no banco (compare com a planilha):
docker exec supabase_db_mecusta-pro psql -U postgres -d postgres -c \
 "select nome, round(custo_total,2) custo, round(preco_sugerido,2) sugerido, round(lucro_por_unidade,2) lucro,
         round(markup_real*100) markup_pct, round(preco_cartao,2) cartao
  from v_produto_preco where confeitaria_id = '00000000-0000-0000-0000-00000000000a' order by nome;"

# a prova do RLS pela API REST, do próprio servidor (a chave anon não é impressa):
ANON=$(npx supabase status -o env | grep '^ANON_KEY=' | cut -d'"' -f2)
curl -s "http://127.0.0.1:54321/rest/v1/produto?select=*" -H "apikey: $ANON" -H "Authorization: Bearer $ANON"   # esperado: []
```
