---
last_mapped_commit: b99b66afc75fcb934394e7ed8ff362ef90b47619
last_mapped_at: 2026-12-04
---
# External Integrations

**Analysis Date:** 2026-12-04

> Mapa refeito em 2026-12-03, depois da Fase 2, e atualizado em 2026-12-04, depois da Fase 2.1 (nenhuma integração nova; mudaram só regras do banco que a API devolve como erro). Descreve o que existe hoje. Itens da Fase 3 estão marcados como **PLANEJADO (não implementado)**. Nenhum valor de chave, host real ou IP aparece aqui: use os marcadores do projeto.

## APIs & External Services

**Nenhuma API de terceiros em uso hoje.** Não há chamada a serviço externo no código (não existe `src/` nem Edge Function). Os serviços abaixo são todos do próprio Supabase, rodando localmente ou na nuvem.

**API REST do Supabase (PostgREST, via Kong):**
- O que faz: expõe as tabelas e views do schema `public` como endpoints REST (`/rest/v1/`) para o cliente com o token da usuária.
- Porta local: 54321 (API gateway). Schemas expostos: `public` apenas (`supabase/config.toml` → `[api] schemas`).
- `max_rows = 1000` (limite de linhas por resposta).
- Estado atual: o RLS está ligado em todas as tabelas. Sem sessão, `anon` não lê nada; testes HTTP (`tests/integracao/acesso-sem-vinculo.test.ts`, `acesso-logado.test.ts`) confirmam o bloqueio e o acesso só da própria confeitaria.
- Cliente: `@supabase/supabase-js` 2.120.0 (usado nos testes de integração). Na Fase 3 o front usa o mesmo cliente **no servidor (Astro SSR)**, não no navegador.
- Auth: chave `anon` (pública, protegida pelo RLS) ou token JWT da usuária. `service_role` nunca no navegador nem em rota que atende a usuária.
- Erros que a API devolve desde a Fase 2.1 (provados por HTTP em `tests/integracao/acesso-logado.test.ts`): `23514` com o nome da constraint do domínio (`nome_curto_permitidos`, `nome_curto_sem_espaco_duplo`), `23514` com a mensagem fixa do teto de `vigente_desde`, `23514` `ingrediente_arquivado_em_finito` e `23505` `ingrediente_nome_unico_ativo` (par `'`/`’`). O front (Fase 3+) traduz pelo código e pelo nome da constraint, nunca mostra a mensagem crua.
- Limite conhecido (I5 da auditoria 013): upsert por nome (`on_conflict=confeitaria_id,nome`) falha com `400 42P10`, porque o índice único é de expressão e o PostgREST só infere índice por coluna. A Fase 4 usa `select` + `insert` e trata o 23505. Filtros com nome também nunca por concatenação (I3): `,`, `(`, `)`, `.` e `:` são permitidos no nome.

**GraphQL (`/graphql/v1`):**
- **Desligado** (decisão D14). `graphql_public` fora de `[api] schemas`, então o PostgREST recusa o schema. O app não usa GraphQL.

**Kong (gateway):**
- Gateway local do Supabase CLI. Recebe as requisições de API e de Auth. Não tem configuração própria no repositório.

**Supabase Studio (painel de administração):**
- Porta local 54323. Ligado (`[studio] enabled = true`). É o único painel do admin (Lukas), para inspecionar o banco local. Não existe superusuário dentro do app.
- Acesso só por túnel SSH (`ssh -N -L 54323:localhost:54323 ...`); o firewall do servidor fecha as portas 54320–54329 para a rede (`infra/dev/servidor/`).
- `[studio] openai_api_key = "env(OPENAI_API_KEY)"`: recurso de IA do Studio. Não é usado pelo app; deixar sem chave no `.env` local.

**Limites de taxa (rate limiting) do Auth:**
- Configurados em `[auth.rate_limit]`: por IP, `sign_in_sign_ups = 30` (a cada 5 min), `token_refresh = 150`, `token_verifications = 30`, `anonymous_users = 30`, `web3 = 30`, `email_sent = 2` por hora.
- **PLANEJADO (Fase 3, B2):** proteção de login no servidor: CAPTCHA Turnstile obrigatório a partir de 4 falhas de login, com as chaves de teste da Cloudflare no local e no CI. Hoje `[auth.captcha]` está comentado.

## Data Storage

