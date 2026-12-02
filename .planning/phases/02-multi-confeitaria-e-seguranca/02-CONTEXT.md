# Phase 2: Multi-confeitaria e segurança - Context

**Gathered:** 2026-12-02
**Status:** Ready for planning (decisões fechadas; começa só depois da Phase 1.1)

<domain>
## Phase Boundary

Transformar o banco "fechado para todos" da Fase 1 em "cada dona vê e mexe só na própria confeitaria": tabela `membro`,
policies de RLS em todas as tabelas, grants mínimos, Auth com cadastro fechado, registro imutável de correções de preço,
arquivamento de categoria e uma suíte de ataques A × B com usuárias reais no pgTAP.
**Fora desta fase:** telas, login no front, cookies/sessão (Fase 3), vendas (Fase 6).

</domain>

<decisions>
## Implementation Decisions

**Fonte da verdade:** `Claude-Outputs/005-fase2-plano.md` (seções 0 e 3) e `Claude-Outputs/DECISOES.md` ("Decisões da Fase 2").
Os IDs abaixo são os do plano 005. Todas estão **travadas** (aprovadas pelo Lukas em 2026-12-02).

### Acesso e policies
- **D1:** policies com subconsulta direta em `membro` + `(select auth.uid())`; **sem `SECURITY DEFINER`**.
- **D2:** `membro` criado só pelo admin; nenhuma policy de INSERT/UPDATE/DELETE em `membro` para `authenticated`.
- **D3:** dona só faz SELECT e UPDATE da própria `confeitaria` (sem INSERT/DELETE).
- **D10:** `membro.papel text not null check (papel in ('dona'))`.
- **D11:** usuária pode estar em N confeitarias (PK `(confeitaria_id, user_id)`).

### Dados e integridade
- **D4:** arquivar em vez de apagar; nome único (sem diferenciar maiúsculas) só entre não arquivados em `ingrediente`, `receita`,
  `produto` e `categoria`. `categoria` ganha `arquivado_em` + índice parcial (T4b). DELETE só em `receita_ingrediente` e `custo_fixo`.
  *A confirmar com o Lukas:* `categoria` sem DELETE.
- **D5:** preço editável (`qtd_embalagem`, `preco_embalagem`); cada UPDATE grava por trigger em `ingrediente_preco_correcao`
  (antigo, novo, `auth.uid()`, `now()`); registro imutável para todos (UPDATE/DELETE/TRUNCATE recusados); view de impacto
  `v_ingrediente_impacto` (`security_invoker`). Vendas não mudam (snapshot, Fase 6). *A confirmar na T5b:* FK do registro com RESTRICT.
- **D6:** `vigente_desde` futuro livre; passado até 1 dia; trigger só para `authenticated`.
- **D13:** `nome_curto` em NFC e sem caracteres invisíveis (U+200B–U+200F, U+2028–U+202F, U+2060–U+206F, U+FEFF).
- **D16:** só migrations novas; nada da Fase 1 é editado.

### Grants e configuração
- **D7:** revoke de tudo para `anon` (+ default privileges); `authenticated` sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN;
  UPDATE por coluna (`id`, `confeitaria_id`, `criado_em` nunca); INSERT sem `id`/`criado_em`.
- **D8:** `enable_signup = false`.
- **D9:** senha mínima 12, `password_requirements = ""`, `secure_password_change = true`; teto real 72 bytes (bcrypt, medido).
- **D14:** tirar `graphql_public` de `[api] schemas`; nenhuma porta/API sem uso ligada (comentar o motivo de cada serviço ligado).

### Testes
- **D12:** helpers próprios em `supabase/tests/database/000-setup.sql` (`tests.criar_usuaria`, `tests.autenticar_como`, `tests.sair`).
- **D15:** ataques em pgTAP nesta fase; teste HTTP de ponta a ponta na Fase 3.

### Claude's Discretion
- Nomes exatos de policies, índices e funções auxiliares de teste (seguindo as convenções de `.planning/codebase/CONVENTIONS.md`).
- Ordem interna das tarefas, desde que cada uma termine com `db reset` + `test db` verdes.

</decisions>

<specifics>
## Specific Ideas

- Usuárias de teste: **Ana** (dona da A), **Bia** (dona da B), **Caio** (logado, sem vínculo) e o visitante (`anon`).
- 15 casos de abuso, um teste cada: ver `005-fase2-plano.md` seção 4.
- Tarefas T1–T9 + T4b + T5b: ver `005-fase2-plano.md` seção 5. Critérios de pronto: seção 6.
- `70_acesso.test.sql` muda de expectativa: manter o cenário antigo (sem vínculo não vê nada) e **acrescentar** o novo.

</specifics>

<canonical_refs>
## Canonical References

**Downstream agents MUST read these before planning or implementing.**

### Plano e decisões
- `Claude-Outputs/005-fase2-plano.md` — plano aprovado: decisões, 15 casos de abuso, tarefas, critérios, riscos
- `Claude-Outputs/DECISOES.md` — "Decisões da Fase 2" (D4, D5, D9, D14 ajustadas) e decisões da Fase 1
- `Claude-Outputs/004-auditoria-fase1.md` — achados A1–A13 que esta fase fecha (A1–A7, A9, A10)

### Regras
- `CLAUDE.md` (raiz) — regras de acesso, casos de abuso, operações proibidas. **Prevalece sobre o GSD.**
- `Claude-Outputs/ESCOPO.md` §5 (modelo de dados) e §6 (segurança)

### Código existente
- `supabase/migrations/` — schema da Fase 1 (não editar; D16)
- `supabase/tests/database/70_acesso.test.sql` — cenário de acesso atual

</canonical_refs>

<code_context>
## Existing Code Insights

### Reusable Assets
- Trigger `public.impedir_troca_de_confeitaria()` — já cobre "mover linha" (caso 2)
- FKs compostas `(confeitaria_id, id)` — já cobrem ligação cruzada (caso 3)
- Padrão de teste `set local role` + `request.jwt.claims` em `70_acesso.test.sql`

### Established Patterns
- Uma migration por assunto, comentada em português com os conceitos
- Meta-testes no catálogo (`01_estrutura.test.sql`) para regras "toda tabela/toda view"

### Integration Points
- `auth.users` (Supabase Auth) ↔ `membro.user_id`
- `supabase/config.toml` `[auth]` e `[api]`

</code_context>

<deferred>
## Deferred Ideas

- Confirmação de e-mail e SMTP de produção — Fase 3
- Teste HTTP com JWT real — Fase 3 (Vitest)
- Papel "ajudante" — depois do MVP
- Desfazer correção de preço pela tela (30 dias) e aviso de impacto na tela — Fase 4

</deferred>

---

*Phase: 02-multi-confeitaria-e-seguranca*
*Context gathered: 2026-12-02 a partir do plano 005 aprovado*
