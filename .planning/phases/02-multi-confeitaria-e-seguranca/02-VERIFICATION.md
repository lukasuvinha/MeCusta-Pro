---
phase: 02-multi-confeitaria-e-seguranca
verified: 2026-12-03T20:12:49Z
status: passed
score: 8/8 must-haves verified (7 verificados no código e na suíte + 1 por override, o critério 8, em andamento)
covered_files:
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-01-PLAN.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-01-SUMMARY.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-02-PLAN.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-02-SUMMARY.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-03-PLAN.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-03-SUMMARY.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-04-PLAN.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-04-SUMMARY.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-05-PLAN.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-05-SUMMARY.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-06-PLAN.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-06-SUMMARY.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-07-PLAN.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-07-SUMMARY.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-08-PLAN.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-08-SUMMARY.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-09-PLAN.md
  - .planning/phases/02-multi-confeitaria-e-seguranca/02-09-SUMMARY.md
  - infra/producao/conferir-grants-nuvem.sql
  - supabase/config.toml
  - supabase/migrations/20261203134702_membro.sql
  - supabase/migrations/20261203134706_policies_ingrediente.sql
  - supabase/migrations/20261203141925_grants_base.sql
  - supabase/migrations/20261203144801_categoria_arquivamento.sql
  - supabase/migrations/20261203145122_policies_confeitaria.sql
  - supabase/migrations/20261203150241_policies_ingrediente_preco.sql
  - supabase/migrations/20261203150827_policies_receitas.sql
  - supabase/migrations/20261203151720_policies_custo_fixo.sql
  - supabase/migrations/20261203151724_policies_produto.sql
  - supabase/migrations/20261203153101_vigente_desde_regra.sql
  - supabase/migrations/20261203153536_ingrediente_preco_correcao.sql
  - supabase/migrations/20261203154407_nome_curto_unicode.sql
  - supabase/tests/database/000-setup.sql
  - supabase/tests/database/00_dominios.test.sql
  - supabase/tests/database/01_estrutura.test.sql
  - supabase/tests/database/15_membro.test.sql
  - supabase/tests/database/16_ingrediente_preco_correcao.test.sql
  - supabase/tests/database/17_categoria_arquivamento.test.sql
  - supabase/tests/database/18_vigente_desde.test.sql
  - supabase/tests/database/66_gabarito_como_ana.test.sql
  - supabase/tests/database/70_acesso.test.sql
  - supabase/tests/database/71_grants.test.sql
  - supabase/tests/database/72_policies.test.sql
  - supabase/tests/database/73_ataque_ingrediente.test.sql
  - supabase/tests/database/74_ataque_confeitaria.test.sql
  - supabase/tests/database/75_ataque_ingrediente_preco.test.sql
  - supabase/tests/database/76_ataque_receitas.test.sql
  - supabase/tests/database/77_ataque_custos_e_produtos.test.sql
  - supabase/tests/database/78_ataque_isolamento.test.sql
  - supabase/tests/database/79_ataque_historico.test.sql
  - tests/integracao/acesso-logado.test.ts
  - tests/integracao/acesso-sem-vinculo.test.ts
  - tests/integracao/configuracao.test.ts
covered_digest: "v4:sha256:63d7f3a466163114621c75f9c46c8c4519588480cce7ba687d9e876d194601a7"
behavior_unverified: 0
overrides_applied: 1
overrides:
  - must_have: "Ao fechar: /gsd-map-codebase atualiza .planning/codebase/ (defasado desde a Fase 1.2)"
    reason: "Passo de fechamento executado pelo orquestrador logo depois desta verificação (decisão do Lukas de 2026-12-03, repassada pelo orquestrador). No momento da verificação o mapeamento estava em andamento: 5 dos 7 arquivos de .planning/codebase/ já aparecem modificados na árvore de trabalho (ARCHITECTURE, CONCERNS, CONVENTIONS, INTEGRATIONS, STACK), STRUCTURE e TESTING ainda não. Não é código da fase e não muda nenhuma regra de segurança; o resultado final do mapeamento não foi conferido por este verificador. ATUALIZAÇÃO do orquestrador (2026-12-03, após esta verificação): /gsd-map-codebase concluído; os 7 documentos de .planning/codebase/ reescritos pelos 4 mapeadores (ARCHITECTURE 240, CONCERNS 304, CONVENTIONS 195, INTEGRATIONS 138, STACK 117, STRUCTURE 220, TESTING 357 linhas), carimbados com last_mapped_commit 46a13da (stamp-codebase-map) e varridos sem segredos nem IPs."
    accepted_by: "Lukas (pediu o /gsd-map-codebase antes de planejar a 2.1, em 2026-12-03; repassado pelo orquestrador)"
    accepted_at: "2026-12-03T20:12:49Z"
