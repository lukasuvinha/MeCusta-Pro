# 005 — Fase 2: Multi-confeitaria e segurança — plano

> Data: 2026-12-02 (madrugada, modo autônomo) · Status: **APROVADO em 2026-12-02 com ajustes em D4, D5, D9 e D14** (ver DECISOES
> e a seção 0 abaixo). Ainda não executado: a Fase 2 começa depois da Etapa C (correções da auditoria 004).
> Nada da Fase 2 foi executado. Base: Fase 1 fechada verde (`004-fase1-etapa-b.md`, 193 testes) e auditoria
> `004-auditoria-fase1.md` (achados A1–A13, ainda não validados).

## 0. Mudanças após a aprovação (2026-12-02)

| # | Antes (proposta) | Agora (decidido) | Efeito no plano |
|---|---|---|---|
| D4 | DELETE em `receita_ingrediente`, `custo_fixo` e `categoria` | arquivar em vez de apagar; nome único só entre não arquivados em `ingrediente`, `receita`, `produto` **e `categoria`**; DELETE só em `receita_ingrediente` e `custo_fixo` | tarefa nova **T4b** (`categoria.arquivado_em` + troca do índice); caso de abuso 9 ajustado; `categoria` sem DELETE é **a confirmar** |
| D5 | histórico só SELECT/INSERT | preço editável + `ingrediente_preco_correcao` imutável + view de impacto | tarefa nova **T5b**; casos de abuso 7 e 15 |
| D9 | senha 12 | senha 12, sem exigir tipos de caractere; teto real **72 bytes** (medido) | T7 ajustada |
| D14 | recomendação | aprovado + regra "nenhuma porta/API sem uso ligada" | T7 ajustada (revisar todos os serviços do `config.toml`) |

## 1. Objetivo

Transformar o banco "fechado para todos" da Fase 1 em "cada dona vê e mexe só na própria confeitaria", com:
`membro` (quem pertence a qual confeitaria), **policies** de RLS em todas as tabelas, **grants mínimos**
(fecha A1, A2, A6, A7), Auth com **cadastro fechado** e uma suíte de **ataques A × B com usuárias reais** no pgTAP.
Fora desta fase: telas, login no front, cookies/sessão (Fase 3), vendas (Fase 6).

## 2. Como vai funcionar (visão geral)

```
usuária faz login (Supabase Auth) ──► JWT com "sub" = id dela em auth.users
                                          │
requisição da API com o JWT ──► PostgREST usa o papel "authenticated" e expõe o JWT ao Postgres
                                          │
policy de RLS em cada tabela:  confeitaria_id pertence a uma linha de "membro" com user_id = auth.uid()
                                          │
linhas de outra confeitaria: simplesmente não existem para ela (SELECT vazio, UPDATE/DELETE afetam 0 linhas,
INSERT com confeitaria_id alheio é recusado com 42501)
```

Esboço da policy-padrão (D1):
```sql
create policy ingrediente_select on public.ingrediente
  for select to authenticated
  using (exists (select 1 from public.membro m
                 where m.confeitaria_id = ingrediente.confeitaria_id
                   and m.user_id = (select auth.uid())));
```
`(select auth.uid())` entre parênteses é a recomendação de desempenho do Supabase: o Postgres calcula uma vez por
consulta, e não uma vez por linha.

## 3. Dúvidas e decisões (com minha recomendação)

