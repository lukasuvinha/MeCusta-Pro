---
last_mapped_commit: 46a13daf285b09838e70e6a724cf9e83def95879
last_mapped_at: 2026-12-03
---
# Codebase Concerns

**Analysis Date:** 2026-12-03

> **Nota de 2026-12-03:** remapeamento completo do foco `concerns`, feito depois da validação da auditoria 010 (Fase 2).
> Esta análise leu o código atual (migrations `20261202*` e `20261203*`, `supabase/config.toml`, testes, CI, firewall
> e roteiro da nuvem). **Não rodou a suíte nem o banco nesta passada**: os números de testes citados abaixo vêm dos
> relatórios `Claude-Outputs/` e são registro, não verificação.
>
> Fontes: `Claude-Outputs/004-auditoria-fase1.md` (A1–A13), `Claude-Outputs/010-auditoria-fase2.md` (B1–B5, I1–I4),
> `Claude-Outputs/DECISOES.md` (decisões do Lukas). Status marcado como **corrigido no código**, **aberto** ou
> **decisão registrada**. Nada aparece como corrigido sem ter sido visto no código.

## Decisões registradas do Lukas (manter; não reabrir sem fato novo)

| Item | Decisão | Status em 2026-12-03 |
|------|---------|----------------------|
| **A12** (auditoria 004) — views recalculam custo a cada consulta, sem limite de volume | **só observar** (2026-12-02) | Continua aberto só como observação. Ver "Performance Bottlenecks" |
| **B1** (010) — porta 54321 aberta = admin do banco de dev (pg-meta `/pg/*` sem chave, CORS `*`) | processo: túnel só com a 54323 (Studio); 54321 só enquanto testar o front. Fase 3: front fala com o Supabase pelo servidor (SSR) | **Aberto na infra**: a regra está documentada em `infra/dev/servidor/README.md` e no CLAUDE.md, mas o firewall não foi verificado e a checagem da nuvem é da Fase 3 |
| **B2** (010) — sem limite de tentativas de login observado no local | Fase 3, requisito `AUTH-01`…`AUTH-07` (CAPTCHA Turnstile a partir de 4 falhas, atraso com teto de 10 min, nunca bloqueio permanente, "esqueci a senha" sempre disponível) | **Aberto**, planejado para a Fase 3. Repetir o teste na nuvem só com pedido do Lukas |
| **B3** (010) — `nome_curto` aceita espaços duplos e caracteres fora da lista de invisíveis | **corrigir na Fase 2.1**: lista de **permitidos** e sem espaços duplos | **Aberto no código**. A migration `20261203154407_nome_curto_unicode.sql` só trata NFC e invisíveis. Fase 2.1 em planejamento (`.planning/phases/02.1-correcoes-da-auditoria-010/`, ainda sem planos) |
| **B4** (010) — access token válido por 1 h depois do logout | Fase 3: `jwt_expiry = 900` com renovação no servidor | **Aberto**: `supabase/config.toml` ainda tem `jwt_expiry = 3600` |
| **B5** (010) — `vigente_desde` aceita `infinity` e datas absurdas | **corrigir na Fase 2.1**: sem `infinity` e no máximo 1 ano à frente para `authenticated` | **Aberto no código**. A trigger `limitar_vigente_desde` (`20261203153101_vigente_desde_regra.sql`) só barra o passado (mais de 1 dia) |
| **I1** (010) — sem limite de volume na escrita (3000 linhas em 0,2 s) | aceito (observar, mesmo caso do A12) | Aceito |
| **I2** (010) — `LOCK TABLE` passa em `custo_fixo` e `receita_ingrediente` com SQL direto | aceito; não alcançável pela API | Aceito |
| **I3** (010) — `main` sem regra de proteção e Dependabot de segurança desligado | decisão do Lukas no GitHub; o Claude não mexe em configuração do GitHub | **Decisão do Lukas** (não verificado neste mapa; não há `.github/dependabot.yml` no repositório) |
| **I4** (010) — RLS pressupõe que a usuária não tem SQL direto | aceito; reavaliar se surgir conexão SQL direta para usuárias | Aceito. Só o PostgREST fala com o banco |
| **Histórico do git** reescrito (`007`) e publicado (`008`) | risco residual aceito (DECISOES) | Aceito |
| **Node do sistema** (servidor com Node 22 e npm 9.2) | projeto declara Node 24 (`.nvmrc` = `24`, `engines` em `package.json`); atualizar o Node do sistema é do Lukas | Projeto resolvido; sistema pendente do Lukas |