deferred:
  - truth: "Auditoria 010, B3 (BAIXA): nome único ainda driblável por invisíveis e espaços fora da lista da D13"
    addressed_in: "Phase 02.1"
    evidence: "ROADMAP Phase 02.1, critério 1: '(B3) nome_curto aceita só a lista de PERMITIDOS ...'"
  - truth: "Auditoria 010, B5 (BAIXA): vigente_desde aceita 'infinity' e datas absurdas"
    addressed_in: "Phase 02.1"
    evidence: "ROADMAP Phase 02.1, critério 2: '(B5) vigente_desde recusa infinity/-infinity ...'"
  - truth: "Auditoria 010, B1 (MÉDIA, só dev): /pg/* do stack local alcançável sem chave por quem chega à porta da API"
    addressed_in: "Phase 3"
    evidence: "ROADMAP Phase 3, critério 7: '(B1) O front fala com o Supabase só pelo servidor (SSR) ...'"
  - truth: "Auditoria 010, B2 (MÉDIA, a confirmar na nuvem): sem limite de tentativas de login observado"
    addressed_in: "Phase 3"
    evidence: "ROADMAP Phase 3, critérios 8 e 9: '(B2, requisito) Proteção de login no servidor ...'"
  - truth: "Auditoria 010, B4 (BAIXA): token de acesso vale até 1 h depois do logout"
    addressed_in: "Phase 3"
    evidence: "ROADMAP Phase 3, critério 10: '(B4) jwt_expiry = 900 com renovação da sessão no servidor ...'"
  - truth: "Critério 7 (execução): rodar o roteiro de grants no Supabase Cloud"
    addressed_in: "Phase 3"
    evidence: "ROADMAP Phase 3, critério 5: 'grants conferidos no Cloud com o roteiro da Fase 2 antes do 1º db push'"
---

# Phase 2: Multi-confeitaria e segurança — Relatório de verificação

**Objetivo da fase:** Cada dona vê e mexe só na própria confeitaria; visitante não vê nada; cadastro fechado
**Verificado em:** 2026-12-03T20:12:49Z (17:12, horário de Brasília)
**Status:** passed
**Reverificação:** Não, verificação inicial (não havia 02-VERIFICATION.md)

Método: de trás para frente (goal-backward). Os SUMMARYs 02-01 a 02-09 foram lidos só como pista; cada critério foi
conferido no código (migrations, testes, config) e no banco local. Além de rodar a suíte inteira uma vez, este verificador
**abriu de novo, de forma independente, os furos de A1 a A10** (e mais 6) e viu o teste correspondente ficar vermelho. Cada
furo foi aberto dentro de uma transação que termina em `rollback`, então nada ficou no banco (conferido no fim: 0 policies
"furo" e 0 linhas no registro de correções).

## Suíte inteira (números reais desta verificação)

Comandos: `npx supabase db reset` (local) e depois `npm test`, uma única vez.

| Camada | Resultado |
| ------ | --------- |
| pgTAP (`npx supabase test db`) | `Files=26, Tests=688`, `Result: PASS` (soma dos `plan()` dos 26 arquivos = 688) |
| Vitest (`vitest run`) | `Test Files 4 passed (4)`, `Tests 197 passed (197)` |
| Saída do `npm test` | exit 0 |
| Testes pulados (`skip`/`todo`/`.only`) | nenhum (grep em `tests/` e `supabase/tests/`) |
| `select count(*) from public.ingrediente_preco_correcao` depois do `npm test` | **0** (armadilha do CLAUDE.md respeitada) |

