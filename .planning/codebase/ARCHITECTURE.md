---
last_mapped_commit: 30a8ae7599ebda5b9aa5726c5a26521006e17e6e
last_mapped_at: 2026-12-02
---
# Architecture

**Analysis Date:** 2026-12-02

> **Nota de 2026-12-03:** este mapa é de 2026-12-02 (commit `30a8ae7`), anterior às Fases 1.2 e 2, e está defasado.
> O remapeamento completo (`/gsd-map-codebase`) fica para o fechamento da Fase 2. Até lá, só contradições factuais
> foram corrigidas à mão (marcadas com "2026-12-03").

## System Overview

```text
(Fase 3+) navegador ──► Astro SSR (Cloudflare Workers) ──► supabase-js com o JWT da usuária
                                                              │
                               PostgREST (papel authenticated) ─┤
                                                              ▼
              Postgres: tabelas com RLS ──► views security_invoker (cálculos) ──► leitura
                        ▲ constraints, domínios, FKs compostas, triggers (regras de negócio)
```

Hoje só existe a camada do banco (Fase 1 fechada).

## Component Responsibilities

| Componente | Responsabilidade | Onde |
|---|---|---|
| Domínios | validar valor (dinheiro, quantidade, fração, markup, nomes) e recusar NaN | `supabase/migrations/20261202013805_dominios_e_funcoes.sql` |
| Tabelas de negócio (8) | dados por confeitaria, FKs compostas `(confeitaria_id, id)` | migrations `…014003` a `…014223` |
| Trigger `impedir_troca_de_confeitaria` | nenhuma linha muda de confeitaria | `…013805_dominios_e_funcoes.sql` |
| Views de custo (4) | todo cálculo de custo e preço, sem arredondar | `…014227_views_custo.sql` |
| RLS | ligado em toda tabela, ainda sem policies (ninguém acessa) | cada migration de tabela |

## Pattern Overview

**Overall:** "banco como guardião" — toda regra crítica no Postgres; front só exibe e dá conforto.

**Key Characteristics:**
- Multi-tenant por `confeitaria_id` em todas as tabelas de negócio
- Cálculo em views (fonte única), nunca em coluna gravada
- Arquivar em vez de apagar (`arquivado_em`), FKs `RESTRICT` (CASCADE só em partes do pai)

## Layers

- **Domínios/constraints:** garantem valores válidos em todo INSERT/UPDATE
- **Tabelas + FKs compostas:** impedem ligar dados de confeitarias diferentes
- **Triggers:** imutabilidade de `confeitaria_id`
- **Views (`security_invoker = true`):** custos e preços respeitando o RLS de quem consulta
- **(Fase 2) policies + grants mínimos:** quem vê o quê

## Data Flow

### Primary Request Path (cálculo do preço)

1. `ingrediente_preco` → `v_ingrediente_custo_atual` (preço vigente: mais recente com `vigente_desde <= now()`)
2. `receita_ingrediente` × custo → `v_receita_custo` (rendimento por peso = `floor(massa/peso)`; NULL se faltar preço)
3. `custo_fixo` → `v_custo_fixo_unitario` (rateio por produção mensal)
4. `produto` + receita + fixo + markup → `v_produto_preco` (sugerido, lucro, cartão, caixa)

## Key Abstractions

- **Confeitaria (tenant):** dona dos dados; tudo pendura nela
- **Gabarito (planilha v1):** `supabase/seed.sql` reproduz a planilha; `60_gabarito.test.sql` confere os números

## Entry Points

- `npx supabase db reset` — aplica migrations + seed do zero
- `npx supabase test db` — roda a suíte pgTAP

## Architectural Constraints

- Schema só por migration; migration aplicada em produção não se edita
- RLS ligado na mesma migration que cria a tabela
- `service_role` nunca no navegador
- Nome da marca nunca em identificador interno

## Anti-Patterns

### View sem `security_invoker`
**What happens:** a view roda com os direitos do dono e ignora o RLS (demonstrado em `70_acesso.test.sql`: vazou 7 produtos para `anon`).
**Do this instead:** `with (security_invoker = true)` em toda view; meta-teste em `01_estrutura.test.sql`.

### Arredondar no banco
**What happens:** diverge da planilha (4,16 em vez de 4,15).
**Do this instead:** precisão total nas views; arredondar só na tela.

## Error Handling

- Violação de regra = erro do Postgres com nome de constraint legível (ex.: `check_violation`, 23505, 23503, 42501)

## Cross-Cutting Concerns

**Validation:** domínios + CHECK + FKs compostas
**Authentication:** Supabase Auth (policies na Fase 2)
**Security:** grants padrão ainda amplos (auditoria 004, A1/A2/A7) — corrigidos na Etapa C / Fase 2

---

*Architecture analysis: 2026-12-02*