## Tech Debt

**Grants padrão do Supabase (A1, A2, A3, A5):**
- Status: **corrigido no código** na Fase 2. A migration `supabase/migrations/20261203141925_grants_base.sql` faz
  `revoke all on all tables in schema public from anon`, revoga privilégios do `authenticated` nas views e nas sequences e
  remove os default privileges de tabelas para `anon`/`authenticated`. A 010 não conseguiu `TRUNCATE`, DML de `anon` nem
  escrita em `membro` pela dona (42501 em SQL e HTTP).
- Cuidado que continua valendo (regra da Fase 2): grant por coluna **soma** ao de tabela, e um `revoke` de tabela apaga o de
  coluna. Sempre `revoke all` na tabela e depois `grant select/insert/update (colunas)`, na mesma migration.
- Ver também "Fragile Areas" (ordem das regras de privilégio).

**Registro de correções de preço (A5):**
- Status: **corrigido no código**. `supabase/migrations/20261203153536_ingrediente_preco_correcao.sql` cria a tabela
  `ingrediente_preco_correcao` com trigger que recusa UPDATE, DELETE e TRUNCATE, e um trigger `BEFORE TRUNCATE` por comando.
- Resíduo aceito (decisão a confirmar 10): quem é dono da tabela (`postgres`) pode `alter table ... disable trigger`. É o limite
  de qualquer banco; não é alcançável por `authenticated`.

**Categoria sem arquivamento (T4b):**
- Status: a migration `supabase/migrations/20261203144801_categoria_arquivamento.sql` existe. Conferir nos testes
  `supabase/tests/database/17_categoria_arquivamento.test.sql` antes de dar como fechado.

**Mensagem de erro com dado da linha:**
- A regra do projeto diz que a mensagem de erro do trigger não pode trazer dado da linha. A 010 não encontrou violação, mas
  o controle é manual: cada nova trigger precisa de teste que confira a mensagem. Não há lint automático para isso.

**Supabase CLI fixo em 3.2.0:**
- `package.json` (`devDependencies`) fixa `"supabase": "3.2.0"`. Mapeamento anterior citava 3.5.0 como mais novo; não
  verificado nesta passada. Reavaliar na Fase 3 junto com o `config push` da nuvem.

**Config do Auth com valores de desenvolvimento:**
- Em `supabase/config.toml` já estão corretos: `enable_signup = false`, `minimum_password_length = 12`,
  `password_requirements = ""` (D9), GraphQL fora de `[api] schemas` (D14), Mailpit (`local_smtp`), Storage e Realtime desligados.
- Ainda não está na nuvem: o `config push` não foi feito, então o cadastro fechado só vale na nuvem depois do checklist do painel.
- `jwt_expiry = 3600` (B4, Fase 3). `enable_refresh_token_rotation = true` está ligado.

## Known Bugs

**Nenhum bug conhecido no código atual.** Os relatórios registram pgTAP 688/688 (26 arquivos) e Vitest 197/197 em
2026-12-03; esta análise não rodou a suíte. Achados de segurança abertos estão nas seções abaixo.

**Limite conhecido de preço retroativo (D6):**
- Symptoms: a dona pode lançar preço com `vigente_desde` até 1 dia no passado (regra da trigger `limitar_vigente_desde`).
- Files: `supabase/migrations/20261203153101_vigente_desde_regra.sql`, `supabase/migrations/20261202014227_views_custo.sql`.
- Workaround: decisão registrada (D6). Não é bug; manter na lista para a Fase 6 (venda usa preço vigente).

## Security Considerations

**B1 — porta 54321 do servidor de dev (MÉDIA, só dev) — aberto na infra:**
- Risk: o pg-meta do Supabase local (`/pg/*`) executa SQL como `postgres` sem chave, com CORS `*`. Com o túnel SSH da 54321
  aberto, uma página no navegador do Lukas alcança o banco de dev. O firewall não protege essa via (é loopback).
- Files: `infra/dev/servidor/supabase-local-firewall.sh`, `infra/dev/servidor/README.md`, `supabase/config.toml`
  (`[api] port = 54321`, `[db] port = 54322`, `[studio] port = 54323`).
