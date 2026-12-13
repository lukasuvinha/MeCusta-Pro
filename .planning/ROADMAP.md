# Roadmap: MeCusta Pro

> **Fonte da verdade das FASES e do PROGRESSO** (desde 2026-12-02, instalação do GSD — ver `Claude-Outputs/006-gsd-instalacao-e-uso.md`).
> `Claude-Outputs/ROADMAP.md` aponta para cá. Decisões: `Claude-Outputs/DECISOES.md`. Regras: `CLAUDE.md` da raiz.
> Cada fase segue o ciclo do CLAUDE.md global: discutir → planejar → executar → verificar → auditar.
> Nenhuma fase fecha com teste falhando nem com achado CRÍTICO/ALTO aberto na auditoria.

## Overview

Transformar a planilha de precificação da <CONFEITARIA-PILOTO> em um app web multi-confeitaria (Supabase + Astro SSR + Svelte
na Cloudflare). As Fases 0–2 são só banco (e o próprio roteiro de estudo de SQL/Postgres do Lukas); a Fase 3 entrega o
esqueleto do app e o primeiro deploy; as Fases 4–8 entregam os módulos da planilha; a Fase 9 é o polimento visual.
Numeração igual à do roadmap original (0–9). A Etapa C (correções da auditoria 004) entrou como fase 1.1 e foi **absorvida pela Fase 2** em 2026-12-02 (mesmas tabelas; evita retrabalho).

## Phases

**Phase Numbering:**
- Integer phases (0–9): fases do roadmap original
- Decimal phases (1.1): inserções urgentes (marcadas com INSERTED)

