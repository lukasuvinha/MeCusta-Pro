# ROADMAP — MeCusta Pro

> Cada fase segue o ciclo do CLAUDE.md global: **discutir → planejar → executar → verificar → auditar**.
> Nenhuma fase fecha com teste falhando nem com achado CRÍTICO/ALTO aberto na auditoria.
> Escopo completo: `ESCOPO.md`.

| # | Fase | Entrega | Estudo do Lukas |
|---|---|---|---|
| 0 | Planejamento | ESCOPO, CLAUDE.md, DECISOES, ROADMAP | ✅ concluída em 2026-12-01 |
| 1 | Fundação do banco | `supabase init` no servidor; migrations das tabelas de cadastro (confeitaria, ingrediente + preço, categoria, receita, composição, custo fixo, produto); constraints; views de custo e preço; `seed.sql` = planilha v1; testes pgTAP do gabarito e das constraints | CREATE TABLE, tipos, PK/FK, constraints, N:N, views, JOIN, GROUP BY, agregações |
| 2 | Multi-confeitaria e segurança | `membro`; RLS em todas as tabelas; FKs compostas; `security_invoker` nas views; Auth com cadastro fechado; testes de ataque A × B | RLS, policies, roles, `auth.uid()`, segurança no banco |
| 3 | Esqueleto do app + 1º deploy | Astro SSR + adaptador Cloudflare + `@supabase/ssr`; login/logout; layout responsivo Material You básico; deploy na Cloudflare apontando para o Supabase Cloud (`db push`) | Sessão e cookies, SSR, variáveis de ambiente, deploy |
| 4 | Cadastros | Telas de ingredientes (com histórico de preço), receitas e composição | Formulários, validação em camadas, INSERT/UPDATE |
| 5 | Custos e precificação | Custos fixos, configurações da confeitaria, produtos com sugerido/praticado/cartão/caixa e cores de status | Views no front, formatação BR |
| 6 | Vendas e painel | Registro de venda com snapshot por trigger e idempotência; lista do mês; painel com meta | Triggers, transações, idempotência, datas/fuso |
| 7 | Combos | Combos sem limite de itens; economia do cliente; desconto por quantidade | Modelagem N:N 2, cálculos agregados |
| 8 | Robustez | Exportação CSV (com proteção contra injeção de fórmula); PWA instalável; `pg_dump` agendado no servidor; Playwright nos fluxos principais | Backup/restore, cron, e2e |
| 9 | Polimento visual | Material You completo, animações, estados vazios, onboarding | Design e acessibilidade |
| — | Auditoria final do MVP | "Aja como atacante" no sistema inteiro + revisão manual da lógica de negócio | Pentest básico |

## Depois do MVP (sem compromisso)
- Mais de um usuário por confeitaria (ajudante com permissão limitada).
- Cadastro aberto com onboarding (criar a confeitaria no primeiro login).
- Embalagens como itens com custo próprio.
- Lucro médio ponderado pelas vendas.
- Importar a planilha existente.
- Integração com o cardápio digital (produtos e preços vindos daqui).