- Current mitigation: firewall `raw` com `--syn` fecha 54320–54329 para a rede, documentado; processo de túnel só com a 54323 no
  padrão; dados do dev são fictícios. **Não verificado**: as regras no servidor (exige root) e o restart do Docker/Studio pelo
  túnel. Os containers publicam as portas em todas as interfaces; o CLI não oferece bind só para loopback no `config.toml`.
- Recommendations: confirmar a regra com `status` do script no servidor (com `<HOST_SERVIDOR>` no relatório); manter o
  processo; na Fase 3, o front chama o Supabase pelo servidor (SSR); checklist de deploy: `/pg/query` e `/pg/tables` na nuvem
  **sem chave** devem responder 401 ou 404.

**B2 — ausência de limite de tentativas de login observada (MÉDIA) — aberto, Fase 3:**
- Risk: 300 senhas erradas seguidas para a mesma conta não geraram 429 no local, apesar de `sign_in_sign_ups = 30` no
  `config.toml`. Com cadastro fechado, a senha é a única porta; a tomada de conta dá acesso a toda a confeitaria.
- Files: `supabase/config.toml` (`[auth.rate_limit]`, `[auth.mfa.totp]` desligado, sem CAPTCHA).
- Current mitigation: senha mínima de 12 caracteres; cadastro fechado; poucas contas.
- Recommendations: requisito `AUTH-01`…`AUTH-07` da Fase 3 (contadores por e-mail e por IP em janela deslizante no Postgres;
  Turnstile a partir de 4 falhas; atraso progressivo com teto de 10 min, nunca bloqueio permanente; "esqueci a senha" sempre
  disponível; e-mail de aviso à dona; login certo zera o contador; regra de rate limit da Cloudflare; MFA TOTP opcional depois).
  O teste na nuvem só com pedido do Lukas.

**B3 — nome único driblado por caracteres fora da lista (BAIXA) — aberto, Fase 2.1:**
- Risk: a dona cria dois ingredientes que parecem iguais (ex.: nome com espaço duplo, NBSP, invisíveis fora da lista,
  homóglifos cirílicos). Não cruza confeitarias.
- Files: `supabase/migrations/20261202013805_dominios_e_funcoes.sql` (domínio `nome_curto`),
  `supabase/migrations/20261203154407_nome_curto_unicode.sql` (NFC e invisíveis, D13).
- Current mitigation: NFC e lista de invisíveis (D13). Não cobre: U+00A0 (aceito como limite já documentado), U+034F, U+061C,
  U+1680, U+2003, U+3000, U+FE0F, tags U+E0001 etc., espaço duplo e homóglifos.
- Recommendations (decidido, Fase 2.1): `alter domain public.nome_curto` trocando para lista de **permitidos**
  (ex.: `^[A-Za-zÀ-ÖØ-öø-ÿ0-9 .,'()/%+&-]+$`) e sem dois espaços seguidos. Teste do ataque antes (os códigos da 010), depois
  a migration, validação por mutação.

**B5 — `vigente_desde` aceita `infinity` e datas absurdas (BAIXA) — aberto, Fase 2.1:**
- Risk: a dona grava preço com `vigente_desde = 'infinity'` (ou ano 294276). A linha é imutável para ela (sem DELETE nem
  UPDATE da data), então fica para sempre; pode quebrar tela, exportação ou cálculo na Fase 4+.
- Files: `supabase/migrations/20261203153101_vigente_desde_regra.sql` (a trigger só checa o limite inferior),
  `supabase/migrations/20261202014212_ingrediente.sql` (`ingrediente_preco.vigente_desde`).
- Recommendations (decidido, Fase 2.1): para `authenticated`, recusar `infinity` e datas além de 1 ano à frente, na mesma
  trigger ou num CHECK; teste do ataque antes, como o `supabase/tests/database/18_vigente_desde.test.sql`.

**B4 — access token válido por 1 h depois do logout (BAIXA) — aberto, Fase 3:**
- Risk: JWT é assinado e não consulta sessão; o PostgREST aceita o token até expirar (o refresh é revogado no logout).
- Files: `supabase/config.toml` (`jwt_expiry = 3600`, `enable_refresh_token_rotation = true`).
- Recommendations: `jwt_expiry = 900` com renovação no servidor (SSR); guardar o token só em cookie `HttpOnly; Secure;
  SameSite` (Fase 3, critério 2). Verificação por `session_id` no RLS só se o risco justificar.

