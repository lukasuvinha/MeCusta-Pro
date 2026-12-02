# STATUS

**Atualizado:** 2026-12-01

- **Fase atual:** 1 — Fundação do banco · plano aprovado (D1–D12; D8 alterada pelo Lukas)
- **Em andamento:** T0 — firewall do Supabase local **v2 proposta, NÃO instalada** (conferido 2026-12-01: serviço inexistente). Oficial: `infra/dev/servidor/` (README com instalar/testar)
- **Bloqueio:** instalar e testar a regra (precisa de sudo, feito pelo Lukas) — inclusive restart do tailscaled.
  Enquanto isso o Supabase local fica **parado** (portas abertas na rede sem a regra).
- **Já adiantado da Etapa B:** pesquisa de boas práticas de pgTAP (ver relatório 003 quando sair).
- **Próximo passo:** com a regra testada → T1 (migrations) → seed → testes → auditoria → aprendizado → relatório 003
- **Documentos:** `CLAUDE.md` (raiz); `ESCOPO.md`, `ROADMAP.md`, `DECISOES.md`, `STATUS.md` em `Claude-Outputs/`
- **Repositório:** privado por enquanto; `Claude-Outputs/` versionado até abrir (ver DECISOES)