**Banco de dados:**
- PostgreSQL 17 (Supabase). Local: container `supabase_db_mecusta-pro`, porta 54322 (shadow na 54320). Produção: Supabase Cloud (mesma versão maior).
- Conexão no local: usuário e senha padrão da CLI (só dados fictícios no servidor de dev). Testes pgTAP conectam via `supabase test db`.
- Cliente da aplicação: `supabase-js` com o token da usuária (não Hyperdrive). Motivo: o RLS precisa enxergar quem é a usuária (`Claude-Outputs/DECISOES.md`).
- Extensões: nenhuma extensão criada por migration (`create extension` aparece só nos testes, para `pgtap` no schema `extensions`). `extra_search_path = ["public", "extensions"]` em `config.toml`.
- Schema interno: `interno` (decisão D5) fica fora de `[api] schemas`; nunca é exposto como RPC.
- Locale e encoding: o índice único de nome usa `lower(...)`, que depende do `LC_CTYPE` do banco. No local está certo (`lower('PÃO')` = `pão`); na nuvem **não verificado**. Em locale `C` o `lower()` só baixa ASCII e `Pão`/`PÃO` coexistiriam (C2 da auditoria 013). Conferência só de leitura (`datctype`, `datcollate`, `server_encoding = UTF8`) no critério 5 da Fase 3, antes do 1º `db push`.
- Pooler (Supavisor): desligado localmente (`[db.pooler] enabled = false`). Na nuvem, a conexão do Supabase cuida do pool.

**Dados de teste e seed:**
- `supabase/seed.sql`: gabarito da planilha v1 e dados fictícios para isolamento entre confeitarias (A x B). Não contém dado real.

**Armazenamento de arquivos:**
- Desligado: `[storage] enabled = false`, `[storage.s3_protocol] enabled = false`, `[storage.vector] enabled = false`, `[storage.analytics] enabled = false`.
- Sem upload de arquivos no MVP. Exportação CSV, quando existir, é gerada no servidor/front, não armazenada.

**Cache:**
- Nenhum. Cálculos de custo e preço ficam em views (`security_invoker = true`), sem cache de aplicação.

**Realtime:**
- Desligado: `[realtime] enabled = false` (o app não usa tempo real).

## Authentication & Identity

**Provedor:**
- Supabase Auth (GoTrue) - a única forma de autenticação. Não existe autenticação própria no código.
- Implementação atual (Fase 2):
  - Login por e-mail e senha (`[auth.email] enabled = true`). Sem login social: todos os `[auth.external.*]` estão desligados.
  - Cadastro fechado: `enable_signup = false` (D8). A conta nasce por convite do admin (Studio, CLI ou `service_role`, nunca pelo app). Fecha o caso de abuso "criação de contas em massa".
  - Senha: mínimo de 12 caracteres, sem exigência de classe de caractere (`password_requirements = ""`, D9). Teto real de 72 bytes UTF-8 (limite do bcrypt): a tela precisa avisar, porque acentos ocupam 2 bytes.
  - Troca de senha exige reautenticação (`secure_password_change = true`).
  - Sessão: refresh token com rotação (`enable_refresh_token_rotation = true`, reuso permitido por 10 s). `jwt_expiry = 3600` hoje.
  - Anônimo e vínculo manual de contas desligados.
  - MFA: disponível na configuração (até 10 fatores), TOTP e telefone desligados.
  - SMS: desligado (`[auth.sms] enabled = false`, Twilio sem credencial).
- Vínculo da usuária com a confeitaria: tabela `membro` (`user_id` do `auth.users`) e RLS que usa `(select auth.uid())` (`supabase/migrations/20261203134702_membro.sql`, `policies_*.sql`). Não usa `app_metadata` nem `user_metadata` para autorização.

**PLANEJADO (Fase 3, decisões de 2026-12-03):**
- Recuperação de senha e SMTP (`[auth.email.smtp]`, `[local_smtp]`) entram na Fase 3. Hoje desligados.
- `jwt_expiry = 900` (15 min) com renovação da sessão no servidor (B4): o access token curto reduz a janela de uma sessão roubada.
- Turnstile CAPTCHA na proteção de login (B2), descrito acima.
- Front (Astro SSR) faz todas as chamadas ao Supabase no servidor, e o navegador nunca fala com a porta 54321 (B1). Cookies de sessão via `@supabase/ssr`, `HttpOnly`.

## Monitoring & Observability

**Error Tracking:** nenhum (sem Sentry ou equivalente).

**Logs:**
- Logs dos containers Docker no servidor de dev (`docker logs supabase_db_mecusta-pro`).
- Na nuvem: logs do próprio Supabase (painel). Cloudflare Workers: logs do Workers (**PLANEJADO**, Fase 3).
- Regra do projeto: nunca imprimir segredo, token ou dado de cliente em log ou relatório. A mensagem de erro de trigger não traz dado da linha.