**A13 — saída e XSS (MÉDIA, a implementar) — aberto, Fases 3 e 6:**
- Risk: nomes de ingrediente/receita/produto são dados da usuária; sem front ainda, o risco é o da Fase 3 (XSS e
  `set:html`/`{@html}`) e o da Fase 6 (fórmula CSV: `=`, `+`, `-`, `@`).
- Files: não existe código de front nem exportação (`src/` ainda não existe no repositório).
- Recommendations: nunca `set:html`/`{@html}` com dado da usuária; escapar saída; CSV com prefixo para células que começam
  com `= + - @`; CSP sem `unsafe-inline` quando possível; CORS restrito às origens reais.

**A11 — seed na produção (MÉDIA, a fechar) — aberto, Fase 3/5:**
- Risk: `supabase/seed.sql` reproduz a planilha de referência (dados do <USUARIO>). `[db.seed] enabled = true` vale para o
  local; a produção não pode receber o seed.
- Files: `supabase/seed.sql`, `supabase/config.toml` (`[db.seed]`), `infra/producao/conferir-grants-nuvem.sql`.
- Recommendations: deploy da nuvem sem o seed (`supabase db push` não executa o seed; mesmo assim conferir antes do primeiro
  deploy); o roteiro `infra/producao/conferir-grants-nuvem.sql` cobre grants e default privileges, não o seed.

**Histórico do git e segredos:**
- Risk: dados reais do histórico antigo foram removidos por reescrita (`007`) e o repositório foi publicado (`008`). Um clone
  antigo misturado reintroduziria o histórico (CLAUDE.md, armadilhas).
- Files: `.gitleaks.toml` (allowlist só das chaves padrão públicas do Supabase local), `infra/git-hooks/pre-commit`,
  `.github/workflows/ci.yml` (job `seguranca` com gitleaks no histórico inteiro, `npm audit --audit-level=high`, licenças).
- Current mitigation: gitleaks no hook e no CI; `permissions: contents: read`; actions fixadas por SHA; `persist-credentials: false`.
- Recommendations: manter o clone antigo fora de uso; alterar a allowlist do gitleaks só com pedido do Lukas.

**Firewall do servidor de dev (sem teste de reinício):**
- Risk: Docker e Tailscale reinserem regras no topo de `INPUT`/`FORWARD` a cada reinício; o bloqueio depende da tabela `raw`
  (`supabase-local-firewall.sh`), que o script reaplica pelo serviço systemd (`supabase-local-firewall.service`).
- Current mitigation: script idempotente, regras com comentário identificador, `status` mostra os contadores.
- Gap: restart do Docker/Studio pelo túnel **não testado**; a leitura das regras exige root (não feita pela 010).

## Performance Bottlenecks

**Views de custo recalculadas a cada consulta (A12) — só observar (decisão do Lukas, 2026-12-02):**
- Problem: `v_ingrediente_custo_atual`, `v_custo_fixo_unitario`, `v_receita_custo`, `v_produto_preco` são views sem cache.
- Files: `supabase/migrations/20261202014227_views_custo.sql`.
- Cause: cálculo em view (decisão do projeto, `security_invoker = true`).
- Measured: não medido nesta passada (sem `explain analyze`). A 010 mediu escrita de 3000 linhas em 0,2 s (I1).
- Improvement path: reavaliar com `explain analyze` quando houver muitas confeitarias ou centenas de itens por confeitaria. Limite
  de leitura já existe: `max_rows = 1000` em `supabase/config.toml`, que corta o PostgREST.

**Escrita sem limite de volume (I1, mesmo caso do A12) — aceito:**
- Problem: não há limite de linhas por confeitaria nem por requisição de escrita. Dona mal-intencionada pode encher o banco
  (plano Free). Contas são fechadas e poucas.
- Files: `supabase/config.toml` (`max_rows` só limita leitura).
- Improvement path: se virar produto, limite de quantidade por confeitaria (trigger ou CHECK de contagem) com teste de ataque.

## Fragile Areas

**Trigger BEFORE roda antes do `WITH CHECK` do RLS:**
- Files: `supabase/migrations/20261203153101_vigente_desde_regra.sql`, `supabase/migrations/20261203153536_ingrediente_preco_correcao.sql`,
  triggers `impedir_troca_de_confeitaria` (D7) em toda tabela de negócio.
