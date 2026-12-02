# 003 — Diário da noite (2026-12-01 → 02)

> Modo autônomo: o Lukas está dormindo. Dúvida → opção mais segura e mais simples, registrada no DECISOES como
> **PROVISÓRIA - revisar com o Lukas**. Nada de commit, push, db push, deploy, sudo ou apagar fora do pedido.
> Ordem: (A) Fase 1 Etapa B → (B) registro do visual → (C) plano da Fase 2 → (D) STATUS.

| Hora | Tarefa | O que fiz | Testes | Decisões provisórias | Bloqueios |
|---|---|---|---|---|---|
| 22:37 | T0 | Registrei a evidência do firewall v2 no 002 (seção 8) e fechei o T0. Supabase local rodando (7 containers). | — | — | Pendentes do T0: restart do Docker e Studio pelo túnel, não testados |
| 22:44 | T1 | Migration `dominios_e_funcoes`: 6 domínios (dinheiro, quantidade, fracao, markup, nome_curto, texto_longo) com bloqueio de NaN + função de trigger `impedir_troca_de_confeitaria`. Pesquisa pgTAP aplicada (transação + rollback, plan/finish, `set local role`). | 30/30 | — | `supabase migration new` trava sem terminal (lê stdin): usar `</dev/null` |
| 22:44 | T2 | Migration `confeitaria` + RLS. | 42/42 | — | — |
| 22:44 | T3 | Migration `ingrediente` (ingrediente + ingrediente_preco, FK composta, índice único parcial, triggers). 1 falha era **erro do próprio teste** (movia B→B, sem troca); corrigido o alvo para B→A, regra intacta. | 66/66 | — | — |
| 22:47 | T4 | Migration `receita` (categoria, receita, receita_ingrediente N:N com 2 FKs compostas na mesma coluna confeitaria_id; checks de rendimento: massa+peso juntos, massa ≥ peso, algum rendimento). | 95/95 | — | — |
| 22:47 | T5 | Migration `custo_fixo`. | 104/104 | — | — |
| 22:47 | T6 | Migration `produto` (caixa opcional D5, desconto ≤ valor da caixa). | 120/120 | — | — |
| 22:47 | T7 | Migration `views_custo`: 4 views `security_invoker`, sem round; LATERAL para o preço vigente; custo NULL quando falta preço (D11); nullif nos markups. Testes de borda em `50_views`. | 138/138 | — | — |
| 22:50 | T8 | `seed.sql` = planilha v1 (14 ingredientes, 6 receitas, 30 linhas de composição, 4 custos fixos, 6 produtos) + Confeitaria Teste B (2 ingredientes, 1 receita, 1 produto; "Ovo" com mesmo nome da A de propósito). Gabarito bateu **de primeira**: 60 valores + custo fixo + rendimento + "4,15 e não 4,16". | 151/151 | — | — |
| 22:50 | T9 | Meta-testes de estrutura (RLS em toda tabela, security_invoker em toda view, confeitaria_id + trigger em toda tabela de negócio, só 2 FKs CASCADE, search_path fixo) + acesso anon/authenticated (leitura vazia, insert 42501, update/delete afetam 0 linhas). Checagem de mutação: os meta-testes pegam tabela sem RLS e view sem invoker. Virou teste a demonstração do caso 9 (view sem invoker vazou 7 produtos para o anon). | 193/193 | — | — |
| 22:50 | Verificação | Nenhum nome de marca em migrations/seed/testes (só `project_id` no config.toml, permitido); `npm audit` 0 vulnerabilidades. | — | — | — |
| 22:50 | T10 | ROADMAP: FKs compostas, RLS ligado e security_invoker movidos da Fase 2 para a 1; Fase 2 = policies + grants + Auth + ataques. | — | — | — |
| 22:53 | T11 | Auditoria `004-auditoria-fase1.md`: 13 achados (1 CRÍTICA de design, 3 ALTAS, 4 MÉDIAS, 4 BAIXAS, 1 INFO), todos **reproduzidos** no banco (em transação com rollback) e via API REST no localhost. Destaque: `TRUNCATE` do anon apaga a tabela inteira ignorando o RLS (não alcançável pela API hoje). **Nada corrigido.** Corrigi 2 números que eu tinha escrito errado (9→5 e 7→6 testes). | 193/193 | Numeração: diário = 003 e relatório = 004 (fixados pelo Lukas); auditoria e aprendizado também levam 004 (mesma etapa) | — |
| 22:54 | T12 | `004-fase1-aprendizado.md`: 14 conceitos com trechos do nosso schema + 10 exercícios (SELECT → JOIN N:N → agregação → transação "e se?"), respostas **executadas no banco**. DECISOES: registradas as decisões D1–D12 do plano aprovado. | 193/193 | — | — |
| 22:55 | T13 | Relatório `004-fase1-etapa-b.md`. Verificação final do zero: **10 arquivos, 193 testes, PASS**. **Tarefa (A) concluída.** | 193/193 | — | — |
| 22:57 | (B) 1ª tentativa | `git fetch`: nenhum commit novo no GitHub e concluí que `design-system/` não existia. **ERRO MEU (corrigido abaixo):** só olhei commits *depois* do HEAD, sem conferir a pasta; ela já estava no HEAD (commit `b902568`). A tarefa B foi feita mais tarde, sem prejuízo. | — | — | — |
| 22:57 | (C) | Plano `005-fase2-plano.md`: membro, policies por subconsulta (sem SECURITY DEFINER), grants mínimos (inclusive por coluna), cadastro fechado, helpers de teste próprios; 16 dúvidas (D1–D16) com recomendação; 14 casos de abuso A×B; 9 tarefas. **Não executado.** | — | — | — |
| 22:58 | (B) 2ª tentativa | `Claude-Outputs/design-system/` encontrado: README.md + tokens.json, **commitados pelo Lukas no `b902568`** ("design system do app"), já presente no `main` local e no GitHub; `git pull` não foi necessário (local = origin). Li os dois por inteiro; `tokens.json` é JSON válido (claro/escuro, #D6204F, Outfit, Roboto), sem conteúdo executável. | — | — | — |
| 22:58 | (B1) | DECISOES/Visual: "tokens do cardápio" marcada ~~substituída~~; novas: identidade MeCusta, protótipo aprovado, navegação de 4 destinos, venda em lista com transação única + idempotência por lote. Pendências: `lote_id` + Desfazer (Fase 6); ESCOPO §4 e §7 ainda citam o cardápio (não alterei: fora do pedido). | — | — | — |
| 22:58 | (B2) | CLAUDE.md: seção **Visual** com as 7 regras do README; item Visual das decisões; árvore com `design-system/`. Espelho idêntico (cmp). Descrito no relatório 004, seção 7. | — | — | — |
| 22:58 | (B3) | ROADMAP Fase 3: 1ª tarefa = `src/styles/tokens.css` do tokens.json + `@fontsource/outfit` e `@fontsource/roboto`. **Tarefa (B) concluída.** | — | — | — |
| 22:58 | (D) | STATUS atualizado. Suíte rodada de novo: 193/193 PASS. **Fim da noite.** Decisões PROVISÓRIAS: nenhuma foi necessária (as dúvidas que surgiram já estavam cobertas pelo plano aprovado ou viraram pendência/recomendação no plano da Fase 2). | 193/193 | nenhuma | — |

## Resumo da noite
- (A) Fase 1 Etapa B: **completa e verde** — 7 migrations, seed = planilha v1, 193 testes, auditoria (13 achados, nada corrigido), aprendizado com 10 exercícios, relatório 004.
- (B) Visual: **registrado** (DECISOES, CLAUDE.md + espelho, ROADMAP), a partir do commit `b902568`. Errei na 1ª tentativa ao achar que os arquivos ainda não tinham chegado (corrigido).
- (C) Plano da Fase 2: **escrito** (005), não executado.
- (D) STATUS: atualizado.
- Nada de commit, push, db push, deploy ou sudo. Nada apagado.