| # | Dúvida | Recomendação |
|---|---|---|
| D1 | Policies com subconsulta direta em `membro` ou função auxiliar `SECURITY DEFINER` (ex.: `minhas_confeitarias()`)? | **Subconsulta direta.** A policy de `membro` deixa cada usuária ver só as próprias linhas, então a subconsulta funciona sem privilégio extra. Sem `SECURITY DEFINER` some o risco A8 inteiro. Só mudar para função se o desempenho exigir (não deve, no volume do <USUARIO>). |
| D2 | Quem cria `membro`? | **Só o admin** (Studio/CLI/SQL), ao convidar a dona. **Nenhuma** policy de INSERT/UPDATE/DELETE em `membro` para `authenticated` (fecha A3, que é CRÍTICA). A dona só lê o próprio vínculo. |
| D3 | A dona pode criar ou apagar `confeitaria`? | **Não.** Só SELECT e UPDATE da própria (nome, markup, taxa, produção, meta). Criação junto com o convite, pelo admin (fecha A4 / caso 12). |
| D4 | DELETE: em quais tabelas a dona pode apagar? | **DECIDIDO:** arquivar em vez de apagar. Nome único (sem diferenciar maiúsculas) só entre os **não arquivados** em `ingrediente`, `receita`, `produto` e `categoria` — os três primeiros já estão assim; `categoria` ganha `arquivado_em` e índice parcial (T4b). DELETE só em `receita_ingrediente` e `custo_fixo`. Tela (Fase 4): nome que já existe arquivado → oferecer restaurar; restaurar com conflito → recusado (23505) com mensagem clara. *(Proposta original: DELETE também em `categoria`.)* |
| D5 | Histórico de preço (`ingrediente_preco`) editável? | **DECIDIDO (diferente da proposta):** preço **pode** ser editado (`qtd_embalagem`, `preco_embalagem`); cada UPDATE grava por trigger uma linha em `ingrediente_preco_correcao` (antigo, novo, `auth.uid()`, `now()`), que ninguém edita nem apaga. Sem DELETE de preço para a dona. View de impacto (receitas e produtos afetados) para o aviso antes de salvar. Desfazer pela tela por 30 dias (Fase 4) = nova correção. Vendas não mudam (snapshot, Fase 6). Fecha A5 pelo registro, não pela proibição. *(Proposta original: só SELECT/INSERT.)* |
| D6 | `vigente_desde` livre (pode retroagir)? | Aceitar **futuro** (reajuste agendado, D6 da Fase 1) e passado de no máximo 1 dia (corrigir um lançamento de ontem). Implementar com trigger que só vale para o papel `authenticated` (o seed, rodando como `postgres`, continua com a data fixa da planilha). |
| D7 | Grants: o que tirar? | (a) `revoke all ... from anon` em todas as tabelas e views de negócio (o visitante só vê o login) e `alter default privileges` para as próximas; (b) tirar `TRUNCATE, REFERENCES, TRIGGER, MAINTAIN` de `authenticated` (fecha A1, A7); (c) **privilégio por coluna** no UPDATE: `id`, `confeitaria_id`, `criado_em` nunca atualizáveis pelo cliente (fecha A6); (d) INSERT sem `id` e sem `criado_em` (o banco gera; fecha A10). Meta-teste para cada item. |
| D8 | Cadastro fechado: como? | `enable_signup = false` no `config.toml` (hoje está `true`) e o mesmo no painel do Supabase Cloud na Fase 3. Usuárias criadas pelo admin (local: Studio/seed de teste; produção: convite pelo painel). `enable_anonymous_sign_ins` já está `false`. |
| D9 | Senha mínima e confirmação de e-mail | **DECIDIDO:** `minimum_password_length` 6 → **12**, `password_requirements = ""` (sem exigir tipos de caractere), `secure_password_change = true`. Teto: **72 bytes** (limite do bcrypt, medido no GoTrue v2.198.0 local: 73 bytes → 400 `validation_failed`; conta bytes UTF-8, não letras). O pedido de 128 não é possível no Supabase Auth; a tela avisa ao passar de 72 bytes. Confirmação de e-mail e SMTP de produção: Fase 3. |
| D10 | Papéis em `membro` | `papel text not null check (papel in ('dona'))`. Allowlist com um valor só no MVP; "ajudante" entra depois, com policies próprias. |
| D11 | Usuária em mais de uma confeitaria | O modelo permite (PK `(confeitaria_id, user_id)`), e as policies funcionam para N confeitarias. A tela que escolhe a confeitaria ativa fica para a Fase 3. Teste: usuária em A e C vê A e C, nunca B. |
| D12 | Helpers de teste (criar usuária, "logar como") | **Escrever os nossos** (~30 linhas), num arquivo `supabase/tests/database/000-setup.sql` que roda primeiro e cria o schema `tests` só no banco de teste, em vez de instalar o pacote `basejump-supabase_test_helpers` (dependência a menos; e o Lukas entende cada linha). Funções: `tests.criar_usuaria(email)`, `tests.autenticar_como(email)`, `tests.sair()`. |
| D13 | Unicode nos nomes (A9) | Corrigir agora, no domínio `nome_curto`: `value is nfc normalized` + recusar caracteres invisíveis (U+200B–U+200F, U+2028–U+202F, U+2060–U+206F, U+FEFF). É pequeno e as telas de cadastro (Fase 4) já nascem com a regra. |
| D14 | API GraphQL (`/graphql/v1`) | **DECIDIDO:** tirar `graphql_public` de `[api] schemas`. Regra geral: nenhuma porta/API sem uso fica ligada; T7 revisa todo o `config.toml` e cada serviço ligado ganha um comentário com o motivo. |
| D15 | Testes de ataque pela API HTTP de verdade (com JWT real) | Na Fase 2, tudo em pgTAP (`set local role authenticated` + `request.jwt.claims`), que é o mesmo mecanismo que o PostgREST usa. Um teste HTTP de ponta a ponta (login real → `GET` em dado da B) entra na Fase 3 com Vitest, quando existir o cliente `supabase-js`. |
| D16 | Ordem das migrations | Migrations **novas** (a Fase 1 nunca foi para a produção, mas mesmo assim não se edita o que já existe): `membro`, `grants`, `policies_*` (uma por assunto), `nome_curto_unicode`. |