- Why fragile: um teste de ataque com dado inválido para a trigger "passa" pelo motivo errado (a trigger barra, não o RLS).
- Safe modification: o payload do teste de ataque usa dado válido para todas as outras camadas e confere a mensagem do erro
  (SQLSTATE 42501 serve para GRANT, policy e trigger de imutabilidade). A mensagem da trigger não traz dado da linha.

**Grants por coluna e `revoke` de tabela:**
- Files: `supabase/migrations/20261203141925_grants_base.sql`, `supabase/migrations/20261203150241_policies_ingrediente_preco.sql`
  (grant de INSERT e UPDATE por coluna), `supabase/tests/database/71_grants.test.sql`.
- Why fragile: um `grant update` de tabela inteira esquecido reabre `id`, `criado_em` e `confeitaria_id`.
- Safe modification: `revoke all` na tabela e depois os grants por coluna, na mesma migration; os meta-testes `71`, `72` e `78`
  reprovam o que ficar de fora.

**Teste de ataque contra dado do seed engana:**
- Files: `supabase/seed.sql` e os testes `supabase/tests/database/73_ataque_ingrediente.test.sql` a `79_ataque_historico.test.sql`.
- Why fragile: `UPDATE` de nome bate no índice único e `DELETE` bate na FK com RESTRICT; o ataque "falha" por constraint, não
  por segurança.
- Safe modification: mirar alvos sem dependentes, criados pelo próprio teste.

**Vitest nunca corrige preço:**
- Files: `tests/integracao/`, `supabase/tests/database/16_ingrediente_preco_correcao.test.sql`.
- Why fragile: cada correção de `qtd_embalagem`/`preco_embalagem` grava uma linha imutável em `ingrediente_preco_correcao` que
  nenhum `afterAll` consegue limpar. O ataque de correção mora no pgTAP (rollback).
- Safe modification: conferir depois do `npm test` que a contagem do registro é 0 (ou que o teste não corrige preço).

**`v_receita_custo` com custo NULL:**
- Files: `supabase/migrations/20261202014227_views_custo.sql`.
- Why fragile: custo vira NULL se um ingrediente não tem preço; a tela precisa tratar (`qtd_ingredientes_sem_preco`).
- Safe modification: a Fase 4 mostra o aviso com a contagem; qualquer consumidor novo precisa tratar NULL.

**`supabase/config.toml` e o Supabase rodando:**
- Files: `supabase/config.toml`.
- Why fragile: `npx supabase db reset` recria o banco, não os containers (Auth e API). Mudança de configuração só vale depois de
  `npx supabase stop && npx supabase start`.
- Safe modification: reiniciar os containers antes de dar como testada uma mudança de `config.toml`.

**Teste `70_acesso.test.sql` mudou de expectativa na Fase 2:**
- Files: `supabase/tests/database/70_acesso.test.sql`, `tests/integracao/acesso-logado.test.ts`, `tests/integracao/acesso-sem-vinculo.test.ts`.
- Why fragile: dona com vínculo passa a ver os próprios dados; o cenário antigo foi mantido e um novo foi acrescentado.
- Safe modification: manter o cenário antigo e acrescentar o novo; não reescrever a expectativa para passar.

**Firewall do servidor de dev (`raw` com `--syn`):**
- Files: `infra/dev/servidor/supabase-local-firewall.sh`, `infra/dev/servidor/supabase-local-firewall.service`.
- Why fragile: sem `--syn` a regra descartaria respostas legítimas (portas efêmeras 32768–60999 incluem 5432x). Docker e Tailscale
  se reinserem no topo a cada reinício.
- Safe modification: alterar só com teste de conexão de dentro e de fora da máquina; ver `infra/dev/servidor/README.md`.

## Scaling Limits

**Plano Free do Supabase:**
- Current capacity: projeto de uso semanal do <USUARIO>; pausa por inatividade no plano Free.
- Limit: pausa por inatividade; limites de linhas e de armazenamento do plano (não conferidos nesta passada).
- Scaling path: plano pago antes de qualquer confeitaria de terceiros; uso semanal evita a pausa.

**Limite de leitura por requisição:**
- Current capacity: `max_rows = 1000` (`supabase/config.toml`).
- Limit: consultas maiores são cortadas silenciosamente pelo PostgREST.
- Scaling path: paginação explícita na Fase 4 (telas de lista).

