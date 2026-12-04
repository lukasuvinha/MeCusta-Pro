# 010 — Fase 2: multi-confeitaria e segurança

**Data:** 2026-12-03 · **Branch:** `fase-2/multi-confeitaria` (a partir da `main`, 22 commits desde `d8fb52e` mais os do 02-09; **no GitHub só até `e50cb77` (fim do 02-07)**: os commits do 02-08 em diante ainda não foram enviados) · **Fase GSD:** 2 (planos 02-01 a 02-09; esta é a verificação final do 02-09)

> A auditoria "aja como atacante" desta fase está no relatório irmão `010-auditoria-fase2.md` (mesmo número, como o `004` na Fase 1).

## 1. Resumo

Pedido: fazer com que cada dona veja e mexa só na própria confeitaria, o visitante não veja nada e o cadastro fique fechado,
e fechar os achados A1 a A10 da auditoria `004`.
Entregue, no banco local: tabela `membro`, grants mínimos, RLS com policy em toda tabela, histórico de preço protegido, registro
imutável de correção de preço, nome único à prova de Unicode, configuração do Auth fechada e um roteiro de conferência da nuvem.
Tudo provado com usuárias de teste (Ana na confeitaria A, Bia na B, Caio sem vínculo) e com mutação (furo aberto de propósito,
teste visto vermelho).

**Suíte, rodada hoje com o banco recriado do zero (`db reset`): pgTAP 688/688 em 26 arquivos (`Result: PASS`) + Vitest 197/197
em 4 arquivos.** Cobertura do Vitest, `npm audit` (0 vulnerabilidades) e `npm run licencas` verdes. Nenhuma migration da Fase 1
foi editada (D16). **O CI do GitHub rodou verde (consultado em modo somente leitura) nos dois pushes já feitos da branch, `d2221af` e `e50cb77`; os commits do 02-08 e do 02-09 ainda não estão no GitHub, então o CI não rodou sobre eles.**

## 2. O que foi feito

Convenção da fase (vale para todos os planos): em cada tarefa de schema, primeiro o teste que falha pelo motivo certo (RED),
depois a migration (GREEN), depois a suíte inteira. Em todo ataque há um **controle positivo** (o mesmo comando feito pela Ana
passa; feito pela Bia falha), senão o teste poderia "passar" por outro motivo. As siglas D1 a D16 são as decisões da fase
(`02-CONTEXT.md`); A1 a A10 são os achados da auditoria `004`.

| Plano | O que entrou | Por quê (decisão) | Arquivos principais |
|---|---|---|---|
| 02-01 (tracer) | Tabela `membro` (quem pertence a qual confeitaria), helpers de teste, RLS de `ingrediente` | D1: policy com subconsulta direta em `membro` + `(select auth.uid())`, sem SECURITY DEFINER. D2: só o admin cria vínculo (fecha A3). D10/D11: papel só `dona`, uma usuária pode estar em N confeitarias. D12: helpers `tests.criar_usuaria/autenticar_como/sair` | `membro.sql`, `policies_ingrediente.sql`, `000-setup`, `15_membro`, `73_ataque_ingrediente` |
| 02-02 | Grants mínimos: `anon` sem nada, `authenticated` sem TRUNCATE/REFERENCES/TRIGGER/MAINTAIN, funções e sequências fechadas, objetos futuros nascem fechados (default privileges) | D7 (A1, A2, A7, A8). Decisão confirmada 4: `authenticated` sem NENHUM privilégio por padrão e grant explícito por coluna, porque privilégio de coluna é aditivo ao de tabela | `grants_base.sql`, `71_grants` |
| 02-03 | `categoria` passa a arquivar; `confeitaria` só lida e ajustada pela dona, sem INSERT nem DELETE | D4 (arquivar em vez de apagar), D3 (fecha A4: ninguém do app cria confeitaria) | `categoria_arquivamento.sql`, `policies_confeitaria.sql`, `17`, `74` |
| 02-04 | `ingrediente_preco`, `categoria`, `receita`, `receita_ingrediente` fechados por confeitaria; preço sem DELETE nem troca de data | D4, D5, D7 (A5, A6) | `policies_ingrediente_preco.sql`, `policies_receitas.sql`, `75`, `76` |
| 02-05 | `custo_fixo` (apagável) e `produto` (só arquiva; `receita_id` imutável); meta-testes de catálogo (`72`), isolamento em toda relação (`78`) e colunas protegidas pela API real (Vitest) | D4, D7; decisão 9: "coluna estrutural não se edita, arquiva e recria" | `policies_custo_fixo.sql`, `policies_produto.sql`, `72`, `77`, `78` |
| 02-06 | Preço retroativo só até 1 dia; registro imutável de correção de preço; view `v_ingrediente_impacto` | D6 (data), D5 (registro; A5). Decisão 1: a função do trigger é `SECURITY DEFINER`, mas mora no schema `interno`, que a API não expõe. Decisão 3: FK composta com RESTRICT | `vigente_desde_regra.sql`, `ingrediente_preco_correcao.sql`, `16`, `18`, `79` |
| 02-07 | `nome_curto` em NFC e sem caracteres invisíveis; `config.toml`: cadastro fechado, senha 12 (teto 72 bytes), reautenticação, GraphQL fora, serviços sem uso desligados | D13 (A9), D8, D9, D14. Decisão 2: faixa de invisíveis inclui U+00AD, U+3164 e U+2800 | `nome_curto_unicode.sql`, `supabase/config.toml`, `00_dominios`, `configuracao.test.ts` |
| 02-08 | Gabarito da planilha conferido lido como a Ana (`66`); roteiro SQL somente leitura para a nuvem | SEC-10; critério 7 do ROADMAP | `66_gabarito_como_ana`, `infra/producao/conferir-grants-nuvem.sql` |
| 02-09 | Esta verificação, este relatório e a auditoria | regras do Lukas: suíte verde antes do relatório; auditoria só relata | `010-*.md` |