**Analytics:** `[analytics] enabled = false` (Logflare/Vector desligados).

## CI/CD & Deployment

**Hosting:**
- Desenvolvimento: servidor de casa com Supabase CLI em Docker (não exposto à internet).
- Produção planejada: Supabase Cloud (banco e Auth) + Cloudflare Workers (front). **Ainda não há deploy.** `supabase db push` e `wrangler deploy` só com pedido explícito.
- No 1º `db push`, as constraints da Fase 2.1 (`nome_curto_permitidos`, `*_vigente_finito`, `*_arquivado_em_finito`) e os índices recriados conferem as linhas que já existirem na nuvem; um dado fora da regra faz o push falhar. Os dados da nuvem não foram verificados.

**CI Pipeline:**
- GitHub Actions, `.github/workflows/ci.yml`. Roda a cada push e pull request.
  - Job `seguranca`: gitleaks no histórico inteiro (`.gitleaks.toml`), `npm audit --audit-level=high`, `npm run licencas`.
  - Job `testes`: sobe o Supabase local (`npx supabase start` com `-x` para não subir Studio, Storage, Realtime, Mailpit, etc.), roda `supabase db reset`, depois `npm run db:test` e `npm run test:cobertura`, e para o Supabase.
- Permissões do workflow: `contents: read`; `persist-credentials: false`; actions fixadas por SHA de commit.
- Nenhum segredo do repositório no CI: o Supabase do CI é local e usa as chaves padrão públicas.
- Concorrência: um run por ref (`cancel-in-progress`).
- Pré-commit local: `infra/git-hooks/pre-commit` roda gitleaks no que está staged (instalar uma vez por clone; ver `infra/git-hooks/README.md`).

**Firewall do servidor de dev:**
- `infra/dev/servidor/supabase-local-firewall.sh` + `supabase-local-firewall.service` (systemd). Fecha 54320–54329 para qualquer origem que não seja o próprio host, na tabela `raw` (regra com `--syn`).

## Environment Configuration

**Variáveis de ambiente exigidas hoje:** nenhuma pelo app (ainda não há app). Pelos testes: as chaves vêm do `npx supabase status` em tempo de execução (`tests/integracao/ambiente.ts`), não de variável versionada.

**PLANEJADAS (Fase 3, nomes indicativos):**
- URL pública do Supabase e chave `anon` (pública, protegida pelo RLS), usadas só no servidor.
- Chave `service_role`: **nunca** no navegador e **nunca** em rota que atende a usuária. Só em tarefas administrativas do admin, fora do app.
- Chaves do Turnstile (chaves de teste da Cloudflare no local e no CI).
- `PUBLIC_APP_URL` (URL pública do app; nome neutro conforme a regra de marca).

**Segredos onde ficam:**
- Local: a CLI gera e guarda as chaves padrão; o `.env` (gitignored) é para o que for específico da instalação.
- Produção: painel do Supabase Cloud e do Cloudflare; nunca no repositório.
- Modelo: `.env.example` com campos vazios (ainda não criado; criar na Fase 3).

**Chaves referenciadas em `supabase/config.toml` via `env(...)`:** `OPENAI_API_KEY` (Studio), `SUPABASE_AUTH_SMS_TWILIO_AUTH_TOKEN` (SMS, desligado), `SUPABASE_AUTH_EXTERNAL_APPLE_SECRET` (OAuth, desligado), chaves `S3_*` em `[experimental]` (desligado). Só os nomes estão no arquivo; os valores não.

**Arquivos com segredo que existem no disco (não versionados):** `.env*` ignorados pelo `.gitignore`. Não são lidos nem citados neste mapa.

## Webhooks & Callbacks

**Incoming:** nenhum. Não há endpoint de webhook no código.

**Outgoing:** nenhum. Não há chamada HTTP de saída do app.

**Hooks do Auth (configurados, desligados):** `[auth.hook.before_user_created]` e `[auth.hook.custom_access_token]` estão comentados em `config.toml`. Se forem ligados, passam a ser pontos de integração com funções SQL no schema `auth`; exigem decisão antes de ativar.

**Redirecionamentos do Auth:** `site_url` e `additional_redirect_urls` (apontam para o front local, porta 3000). Na Fase 3 precisam ser trocados pela URL de produção por variável de ambiente, não editados no código.

---

*Integration audit: 2026-12-03; atualização incremental: 2026-12-04*
