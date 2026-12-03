---
last_mapped_commit: 30a8ae7599ebda5b9aa5726c5a26521006e17e6e
last_mapped_at: 2026-12-02
---
# Codebase Concerns

**Analysis Date:** 2026-12-02

> **Nota de 2026-12-03:** este mapa é de 2026-12-02 (commit `30a8ae7`), anterior às Fases 1.2 e 2, e está defasado.
> O remapeamento completo (`/gsd-map-codebase`) fica para o fechamento da Fase 2. Até lá, só contradições factuais
> foram corrigidas à mão (marcadas com "2026-12-03").

> Fonte detalhada: `Claude-Outputs/004-auditoria-fase1.md` (A1–A13). Correções: Etapa C (auditoria) e Fase 2.

## Tech Debt

- **Grants padrão do Supabase** dão `arwdDxtm` a `anon`/`authenticated` em toda tabela; hoje só a falta de policy segura o acesso.
  Fix: D7 da Fase 2 (revoke + privilégio por coluna).
- **`categoria`** sem `arquivado_em` e com nome único em todas as linhas — diverge de D4. Fix: T4b da Fase 2.
- **Supabase CLI** fixo em 3.2.0 (há 3.5.0). Reavaliar na Fase 3.

## Known Bugs

Nenhum conhecido; 193/193 testes passando em 2026-12-02. Em 2026-12-03: pgTAP 688/688 (26 arquivos) e Vitest 197/197.

## Security Considerations

- **A1 (ALTA):** `TRUNCATE` como `anon` esvazia tabela de todas as confeitarias (RLS não se aplica a TRUNCATE). Não alcançável pela API REST hoje.
- **A2 (ALTA):** `anon` tem DML em todas as tabelas.
- **A3 (CRÍTICA, desenho):** se a usuária puder inserir em `membro`, toma outra confeitaria. Fix: D2.
- **A5 (MÉDIA):** histórico de preço mutável sem registro. Fix: D5 (registro de correções imutável).
- **A9 (BAIXA):** caracteres invisíveis/NFD burlam o nome único. Fix: D13.
- **`config.toml`:** `enable_signup = true`, senha mínima 6, GraphQL ligado, Mailpit ligado sem uso — D8, D9, D14.
- **Histórico do git:** limpo em 2026-12-02 (`Claude-Outputs/007`)  e publicado por force push no mesmo repo (`008`); risco residual aceito (DECISOES).
- **Firewall do servidor:** restart do Docker e Studio pelo túnel ainda não testados.

## Performance Bottlenecks

- **A12 (auditoria 004) — só observar** (decisão do Lukas, 2026-12-02): views recalculam custo a cada consulta, sem limite de volume por
  confeitaria. Irrelevante no volume do <USUARIO> (dezenas de itens; PostgREST já corta em `max_rows = 1000`). Reavaliar
  com `explain analyze` se virar produto com muitas confeitarias ou centenas de itens.

## Fragile Areas

- `v_receita_custo`: custo vira NULL se um ingrediente não tem preço — a tela precisa tratar (`qtd_ingredientes_sem_preco`).
- `70_acesso.test.sql`: muda de expectativa na Fase 2 (dona com vínculo passa a ver os próprios dados) — manter o cenário antigo e acrescentar o novo.

## Scaling Limits

- Plano Free do Supabase (pausa por inatividade; uso semanal evita).

## Dependencies at Risk

- GSD (`@opengsd/gsd-core` 1.24.0) pede Node ≥ 24 e npm ≥ 10; o servidor tem Node 22 e npm 9.2 (funciona hoje, sem garantia).

## Missing Critical Features

- `membro`, policies, Auth fechado (Fase 2); front inteiro (Fase 3+).

## Test Coverage Gaps

- Nada pela API HTTP com JWT real (fica para a Fase 3, D15).

---

*Concerns audit: 2026-12-02*
