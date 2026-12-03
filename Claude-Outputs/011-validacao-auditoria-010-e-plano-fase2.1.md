# 011 — Validação da auditoria 010, fechamento da Fase 2 e plano da Fase 2.1

> Data: 2026-12-03 · Executor: Claude Code · **Nada foi commitado nem enviado** (sem pedido de commit/push).
> Entrada: suas decisões sobre a auditoria `010-auditoria-fase2.md` (B1–B5, I1–I4).

## 1. O que foi feito

| # | Pedido | O que fiz | Onde |
|---|---|---|---|
| 1 | B1: túnel só com a 54323; documentar "54321 aberta = admin do banco de dev" | Seção nova no README do servidor (por que a 54321 é perigosa, comando do túnel padrão, comando só para teste de front, como conferir o risco com `curl`, firewall como única barreira para a rede). Comando do túnel trocado e armadilha nova no CLAUDE.md | `infra/dev/servidor/README.md`, `CLAUDE.md` (+ espelho) |
| 2 | B1/B2/B4 na Fase 3 | Requisitos novos APP-05 (SSR + `/pg/query` na nuvem sem chave = 401/404), APP-06 (`jwt_expiry = 900`), AUTH-01…AUTH-07 (proteção de login, exatamente como você descreveu) e critérios 7–10 da Fase 3 | `.planning/REQUIREMENTS.md`, `.planning/ROADMAP.md` |
| 3 | Registrar tudo no DECISOES | Seção "Auditoria 010 (Fase 2) validada pelo Lukas" com B1, B2, B3+B5, B4, I1–I4 e o motivo de cada um; pendência "testar o front no celular" marcada como decidida (SSR); nota do I3 | `Claude-Outputs/DECISOES.md` |
| 4 | Marcar a Fase 2 como concluída no GSD | O GSD recusou fechar sem relatório de verificação. Rodei o verificador do próprio GSD (`02-VERIFICATION.md`: **passed 8/8**) e depois `phase complete 2` | `.planning/phases/02-.../02-VERIFICATION.md`, ROADMAP, STATE, REQUIREMENTS |
| 5 | `/gsd-map-codebase` antes de planejar a 2.1 | 4 mapeadores em paralelo reescreveram os 7 documentos; carimbo `last_mapped_commit = 46a13da`; varredura sem segredos nem IPs | `.planning/codebase/*.md` |
| 6 | B3 + B5 como Fase 2.1, planejar e PARAR | Fase 02.1 inserida no GSD; contexto, pesquisa, estratégia de validação, 3 planos; verificador de planos: **passed** (0 BLOCKER, 0 WARNING, 2 INFO). **Nada executado.** | `.planning/phases/02.1-correcoes-da-auditoria-010/` |

**Números da verificação da Fase 2** (o verificador rodou `npx supabase db reset` e `npm test`, só local): pgTAP `Files=26, Tests=688,
Result: PASS`; Vitest `197 passed (197)`; `ingrediente_preco_correcao` = 0 depois da suíte; 17 furos reabertos de propósito, todos
com teste vermelho. Eu não rodei a suíte de novo depois disso: as mudanças desta etapa são só documentação.

## 2. Por que cada decisão foi feita assim

- **Túnel só com a 54323.** O Studio fala com o banco por dentro da rede do Docker, então não precisa da 54321. O firewall
  protege contra a rede, mas o túnel entrega a porta na loopback do seu PC, onde qualquer página aberta a alcança. Conceito:
  **CORS não é controle de acesso**. Ele só diz ao navegador se a página pode *ler* a resposta. Aqui o próprio servidor
  responde `*`, então nem isso barra.
- **Proteção de login no servidor (SSR), e não só no Supabase.** A auditoria mostrou que o limite do Auth local não disparou.
  Um controle nosso, com contadores no Postgres, funciona igual no local e na nuvem e pode ser testado. O teto de 10 minutos e o
  "Esqueci minha senha" sempre disponível evitam que o atacante tranque a dona fora da própria conta. Conceito: **rate limiting
  com janela deslizante** e **bloqueio de conta como negação de serviço**.
- **Fase 2 fechada só depois da verificação.** O GSD exige o relatório de verificação, e isso é bom: a verificação reabriu furos
  e confirmou que os testes ficam vermelhos. O critério 8 (mapa do código) entrou como "override", porque o mapa ainda estava sendo
  gerado durante a verificação. Atualizei a entrada com o resultado real depois que o mapa ficou pronto.