## 4. Casos de abuso desta fase (cada um vira teste)

Com duas donas reais (Ana → confeitaria A; Bia → confeitaria B), uma usuária sem vínculo (Caio) e o visitante:

1. **IDOR (caso 1):** Bia faz SELECT por id em cada tabela e view da A → vazio.
2. **Mover dado (caso 2):** Bia insere com `confeitaria_id` da A → 42501; Bia faz UPDATE de linha da A → 0 linhas; Bia move linha própria para A → recusado.
3. **Ligação cruzada (caso 3):** já garantida pelas FKs compostas; repetir com Bia logada (inclusive usando ids da A descobertos).
4. **Tomada de confeitaria (A3):** Bia insere `membro (A, Bia)` → recusado; Bia muda o próprio `membro` para A → recusado; Bia apaga o `membro` da Ana → 0 linhas.
5. **Criar confeitaria (A4, caso 12):** Bia e Caio tentam `INSERT` em `confeitaria` → recusado.
6. **Usuária sem vínculo:** Caio, logado, não vê nada em nenhuma tabela ou view.
7. **Histórico (A5, D5):** Ana corrige um preço (UPDATE) → aceito **e** aparece 1 linha em `ingrediente_preco_correcao` com antigo, novo,
   `corrigido_por` = Ana e data do banco; Ana tenta DELETE em `ingrediente_preco` → 0 linhas; INSERT com data de 1 ano atrás → recusado;
   Ana tenta UPDATE em `vigente_desde`/`ingrediente_id` → recusado (privilégio por coluna).
8. **Colunas protegidas (A6, A10):** Ana tenta UPDATE em `id`, `criado_em`, `confeitaria_id` → recusado (42501 por coluna); INSERT com `id` escolhido → recusado.
9. **Apagar em vez de arquivar (D4):** Ana tenta DELETE em `ingrediente`, `receita`, `produto` e `categoria` → 0 linhas (sem policy); DELETE em `receita_ingrediente` e `custo_fixo` → permitido. Categoria arquivada libera o nome; restaurar com nome em uso → 23505.
10. **Grants (A1, A2, A7):** meta-testes: `anon` sem nenhum privilégio em tabela/view de negócio; `authenticated` sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN; nenhuma policy com papel `public` ou `anon`.
11. **Policies completas:** meta-teste: toda tabela de negócio tem ao menos uma policy de SELECT `to authenticated`; nenhuma policy usa `using (true)`.
12. **Views (caso 9):** Ana lê as 4 views e vê só a A; os números do gabarito continuam iguais **lidos como Ana** (prova que o RLS não quebra os JOINs das views).
13. **Unicode (A9):** nome com espaço de largura zero e nome em NFD → recusados.
14. **Cadastro fechado:** conferir `enable_signup = false` (teste de configuração no relatório; o teste HTTP de signup fica para a Fase 3).
15. **Registro de correções imutável (D5):** Ana (e até o `postgres`, por trigger) tenta UPDATE, DELETE e TRUNCATE em
    `ingrediente_preco_correcao` → recusado; Ana tenta INSERT direto forjando `corrigido_por` = Bia → recusado (só o trigger grava);
    Bia não vê as correções da A; a view de impacto da Ana conta só receitas/produtos da A.

