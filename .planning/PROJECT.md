# MeCusta Pro

> Resumo para o GSD. Fontes completas: `Claude-Outputs/ESCOPO.md` (escopo), `CLAUDE.md` da raiz (regras, prevalecem sobre o GSD),
> `Claude-Outputs/DECISOES.md` (decisões — fonte da verdade). Em caso de divergência, valem esses arquivos.

## What This Is

App web que substitui a planilha de precificação da <CONFEITARIA-PILOTO>: ingredientes, receitas, custos fixos, produtos com preço
sugerido, combos, vendas e meta do mês. Feito para o <USUARIO> (celular e PC), projetado como produto multi-confeitaria, e também
o roteiro de estudo de SQL/Postgres/segurança do Lukas.

## Core Value

Preço sugerido e lucro **iguais aos da planilha v1**, calculados no banco, sem que uma confeitaria jamais veja ou mexa nos dados de outra.

## Business Context

- **Customer**: o <USUARIO> (uma confeitaria); talvez outras confeitarias depois
- **Revenue model**: nenhum no MVP (vitrine/portfólio; pode virar produto)
- **Success metric**: o <USUARIO> usa sem ajuda, no celular, e os números batem com a planilha
- **Strategy notes**: `Claude-Outputs/ESCOPO.md` §1

## Requirements

### Validated

- ✓ Banco da Fase 1: tabelas de cadastro, regras no banco, views de custo, gabarito da planilha — Phase 1 (auditoria 004 validada em 2026-12-02)
- ✓ Isolamento por confeitaria: `membro`, RLS em toda tabela, grants mínimos por coluna, Auth fechado, histórico de preço protegido — Phase 2 (verificada 8/8; auditoria 010 validada em 2026-12-03)
- ✓ Entrada endurecida: `nome_curto` por lista de permitidos, datas sem infinito (`vigente_desde`, `arquivado_em`), teto de 1 ano no preço agendado, nome único com `’`/`'` e `–`/`-` equivalentes — Phase 2.1 (verificada 12/12; auditoria 013 validada em 2026-12-04)

### Active

- [ ] App com login e navegação responsiva no visual do MeCusta (Phase 3)
- [ ] Cadastros, precificação, vendas com snapshot, combos, robustez, polimento (Phases 4–9)

Detalhe e IDs: `.planning/REQUIREMENTS.md`.

### Out of Scope

- Estoque, lista de compras, encomendas, clientes — fora do MVP (manter escopo pequeno)
- Mais de um usuário por confeitaria na tela — modelo já permite; tela depois do MVP
- Pagamentos/assinatura — não é produto ainda
- Outros nichos (salgados, pizza) — só confeitaria no MVP
- Offline completo — PWA do MVP é só instalável

## Context

- Planilha `Planilha_Precificacao_Confeitaria_Venda_v1` (8 abas) é o gabarito; `supabase/seed.sql` a reproduz
- Desenvolvimento no servidor (Supabase CLI em Docker, portas fechadas para a rede, só dados fictícios); produção no
  Supabase Cloud + Cloudflare Workers
- Processo anterior ao GSD: planos/relatórios numerados em `Claude-Outputs/` (001–005), que continuam sendo o material de estudo
- Mapa do código: `.planning/codebase/`

## Constraints

- **Tech stack**: Supabase (Postgres + Auth) local e na nuvem; Astro SSR + Svelte; `supabase-js` com o token da usuária — mesma stack nos dois ambientes
- **Security**: RLS em toda tabela; `service_role` nunca no navegador; regra crítica no banco; defesa em profundidade
- **Processo**: nada de `git commit`/`push`, `db push`, deploy, sudo sem pedido explícito; GSD com `commit_docs: false`
- **Privacidade da rede**: nenhum IP real, interface ou hostname em arquivo versionado
- **Idioma**: tudo em PT-BR; explicar o porquê de cada decisão (o Lukas está aprendendo)

## Key Decisions

**Fonte da verdade: `Claude-Outputs/DECISOES.md`.** Esta tabela só resume as que mais restringem o trabalho futuro.

| Decision | Rationale | Outcome |
|----------|-----------|---------|
| Multi-confeitaria com FKs compostas `(confeitaria_id, id)` | barato agora, caro depois; impede ligação cruzada | ✓ Good (Fase 1) |
| Cálculo em views `security_invoker`, sem arredondar no banco | fonte única; igual à planilha (4,15) | ✓ Good (Fase 1) |
| Arquivar em vez de apagar; nome único só entre ativos | não quebrar histórico | ✓ Good (Fase 2: categoria arquiva; Fase 2.1: `arquivado_em` sem infinito) |
| Preço editável com registro de correções imutável | rastreabilidade sem atrito para a dona | ✓ Good (Fase 2: `ingrediente_preco_correcao`; tela na Fase 4) |
| Venda com snapshot por trigger + idempotência por lote | lucro não muda retroativamente; sem duplicar | — Pending (Fase 6) |
| GSD como motor das fases; CLAUDE.md como fonte das regras | método do Lukas + ferramenta de fases | — Pending (avaliar após a Fase 2) |
| Repo público (AGPL-3.0-only) com `Claude-Outputs/` e `.planning/` versionados; `Claude-Outputs/` público para sempre | vitrine do método com IA; contexto entre estações de trabalho; exige só marcadores | ✓ Decidido (2026-12-02; permanente em 2026-12-03) |

---
*Last updated: 2026-12-04 após o fechamento da Fase 2.1 e a abertura da PR #2 (antes: 2026-12-03, revisão de consistência da documentação)*