## Dependencies at Risk

**GSD (`@opengsd/gsd-core` 1.24.0):**
- Risk: pede Node ≥ 24 e npm ≥ 10; o servidor de dev tinha Node 22 e npm 9.2 (funciona hoje, sem garantia).
- Impact: comandos do GSD podem falhar ou se comportar diferente.
- Migration plan: projeto declara Node 24 (`.nvmrc` e `engines`); atualizar o Node do sistema é decisão do Lukas.

**Supabase CLI 3.2.0:**
- Risk: versão fixa em `package.json`; há versões mais novas (não verificado nesta passada).
- Impact: diferenças de comportamento no `db reset` e no `start`.
- Migration plan: reavaliar na Fase 3, com a conferência da nuvem.

**Ferramentas de teste:** Vitest 5.1.2 e `@vitest/coverage-v8` 5.1.2 (fixas em `package.json`). `npm audit --audit-level=high` no CI
(a 010 registrou 0 vulnerabilidades em 2026-12-03). Dependabot de segurança desligado (I3, decisão do Lukas).

## Missing Critical Features

**Front inteiro (Fases 3+):**
- Problem: não existe `src/` no repositório; nada de navegador, login, cookies ou SSR ainda.
- Blocks: login com proteção de tentativas (B2), sessão com expiração (B4), XSS e CSV (A13), teste HTTP com JWT real (D15).

**Recuperação de senha e SMTP (Fase 3):**
- Problem: `[auth.email]` está ligado, mas o fluxo de recuperação e convite não foi testado; `local_smtp` (Mailpit) está desligado.
- Blocks: "esqueci a senha" e e-mail de aviso à dona (B2).

**Cadastro e convite:**
- Problem: `enable_signup = false` no local; não há tela nem fluxo de convite. Cadastro na nuvem só vale depois do checklist do painel.
- Blocks: entrada de novas confeitarias (decisão de cadastro fechado no MVP).

## Test Coverage Gaps

**Teste HTTP com JWT real:**
- What's not tested: fluxo de login, renovação e logout pela API com token real (D15, ataques A × B por HTTP). A 010 fez isso por
  `curl`/Python fora do repositório; os testes do repositório (`tests/integracao/`) cobrem só `configuracao`, `acesso-logado` e
  `acesso-sem-vinculo`.
- Files: `tests/integracao/acesso-logado.test.ts`, `tests/integracao/acesso-sem-vinculo.test.ts`, `tests/integracao/configuracao.test.ts`.
- Risk: regressão de isolamento só detectada pelo pgTAP, sem passar pela API real.
- Priority: Alta (Fase 3).

**Limite de login na nuvem:**
- What's not tested: se o Supabase Cloud aplica `sign_in_sign_ups` como o `config.toml` diz (B2).
- Files: `supabase/config.toml`, `infra/producao/conferir-grants-nuvem.sql` (cobre grants, não Auth).
- Risk: login sem limite na nuvem.
- Priority: Alta, antes do primeiro deploy (Fase 3). Repetir só com pedido do Lukas.

**Nuvem inteira:**
- What's not tested: `/pg/*` na nuvem (B1), default privileges reais (o roteiro foi rodado só no local), o seed fora do local (A11).
- Files: `infra/producao/conferir-grants-nuvem.sql`.
- Risk: superfície diferente da local.
- Priority: Alta, antes do primeiro deploy.

**Firewall e reinício:**
- What's not tested: reinício do Docker e do Studio pelo túnel; leitura das regras no servidor (exige root).
- Files: `infra/dev/servidor/supabase-local-firewall.sh`, `infra/dev/servidor/README.md`.
- Risk: regra perdida ou Studio inacessível após reinício.
- Priority: Média.

**E-mail (convite, recuperação, troca de e-mail):**
- What's not tested: confirmação de troca de e-mail (`double_confirm_changes = true` com `enable_confirmations = false`), recuperação de senha, convite.
- Files: `supabase/config.toml` (`[auth.email]`).
- Risk: troca de e-mail efetiva sem confirmação do novo endereço.
- Priority: Média (Fase 3).

**Backup e restauração:**
- What's not tested: `pg_dump` agendado e restauração (fora do escopo das fases até aqui).
- Priority: Baixa até a produção ter dado real.

---

*Concerns audit: 2026-12-03*
