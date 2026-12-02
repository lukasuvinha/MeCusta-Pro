# STATUS

**Atualizado:** 2026-12-01

- **Fase atual:** 1 — Fundação do banco · plano aprovado (D1–D12; D8 alterada pelo Lukas)
- **Em andamento:** T0 — firewall do Supabase local **v2 proposta, NÃO instalada** (cópia oficial em
  `infra/dev/servidor/`; motivo da v2 em `002-t0-ambiente-e-firewall.md`, seção 6)
- **Bloqueio:** instalar e testar a regra (precisa de sudo, feito pelo Lukas) — inclusive restart do tailscaled.
  Enquanto isso o Supabase local fica **parado** (portas abertas na rede sem a regra).
- **Já adiantado da Etapa B:** pesquisa de boas práticas de pgTAP (ver relatório 003 quando sair).
- **Próximo passo:** com a regra testada → T1 (migrations) → seed → testes → auditoria → aprendizado → relatório 003
- **Documentos:** `CLAUDE.md` (raiz); `ESCOPO.md`, `ROADMAP.md`, `DECISOES.md`, `STATUS.md` em `Claude-Outputs/`