Decisões confirmadas na aprovação dos planos (2026-12-02), resumidas: OQ1 função SECURITY DEFINER fora de `public`; OQ2 faixa
de invisíveis ampliada; OQ3 FK composta no registro; OQ4 `authenticated` sem privilégio por padrão; OQ5 usuárias de teste criadas
dentro de cada arquivo (nada no `seed.sql`); OQ6 um smoke HTTP "Ana lê a A" e nenhum ataque A×B por HTTP (fica para a Fase 3,
D15); OQ8 FKs de `membro` com RESTRICT; OQ9 a dona não muda `ingrediente.unidade`; OQ10 `service_role` intocado; OQ11 aceitar que
o dono do banco pode desligar o trigger do registro (ver §5). Texto completo em `DECISOES.md`.

### Saídas RED (resumidas e sanitizadas)

O RED de cada tarefa foi visto e guardado nas SUMMARY (`.planning/phases/02-multi-confeitaria-e-seguranca/02-0N-SUMMARY.md`).
O primeiro, do tracer, mostra o tipo certo de falha (o teste roda até esbarrar no objeto que a migration vai criar):

```
psql:.../73_ataque_ingrediente.test.sql:32: ERROR:  relation "public.membro" does not exist
```

Não é erro de sintaxe nem de fixture: é exatamente o que falta. Um RED que falha por outro motivo não prova nada.
Como o CLAUDE.md do projeto proíbe commit com `npm test` vermelho, cada tarefa tem um commit só, feito já com a suíte verde; o
RED foi executado e registrado, mas não commitado separado.

## 3. Testes

Contagem de hoje (banco recriado do zero), por nível da pirâmide do projeto:

| Nível | Onde | Quantidade |
|---|---|---|
| Unidade (regra isolada, tabela, domínio, view, gabarito) | pgTAP `00`, `01`, `10`–`18`, `50`, `60` (13 arquivos) | 275 |
| Unidade (código JS) | Vitest `tests/unidade/verificar-licencas.test.ts` | 36 |
| Integração no banco (o dado atravessa camadas) | pgTAP `65`, `66`, `70` | 86 |
| Meta-testes de catálogo (vigiam grants e policies, inclusive de tabela futura) | pgTAP `71`, `72` | 41 |
| Integração pela API (HTTP real, sem mock) | Vitest `acesso-logado` (3), `configuracao` (12) | 15 |
| Ataque (A × B, sem vínculo, valores absurdos, histórico) | pgTAP `73`–`79` | 283 |
| Ataque pela API (visitante e autenticada sem vínculo) | Vitest `acesso-sem-vinculo` | 146 |
| Preparo (helpers) | pgTAP `000-setup` | 3 |
| **Total** | 26 arquivos pgTAP + 4 Vitest | **688 + 197** |

No fim da Fase 1.2 eram 209 testes pgTAP e 129 Vitest (`009`); esta fase acrescentou 479 e 68. A divisão em níveis é minha
(classifiquei cada arquivo pelo assunto principal); o número exato por arquivo está no `select plan(N)` de cada um.

### Mutações consolidadas (conferidas nas SUMMARY 02-01 a 02-08)

Mutação = abrir o furo de propósito no banco local, ver o teste certo ficar vermelho e desfazer com `db reset`. Teste de ataque
que não fica vermelho com o furo aberto não prova nada.

**Achados da auditoria 004:**