## Atingimento do objetivo

### Critérios de sucesso do ROADMAP (o contrato)

| # | Critério | Status | Evidência |
| - | -------- | ------ | --------- |
| 1 | Os 15 casos de abuso do plano 005 (seção 4) têm teste passando, com usuárias reais Ana (A), Bia (B) e Caio (sem vínculo) | ✓ VERIFIED | Usuárias criadas em `auth.users` por `tests.criar_usuaria` e autenticadas por JWT (`tests.autenticar_como`) no pgTAP; no Vitest, login de verdade pelo Auth local. Mapa caso → arquivo na tabela "Casos de abuso" abaixo. Todos os arquivos passam (688/688 e 197/197). |
| 2 | Meta-testes: toda tabela com policy de SELECT `to authenticated`; nenhuma policy para `public`/`anon`; `anon` sem privilégios; `authenticated` sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN | ✓ VERIFIED | `71_grants` (24) e `72_policies` (17) consultam o catálogo. Mutações independentes: `grant truncate` → 71 #3 e #11 vermelhos; `grant maintain` → 71 #3 e #14; `grant select ... to anon` → 71 #2 e #17; policy `to public` → 72 #4, #7, #8. |
| 3 | Gabarito da planilha confere lido como a Ana | ✓ VERIFIED | `66_gabarito_como_ana` (29) usa exatamente os mesmos valores do `60_gabarito` (conjunto de números idêntico, conferido por grep). Mutação independente: view `v_ingrediente_custo_atual` com `security_invoker = false` → 66 #16, #21, #23, #28 vermelhos. As 5 views estão com `security_invoker=true` no catálogo. |
| 4 | Correção de preço grava registro imutável (D5); categoria arquivável (D4) | ✓ VERIFIED | Migration `ingrediente_preco_correcao`: trigger AFTER `SECURITY DEFINER` no schema `interno` (sem EXECUTE da API, `search_path = ''`), triggers de imutabilidade de linha e de TRUNCATE, view `v_ingrediente_impacto` com `security_invoker`. `categoria.arquivado_em` + índice parcial `categoria_nome_unico_ativo`. Mutações: derrubar o trigger de imutabilidade → 16 #8, #15, #16, #18, #19...; dar INSERT no registro → 79 #2, #3, #8, #17, #20; dar DELETE em categoria → 76 #20, #42, #80. |
| 5 | `enable_signup = false`, senha 12 (teto 72 bytes), GraphQL desligado | ✓ VERIFIED | `supabase/config.toml`: `enable_signup = false`, `minimum_password_length = 12`, `password_requirements = ""`, `secure_password_change = true`, `[api] schemas = ["public"]`. `configuracao.test.ts` (12 testes, HTTP real) passou: `/auth/v1/settings` com `disable_signup = true`, signUp anon recusado, 11 caracteres recusada, 12 aceita, 73 bytes recusada, 72 aceita, 37 "é" (74 bytes) recusada, `/graphql/v1` não responde 200, todo `enabled = true` com motivo `Ligado (D14)`. |
| 6 | Achados A1–A10 da auditoria 004 fechados, cada um com teste do ataque que fica vermelho com o furo aberto | ✓ VERIFIED | Reproduzido por este verificador (não só lido no SUMMARY): ver tabela "Mutações independentes". Os 10 achados ficaram vermelhos com o furo aberto e verdes sem ele. |
| 7 | Roteiro escrito para conferir os grants (A1/A2/A7) no Supabase Cloud antes do 1º deploy (execução na Fase 3) | ✓ VERIFIED | `infra/producao/conferir-grants-nuvem.sql` (267 linhas), em `begin transaction read only`, sem nenhum DML/DDL fora de comentário. Rodado contra o banco **local** (só leitura): `RESULTADO_PARTE1|OK` e 25 verificações `|OK`, `RESULTADO_GERAL|OK`. A execução na nuvem é da Fase 3 (critério 5 dela). Nada foi rodado na nuvem. |
| 8 | Ao fechar: `/gsd-map-codebase` atualiza `.planning/codebase/` | PASSED (override) | Pendente, em andamento: executado pelo orquestrador logo após esta verificação (decisão do Lukas, 2026-12-03). No momento da verificação, 5 dos 7 arquivos de `.planning/codebase/` já estavam modificados na árvore de trabalho. Resultado final não conferido aqui. **Atualização do orquestrador:** concluído depois desta verificação (7/7 documentos, carimbo `46a13da`, sem segredos). |

