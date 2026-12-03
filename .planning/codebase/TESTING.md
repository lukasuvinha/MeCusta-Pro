---
last_mapped_commit: 30a8ae7599ebda5b9aa5726c5a26521006e17e6e
last_mapped_at: 2026-12-02
---
# Testing Patterns

**Analysis Date:** 2026-12-02

> **Nota de 2026-12-03:** este mapa é de 2026-12-02 (commit `30a8ae7`), anterior às Fases 1.2 e 2, e está defasado.
> O remapeamento completo (`/gsd-map-codebase`) fica para o fechamento da Fase 2. Até lá, só contradições factuais
> foram corrigidas à mão (marcadas com "2026-12-03").

## Test Framework

**Runner:** pgTAP via `npx supabase test db` (pg_prove em container)
**Assertion Library:** pgTAP (`ok`, `is`, `throws_ok`, `lives_ok`, `results_eq`, `tables_are`, `views_are`…)

**Run Commands:**
```bash
npx supabase db reset     # migrations + seed do zero
npx supabase test db      # esperado em 2026-12-03: 26 arquivos, 688 asserções, PASS (era Files=10, Tests=193)
npm test                  # pgTAP + Vitest (Vitest em 2026-12-03: 4 arquivos, 197 testes)
```

## Test File Organization

**Location:** `supabase/tests/database/`
**Naming:** `NN_assunto.test.sql`

| Arquivo | Testes | Foco |
|---|---|---|
| `00_dominios` | 30 | domínios (negativo, zero, NaN, Infinity, gigante, texto) |
| `01_estrutura` | 8 | meta-testes no catálogo (RLS em toda tabela, invoker em toda view…) |
| `10_confeitaria` … `14_produto` | 12/24/29/9/16 | entradas ruins + integridade por tabela |
| `50_views` | 18 | bordas dos cálculos |
| `60_gabarito` | 13 | números da planilha v1 com `round(x, 2)` |
| `70_acesso` | 34 | `anon`/`authenticated` sem acesso; demo de view sem invoker |

## Test Structure

```sql
begin;
create extension if not exists pgtap;
select plan(N);
-- testes
select * from finish();
rollback;   -- nada persiste
```

## Mocking

- Troca de papel: `set local role anon|authenticated` + `set local request.jwt.claims = '{"sub": "...", "role": "authenticated"}'`
- (Fase 2) helpers próprios em `supabase/tests/database/000-setup.sql`: `tests.criar_usuaria`, `tests.autenticar_como`, `tests.sair`

## Fixtures and Factories

- `supabase/seed.sql`: Confeitaria A (`…00a`, planilha v1) e B (`…00b`, isolamento; tem "Ovo" com o mesmo nome)

## Coverage

- Sem métrica automática; critério = todo caso de abuso do `CLAUDE.md` com teste + meta-testes de estrutura

## Test Types

- Caminho feliz, entradas ruins, ataque/regra de negócio (os três em toda feature, regra global)
- Vitest instalado na Fase 1.2 (`tests/integracao/`, `tests/unidade/`; 2026-12-03); Playwright ainda não (Fase 6)

## Common Patterns

- Erro esperado: `select throws_ok($$ ... $$, '23514')`
- "0 linhas afetadas" sob RLS: `with x as (update ... returning 1) select count(*)` comparado a 0
- Mutação manual para provar que um meta-teste falha de verdade antes de confiar nele

---

*Testing analysis: 2026-12-02*