- **Pesquisa antes do plano da 2.1** (eu tinha pensado em pular). Ela provou no banco local coisas que mudariam o plano:
  - a regex com faixas por **code point** (`U&'\00C0-\00D6...'`) dá o mesmo resultado em 6 colações; já `[[:alpha:]]` muda
    conforme a colação;
  - só 4 testes existentes quebram, todos de caracterização em `00_dominios` (emoji, U+2010, U+2801, NBSP);
  - `isfinite()` é IMMUTABLE, então pode ir num CHECK; `now()` não pode, por isso o teto de 1 ano fica no trigger.

## 3. Plano da Fase 2.1

> **Resultado (2026-12-03): APROVADO, com ajuste no P1.** `º ª ’ – ! ? :` entram na lista de permitidos (`’` e `–` vêm do
> teclado do celular). P2–P5 e N1–N4 aprovados. Fase 4 anotada: a tela troca NBSP por espaço comum antes de enviar.
> `/gsd-validate-phase` e `/gsd-secure-phase` da Fase 2: pulados (a auditoria 010 cobriu). **Novo e pendente: N5** (ver seção 6).
> A regex ajustada foi conferida no banco local: aceita `Forma nº 2`, `1ª linha`, `Pão d’água`, `Bolo – 1kg`, `Oba! Bolo?`,
> `Kit: 3`; continua recusando `°`, `×`, `÷`, `о` cirílico, NBSP, U+2010, U+2003, emoji e os dois payloads da A13.

3 planos em ondas sequenciais (um só banco local):

| Onda | Plano | O que entrega |
|---|---|---|
| 1 | `02.1-01` | **B3** (tracer, TDD): migration `*_nome_curto_permitidos.sql` com as constraints `nome_curto_permitidos` e `nome_curto_sem_espaco_duplo`. **B5** (TDD): migration `*_vigente_desde_finito_e_teto.sql` com o CHECK `ingrediente_preco_vigente_finito` e o trigger INVOKER estendido. Testes em `00`, `18`, `73` e Vitest; o teste vermelho é guardado antes de cada migration; mutações M1–M7 |
| 2 | `02.1-02` | Portão **local** (`db reset` + `npm test`, **sem `db push`**), auditoria de dependências, gitleaks, D16. Registro em DECISOES (P4 substitui a OQ2; consequência para a A13), ROADMAP e 3 armadilhas novas no CLAUDE.md (+ espelho) |
| 3 | `02.1-03` | Relatório `012`, STATUS e auditoria de atacante `013` (só relata, não corrige) |

**Decisões que você precisa confirmar** (tabela completa no topo de `02.1-01-PLAN.md`):

| # | Padrão recomendado | O que considerar |
|---|---|---|
| P1 | Lista estrita: `A-Z a-z`, `À-Ö Ø-ö ø-ÿ` (sem `×` `÷`), `0-9`, espaço e `. , ' ( ) / % + & -` | Ficam de fora `º ª ’ – ° ! ? :`. "Forma nº 2" seria recusado; o front da Fase 4 normaliza `’`→`'`, `–`→`-`. Afrouxar depois é uma migration de uma linha |
| P2 | Infinito recusado para **todos** os papéis (CHECK); teto de 1 ano só para `authenticated` (trigger) | Nem o seed nem o admin têm uso para "vigente desde o infinito" |
| P3 | Exatamente +1 ano passa; +1 ano e 1 s é recusado | — |
| P4 | **NBSP passa a ser recusado** (substitui a OQ2 de 2026-12-02) | O teste #46 vai de "aceita" para "recusa": é endurecimento por decisão sua, não afrouxamento |
| P5 | As constraints antigas (`nome_curto_nfc`, `nome_curto_sem_invisiveis`) ficam | Ficam redundantes: derrubar só a de invisíveis já não deixa nada vermelho (vai registrado) |
| N4 | Consequência para a A13 | `<script>alert(1)</script>` e `=HYPERLINK("http://x")` **deixam de poder ser gravados** como nome. Os testes de front da Fase 3+ injetam o valor direto no componente, e a proteção na saída continua obrigatória. `-2+3` ainda passa, então o CSV da Fase 8 continua precisando neutralizar fórmulas |

## 4. Mudança no CLAUDE.md (regra: descrever aqui)

