# 016 — Revisão da documentação para a PR #2

**Data:** 2026-12-04 · **PR:** [#2](https://github.com/lukasuvinha/MeCusta-Pro/pull/2) · corrige e completa o `015`

## 1. Resumo

Depois do push do `015`, você perguntou se toda a documentação estava atualizada e definiu a regra: **PR sobe com a documentação
atualizada**. Não estava. O `015` tinha atualizado só o relatório e o STATUS. Estavam velhos:
- o mapa do código (`.planning/codebase/`, gerado antes da Fase 2.1);
- o `PROJECT.md` (Fase 2 "aguardando validação");
- o `README.md` (estado genérico);
- o `STATE.md` (sem a PR #2).

Também havia um caractere invisível colado no `02.1-VERIFICATION.md`. Tudo foi corrigido, e a regra virou norma no CLAUDE.md, no
DECISOES e na memória do Claude Code. Nenhum código mudou: pgTAP `Files=27, Tests=800, PASS` e Vitest 213, reconferidos pelo agente
do mapa.

## 2. O que foi feito (o que foi conferido, arquivo por arquivo)

| Arquivo | Estava | Ficou |
|---|---|---|
| `.planning/codebase/` (7 arquivos) | `last_mapped_commit` `46a13da`: 19 migrations, 26 arquivos pgTAP, B3/B5 "a corrigir" | `b99b66a`: 23 migrations, 27 arquivos, 800/213; B3/B5/N5/C1 e revisão como resolvidos; C2 e resíduos em aberto; armadilhas novas. Atualização incremental feita por um agente e conferida por mim (invisíveis, IP, e-mail) |
| `.planning/PROJECT.md` | Fase 2 "aguarda a validação da auditoria 010"; decisões de arquivar e de registro de correção "Pending" | Fases 2 e 2.1 em "Validated"; as duas decisões como "Good" |
| `.planning/STATE.md` | sem a PR #2; "Resume" pedia push | PR #2 citada; "Resume": merge, depois Fase 3 numa branch nova |
| `README.md` | "A fundação do banco está pronta" | estado atual (isolamento por RLS, entrada endurecida) e a prática de **testes de ataque validados por mutação** + integração pela API real |
| `CLAUDE.md` + espelho (`cmp` idênticos) | — | regra "PR sobe com a documentação atualizada" (Regras específicas) e 3 armadilhas: UPDATE/DELETE com `WHERE` também passam pelo SELECT (M17); caractere invisível nunca colado (e como conferir); limpeza de teste com `limpar()` |
| `Claude-Outputs/DECISOES.md` | — | PR #2 aberta (merge com você) e a regra nova, com o motivo |
| `02.1-VERIFICATION.md` | 2 caracteres U+2003 colados (escritos pelo verificador) | texto `\u2003`; `verification.status` continua `passed` |
| `Claude-Outputs/STATUS.md` | — | este relatório e a revisão |
| Sem mudança, conferidos | `REQUIREMENTS.md` (atualizado no fechamento da fase), `.planning/ROADMAP.md`, `Claude-Outputs/ROADMAP.md` (só aponta), `CONTRIBUTING.md`, `ESCOPO.md` (descreve o escopo, não o estado) | — |

**O que mudou no CLAUDE.md:** na seção "Regras específicas deste projeto", a regra da PR. Em "Armadilhas conhecidas", as três
armadilhas acima. O motivo: são lições da Fase 2.1 que valem para as próximas fases, e a regra da PR foi pedido seu.

## 3. Testes

Não houve teste novo: só documentação mudou. A busca automática de fato velho ("aguarda a validação", "e50cb77", "ainda não rodou")
nos documentos de estado saiu vazia, e a busca por invisíveis está limpa, fora o `004`.

## 4. Decisões tomadas e dúvidas

- **O `004-auditoria-fase1.md` continua com invisíveis colados**, porque relatório antigo não se reescreve. Ele está listado nos
  resíduos do `CONCERNS.md`. Se você preferir limpar, é uma exceção que só você autoriza.
- **O `015` não foi reescrito.** Ele dizia que o push estava pendente; você rodou o push depois, e este relatório registra a
  correção.

## 5. Riscos e pendências

- **Push deste commit:** pela regra nova, a PR precisa dele antes do merge. Se a permissão automática barrar o push de novo,
  rode `! git push origin fase-2/multi-confeitaria`.
- A descrição da PR cita os relatórios até o `014`; ela é atualizada junto com este push para citar o `015` e o `016`.
- O merge e a proteção da `main` continuam com você.

## 6. Conceito para estudar: documentação como parte da "definição de pronto"

Um documento que descreve o estado do projeto (STATUS, mapa do código, README) envelhece a cada commit. Se só o código passa por
revisão, o documento fica dizendo algo falso, e ele é a primeira coisa que alguém lê no repositório público. Por isso a regra
coloca a documentação na **definição de pronto** da PR, como o CI verde.

O truque prático é ter fontes de verdade únicas:
- o STATE do GSD para a posição;
- o DECISOES para o porquê;
- o mapa com `last_mapped_commit`, que mostra de que commit ele fala.

Os outros documentos só apontam para elas. Assim, conferir "está velho?" vira comparar um hash, não reler tudo.

## 7. Comandos para conferir

```bash
head -8 .planning/codebase/STACK.md | grep last_mapped_commit
git diff --stat b99b66a..HEAD
cmp CLAUDE.md Claude-Outputs/CLAUDE.md && echo espelho-ok
grep -rnP '[\x{00A0}\x{00AD}\x{2000}-\x{200F}\x{2028}-\x{202F}\x{2060}-\x{206F}\x{FEFF}]' .planning/ README.md CLAUDE.md Claude-Outputs/ | grep -v 004-auditoria || echo limpo
gh pr view 2
```
