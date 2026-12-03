---
last_mapped_commit: 30a8ae7599ebda5b9aa5726c5a26521006e17e6e
last_mapped_at: 2026-12-02
---
# Coding Conventions

**Analysis Date:** 2026-12-02

> **Nota de 2026-12-03:** este mapa é de 2026-12-02 (commit `30a8ae7`), anterior às Fases 1.2 e 2, e está defasado.
> O remapeamento completo (`/gsd-map-codebase`) fica para o fechamento da Fase 2. Até lá, só contradições factuais
> foram corrigidas à mão (marcadas com "2026-12-03").

> Regras completas: `CLAUDE.md` da raiz e `~/.claude/CLAUDE.md`. Em conflito, vale o `CLAUDE.md`.

## Naming Patterns

- Tabelas, colunas, funções: `snake_case`, português, singular (`custo_fixo`, `vigente_desde`)
- PK `id uuid default gen_random_uuid()`; tenant `confeitaria_id uuid not null`
- Datas: `criado_em timestamptz default now()`, `arquivado_em timestamptz null`
- Constraints e índices sempre nomeados (o nome aparece na mensagem de erro)

## Code Style

- SQL legível em vez de SQL esperto; uma migration por assunto
- Funções de trigger com `set search_path = ''` e nomes qualificados (`public.x`)
- Views com `with (security_invoker = true)` e sem `round()`

## Import Organization

Não se aplica (ainda sem código de aplicação).

## Error Handling

- O banco recusa com erro; nada de "corrigir em silêncio". Ex.: trocar `confeitaria_id` → `check_violation`

## Logging

Não se aplica.

## Comments

- **Sempre em português, explicando o porquê** e o conceito de banco por trás (o projeto é material de estudo)
- Cabeçalho de cada migration lista os conceitos usados

## Function Design

- Regra crítica no banco (constraint, trigger, view); validação no front é só conforto
- Nada de `SECURITY DEFINER` sem necessidade comprovada (auditoria 004, A8)

## Module Design

- Domínios reutilizáveis (`dinheiro`, `quantidade`, `fracao`, `markup`, `nome_curto`, `texto_longo`)
- FK composta `(confeitaria_id, x_id)` → exige `unique (confeitaria_id, id)` na tabela referenciada

## Process Conventions (do projeto)

- TDD: teste primeiro quando fizer sentido; suíte inteira ao fim de cada tarefa
- Teste que falha por bug real: corrigir o código, nunca o teste
- Nada de `git commit`/`push`, `db push`, deploy sem pedido explícito (GSD com `commit_docs: false`)
- Nenhum IP real, interface ou hostname da rede de casa em arquivo versionado (usar marcadores)

---

*Convention analysis: 2026-12-02*