- **Comandos → acesso ao Supabase local:** o comando do túnel passou de `-L 54323 -L 54321 -L 54322` para **só `-L 54323`**, com a
  regra "54321 só enquanto testar o front; 54322 só quando for usar". Motivo: B1.
- **Armadilhas conhecidas:** item novo "Porta 54321 aberta = admin do banco de dev" (pg-meta sem chave, CORS `*`, túnel padrão só
  com a 54323, Fase 3 com SSR e checagem `/pg/query` na nuvem exigindo 401/404).
- Copiado byte a byte para `Claude-Outputs/CLAUDE.md` (`cmp` sem diferença).

## 5. Desvios e o que ficou pendente

- **Não gravei `workflow.tdd_mode` no `.planning/config.json`.** O `--tdd` do GSD faria isso, e o CLAUDE.md pede para não mexer
  nesse arquivo sem pedido. O TDD foi passado direto ao planejador (e o projeto já o exige).
- **Gancho `schema-gate` do GSD neutralizado:** ele mandaria incluir `supabase db push`, que é proibido. No lugar, o portão é local
  (`db reset` + `npm test`), como na Fase 2.
- **Pasta da 2.1 renomeada:** o GSD gerou `02.1-corre-es-...` (o acento quebrou o nome). A pasta estava vazia e virou
  `02.1-correcoes-da-auditoria-010`.
- **Passos opcionais pulados:** mapeador de padrões (a pesquisa e o `02-PATTERNS.md` cobrem os arquivos análogos). O portão de
  cobertura de decisões ficou "skipped" porque só reconhece IDs `D-NN`; o verificador de planos conferiu L1–L4 e P1–P5 à mão.
- **A Fase 2 fechou com 2 avisos do GSD:** `02-VALIDATION.md` ainda em rascunho (`/gsd-validate-phase` não rodou) e sem
  `SECURITY.md` (`/gsd-secure-phase` não rodou; a auditoria de atacante do projeto é o `010`). Você decide se roda.
- **INFO do verificador de planos:** no `02.1-03`, Tarefa 2, um comando usa uma variável de shell definida num passo anterior. O
  executor precisa gravar o hash num caminho fixo. Se você mudar a P1, as contagens fixas dos testes (`plan(92)` etc.) precisam ser
  recontadas.
- **CONCERNS.md** continua listando B3/B5 como abertos (correto até a 2.1 ser executada).
- **Commits:** feitos a seu pedido, pequenos e por assunto, com a suíte verde (`npx supabase db reset && npm test`: pgTAP
  `Files=26, Tests=688, Result: PASS`; Vitest `197 passed`; registro de correção = 0). **Sem push.**

## 6. Riscos e dúvidas

- **N5 (pendente, efeito do ajuste da P1):** com `’` e `'` permitidos (e `–` e `-`), "Pão d'água" e "Pão d’água" passam no índice
  único como dois nomes quase iguais na tela: o B3 reabre só para esses 2 pares. Proposta: índice único sobre
  `lower(translate(nome, '’–', '''-'))`, com teste do ataque e mutação. Alternativa: aceitar o risco (só afeta a própria confeitaria).
  Não entra na execução até você decidir.
- **Colação da nuvem:** a regex foi escrita para não depender dela, mas só foi provada no local (checklist da Fase 3).
- **Proteção da `main` (I3):** enquanto não estiver ligada, qualquer push vai direto para a `main`.

## 7. Comandos para você verificar sozinho

```bash
cd ~/Projetos/MeCusta-Pro
git status --short                                   # só documentação e .planning; nenhum arquivo de código
cmp CLAUDE.md Claude-Outputs/CLAUDE.md && echo IGUAIS
node .claude/gsd-core/bin/gsd-tools.cjs query roadmap.analyze | head -40   # Fase 2 complete; 02.1 com 3 planos
grep -n "Auditoria 010" -A3 Claude-Outputs/DECISOES.md
grep -n "AUTH-0\|APP-0[56]\|SEC-1[12]" .planning/REQUIREMENTS.md
sed -n '/Decisões a confirmar/,/^## /p' .planning/phases/02.1-correcoes-da-auditoria-010/02.1-01-PLAN.md | head -40
grep -c "last_mapped_commit: 46a13da" .planning/codebase/*.md
npx supabase db reset && npm test                    # opcional: repete a suíte (nada de código mudou nesta etapa)
```