**Placar:** 8/8 (7 verificados + 1 por override); 0 presentes sem comportamento provado.

### Requisitos (REQUIREMENTS.md)

| Requisito | Descrição | Status | Evidência |
| --------- | --------- | ------ | --------- |
| SEC-AUD-01 | Achados aprovados da auditoria 004 corrigidos, com teste do ataque escrito antes | ✓ SATISFIED | Critério 6; mutações independentes A1–A10 vermelhas. A11–A13 têm destino registrado no ROADMAP (Fase 3, observar, Fase 3+/8). |
| SEC-01 | Dona lê e altera só a própria confeitaria (IDOR, mover dado e ligação cruzada recusados) | ✓ SATISFIED | Policies por subconsulta em `membro` com `(select auth.uid())` em todas as tabelas; `73`–`78`. Mutação: policy de SELECT `using (true)` em `ingrediente` → 78 #5, #6, #8–#11 vermelhos. Ligação cruzada: FKs compostas + casos 3 em 75/76/77. |
| SEC-02 | Ninguém cria vínculo em `membro` nem `confeitaria` pelo app | ✓ SATISFIED | `membro`: só `grant select` + policy de SELECT do próprio vínculo; `confeitaria`: só SELECT e UPDATE por coluna. Mutações: INSERT em `membro` → 15 #19, #24; INSERT em `confeitaria` → 74 #9, #18, #23. |
| SEC-03 | Usuária sem vínculo e visitante não veem nada | ✓ SATISFIED | `70_acesso` (41), `78_ataque_isolamento` (Caio em 15 relações), Vitest `acesso-sem-vinculo` (visitante e autenticada sem vínculo, HTTP real, com pré-condição de que há dados). |
| SEC-04 | Grants mínimos | ✓ SATISFIED | `grants_base` + `revoke all` / `grant` por coluna em cada tabela; `71`, `72`; roteiro da nuvem OK no local. |
| SEC-05 | Correção de preço permitida e registrada em registro imutável, com view de impacto | ✓ SATISFIED | `16` (30) e `79` (22); `corrigido_por = auth.uid()` conferido; RESTRICT do registro (caso 8). |
| SEC-06 | Arquivar em vez de apagar, nome único só entre ativos, inclusive em `categoria` | ✓ SATISFIED | Índices parciais `*_nome_unico_ativo` em ingrediente, categoria, receita e produto (catálogo); DELETE só em `receita_ingrediente` e `custo_fixo` (72 #80 e roteiro #50); `17` (25). |
| SEC-07 | `vigente_desde` sem retroagir mais de 1 dia | ✓ SATISFIED | Trigger `limitar_vigente_desde` (só para `authenticated`); `18` (14). Mutação: sem o trigger → 18 #3, #4, #8. Resíduo B5 (`infinity`) encaminhado à Phase 02.1. |
| SEC-08 | Nomes em NFC e sem caracteres invisíveis | ✓ SATISFIED | Domínio `nome_curto` com `nome_curto_nfc` e `nome_curto_sem_invisiveis`; `00_dominios` (47). Mutações: sem a regra de invisíveis → 00 #33–#40...; sem NFC → 00 #31, #47. Resíduo B3 encaminhado à Phase 02.1. |
| SEC-09 | Cadastro fechado, senha 12 (teto 72 bytes), GraphQL desligado, serviços sem uso desligados | ✓ SATISFIED | Critério 5. Serviços sem uso desligados no `config.toml` (realtime, storage, SMTP local, pooler, edge runtime, analytics, s3, vector, SMS, MFA); os ligados têm motivo `Ligado (D14)`. |
| SEC-10 | Views e gabarito corretos lidos como a dona | ✓ SATISFIED | Critério 3. |

Requisitos órfãos: nenhum. Os 11 IDs mapeados para a Phase 2 no ROADMAP aparecem nos planos.

### Casos de abuso do plano 005 (seção 4) → teste

| Caso | O que é | Onde está provado |
| ---- | ------- | ----------------- |
| 1 | IDOR | `73`–`77` (por tabela) e `78` (todas as 15 relações, tabelas e views) |
| 2 | Mover dado / gravar na alheia | `73`–`77` |
| 3 | Ligação cruzada com usuária logada | `75`, `76`, `77` |
| 4 | Tomada de confeitaria (A3) | `15_membro` |
| 5 | Criar confeitaria (A4) | `74_ataque_confeitaria` |
| 6 | Sem vínculo (Caio) | `78`, `70`, `73`–`79`; Vitest `acesso-sem-vinculo` |
| 7 | Histórico de preço (correção registrada, sem DELETE, sem data antiga, sem mudar `vigente_desde`) | `16`, `75`, `18` |
| 8 | Colunas protegidas (A6, A10) | `73`, `75`, `72` (matriz por coluna) |
| 9 | Apagar em vez de arquivar (D4) | `76`, `77`, `17` |
| 10 | Grants (A1, A2, A7) | `71` |
| 11 | Policies completas | `72` |
| 12 | Views lidas como Ana / Bia / Caio | `66`, `78` |
| 13 | Unicode (A9) | `00_dominios`, `73` |
| 14 | Cadastro fechado | `tests/integracao/configuracao.test.ts` (HTTP real, além do previsto no plano) |
| 15 | Registro de correções imutável | `16`, `79` |

### Mutações independentes (feitas por este verificador)

Cada linha: `begin;` + furo + o arquivo de teste inteiro, que termina em `rollback`. Nada persistiu.

| Achado / regra | Furo aberto | Teste que ficou vermelho |
| -------------- | ----------- | ------------------------ |
| A1 | `grant truncate on custo_fixo to authenticated` | 71 #3, #11 |
| A2 | `grant select on produto to anon` | 71 #2, #17 |
| A3 | INSERT em `membro` + policy de INSERT | 15 #19, #24 (o arquivo aborta depois, como o SUMMARY 02-01 descreve) |
| A4 | INSERT em `confeitaria` + policy `with check (true)` | 74 #9, #18, #23 |
| A5 | `drop trigger correcao_imutavel_linha` | 16 #8, #15, #16, #18, #19, #21, #22, #26 |
| A5 (escrita direta) | INSERT no registro + policy | 79 #2, #3, #8, #17, #20 |
| A6 | `grant update (criado_em) on ingrediente` | 73 #10 |
| A7 | `grant maintain on ingrediente` | 71 #3, #14 |
| A8 | função `SECURITY DEFINER` criada em `public` | 71 #9 |
| A9 | `drop constraint nome_curto_sem_invisiveis` | 00 #33 a #40 (e seguintes) |
| A10 | `grant insert (id) on ingrediente` | 73 #7 |
| IDOR (SEC-01) | policy de SELECT `using (true)` em `ingrediente` | 78 #5, #6, #8, #9, #10, #11 |
| Views (caso 12) | `security_invoker = false` | 66 #16, #21, #23, #28 |
| D6 | `drop trigger ingrediente_preco_limita_vigente_desde` | 18 #3, #4, #8 |
| D4 | DELETE em `categoria` + policy | 76 #20, #42, #80 |
| D13 (NFC) | `drop constraint nome_curto_nfc` | 00 #31, #47 |
| Policies (caso 11) | policy `to public` em `produto` | 72 #4, #7, #8 |

### Artefatos exigidos

| Artefato | Status | Detalhe |
| -------- | ------ | ------- |
| 12 migrations novas (`20261203*`) | ✓ VERIFIED | Existem, com conteúdo real (941 linhas no total), aplicadas no `db reset` sem erro e usadas pela suíte. |
| Migrations da Fase 1 intocadas (D16) | ✓ VERIFIED | `git diff main..HEAD -- supabase/migrations/202612020*` vazio. |
| `000-setup.sql` (helpers D12) | ✓ VERIFIED | `tests.criar_usuaria`, `tests.autenticar_como`, `tests.sair`. |
| Testes pgTAP `15`–`18`, `66`, `70`–`79` | ✓ VERIFIED | Passam e ficam vermelhos com o furo (tabela acima). |
| Testes Vitest `tests/integracao/*` | ✓ VERIFIED | 197/197. |
| `infra/producao/conferir-grants-nuvem.sql` | ✓ VERIFIED | Somente leitura; `RESULTADO_GERAL|OK` no local. |

Observação sobre a ferramenta: `gsd-tools query verify.artifacts` acusou "File not found" para os artefatos declarados com
curinga (`supabase/migrations/*_membro.sql` etc.) nos planos 02-01 a 02-07, e `verify.key-links` disse "Source file not yet
created" para os mesmos. É limitação da ferramenta (não expande o `*`): os 12 arquivos existem e foram conferidos um a um com
`ls` e pelo conteúdo. Planos 02-08 e 02-09: 2/2 artefatos e 2/2 ligações pela ferramenta.

### Ligações-chave (wiring)

| De | Para | Como | Status |
| -- | ---- | ---- | ------ |
| Policies de todas as tabelas | `membro` | subconsulta `confeitaria_id in (select ... from membro where user_id = (select auth.uid()))` | ✓ WIRED (72 #7, #8 vigiam a forma) |
| UPDATE de `qtd_embalagem`/`preco_embalagem` | `ingrediente_preco_correcao` | trigger AFTER `interno.registrar_correcao_de_preco()` | ✓ WIRED (16 lê a linha gravada, com `corrigido_por` da Ana) |
| Views | RLS das tabelas | `security_invoker = true` | ✓ WIRED (66 e 78; mutação vermelha) |
| `config.toml` | containers do Auth/API | `supabase start` | ✓ WIRED (o teste HTTP só passa com a configuração nova em vigor) |

### Fluxo de dados (nível 4)

Fase de banco, sem tela. O "dado que chega à dona" é o resultado das views lidas como `authenticated`: o `66` confere os 13
números do gabarito da planilha v1 lidos como a Ana (fonte externa: a planilha, não o próprio sistema), e o Vitest
`acesso-logado` confere pela API real que a Ana lê os 14 ingredientes e os 6 produtos da A e nenhum da B. ✓ FLOWING.

### Verificações rápidas de comportamento

| Comportamento | Comando | Resultado | Status |
| ------------- | ------- | --------- | ------ |
| Suíte inteira | `npm test` (uma vez) | pgTAP 688/688, Vitest 197/197, exit 0 | ✓ PASS |
| Registro de correções limpo | `select count(*) from public.ingrediente_preco_correcao` | 0 | ✓ PASS |
| Roteiro da nuvem no local | `psql ... < infra/producao/conferir-grants-nuvem.sql` | `RESULTADO_GERAL|OK` | ✓ PASS |
| Commits citados nos SUMMARYs | `git cat-file -e` em cada hash | 22/22 existem | ✓ PASS |

### Execução de probes

Não se aplica: a fase não declara probes (`scripts/*/tests/probe-*.sh` não existe).

### Auditoria da qualidade dos testes

| Arquivos | Requisito | Ativos | Pulados | Circular | Nível da asserção | Veredito |
| -------- | --------- | ------ | ------- | -------- | ----------------- | -------- |
| `71`, `72` | SEC-04, SEC-AUD-01 | 41 | 0 | não | valor (catálogo) + comportamento | ok |
| `73`–`79`, `15` | SEC-01/02/03/05 | 313 | 0 | não | comportamento, com controle positivo e mensagem do erro conferida | ok |
| `66` | SEC-10 | 29 | 0 | não (valores da planilha v1, fonte externa) | valor | ok |
| `00`, `16`, `17`, `18` | SEC-05/06/07/08 | 116 | 0 | não | valor + comportamento | ok |
| Vitest `integracao/*` | SEC-03, SEC-09 | todos os de integração (197 no total do Vitest, com a unidade) | 0 | não | comportamento (HTTP real) | ok |

Testes desativados: 0. Padrões circulares: 0. Asserções fracas: 1 informativa (GraphQL confere "não é 200"; os demais testes HTTP
da mesma execução provam que a API estava de pé, então o "não 200" não vem de stack caído).

### Cobertura das decisões do CONTEXT

`gsd-tools query check.decision-coverage-verify`: `skipped`, "No trackable decisions in CONTEXT.md" (o CONTEXT usa a lista
D1–D16 em texto livre, que o verificador automático não reconhece). Conferência manual: D1, D2, D3, D4, D5, D6, D7, D8, D9,
D10, D11, D12, D13, D14 e D16 aparecem nas migrations, no `config.toml` e nos testes citados acima. D15 (ataques em pgTAP; HTTP
de ponta a ponta na Fase 3) foi cumprida e superada (já há testes HTTP no Vitest). Sem impacto no status.

### Antipadrões

| Arquivo | Linha | Padrão | Gravidade | Impacto |
| ------- | ----- | ------ | --------- | ------- |
| `77_ataque_custos_e_produtos.test.sql` | 4 | "TODO" | nenhum | Falso positivo: é a palavra "todo" em português ("custo de TODO produto"). |
| `000-setup.sql` | — | schema `tests` criado fora de transação, com `execute` de `tests.sair()` para `anon`/`authenticated` | ℹ️ Info | Existe só no banco de teste local; `tests` não está em `[api] schemas`, então a API não o expõe. O roteiro da nuvem proíbe rodar este arquivo lá. |

Nenhum `TBD`/`FIXME`/`XXX`. Nenhum stub.

### Verificação humana

N/A: fase de banco e infraestrutura, sem tela. Todos os critérios foram verificados por programa, e nenhum critério ficou
"presente sem comportamento provado".

### Encaminhados (não são lacunas desta fase)

Decisão do Lukas de 2026-12-03 sobre a auditoria `Claude-Outputs/010-auditoria-fase2.md` (validada, sem achado CRÍTICO ou ALTO):

| Item | Gravidade | Destino |
| ---- | --------- | ------- |
| B3 (nome driblado por invisíveis fora da lista) | BAIXA | Phase 02.1 (critério 1, já no ROADMAP) |
| B5 (`vigente_desde = 'infinity'`) | BAIXA | Phase 02.1 (critério 2, já no ROADMAP) |
| B1 (`/pg/*` do stack local sem chave) | MÉDIA, só dev | Phase 3 (critério 7) |
| B2 (sem limite de tentativas de login observado) | MÉDIA, a confirmar na nuvem | Phase 3 (critérios 8 e 9) |
| B4 (token vale até 1 h após o logout) | BAIXA | Phase 3 (critério 10) |
| I1, I2, I4 | INFO | aceitos |
| I3 (proteção de branch, Dependabot) | INFO | configuração do GitHub, feita pelo Lukas |
| Execução do roteiro de grants na nuvem | — | Phase 3 (critério 5) |

### O que este verificador NÃO conseguiu verificar

- **Nada na nuvem** (proibido nesta fase): os grants, o cadastro fechado e a senha só foram provados no Supabase local.
  O roteiro existe e passa no local; a prova na nuvem é da Fase 3.
- **Limite de tentativas de login (B2):** não testado de propósito (sem login com senha errada em massa).
- **Critério 8:** o mapeamento `/gsd-map-codebase` estava em andamento durante a verificação; o resultado final não foi conferido.
- **Mutações das camadas HTTP** (as 2 do SUMMARY 02-02 no Vitest) não foram refeitas aqui; as mutações refeitas foram as do pgTAP.

### Resumo

O objetivo da fase está no código e é provado por teste: cada dona só enxerga e altera a própria confeitaria (policies por
vínculo em todas as 10 tabelas, views com `security_invoker`), visitante não tem privilégio nenhum, o cadastro está fechado e a
política de senha é a decidida. Os testes de ataque não só passam: com o furo aberto de novo, eles ficam vermelhos (17 furos
refeitos aqui, incluindo os 10 achados A1–A10). Os resíduos da auditoria 010 têm fase de destino no ROADMAP. O único critério
não conferido no código é o 8 (mapa do código), que é um passo de fechamento em andamento, registrado como override.

---

_Verificado: 2026-12-03T20:12:49Z_
_Verificador: Claude (gsd-verifier)_