- [x] **Phase 0: Planejamento** - ESCOPO, CLAUDE.md, DECISOES, ROADMAP
- [x] **Phase 1: Fundação do banco** - (verificada: auditoria 004 validada pelo Lukas em 2026-12-02) migrations, domínios, FKs compostas, RLS ligado, views de custo, seed = planilha v1, 193 testes pgTAP
- [x] ~~**Phase 1.1: Correções da auditoria 004 (INSERTED)**~~ - **absorvida pela Phase 2** em 2026-12-02 (A1–A10 corrigidos lá; A11 → Fase 3; A12 observar; A13 → Fase 3+/8)
- [x] **Phase 1.2: Licença, contribuição, testes de integração e CI (INSERTED)** - (mesclada na `main` pelo PR #1) repo público: AGPL-3.0-only, CONTRIBUTING (CLA pendente), integração pgTAP + HTTP, `npm test`, CI
- [x] **Phase 2: Multi-confeitaria e segurança** - (9/9 planos; verificada `02-VERIFICATION.md` 8/8; auditoria 010 validada pelo Lukas em 2026-12-03, B3/B5 → 2.1, B1/B2/B4 → 3) inclui as correções A1–A10 da auditoria 004; `membro`, policies, grants mínimos, Auth fechado, ataques A × B com usuárias reais (completed 2026-12-03)
- [x] **Phase 02.1: Correções da auditoria 010: nome_curto por lista de permitidos e vigente_desde com teto (INSERTED)** - B3 + B5 da auditoria 010; plano aprovado em 2026-12-03 (P1 com ajuste) e N5 aprovada (Tarefa 3 do plano 01) (completed 2026-12-04)
- [ ] **Phase 3: Esqueleto do app + 1º deploy** - tokens.css, Astro SSR + Cloudflare + `@supabase/ssr`, login/logout, navegação de 4 destinos, deploy
- [ ] **Phase 3.1: Correções da auditoria 019 (INSERTED)** - F1, F2, F3, F4, F8, F10, F12, F13; plano aprovado em 2026-12-05; executa ANTES do 03-09
- [ ] **Phase 3.2: Passkey opcional (INSERTED)** - depois do 03-09 (o `rp_id` é o domínio, Q6); era a 3.1 até 2026-12-05
- [ ] **Phase 4: Cadastros** - telas de ingredientes (histórico e correção de preço), receitas e composição
- [ ] **Phase 5: Custos e precificação** - custos fixos, configurações, produtos com sugerido/praticado/cartão/caixa
- [ ] **Phase 6: Vendas e painel** - venda com snapshot por trigger e idempotência por lote; lista do mês; painel com meta
- [ ] **Phase 7: Combos** - combos sem limite de itens; economia do cliente; desconto por quantidade
- [ ] **Phase 8: Robustez** - CSV seguro, PWA instalável, `pg_dump` agendado, Playwright nos fluxos principais
- [ ] **Phase 9: Polimento visual** - Material You completo, animações, estados vazios, onboarding

## Phase Details

### Phase 0: Planejamento
**Goal**: Escopo, regras, decisões e roadmap escritos e aprovados
**Depends on**: Nothing (first phase)
**Requirements**: (nenhum requisito de produto)
**Estudo do Lukas**: —
**Success Criteria** (what must be TRUE):
  1. ESCOPO, CLAUDE.md, DECISOES e ROADMAP existem e foram aprovados pelo Lukas
**Plans**: concluída fora do GSD (2026-12-01)

### Phase 1: Fundação do banco
**Goal**: Banco com todas as tabelas de cadastro, regras no próprio banco e os números da planilha v1 conferidos por teste
**Depends on**: Phase 0
**Requirements**: DB-01, DB-02, DB-03, DB-04, DB-05, DB-06, DB-07
**Estudo do Lukas**: CREATE TABLE, tipos, PK/FK, constraints, N:N, views, JOIN, GROUP BY, agregações
**Success Criteria** (what must be TRUE):
  1. `npx supabase db reset` do zero sem erro e `npx supabase test db` 193/193
  2. Os 6 produtos da planilha v1 batem com `round(x, 2)` (inclusive 4,15 e não 4,16)
  3. Toda tabela com RLS ligado e toda view com `security_invoker` (meta-testes)
  4. `anon`/`authenticated` não leem nem gravam nada (sem policies)
**Plans**: concluída fora do GSD (2026-12-02) — plano `Claude-Outputs/001-fase1-plano.md`, relatório `004-fase1-etapa-b.md`,
auditoria `004-auditoria-fase1.md` (**validada pelo Lukas em 2026-12-02**), firewall `002-t0-ambiente-e-firewall.md`

### Phase 1.1: Correções da auditoria 004 (INSERTED) — ABSORVIDA PELA PHASE 2
**Status**: não existe mais como fase separada (decisão do Lukas, 2026-12-02; ver `Claude-Outputs/DECISOES.md`).
**Motivo**: A1–A10 mexem nas mesmas tabelas, grants e policies que a Fase 2 cria (D1–D7, D13); corrigir antes seria
fazer o trabalho duas vezes. Destino de cada achado:
  - A1–A10 → Phase 2 (teste do ataque escrito antes, como era o critério desta fase)
  - A11 (seed na produção) → checklist de deploy da Phase 3 (nunca `--include-seed`)
  - A12 (custo das views) → só observar (`.planning/codebase/CONCERNS.md`)
  - A13 (`<script>` e fórmula nos nomes) → proteção na saída: Phase 3+ (sem `set:html`/`{@html}`) e CSV na Phase 8;
    os testes de front usam exatamente os nomes do achado
**Requirements**: SEC-AUD-01 → movido para a Phase 2

### Phase 01.2: Licença, contribuição, testes de integração e CI (INSERTED)

**Goal**: Repositório público com licença, regra de contribuição, testes de integração atravessando camadas e CI verde a cada push
**Depends on**: Phase 1
**Requirements**: — (infraestrutura do projeto; não altera requisitos do produto)
**Success Criteria** (what must be TRUE):
  1. `LICENSE` AGPL-3.0 oficial; `package.json` `AGPL-3.0-only`; README explica a licença e a contribuição
  2. `65_integracao.test.sql` prova preço → receita → produto → preço sugerido e arquivamento sem quebrar cálculo
  3. Vitest + supabase-js (HTTP real) prova que anon e authenticated sem vínculo não leem nem escrevem nada
  4. `npm test` roda pgTAP + Vitest; CI roda tudo + audit + gitleaks + licenças, com actions fixadas por SHA
**Plans**: 1 plan

Plans:
- [x] 01.2-01-PLAN.md — licença, contribuição, integração, CI (T0–T10)

### Phase 2: Multi-confeitaria e segurança
**Goal**: Cada dona vê e mexe só na própria confeitaria; visitante não vê nada; cadastro fechado
**Depends on**: Phase 1 (a 1.1 foi absorvida aqui)
**Requirements**: SEC-AUD-01, SEC-01, SEC-02, SEC-03, SEC-04, SEC-05, SEC-06, SEC-07, SEC-08, SEC-09, SEC-10
**Estudo do Lukas**: RLS, policies, roles, `auth.uid()`, grants por coluna, `SECURITY DEFINER`, segurança no banco
**Success Criteria** (what must be TRUE):
  1. Os 15 casos de abuso do plano 005 (seção 4) têm teste passando, com usuárias reais Ana (A), Bia (B) e Caio (sem vínculo)
  2. Meta-testes: toda tabela com policy de SELECT `to authenticated`; nenhuma policy para `public`/`anon`; `anon` sem privilégios;
     `authenticated` sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN
  3. Gabarito da planilha confere lido como a Ana
  4. Correção de preço grava registro imutável (D5); categoria arquivável (D4)
  5. `enable_signup = false`, senha 12 (teto 72 bytes), GraphQL desligado
  6. Achados A1–A10 da auditoria 004 fechados, cada um com teste do ataque que fica vermelho com o furo aberto
  7. Roteiro escrito para conferir os grants (A1/A2/A7) no Supabase Cloud antes do 1º deploy (execução na Fase 3)
  8. Ao fechar: `/gsd-map-codebase` atualiza `.planning/codebase/` (defasado desde a Fase 1.2)
**Plans**: 9/9 plans complete (ondas 1–9, todas sequenciais: um só banco local) — entrada = `Claude-Outputs/005-fase2-plano.md`
(aprovado em 2026-12-02, tarefas T1–T9 + T4b + T5b); contexto em
`.planning/phases/02-multi-confeitaria-e-seguranca/02-CONTEXT.md`

Plans:
**Wave 1**
- [x] 02-01-PLAN.md — tracer: `membro` + policies de `ingrediente` + helpers de teste; isolamento A×B provado ponta a ponta (A3, A6, A10)

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 02-02-PLAN.md — grants mínimos: visitante sem nada, sem TRUNCATE/MAINTAIN, objetos futuros fechados (A1, A2, A7, A8)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 02-03-PLAN.md — categoria arquivável (D4) e confeitaria só lida/ajustada pela dona, sem criar nem apagar (D3, A4)

**Wave 4** *(blocked on Wave 3 completion)*
- [x] 02-04-PLAN.md — policies de preço, categoria, receita e composição; ligação cruzada recusada

**Wave 5** *(blocked on Wave 4 completion)*
- [x] 02-05-PLAN.md — policies de custo fixo e produto; meta-testes de policies/grants; isolamento em toda relação

**Wave 6** *(blocked on Wave 5 completion)*
- [x] 02-06-PLAN.md — `vigente_desde` limitado (D6) e registro imutável de correção de preço com view de impacto (D5, A5)

**Wave 7** *(blocked on Wave 6 completion)*
- [x] 02-07-PLAN.md — nomes em NFC sem invisíveis (D13, A9) e config: cadastro fechado, senha 12, GraphQL fora (D8, D9, D14)

**Wave 8** *(blocked on Wave 7 completion)*
- [x] 02-08-PLAN.md — gabarito conferido como a Ana e roteiro somente leitura de grants para a nuvem (Fase 3)

**Wave 9** *(blocked on Wave 8 completion)*
- [x] 02-09-PLAN.md — [BLOCKING] verificação completa local, relatório 010 e auditoria de atacante 010

### Phase 02.1: Correções da auditoria 010: nome_curto por lista de permitidos e vigente_desde com teto (INSERTED)

**Goal:** Fechar os achados B3 e B5 da auditoria 010 no banco: nome só com caracteres permitidos e data de preço sem infinito nem futuro absurdo
**Requirements**: SEC-11, SEC-12
**Depends on:** Phase 2
**Estudo do Lukas**: `ALTER DOMAIN ... ADD CONSTRAINT`, expressão regular no Postgres, lista de permitidos x lista de proibidos, `infinity` em `date`, trigger INVOKER por papel
**Success Criteria** (what must be TRUE):
  1. (B3) `nome_curto` aceita só a lista de PERMITIDOS (sem emoji); todos os caracteres aceitos na auditoria 010 (U+00A0, U+034F, U+061C, U+1680, U+115F, U+1160, U+17B4, U+17B5, U+180E, U+2003, U+2007, U+200A, U+205F, U+3000, U+FFA0, U+FE00, U+FE0F, U+E0001, U+E0020, U+E007F, U+1D159, `о` cirílico) e espaços duplos são recusados por teste que falhou antes da migration
  2. (B5) `vigente_desde` recusa `infinity`/`-infinity` para qualquer papel e, para `authenticated`, data mais de 1 ano à frente; o ataque `'infinity'` e `'294276-01-01'` da auditoria vira teste vermelho antes da migration
  3. Seed (planilha v1) continua válido sob as regras novas; `npx supabase db reset` sem erro; `npm test` verde
  4. Cada teste de ataque validado por mutação (regra removida → teste vermelho → `db reset`)
  5. Só migrations novas (nenhuma migration existente editada)
**Plans:** 4/4 plans complete (ondas 1–4, sequenciais: um só banco local) — **aprovados pelo Lukas em 2026-12-03** (P1 com ajuste: `º ª ’ – ! ? :` permitidos); N5 aprovada em 2026-12-03 (Tarefa 3 do plano 01)

Plans:
**Wave 1**
- [x] 02.1-01-PLAN.md — B3 (tracer, TDD): lista de permitidos + sem espaço duplo no `nome_curto`; B5 (TDD): `vigente_desde` finito (CHECK) e teto de 1 ano para `authenticated`; mutações M1–M7

**Wave 2** *(blocked on Wave 1 completion)*
- [x] 02.1-02-PLAN.md — [BLOCKING] portão local (`db reset` + `npm test`, sem `db push`) e registro em DECISOES, ROADMAP e CLAUDE.md (+ espelho)

**Wave 3** *(blocked on Wave 2 completion)*
- [x] 02.1-03-PLAN.md — relatório `012`, STATUS e auditoria de atacante `013` (sem corrigir)

**Wave 4** *(depois da validação da 013 e da revisão de código, 2026-12-04)*
- [x] 02.1-04-PLAN.md — C1 (TDD): `arquivado_em` sem infinito nas 4 tabelas (M10–M13); WR-01, IN-01 a IN-03; C2 no checklist da Fase 3; relatório `014`

### Phase 3: Esqueleto do app + 1º deploy
**Goal**: App no ar com login/logout e a navegação de 4 destinos, no visual do MeCusta
**Depends on**: Phase 2
**Requirements**: APP-01, APP-02, APP-03, APP-04, APP-05, APP-06, AUTH-01, AUTH-02, AUTH-03, AUTH-04, AUTH-05, AUTH-06, AUTH-07, AUTH-08
**Estudo do Lukas**: sessão e cookies, SSR, variáveis de ambiente, deploy, limite de tentativas (janela deslizante), CAPTCHA, e-mail transacional
**Success Criteria** (what must be TRUE):
  1. `src/styles/tokens.css` gerado de `Claude-Outputs/design-system/tokens.json` (claro/escuro) com fontes hospedadas no app
  2. Dona faz login e logout; sessão não sobrevive ao logout; cookie não legível por JavaScript
  3. Layout responsivo (barra < 600 px, trilho 600–1199, menu ≥ 1200) testado em 390 e 1366 px, claro e escuro
  4. Deploy na Cloudflare apontando para o Supabase Cloud (`db push` e `wrangler deploy` só com pedido explícito)
  5. Checklist de deploy: nunca `db push --include-seed` (A11); grants conferidos no Cloud com o roteiro da Fase 2 antes do 1º `db push`
     **(C2 da auditoria 013)** e, antes do 1º `db push`, locale e encoding do banco da nuvem conferidos (só leitura):
     `select datctype, datcollate from pg_database where datname = current_database()`, `show server_encoding` (tem de ser
     `UTF8`) e `select lower('PÃO D’ÁGUA')`, que tem de dar `pão d’água`. Em locale `C` o `lower()` só baixa ASCII e o nome único
     (`lower(translate(nome, ...))`) deixaria `Pão` e `PÃO` coexistirem: se der isso, parar e decidir antes do deploy
  6. Nenhum `set:html`/`{@html}` com dado da usuária; teste de front com `<script>alert(1)</script>` e `=HYPERLINK("http://x")` injetados no componente (props) ou gravados num campo `texto_longo` (observações), porque o `nome_curto` os recusa desde a Fase 2.1 (`nome_curto_permitidos`); a proteção na saída continua obrigatória (A13)
  7. **(B1)** O front fala com o Supabase só pelo servidor (SSR); o navegador nunca chama a API do Supabase. Checklist de deploy:
     `/pg/query` e `/pg/tables` chamados **na nuvem sem chave** respondem 401 ou 404
  8. **(B2, requisito)** Proteção de login no servidor, testável no local e na nuvem: contadores de falha por e-mail **e** por IP
     (janela deslizante, no Postgres); a partir de 4 falhas, Turnstile obrigatório (chaves de teste no local e no CI); atraso
     progressivo por conta com teto de 10 min, **nunca** bloqueio permanente; "Esqueci minha senha" sempre funciona durante a pausa;
     e-mail de aviso à dona ao atingir o limite; login certo zera os contadores; rate limit da Cloudflare na rota de login +
     limites nativos do Auth. MFA TOTP opcional, depois. Teste de logins errados **na nuvem só com pedido do Lukas**
  9. **(B2)** Recuperação de senha e SMTP funcionando (e-mail real só na nuvem; local pelo Mailpit, religado com motivo D14)
  10. **(B4)** `jwt_expiry = 900` com renovação da sessão no servidor; token de antes do logout para de valer em até 15 min
  11. **(pedido de 2026-12-04)** MFA TOTP opcional; quem ativa só lê e grava dados com sessão `aal2` (policy restritiva no banco)
**Plans**: 8/9 plans executed (ondas 1–9, sequenciais; 03-09 pendente de Q5 e Q6) — plano aprovado pelo Lukas em 2026-12-04
(`Claude-Outputs/017-fase3-plano.md`, decisões Q1–Q11)

Plans:
- [x] 03-01-PLAN.md — Astro 7 + Cloudflare + Svelte no workerd; marca.ts; tokens.css gerado com teste de contraste; fontes; Playwright no CI
- [x] 03-02-PLAN.md — sessão no servidor com cookie HttpOnly, middleware getClaims, /entrar e /sair, cabeçalhos, CSRF (B1, B4)
- [x] 03-03-PLAN.md — migration tentativa_login (interno) + funções de contagem, com ataques e mutação (B2)
- [x] 03-04-PLAN.md — login com contadores, Turnstile, espera e rate limit; CAPTCHA nativo do Auth (B2, Q1)
- [x] 03-05-PLAN.md — esqueci a senha, redefinição pelo servidor, Mailpit e aviso à dona (B2)
- [x] 03-06-PLAN.md — MFA TOTP opcional com aal2 exigido no banco por policy restritiva (AUTH-08)
- [x] 03-07-PLAN.md — navegação de 4 destinos, tema, capturas 390/768/1366 claro e escuro, axe, XSS na saída (A13)
- [x] 03-08-PLAN.md — [BLOCKING] verificação local, relatório 018 e auditoria de atacante 019 (entregues em 2026-12-05; a 019 foi validada pelo Lukas no mesmo dia: correções na Fase 3.1)
- [ ] 03-09-PLAN.md — checklist de deploy (C2, A11, grants, B1 na nuvem), deploy guiado e documentação; da auditoria 019: F5 (WAF em `/auth/v1/otp` e `/auth/v1/signup`), F6 (limites de MFA na nuvem), F14 (Turnstile real e limites do Auth); da 3.1: segredo da prova no Vault da nuvem + secret do Worker, piso de tempo remedido, `require_current_password` no painel. **Executa depois da 3.1**

### Phase 3.1: Correções da auditoria 019 (INSERTED)
**Goal**: Fechar no local os achados da 019 aprovados pelo Lukas: F1 (prova de origem + teto global), F2 (reserva com lock), F3 (chave ASCII), F4 (tempo mínimo), F8 (alertas por hora), F10 (2º fator pelo claim `aal`), F12 (senha proibida e vazada), F13 (senha atual na troca)
**Depends on**: Phase 3 até o 03-08 (executa antes do 03-09)
**Requirements**: AUTH-01, AUTH-03, AUTH-04, AUTH-05, AUTH-08
**Success Criteria**: cada comando de reprodução da 019 para esses achados vira teste, fica vermelho antes e verde depois, com mutação; auditoria 022 sem achado novo aberto sem decisão do Lukas
**Plans**: 10/11 plans executed (07 a 11: correções da 022, plano `Claude-Outputs/023-...` aprovado em 2026-12-11) — plano aprovado pelo Lukas em 2026-12-05 (`03.1-CONTEXT.md`, P1 a P10)

Plans:
- [x] 03.1-01-PLAN.md — registro das decisões; F1: prova de origem no Vault + teto global de linhas
- [x] 03.1-02-PLAN.md — F2: reserva da tentativa com lock; F3: chave do contador só ASCII
- [x] 03.1-03-PLAN.md — F4: tempo mínimo nas falhas; F8: alertas por hora (inclui o alerta de teto global)
- [x] 03.1-04-PLAN.md — F10: `mfa_pendente()` no lugar da dica do cookie
- [x] 03.1-05-PLAN.md — F12: senhas proibidas e vazadas; F13: senha atual na troca
- [x] 03.1-06-PLAN.md — [BLOCKING] verificação, relatório 021 e auditoria de atacante 022
- [x] 03.1-07 — A1/A2 da 022: desfazer a reserva no `captcha_failed` (plano no `023`)
- [x] 03.1-08 — A1/A4: teto em dois níveis (login nunca 503 pelo teto; teto duro 300 000 = 88 MB) e alerta de teto sempre
- [x] 03.1-09 — A1/A3: limite por IP em níveis (/64, /56, /48, IPv4 /24) nas 3 rotas
- [x] 03.1-10 — A3/A5/D8: contador da senha atual, código de reautenticação (sessão > 24 h), signOut global na recuperação
- [ ] 03.1-11 — [BLOCKING] verificação, relatório 024 e auditoria de atacante 025

### Phase 3.2: Passkey opcional (INSERTED)
**Goal**: Passkey opcional (Q10), depois do 03-09, porque o `rp_id` é o domínio
**Depends on**: 03-09
**Plans**: a planejar

### Phase 4: Cadastros
**Goal**: Dona cadastra ingredientes (com histórico e correção de preço), receitas e composição pelo celular e pelo PC
**Depends on**: Phase 3
**Requirements**: CAD-01, CAD-02, CAD-03, CAD-04
**Estudo do Lukas**: formulários, validação em camadas, INSERT/UPDATE
**Success Criteria** (what must be TRUE):
  1. Criar nome que já existe arquivado oferece restaurar; restaurar com conflito é recusado com mensagem clara
  2. Corrigir preço mostra o impacto ("muda o custo de X receitas e Y produtos") e pode ser desfeito por 30 dias
  3. Receita com ingrediente sem preço aparece sinalizada, sem custo inventado
  4. Campos de nome: a tela troca NBSP (U+00A0) por espaço comum antes de enviar, além de NFC, trim e colapsar espaços seguidos;
     o erro 23514 do domínio `nome_curto` (lista de permitidos da Fase 2.1) vira mensagem clara (DECISOES, 2026-12-03)
**Plans**: TBD

### Phase 5: Custos e precificação
**Goal**: Dona vê custo, preço sugerido, lucro, markup real, preço no cartão e caixa de cada produto
**Depends on**: Phase 4
**Requirements**: PRC-01, PRC-02, PRC-03
**Estudo do Lukas**: views no front, formatação BR
**Success Criteria** (what must be TRUE):
  1. Os números na tela batem com a planilha v1 (formatação R$ 1.234,56 · 3,5%)
  2. Configurações da confeitaria (markup, taxa, produção, meta) editáveis e refletidas nos preços
**Plans**: TBD

### Phase 6: Vendas e painel
**Goal**: Dona lança as vendas do dia em lote e acompanha a meta do mês
**Depends on**: Phase 5
**Requirements**: VEN-01, VEN-02, VEN-03, VEN-04
**Estudo do Lukas**: triggers, transações, idempotência, datas/fuso
**Success Criteria** (what must be TRUE):
  1. Venda grava snapshot de preço/custo/taxa por trigger; mudar o preço depois não altera vendas antigas
  2. Lote gravado em transação única com uma chave de idempotência por lote (duplo toque não duplica)
  3. Painel do mês com faturamento, lucro e meta, no fuso `America/Sao_Paulo`
**Plans**: TBD

### Phase 7: Combos
**Goal**: Combos com quantos produtos a dona quiser, mostrando a economia do cliente
**Depends on**: Phase 6
**Requirements**: CMB-01, CMB-02
**Estudo do Lukas**: modelagem N:N 2, cálculos agregados
**Success Criteria** (what must be TRUE):
  1. Combo sem limite de itens, com preço e economia calculados por view
  2. Desconto por quantidade conforme a decisão pendente da Fase 7
**Plans**: TBD

### Phase 8: Robustez
**Goal**: Dados exportáveis e com backup; app instalável; fluxos principais cobertos por e2e
**Depends on**: Phase 7
**Requirements**: ROB-01, ROB-02, ROB-03, ROB-04
**Estudo do Lukas**: backup/restore, cron, e2e
**Success Criteria** (what must be TRUE):
  1. CSV exportado neutraliza fórmulas (`=`, `+`, `-`, `@`), testado com `=HYPERLINK("http://x")` e `<script>alert(1)</script>` injetados direto no gerador do CSV (o `nome_curto` os recusa desde a Fase 2.1) e com nomes válidos que começam por `+` ou `-`, como `-2+3` (A13)
  2. `pg_dump` agendado no servidor e restore testado
  3. PWA instalável; Playwright nos fluxos principais
**Plans**: TBD

### Phase 9: Polimento visual
**Goal**: Visual completo do MeCusta, com animações, estados vazios e onboarding, sem perder acessibilidade
**Depends on**: Phase 8
**Requirements**: VIS-01, VIS-02
**Estudo do Lukas**: design e acessibilidade
**Success Criteria** (what must be TRUE):
  1. Contraste AA nos dois temas e foco visível em todo controle
  2. Estados vazios e onboarding em todas as telas
**Plans**: TBD

Depois da Fase 9: auditoria final do MVP ("aja como atacante" no sistema inteiro + revisão manual da lógica de negócio).

## Progress

**Execution Order:**
Phases execute in numeric order: 0 → 1 → 1.2 → 2 → 2.1 → 3 (até o 03-08) → 3.1 → 03-09 → 3.2 (1.1 absorvida pela 2) → 4 → 5 → 6 → 7 → 8 → 9

| Phase | Plans Complete | Status | Completed |
|-------|----------------|--------|-----------|
| 0. Planejamento | 1/1 | Complete | 2026-12-01 |
| 1. Fundação do banco | 1/1 | Complete | 2026-12-02 (auditoria validada) |
| 1.1. Correções da auditoria 004 | - | Absorbed into Phase 2 | 2026-12-02 |
| 1.2. Licença, contribuição, integração, CI | 1/1 | Complete | 2026-12-02 (PR #1) |
| 2. Multi-confeitaria e segurança | 9/9 | Complete    | 2026-12-03 |
| 2.1. Correções da auditoria 010 (INSERTED) | 4/4 | Complete    | 2026-12-04 |
| 3. Esqueleto do app + 1º deploy | 8/9 | In Progress | - |
| 3.1. Correções da auditoria 019 (INSERTED) | 10/11 | In Progress | - |
| 3.2. Passkey opcional (INSERTED) | 0/TBD | Not started | - |
| 4. Cadastros | 0/TBD | Not started | - |
| 5. Custos e precificação | 0/TBD | Not started | - |
| 6. Vendas e painel | 0/TBD | Not started | - |
| 7. Combos | 0/TBD | Not started | - |
| 8. Robustez | 0/TBD | Not started | - |
| 9. Polimento visual | 0/TBD | Not started | - |

## Depois do MVP (sem compromisso)
- Mais de um usuário por confeitaria (ajudante com permissão limitada).
- Cadastro aberto com onboarding (criar a confeitaria no primeiro login).
- Embalagens como itens com custo próprio.
- Lucro médio ponderado pelas vendas.
- Importar a planilha existente.
- Integração com o cardápio digital (produtos e preços vindos daqui).