| Achado | Teste | Furo aberto (visto vermelho: sim) | Plano |
|---|---|---|---|
| A1 TRUNCATE | `71` | `grant truncate on custo_fixo to authenticated`: sim | 02-02 #1 |
| A2 anon com DML / policy sem `to` | `71`, `72`, Vitest | `grant select on produto to anon`: sim (pgTAP e HTTP); policy de SELECT em `produto` sem `to`: sim | 02-02 #2, HTTP 1; 02-05 T2 #1 |
| A3 tomada via `membro` | `15` | `grant insert` + policy de INSERT em `membro`: sim (pgTAP e HTTP); `grant update (confeitaria_id)` + policy permissiva: sim | 02-01 T2 #1, #2; 02-02 HTTP 2 |
| A4 criar confeitaria | `74` | `grant insert` + policy de INSERT em `confeitaria`: sim | 02-03 #2 |
| A5 histórico reescrevível | `16`, `79` | `disable trigger correcao_imutavel_linha`: sim; `grant insert` + policy no registro: sim | 02-06 T2-1, T2-2 |
| A6 colunas do servidor | `73`, `72`, `18`, Vitest | `grant update (confeitaria_id)` em `ingrediente`: sim; `(id, criado_em)` em `confeitaria`: sim; `(vigente_desde)`: sim; `(id)` em `custo_fixo` (HTTP): sim | 02-01 #3; 02-03 #4; 02-04 T1 #2; 02-05 T2 #4 |
| A7 MAINTAIN | `71` | `grant maintain on ingrediente to authenticated`: sim | 02-02 #3 |
| A8 SECURITY DEFINER | `71` | função SECURITY DEFINER criada em `public`: sim; função do registro movida para `public`: sim | 02-02 #4; 02-06 T2-5 |
| A9 Unicode | `00`, `73` | `drop constraint nome_curto_nfc`: sim; `nome_curto_sem_invisiveis`: sim | 02-07 T1-1, T1-2 |
| A10 oráculo de UUID | `73`, `72`, Vitest | `grant insert (id) on ingrediente to authenticated`: sim | 02-01 #2 |

**Casos de abuso 1 a 15 (005 §4):**

