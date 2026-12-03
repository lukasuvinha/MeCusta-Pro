# Requirements: MeCusta Pro

**Defined:** 2026-12-02 (derivados de `Claude-Outputs/ESCOPO.md`, `ROADMAP` original e plano 005)
**Core Value:** Preço sugerido e lucro iguais aos da planilha v1, calculados no banco, com isolamento total entre confeitarias.

## v1 Requirements

### Banco (Fase 1)

- [x] **DB-01**: Tabelas de cadastro (confeitaria, ingrediente + preço, categoria, receita, composição, custo fixo, produto) por migration
- [x] **DB-02**: Domínios e constraints recusam valores absurdos (negativo, zero, NaN, gigante, texto vazio/longo/controle)
- [x] **DB-03**: FKs compostas impedem ligar dados de confeitarias diferentes; `confeitaria_id` imutável
- [x] **DB-04**: Views de custo e preço com `security_invoker`, sem arredondamento
- [x] **DB-05**: Seed = planilha v1; os números batem com `round(x, 2)`
- [x] **DB-06**: RLS ligado em toda tabela; `anon`/`authenticated` sem acesso enquanto não houver policies
- [x] **DB-07**: Portas do Supabase local fechadas para a rede; acesso só por túnel SSH

### Correções da auditoria (absorvidas pela Fase 2 em 2026-12-02)

- [x] **SEC-AUD-01**: Achados aprovados da auditoria 004 corrigidos, com teste do ataque escrito antes

### Segurança e multi-confeitaria (Fase 2)

- [x] **SEC-01**: Dona lê e altera só dados da própria confeitaria (IDOR, mover dado e ligação cruzada recusados)
- [x] **SEC-02**: Ninguém cria vínculo em `membro` nem `confeitaria` pelo app (só o admin)
- [x] **SEC-03**: Usuária sem vínculo e visitante não veem nada
- [x] **SEC-04**: Grants mínimos (anon sem nada; sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN; colunas protegidas)
- [x] **SEC-05**: Correção de preço permitida e registrada em registro imutável, com view de impacto
- [x] **SEC-06**: Arquivar em vez de apagar, com nome único só entre ativos, inclusive em `categoria`
- [x] **SEC-07**: `vigente_desde` sem retroagir mais de 1 dia
- [x] **SEC-08**: Nomes em NFC e sem caracteres invisíveis
- [x] **SEC-09**: Cadastro fechado, senha 12 (teto 72 bytes), GraphQL desligado, serviços sem uso desligados
- [x] **SEC-10**: Views e gabarito corretos lidos como a dona (RLS não quebra os JOINs)

### App (Fase 3)

- [ ] **APP-01**: Tokens do design system em `src/styles/tokens.css` (claro/escuro) e fontes hospedadas
- [ ] **APP-02**: Login/logout com Supabase Auth; sessão revogada no logout; cookie HttpOnly
- [ ] **APP-03**: Navegação de 4 destinos responsiva (barra / trilho / menu lateral)
- [ ] **APP-04**: Deploy na Cloudflare + Supabase Cloud (só com pedido explícito)

### Cadastros (Fase 4)

- [ ] **CAD-01**: Ingredientes com histórico de preço e correção com aviso de impacto e desfazer por 30 dias
- [ ] **CAD-02**: Receitas (rendimento informado ou por peso) e composição
- [ ] **CAD-03**: Restaurar item arquivado ao recriar nome; conflito recusado com mensagem clara
- [ ] **CAD-04**: Validação em camadas (front = conforto, banco = garantia)

### Precificação (Fase 5)

- [ ] **PRC-01**: Custos fixos e configurações da confeitaria
- [ ] **PRC-02**: Produto com sugerido, praticado, lucro, markup real, cartão e caixa
- [ ] **PRC-03**: Formatação brasileira em toda a interface

### Vendas e painel (Fase 6)

- [ ] **VEN-01**: Venda com snapshot de preço/custo/taxa por trigger
- [ ] **VEN-02**: Lote de vendas em transação única com idempotência por lote
- [ ] **VEN-03**: Lista de vendas do mês
- [ ] **VEN-04**: Painel do mês com meta, no fuso de São Paulo

### Combos (Fase 7)

- [ ] **CMB-01**: Combos sem limite de itens com economia do cliente
- [ ] **CMB-02**: Desconto por quantidade (escopo decidido na Fase 7)

### Robustez (Fase 8)

- [ ] **ROB-01**: Exportação CSV protegida contra injeção de fórmula
- [ ] **ROB-02**: PWA instalável
- [ ] **ROB-03**: `pg_dump` agendado no servidor com restore testado
- [ ] **ROB-04**: Playwright nos fluxos principais

### Visual (Fase 9)

- [ ] **VIS-01**: Visual completo do MeCusta com contraste AA e foco visível
- [ ] **VIS-02**: Animações, estados vazios e onboarding

## v2 Requirements

- **POS-01**: Ajudante com permissão limitada
- **POS-02**: Cadastro aberto com onboarding
- **POS-03**: Embalagem como item com custo próprio
- **POS-04**: Importar a planilha existente

## Out of Scope

| Feature | Reason |
|---------|--------|
| Estoque, encomendas, clientes | fora do MVP; manter escopo pequeno |
| Pagamentos e assinatura | não é produto ainda |
| Offline completo | PWA do MVP é só instalável |

## Traceability

| Requirement | Phase | Status |
|-------------|-------|--------|
| DB-01 … DB-07 | Phase 1 | Complete (auditoria validada em 2026-12-02) |
| SEC-AUD-01 | Phase 2 (era 1.1) | Complete |
| SEC-01 … SEC-10 | Phase 2 | Pending (implementados localmente nos planos 02-01 a 02-09; viram Complete quando a fase fechar, após a validação da auditoria 010) |
| APP-01 … APP-04 | Phase 3 | Pending |
| CAD-01 … CAD-04 | Phase 4 | Pending |
| PRC-01 … PRC-03 | Phase 5 | Pending |
| VEN-01 … VEN-04 | Phase 6 | Pending |
| CMB-01 … CMB-02 | Phase 7 | Pending |
| ROB-01 … ROB-04 | Phase 8 | Pending |
| VIS-01 … VIS-02 | Phase 9 | Pending |

**Coverage:**
- v1 requirements: 41 total
- Mapped to phases: 41
- Unmapped: 0

---
*Requirements defined: 2026-12-02*
*Last updated: 2026-12-02 after instalação do GSD*