## 5. Tarefas (uma de cada vez; `db reset` + `test db` ao fim de cada uma)

| # | Tarefa |
|---|---|
| T1 | `000-setup.sql` com os helpers de teste (D12) + seed de teste com Ana, Bia e Caio em `auth.users` (só local) |
| T2 | Migration `membro` (+ RLS + policy de SELECT do próprio vínculo) + testes do caso 4 |
| T3 | Migration `grants` (D7) + meta-testes do caso 10 |
| T4 | Migrations de policies: `confeitaria`, cadastros (ingrediente, preço, categoria, receita, composição), `custo_fixo`, `produto` — uma por assunto, cada uma com os testes de ataque correspondentes |
| T4b | Migration `categoria_arquivamento` (D4): `arquivado_em` em `categoria`, troca de `categoria_nome_unico` por índice parcial entre ativos + testes do caso 9 |
| T5 | Trigger de `vigente_desde` (D6) + testes |
| T5b | Migration `ingrediente_preco_correcao` (D5): tabela + RLS + trigger AFTER UPDATE que grava a correção + trigger que recusa UPDATE/DELETE/TRUNCATE no registro + view `v_ingrediente_impacto` (`security_invoker`) + testes dos casos 7 e 15 |
| T6 | Migration `nome_curto_unicode` (D13) + testes |
| T7 | `config.toml`: `enable_signup = false`, senha 12, `password_requirements = ""`, `secure_password_change`, tirar `graphql_public`, revisar cada serviço ligado e comentar o motivo (D8, D9, D14) |
| T8 | Gabarito lido como Ana (caso 12) + atualização do `70_acesso` (agora `authenticated` com vínculo vê a própria confeitaria) |
| T9 | Auditoria "aja como atacante" da Fase 2 + aprendizado (policies, `auth.uid()`, grants por coluna, `SECURITY DEFINER`) + relatório |

## 6. Critérios de pronto

1. `db reset` + `test db` verdes, sem testes pulados; os 193 da Fase 1 continuam passando (ajustando só o `70_acesso`,
   cujo cenário muda de propósito: com vínculo, a dona passa a ver os próprios dados — mudança registrada no relatório).
2. Os 15 casos de abuso da seção 4 com teste passando.
3. Meta-testes: toda tabela com policy de SELECT `to authenticated`; nenhuma policy para `public`/`anon`; `anon` sem
   privilégios; `authenticated` sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN.
4. Achados A1, A2, A3, A4, A5, A6, A7, A9 e A10 da auditoria da Fase 1 fechados (ou explicitamente adiados por você).
5. `enable_signup = false` no `config.toml`.
6. Auditoria da Fase 2 sem achado CRÍTICO ou ALTO aberto.

## 7. Riscos

- **Mudar o `70_acesso`:** é o único teste da Fase 1 que muda de expectativa (por desenho). Para não parecer "afrouxar teste",
  o cenário antigo continua (usuária **sem** vínculo não vê nada) e o novo é acrescentado.
- **Diferença local × nuvem** nos grants padrão e no Auth: conferir no Supabase Cloud antes do 1º `db push` (Fase 3).
- **Desempenho das policies:** subconsulta por linha; com índice em `membro (user_id, confeitaria_id)` e `(select auth.uid())`
  deve ser irrelevante no volume do <USUARIO>. Medir com `explain analyze` no relatório.
- **Registro de correções × CASCADE (D5):** hoje apagar um ingrediente (só o admin) leva junto o histórico de preço (CASCADE).
  Se `ingrediente_preco_correcao` apontar para o preço com FK, esse apagamento passa a ser barrado (RESTRICT) ou apagaria o
  registro (CASCADE, proibido pela decisão). Proposta para a T5b: FK `RESTRICT` — ingrediente com correção registrada nunca é
  apagado, só arquivado, o que já é a regra de D4. Confirmar na discussão da T5b.
- **`categoria` sem DELETE (D4):** escolhida por segurança; a confirmar com o Lukas antes da T4b.