| # | Caso | Teste | Furo visto vermelho (plano) |
|---|---|---|---|
| 1 | IDOR | `73`–`78` | policy de SELECT `using (true)` em `ingrediente`, `confeitaria`, `receita`, `ingrediente_preco` (02-01 #1; 02-03 #3; 02-04) |
| 2 | Mover dado | `73`–`77` | `grant update (confeitaria_id)` (02-01 #3); policy de INSERT permissiva (02-04 T1 #1; 02-05 #3) |
| 3 | Ligação cruzada | `75`, `76`, `77` | `drop constraint receita_ingrediente_ingrediente_fk` (02-04 T2 #7); **extra de hoje, nesta verificação:** `drop constraint ingrediente_preco_ingrediente_fk` deixou `75` #28 vermelho e `drop constraint produto_receita_fk` deixou `77` #57 vermelho; desfeito com `db reset` |
| 4 | Tomada de confeitaria | `15` | 02-01 T2 #1, #2 |
| 5 | Criar confeitaria | `74` | 02-03 #2 |
| 6 | Sem vínculo | `73`, `78`, `70`, Vitest | `drop policy membro_select_proprio` (02-01 #4; 02-08 T1-2); policy `using (true)` (Caio vê tudo) |
| 7 | Histórico | `79`, `75`, `18` | `disable trigger ingrediente_preco_limita_vigente_desde` (02-06 T1-1); `grant delete` em preço (02-04 T1 #3); `grant update (vigente_desde)` (02-04 T1 #2) |
| 8 | Colunas protegidas | `73`–`77`, `72` | 02-01 #2, #3; 02-03 #4; 02-04 T2 #8; 02-05 T2 #3 |
| 9 | Apagar × arquivar | `17`, `76`, `77`, `72` | índice sem `WHERE` (02-03 #1); `grant delete` em categoria, receita, produto (02-04 T2 #2, #4; 02-05 T1 #4) |
| 10 | Grants | `71` | 02-02 #1 a #5 |
| 11 | Policies completas | `72` | policy sem `to` (02-05 T2 #1); `grant update` de tabela inteira (02-05 T2 #3) |
| 12 | Views | `78`, `66` | `security_invoker = false` nas views de baixo e em `v_ingrediente_impacto` (02-05 T2 #2b-d; 02-06 T2-4; 02-08 T1-1b, T1-1c, T1-3) |
| 13 | Unicode | `00`, `73` | 02-07 T1-1, T1-2 |
| 14 | Cadastro fechado | `configuracao.test.ts` | `enable_signup = true` + restart (02-07 T2-1) |
| 15 | Registro imutável | `16`, `79` | 02-06 T2-1 a T2-5 |

Furos que **não** ficaram vermelhos (registrados com honestidade, não são falha do teste): uma policy de UPDATE ou de DELETE
permissiva sozinha não vaza, porque UPDATE e DELETE com `WHERE` só alcançam linhas que a policy de SELECT deixa ver (02-03 #6,
02-04 T2 #1; aprendizado em §6). E `security_invoker = false` só na `v_produto_preco` não vaza, porque ela faz JOIN com views
que continuam `invoker` (02-05 T2 #2a, 02-08 T1-1); os furos substitutos nas views de baixo ficaram vermelhos. Observação: o
SUMMARY do 02-06 fala em 10 furos e a tabela dele lista 9 linhas; usei as linhas.

## 4. Decisões tomadas e dúvidas

Decidido durante a execução (registrado no `DECISOES.md` com data):
- Ordem dos grants: `revoke all` na tabela primeiro e grants por coluna depois, na mesma migration (privilégio de coluna soma ao de tabela).
- Forma única de policy (D1) e meta-teste `72` que reprova qualquer policy fora dela.
- Registro de correção imutável por trigger de linha e de comando (e não só por falta de GRANT).
- Roteiro de conferência da nuvem em SQL puro de catálogo, em transação `read only`.
- Desvio do 02-08: a mutação planejada (`v_produto_preco` sem `security_invoker`) não fica vermelha; os testes foram mirados nas views de baixo.

Precisa de você (nada bloqueia o fechamento local; são decisões):
- **Decisão a confirmar 10:** aceitar que o dono do banco (`postgres`) consegue desligar o trigger do registro de correções (§5).
- Validar a auditoria `010-auditoria-fase2.md` e dizer quais achados viram plano de correção.

## 5. Riscos e pendências

Pendências (cada uma já tem fase):
1. **Roteiro da nuvem** `infra/producao/conferir-grants-nuvem.sql`, na Fase 3, só com pedido seu: PARTE 1 antes do primeiro
   `npx supabase db push`; PARTE 2 depois do `db push` e antes do primeiro `npx wrangler deploy`. Qualquer `FALHA` impede o deploy.
2. **Ataques A × B por HTTP** (D15): Fase 3. Hoje os ataques A×B são em pgTAP, no banco; pela API real só há visitante, sem vínculo, o smoke da Ana e a configuração.
3. **Desfazer correção de preço e aviso de impacto na tela** (a view `v_ingrediente_impacto` já existe): Fase 4.
4. **Religar o `local_smtp`** (Mailpit) quando houver e-mail de convite; hoje está desligado (D14).
5. **CI**: verde até `e50cb77` (02-07). Os commits do 02-08 e do 02-09 só serão checados pelo CI depois do próximo `git push`, que só sai com pedido seu. Vermelho no CI = a fase não fecha, então o CI é a última checagem real.
6. **Checklist de deploy da Fase 3:** nunca `db push --include-seed` (A11); `config push` para a nuvem não foi feito (o `config.toml` mudou, e a nuvem tem painel próprio).
7. **Pós-fase:** rodar `/gsd-map-codebase` numa sessão nova na pasta do projeto, depois de validar a auditoria (critério 8 do ROADMAP: o mapa `.planning/codebase/` está defasado desde a Fase 1.2).

Riscos e limites aceitos:
- **O dono `postgres` pode desligar os triggers do registro** (decisão a confirmar 10). Os triggers barram `authenticated`, `service_role` e acidentes do `postgres`, não um ato deliberado do admin. Só o admin (Studio/CLI) chega lá; não existe superusuário dentro do app.
- **NBSP (U+00A0) aceito no nome** (D13): "Ovo" e "Ovo" com NBSP podem coexistir; está caracterizado em teste.
- **LOCK residual:** `custo_fixo` e `receita_ingrediente` mantêm DELETE de tabela (D4), então um `LOCK TABLE ... ACCESS EXCLUSIVE` direto por conexão SQL como `authenticated` poderia travar a tabela. Pela API (PostgREST) não é alcançável; só com conexão SQL direta, que a usuária não tem.
- **A fase só foi provada no banco local.** Nada foi rodado na nuvem, e a diferença local × nuvem (default privileges) é exatamente o que o roteiro vai conferir.

Observações sobre o GitHub (verificadas hoje em modo somente leitura; nada foi alterado): o repositório é público, com
Secret scanning e Push protection ligados, criação de PR restrita a colaboradores, e **sem regra de proteção na `main`** nem
Dependabot de segurança. Tratadas como observação na auditoria.

### Mudanças no CLAUDE.md (+ espelho idêntico)

Onde: seção "Armadilhas conhecidas" do `CLAUDE.md` da raiz, copiada inteira para `Claude-Outputs/CLAUDE.md` (`cmp` sem diferença).
Acrescentei 5 armadilhas aprendidas nesta fase, porque cada uma custou uma ida e volta de teste:
1. Trigger BEFORE roda antes do WITH CHECK do RLS (o teste de ataque precisa de dado válido para a regra; senão falha pelo motivo errado).
2. Grants por coluna somam aos de tabela e um `revoke` de tabela apaga os de coluna (sempre `revoke all` antes, na mesma migration).
3. Teste Vitest nunca corrige preço (cria linha imutável que nenhum `afterAll` consegue limpar).
4. Mudar `supabase/config.toml` exige `npx supabase stop && npx supabase start` (o `db reset` não recria os containers).
5. Tabela nova nasce sem privilégio para `anon`/`authenticated` (default privileges): precisa de grant explícito na migration que a cria.

## 6. Aprendizado: o que estudar a partir desta fase

**RLS × GRANT: duas portas em sequência.** O GRANT responde "posso tentar este comando nesta coluna?" (falha com 42501 `permission
denied for table`). O RLS responde "em quais linhas?" (filtra no SELECT, 0 linhas no UPDATE/DELETE, 42501 `row-level security` no
INSERT). Aqui, `ingrediente` dá `grant update (nome, observacoes, arquivado_em)` e a policy exige que a linha seja da minha
confeitaria. Os testes conferem a **mensagem** do erro para provar qual porta barrou. Estude: `has_column_privilege`, `pg_policies`.

**`(select auth.uid())` e o `select` em volta.** `auth.uid()` é uma função; sem o `select`, o Postgres pode reavaliá-la a cada
linha. Com `(select auth.uid())` ela vira um InitPlan, calculado uma vez por consulta. No plano de execução abaixo, repare nos
`InitPlan 1` e `InitPlan 2`: o `auth.uid()` roda uma vez, não 14.

**Grants por coluna são aditivos.** `grant update on tabela` libera todas as colunas; `grant update (nome) on tabela` libera só
uma; juntos, vale a soma. Um `revoke update on tabela` apaga também os grants de coluna daquela tabela. Por isso a regra é
`revoke all` e depois os grants por coluna, na mesma migration. Colunas como `id`, `criado_em`, `confeitaria_id` ficam de fora
do UPDATE: é isso que fecha A6 e A10.

**SECURITY DEFINER.** Por padrão a função roda com o poder de quem chama (INVOKER). DEFINER roda com o poder do dono: é um poder
emprestado. Só é necessário no trigger do registro, porque a dona não pode inserir ali, mas o registro precisa ser escrito
quando ela corrige um preço. A blindagem: `set search_path = ''` (nomes sempre qualificados), schema `interno` que a API não
expõe, sem EXECUTE para a API e `returns trigger` (não vira RPC). Já a regra da data (D6) é INVOKER de propósito: ela precisa
saber QUEM chama (`current_user`), e em DEFINER o papel viraria `postgres`.

**Trigger BEFORE × AFTER e a ordem em relação ao RLS.** BEFORE roda antes de gravar e pode recusar (regra da data, imutabilidade);
AFTER roda depois que a linha valeu (registrar a correção). O BEFORE roda **antes** do WITH CHECK do RLS: um ataque de teste com
dado inválido seria barrado pelo trigger, não pelo RLS, e "passaria" pelo motivo errado. Daí o payload dos ataques ser válido
para todas as outras camadas.

**Default privileges.** No Supabase, objetos novos no schema `public` nascem com tudo para `anon` e `authenticated`.
`alter default privileges ... revoke` faz os objetos futuros nascerem fechados. O meta-teste do `71` e o roteiro da nuvem
conferem isso olhando o catálogo (`pg_default_acl`), o que também vale para tabelas que ainda não existem.

**NFC × NFD.** "é" pode ser um caractere (U+00E9, NFC) ou dois (e + acento, NFD). Visualmente iguais, bytes diferentes: o índice
único trataria como nomes diferentes. A constraint `nome_curto_nfc` do domínio aceita só NFC; `nome_curto_sem_invisiveis`
recusa espaços de largura zero e afins. Estude: `normalize(texto, NFC)` e `constraint` de domínio.

**UPDATE e DELETE precisam enxergar a linha.** Com `WHERE`, o comando lê colunas e por isso passa antes pela policy de SELECT.
Por isso uma policy permissiva de UPDATE sozinha não vaza nada (mutação 6 do 02-03). Sem `WHERE`, não lê nada e só a policy do
comando importa (mutação 1b do 02-05).

**O que estudar a seguir:** `EXPLAIN ANALYZE` com RLS (índice em coluna usada na policy), `FORCE ROW LEVEL SECURITY`, o que o
PostgREST faz com o JWT (`request.jwt.claims`), e testes de concorrência (a auditoria tenta duas correções ao mesmo tempo).

## 7. Comandos para conferir

Tudo no banco local, na pasta do projeto. O `db reset` apaga e recria o banco local (dados fictícios); não use contra a nuvem.

```bash
# 1. Suíte completa do banco, banco recriado do zero (esperado: Files=26, Tests=688, Result: PASS)
npx supabase db reset && npx supabase test db

# 2. pgTAP + Vitest (esperado: Vitest 4 arquivos, 197 testes)
npm test

# 3. Cobertura, vulnerabilidades e licenças
npm run test:cobertura && npm audit --audit-level=high && npm run licencas

# 4. Nenhuma migration da Fase 1 alterada, apagada ou renomeada (esperado: nenhuma saída)
git diff --name-only --diff-filter=DMR d8fb52e -- supabase/migrations/

# 5. Registro de correção vazio depois do npm test (esperado: 0)
docker exec -i "$(docker ps --filter name=supabase_db_ --format '{{.Names}}' | head -n1)" \
  psql -U postgres -d postgres -At -c "select count(*) from public.ingrediente_preco_correcao"

# 6. Roteiro da nuvem rodado no banco LOCAL (esperado: linhas |OK e RESULTADO_GERAL|OK)
docker exec -i "$(docker ps --filter name=supabase_db_ --format '{{.Names}}' | head -n1)" \
  psql -U postgres -d postgres -At -v ON_ERROR_STOP=1 < infra/producao/conferir-grants-nuvem.sql

# 7. gitleaks no que mudou na fase (esperado: no leaks found)
gitleaks git --log-opts="d8fb52e..HEAD" --redact

# 8. Espelho do CLAUDE.md (esperado: nenhuma saída)
cmp CLAUDE.md Claude-Outputs/CLAUDE.md

# 9. Todas as policies do projeto: todas "to authenticated", nenhuma para public/anon (27 linhas hoje)
docker exec -i "$(docker ps --filter name=supabase_db_ --format '{{.Names}}' | head -n1)" \
  psql -U postgres -d postgres -c "select tablename, policyname, cmd, roles from pg_policies where schemaname='public' order by tablename, cmd"
```

**Studio pelo túnel SSH** (as portas 54320–54329 ficam fechadas para a rede; ver `infra/dev/servidor/`). No seu PC:

```bash
ssh -N -L 54323:localhost:54323 -L 54321:localhost:54321 -L 54322:localhost:54322 <HOST_SERVIDOR>
# depois abra http://localhost:54323  (Studio; só dados fictícios)
```

**Subconsulta em `membro` e o índice `membro_user_idx`, como a Ana.** Num SQL Editor do Studio (ou `psql`), o bloco abaixo cria a
Ana de mentira, vira ela e mostra o plano; o `rollback` no fim desfaz tudo. O `set local enable_seqscan = off` está lá porque,
com tabelas de poucas linhas, o Postgres corretamente prefere ler a tabela inteira (mais barato que usar o índice); desligar a
leitura sequencial só mostra que o índice existe e é usável. Rodei assim hoje:

```sql
begin;
select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel)
  values ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona');
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
set local enable_seqscan = off;
explain (analyze, costs off, timing off, summary off) select * from public.ingrediente;
rollback;
```

Saída de hoje (`tests.criar_usuaria` existe depois de um `npx supabase test db`; o `db reset` apaga o schema `tests`):

```
 Seq Scan on ingrediente (actual rows=14 loops=1)
   Filter: (ANY (confeitaria_id = (hashed SubPlan 3).col1))
   Rows Removed by Filter: 2
   SubPlan 3
     ->  Result (actual rows=1 loops=1)
           One-Time Filter: ((InitPlan 2).col1 = (InitPlan 1).col1)
           InitPlan 1 / InitPlan 2   (o auth.uid() calculado uma vez)
           ->  Index Only Scan using membro_user_idx on membro m (actual rows=1 loops=1)
                 Index Cond: (user_id = (InitPlan 1).col1)
```

A Ana vê 14 ingredientes (2 foram removidos pelo filtro: são da confeitaria B). Sem o `enable_seqscan = off`, a mesma consulta
mostra `Seq Scan on membro` no lugar do `Index Only Scan`, pelo motivo acima. Com milhares de vínculos o índice passa a ser escolhido.

## Pendente de decisão / o que ficou sem commit

- Nenhum push foi feito por este plano (a branch já estava no GitHub até `e50cb77`, enviada antes) e nada foi rodado na nuvem.
- Os arquivos do GSD (`.planning/STATE.md`, `ROADMAP.md`, `REQUIREMENTS.md` e o SUMMARY do 02-09) não são commitados por este plano (`commit_docs: false`); o orquestrador os versiona à parte.

## Revisão de consistência da documentação

Por que esta revisão: a documentação "viva" (README, CLAUDE.md, ESCOPO, STATUS, DECISOES, os arquivos do GSD) é lida no
começo de toda sessão, por você e pelo Claude. Quando dois arquivos dizem coisas diferentes sobre o mesmo fato (o repositório
é público ou privado? o Secret scanning está ligado?), a próxima sessão pode agir com base na versão velha. A regra usada
foi a das "fontes da verdade": corrigir só o que contradiz o estado atual, conferido em 2026-12-03, e **não** reescrever
relatórios numerados antigos nem `.planning/phases/**`, que são histórico (o que está velho neles vai listado no fim).
Conceito para estudar: *single source of truth* e "documentação como código" (doc também tem bug, e bug de doc se corrige
com a mesma disciplina de um bug de código: achar, corrigir no lugar certo, registrar).

**Decisão nova (2026-12-03, DECISOES → "Processo e ferramentas"):** `Claude-Outputs/` fica **público e versionado de forma
permanente**; não volta ao `.gitignore` em momento nenhum. Motivos: (1) levar o contexto inteiro do projeto entre estações de
trabalho pelo próprio git (clonar = ter planos, relatórios, auditorias e decisões); (2) servir de exemplo real de como o
projeto foi desenvolvido com IA. A decisão antiga de 2026-12-01 ("versionado enquanto o repo for privado; volta ao
`.gitignore` antes de abrir") foi riscada com ponteiro para a nova, sem apagar o histórico de decisões.

| Arquivo | O que mudou | Por quê |
|---|---|---|
| `CLAUDE.md` (raiz), seção "Projeto", item "Repositório" | "público" → "público desde 2026-12-02 (AGPL-3.0-only)" + `Claude-Outputs/` público e versionado **de forma permanente** (DECISOES 2026-12-03), com os dois motivos | registrar a decisão nova onde as regras moram |
| `CLAUDE.md`, seção "GSD (motor das fases)", 1º parágrafo | acrescentados a versão `1.24.0` e "desde 2026-12-02" | o texto não dizia a versão nem quando o GSD entrou |
| `CLAUDE.md`, título "Estrutura de `Claude-Outputs/`" | "(versionado e público)" → "(versionado e público para sempre)" | mesma decisão |
| `Claude-Outputs/CLAUDE.md` | cópia idêntica da raiz (`cmp` silencioso) | regra do espelho |
| `Claude-Outputs/DECISOES.md` | decisão nova de 2026-12-03 (fim de "Processo e ferramentas"); entradas de 2026-12-01 "repo privado por enquanto" e "`Claude-Outputs/` volta ao `.gitignore` antes de abrir" riscadas com ponteiro; nota na pendência do hostname ("falta só o histórico" → histórico já reescrito no `007` e publicado no `008`); pendência nova: proteção da `main` e Dependabot security updates desligados | as entradas antigas ainda pareciam vigentes; a pendência do hostname já estava resolvida; as proteções que faltam viram decisão sua |
| `README.md` | nota sobre `Claude-Outputs/` diz "permanente" e os motivos; GSD com data de adoção e o `006`; "Contribuindo": só colaboradores conseguem abrir PR (*Collaborators only*), quem é de fora abre issue | o README dizia que PR de fora "fica aberto", o que não é mais possível com a opção ligada |
| `CONTRIBUTING.md`, seção "Pull requests externos" | "você pode abrir o PR" → hoje só colaboradores abrem PR; proposta vai por issue; a restrição é revista quando o CLA existir | mesmo motivo (configuração conferida em 2026-12-03) |
| `Claude-Outputs/ESCOPO.md` §1 e §8 | "Depois: vitrine pública… até lá privado" → público desde 2026-12-02 (AGPL-3.0-only); comentário da árvore: "volta ao .gitignore antes de abrir" → "versionado e público de forma permanente" | contradiziam o estado e a decisão nova |
| `.gitignore` (comentário do topo) | acrescentados os dois motivos e "É PERMANENTE: não volta a ser ignorado"; referência às decisões de 2026-12-02 e 2026-12-03 | o comentário é o primeiro lugar onde alguém pensaria em "reativar" a linha |
| `Claude-Outputs/STATUS.md` | "Fim da Fase 2 (agendado)" → auditoria feita (B1–B2 MÉDIA, B3–B5 BAIXA, aguardando você), falta o map-codebase e marcar a fase; "Com você": saíram "decidir Collaborators only" e "conferir Secret scanning", entrou a decisão sobre proteção da `main`/Dependabot e o estado das branches antigas; "Repositório": público desde 2026-12-02, AGPL, proteções ligadas, CLA pendente, branch `fase-2` no GitHub | itens já resolvidos apareciam como pendentes; "só a `main` existe no GitHub" deixou de ser verdade |
| `.planning/STATE.md` (só "Pending Todos" e "Blockers") | "Próximo: `/gsd-execute-phase 2`" → validar a auditoria 010 e pedir o push; bloqueio "falta ligar visibilidade pública, Secret scanning e Push protection" → resolvido, com o que ainda está em aberto | a fase já foi executada e as três opções já estão ligadas; frontmatter intacto |
| `.planning/REQUIREMENTS.md`, rastreabilidade | `SEC-01 … SEC-10 | Pending` ganhou a explicação "implementados localmente; viram Complete quando a fase fechar" | as caixas estão marcadas, mas a fase não fechou; não marquei Complete para não antecipar a sua validação |
| `.planning/PROJECT.md` | "Phase 1 (falta validar a auditoria)" → validada em 2026-12-02; Phase 2 "executada localmente; aguarda auditoria 010"; linha nova em Key Decisions (repo público, `Claude-Outputs/` para sempre); data do rodapé | dois estados velhos e a decisão nova |
| `.planning/ROADMAP.md`, lista de fases | Phase 2 ganhou "(executada localmente, 9/9 planos; aguarda a validação da auditoria 010 e o push)" | a lista não dizia em que pé a fase está |
| `Claude-Outputs/ROADMAP.md` (apontador) | "a Etapa C entrou como fase 1.1" + "absorvida pela Fase 2 em 2026-12-02; a 1.2 foi inserida e concluída pelo PR #1" | o apontador descrevia só o começo da história |
| `.planning/codebase/*.md` (7 arquivos) | nota no topo: mapa de 2026-12-02 (`30a8ae7`), defasado, remapeamento completo pendente; correções pontuais: `STRUCTURE` (contagem pgTAP 26/688 e `Claude-Outputs/` permanente), `TESTING` (contagens e Vitest instalado), `CONCERNS` (contagens), `INTEGRATIONS` (CI existe), `STACK` (Vitest e supabase-js instalados) | contradições factuais; o resto fica para o `/gsd-map-codebase` |
| `infra/git-hooks/README.md`, camada 3 | Secret scanning + Push protection "ligados no repositório; conferido em 2026-12-03" | a lista de camadas não dizia se a camada 3 existe de fato |
| este relatório (`010`) | esta seção | registrar o que mudou, inclusive no `CLAUDE.md` (regra do projeto) |

Números citados como estado atual (fonte: `02-09-SUMMARY.md`): pgTAP 26 arquivos / 688 asserções; Vitest 4 arquivos / 197
testes; cobertura 82,14% statements, 89,23% branches, 71,42% functions, 85,71% lines; `npm audit` 0 vulnerabilidades.

Fatos do GitHub conferidos em 2026-12-03 (pelo orquestrador, só leitura): repositório público, AGPL-3.0; "Collaborators only"
ligado; Secret scanning e Push protection ligados; **sem** branch protection/ruleset na `main`; Dependabot security updates
**desligado**. Os dois últimos foram registrados como fato e pendência, não como proteção existente.

**Desatualizado em relatórios antigos (não editados, são histórico):**
- `Claude-Outputs/002-t0-ambiente-e-firewall.md:247` — "versionar `Claude-Outputs/` é intencional enquanto o repo for privado" (agora permanente).
- `002:251-252` — CLAUDE.md "privado por enquanto" e "volta ao `.gitignore` antes de abrir" (substituídos em 2026-12-02/03).
- `002:257-259` — ESCOPO "até lá privado" e pendência "antes de abrir o repositório" (`.gitignore`, histórico): feitas/substituídas (`007`, `008`).
- `002:261` — `.gitignore` com a linha `#Claude-Outputs/` comentada "para reativar": a linha foi removida e não volta.
- `Claude-Outputs/006-gsd-instalacao-e-uso.md:132` — "aceitável para um repositório privado" (o repo é público desde 2026-12-02).
- `006:368` — "o nome antigo continua só no histórico, com pendência de limpeza antes de abrir" (histórico reescrito no `007`).
- `006:371` — pendências "validar a auditoria 004" e "limpar o histórico antes de abrir" (ambas feitas em 2026-12-02).
- `Claude-Outputs/007-preparacao-repositorio-publico.md:232` e `:241` — "ligar Secret scanning e Push protection" (ligados).
- `Claude-Outputs/008-publicacao-force-push.md:127-131` — proteções "só depois de mudar a visibilidade" e `:165-168` checklist para ligá-las (feito).
- `Claude-Outputs/009-fase1.2-licenca-integracao-ci.md:50-53` e `:168` — "decidir/ligar Collaborators only" (ligado).
- `.planning/phases/01.2-licenca-contribuicao-integracao-ci/01.2-VERIFICATION.md:16` — "dar push… decidir Collaborators only" (push feito, PR #1 mesclado, opção ligada).
- Contagens "10 arquivos / 193 testes" em `003`, `004-fase1-etapa-b`, `005`, `006`, `007`, `008` e `.planning/phases/01-*` são o retrato da Fase 1 na data: corretas como histórico, não como estado atual.
