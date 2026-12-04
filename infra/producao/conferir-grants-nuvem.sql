-- =====================================================================================
-- conferir-grants-nuvem.sql — roteiro SOMENTE LEITURA para provar, no Supabase Cloud, que os
-- grants, as policies, as views e as funções ficaram iguais aos do banco local (Fase 2, plano 02-08)
-- =====================================================================================
--
-- PARA QUE SERVE
--   No Supabase Cloud, os "default privileges" (privilégios que todo objeto novo recebe de graça)
--   dão TUDO a anon e authenticated em tabelas, sequências e funções do schema public. As migrations
--   da Fase 2 revogam isso (grants_base e seguintes) e o banco local prova com a suíte pgTAP
--   (71_grants e 72_policies). A nuvem NÃO roda a suíte pgTAP. Este roteiro refaz as mesmas
--   perguntas ao CATÁLOGO do Postgres de lá e imprime uma linha por pergunta:
--       nome_da_verificacao|OK      ou      nome_da_verificacao|FALHA
--   e, na última linha, RESULTADO_GERAL|OK (tudo certo) ou RESULTADO_GERAL|FALHA.
--   Conceito: o catálogo (pg_class, pg_policies, pg_proc, pg_default_acl) é o banco falando de si
--   mesmo. Perguntar a ele "existe alguma coisa fora da regra?" também pega objetos criados no futuro.
--
-- QUANDO RODAR (Fase 3; ambos os passos só com pedido explícito do Lukas)
--   PARTE 1 — ANTES do primeiro `npx supabase db push`. Confere versão do Postgres e codificação
--             e LISTA os default privileges atuais (informativo: é o "antes" da revogação).
--   PARTE 2 — DEPOIS do `db push` e ANTES do primeiro `npx wrangler deploy`. Confere que a revogação
--             valeu na nuvem. Se der FALHA, o deploy NÃO acontece.
--   Rodar a PARTE 2 antes do `db push` dá FALHA de propósito (as tabelas ainda não existem).
--
-- COMO RODAR
--   * SQL Editor do painel do Supabase: cole e rode UMA parte por vez (selecione só o bloco dela).
--     A PARTE 2 termina SEM `rollback` de propósito (ver nota no fim): depois de ler o resultado,
--     rode `rollback;` sozinho para encerrar a transação.
--   * ou `psql` com a string de conexão da nuvem, guardada FORA do git (variável de ambiente no seu
--     computador; nunca em arquivo versionado):
--       psql "<STRING_CONEXAO_NUVEM>" -At -v ON_ERROR_STOP=1 -f infra/producao/conferir-grants-nuvem.sql
--   * NUNCA cole a string de conexão, a senha, o host ou o ID do projeto neste arquivo, em relatório,
--     em commit ou em issue: o repositório é PÚBLICO. Use sempre o marcador <STRING_CONEXAO_NUVEM>.
--   * Ao colar a saída em um relatório, cole só as linhas `nome|OK/FALHA` (não têm dado de conexão).
--
-- O QUE ESTE ROTEIRO NÃO FAZ
--   Não escreve nada: roda em transação SOMENTE LEITURA (o Postgres recusa qualquer INSERT, UPDATE,
--   DDL ou criação de objeto) e não cria nem tabela temporária; por isso as verificações vêm de UMA
--   consulta com CTE (WITH ... AS), não de tabelas auxiliares.
--
-- O QUE NUNCA FAZER NA NUVEM
--   * rodar `supabase/tests/database/000-setup.sql`: cria o schema `tests` com funções que SE PASSAM por
--     qualquer usuária (autenticar_como). Em produção isso seria uma porta de entrada para o que o
--     RLS protege. Helpers de teste só existem no banco de teste local.
--   * `npx supabase db push --include-seed`: o seed é de dados FICTÍCIOS do local (achado A11); na
--     nuvem iria poluir a base real. O `db push` normal aplica só as migrations.
--   * `npx supabase config push` sem pedido: o `config.toml` local tem valores de DESENVOLVIMENTO
--     (portas, URLs, SMTP desligado). Configuração da nuvem se confere pelo painel (checklist abaixo).
--   * "consertar" uma FALHA pelo Studio ou pelo SQL Editor: o schema só muda por migration (D16).
--     Se algo der FALHA: pare o deploy, descubra a causa e corrija com uma migration NOVA (a que
--     já foi aplicada na nuvem não se edita), rode `db push` de novo e repita a PARTE 2.
--
-- CHECKLIST DO PAINEL (o catálogo SQL não enxerga isto; conferir à mão e registrar no relatório)
--   Auth  -> cadastro (signup) desligado; tamanho mínimo da senha = 12; exigir reautenticação para
--            trocar a senha; (lembrar: a senha tem teto de 72 BYTES, limite do bcrypt).
--   API   -> schemas expostos: só `public`. Extensão/endpoint GraphQL desligado (pg_graphql fora).
--   SMTP  -> configurar SMTP próprio ANTES de convidar alguém (o e-mail embutido tem limite baixo e
--            não serve para produção): decisão da Fase 3/5.
--   Obs.  -> `server_encoding` precisa ser UTF8 (conferido na PARTE 1): a regra Unicode do nome_curto
--            (D13) depende disso.
-- =====================================================================================


-- =====================================================================================
-- PARTE 1 — ANTES do primeiro `db push`: versão, codificação e default privileges atuais
-- =====================================================================================
begin transaction read only;

with p1(ordem, nome, ok) as (
  values
    -- PG17 é o que o local usa e o que a suíte provou; a MAINTAIN (PG17) só existe de 17 em diante.
    (1, 'versao_postgres_17_ou_maior',
        current_setting('server_version_num')::int >= 170000),
    -- A regra de nome (normalização NFC e caracteres invisíveis, D13) precisa de banco em UTF-8.
    (2, 'codificacao_utf8',
        current_setting('server_encoding') = 'UTF8')
)
select nome || '|' || case when coalesce(ok, false) then 'OK' else 'FALHA' end
from p1
union all
select 'RESULTADO_PARTE1|' || case when bool_and(coalesce(ok, false)) then 'OK' else 'FALHA' end
from p1;

-- INFORMATIVO (não conta no resultado): o que objetos NOVOS criados pelo papel postgres (o das
-- migrations) recebem hoje de graça. Antes do `db push` na nuvem costuma aparecer anon/authenticated
-- com tudo; depois das migrations da Fase 2, os papéis anon e authenticated NÃO podem mais aparecer
-- nas linhas de dono=postgres (a PARTE 2 confere isso). Papel PUBLIC = "todo mundo".
select 'INFO|default_privileges|dono=postgres|schema='
       || case when d.defaclnamespace = 0 then '(global)' else d.defaclnamespace::regnamespace::text end
       || '|tipo=' || case d.defaclobjtype when 'r' then 'tabela' when 'S' then 'sequencia'
                                           when 'f' then 'funcao' when 'T' then 'tipo' when 'n' then 'schema'
                                           else d.defaclobjtype::text end
       || '|papel=' || case a.grantee when 0 then 'PUBLIC' else a.grantee::regrole::text end
       || '|privilegios=' || string_agg(a.privilege_type, ',' order by a.privilege_type)
from pg_default_acl d
cross join lateral aclexplode(d.defaclacl) a
where d.defaclrole = 'postgres'::regrole
  and d.defaclnamespace in (0, 'public'::regnamespace)
group by d.defaclnamespace, d.defaclobjtype, a.grantee
order by 1;

-- INFORMATIVO: funções SECURITY DEFINER de dono postgres fora de public/interno (as nossas moram lá).
-- Em geral são camadas gerenciadas pelo Supabase; vale olhar a lista uma vez e nada mais.
select 'INFO|security_definer_fora_do_projeto|' || n.nspname || '.' || p.proname
from pg_proc p join pg_namespace n on n.oid = p.pronamespace
where p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres'
  and n.nspname not in ('public', 'interno')
order by 1;

rollback;


-- =====================================================================================
-- PARTE 2 — DEPOIS do `db push`, ANTES do primeiro `wrangler deploy`
-- =====================================================================================
-- Cada verificação responde "está tudo conforme a regra?" (true = OK). As consultas são as mesmas
-- dos meta-testes 71_grants e 72_policies. Privilégios sempre por has_table_privilege /
-- has_column_privilege / has_function_privilege: as views de grants do information_schema NÃO mostram
-- o privilégio MAINTAIN (PG17) e dariam falsa tranquilidade (armadilha 8 da pesquisa da Fase 2).
begin transaction read only;

with rels as (
  -- toda relação de public: tabela (r), view (v), view materializada (m), particionada (p), externa (f)
  select c.oid, c.relname, c.relkind, c.reloptions, c.relrowsecurity
  from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p', 'f')
),
verificacoes(ordem, nome, ok) as (
  values
    -- ---- universo esperado (controle: sem isto, um filtro errado faria tudo "passar" por não achar nada) ----
    (10, 'public_tem_10_tabelas',
         (select count(*) from rels where relkind = 'r') = 10),
    (11, 'public_tem_5_views',
         (select count(*) from rels where relkind = 'v') = 5),

    -- ---- A2: visitante (anon) sem NENHUM privilégio, em tabela inteira ou em qualquer coluna ----
    (20, 'anon_sem_nenhum_privilegio_em_public',
         not exists (select 1 from rels r
                     where has_table_privilege('anon', r.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
                        or has_any_column_privilege('anon', r.oid, 'SELECT, INSERT, UPDATE, REFERENCES'))),

    -- ---- A1/A7: authenticated sem TRUNCATE, REFERENCES, TRIGGER e MAINTAIN (o RLS não cobre esses comandos) ----
    -- Uma checagem por privilégio: has_table_privilege com lista devolve true se QUALQUER um vale.
    (30, 'authenticated_sem_truncate',
         not exists (select 1 from rels r where has_table_privilege('authenticated', r.oid, 'TRUNCATE'))),
    (31, 'authenticated_sem_references',
         not exists (select 1 from rels r where has_table_privilege('authenticated', r.oid, 'REFERENCES')
                                              or has_any_column_privilege('authenticated', r.oid, 'REFERENCES'))),
    (32, 'authenticated_sem_trigger',
         not exists (select 1 from rels r where has_table_privilege('authenticated', r.oid, 'TRIGGER'))),
    (33, 'authenticated_sem_maintain',
         not exists (select 1 from rels r where has_table_privilege('authenticated', r.oid, 'MAINTAIN'))),

    -- ---- A6: escrita só por coluna (privilégio de tabela inteira SOMA com o de coluna e anula o trabalho) ----
    (40, 'authenticated_sem_insert_de_tabela_inteira',
         not exists (select 1 from rels r where r.relkind = 'r' and has_table_privilege('authenticated', r.oid, 'INSERT'))),
    (41, 'authenticated_sem_update_de_tabela_inteira',
         not exists (select 1 from rels r where r.relkind = 'r' and has_table_privilege('authenticated', r.oid, 'UPDATE'))),
    (42, 'colunas_id_criado_em_confeitaria_id_sem_update',
         not exists (select 1 from rels r
                     join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
                     where r.relkind = 'r' and a.attname in ('id', 'criado_em', 'confeitaria_id')
                       and has_column_privilege('authenticated', r.oid, a.attnum, 'UPDATE'))),
    (43, 'colunas_id_criado_em_sem_insert',
         not exists (select 1 from rels r
                     join pg_attribute a on a.attrelid = r.oid and a.attnum > 0 and not a.attisdropped
                     where r.relkind = 'r' and a.attname in ('id', 'criado_em')
                       and has_column_privilege('authenticated', r.oid, a.attnum, 'INSERT'))),

    -- ---- D4: DELETE só onde a regra manda (o resto arquiva) ----
    (50, 'delete_so_em_receita_ingrediente_e_custo_fixo',
         (select coalesce(array_agg(r.relname::text order by r.relname), '{}')
          from rels r where r.relkind = 'r' and has_table_privilege('authenticated', r.oid, 'DELETE'))
         = array['custo_fixo', 'receita_ingrediente']),

    -- ---- views: só leitura para authenticated, e com security_invoker (caso de abuso 9) ----
    (60, 'views_sem_escrita_para_authenticated',
         not exists (select 1 from rels r
                     where r.relkind = 'v'
                       and (has_table_privilege('authenticated', r.oid, 'INSERT, UPDATE, DELETE')
                            or has_any_column_privilege('authenticated', r.oid, 'INSERT, UPDATE')))),
    (61, 'toda_view_com_security_invoker',
         not exists (select 1 from rels r
                     where r.relkind = 'v'
                       and not exists (select 1 from unnest(coalesce(r.reloptions, '{}'::text[])) o
                                       where o ~* '^security_invoker=(true|on|yes|1)$'))),

    -- ---- RLS e policies ----
    (70, 'rls_ligado_em_toda_tabela',
         not exists (select 1 from rels r where r.relkind = 'r' and not r.relrowsecurity)),
    (71, 'toda_tabela_tem_policy_de_select_para_authenticated',
         not exists (select 1 from rels r
                     where r.relkind = 'r'
                       and not exists (select 1 from pg_policies p
                                       where p.schemaname = 'public' and p.tablename = r.relname
                                         and p.cmd = 'SELECT' and p.roles = '{authenticated}'))),
    (72, 'nenhuma_policy_para_papel_diferente_de_authenticated',
         not exists (select 1 from pg_policies p where p.schemaname = 'public' and p.roles <> '{authenticated}')),
    (73, 'nenhuma_policy_sempre_verdadeira',
         not exists (select 1 from pg_policies p
                     where p.schemaname = 'public'
                       and (lower(btrim(coalesce(p.qual, ''))) in ('true', '(true)')
                            or lower(btrim(coalesce(p.with_check, ''))) in ('true', '(true)')))),

    -- ---- A8: funções (em public viram RPC em /rest/v1/rpc/<nome> para quem tiver EXECUTE) ----
    (80, 'nenhuma_funcao_de_public_executavel_por_anon_ou_authenticated',
         not exists (select 1 from pg_proc p
                     where p.pronamespace = 'public'::regnamespace
                       and (has_function_privilege('anon', p.oid, 'EXECUTE')
                            or has_function_privilege('authenticated', p.oid, 'EXECUTE')))),
    (81, 'nenhuma_security_definer_em_public',
         not exists (select 1 from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosecdef)),
    -- SECURITY DEFINER roda com os poderes do DONO: sem search_path fixo, quem chama planta um objeto
    -- homônimo e sequestra a função. Escopo: schemas do projeto (public e interno); as camadas
    -- gerenciadas pelo Supabase na nuvem têm donos e schemas próprios (a PARTE 1 lista o que há fora).
    (82, 'toda_security_definer_do_projeto_com_search_path_fixo_e_sem_execute_da_api',
         not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                     where p.prosecdef and pg_get_userbyid(p.proowner) = 'postgres'
                       and n.nspname in ('public', 'interno')
                       and (not coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false)
                            or has_function_privilege('anon', p.oid, 'EXECUTE')
                            or has_function_privilege('authenticated', p.oid, 'EXECUTE')))),

    -- ---- sequências de public: nenhuma acessível pela API ----
    (85, 'nenhuma_sequencia_de_public_acessivel_por_anon_ou_authenticated',
         not exists (select 1 from pg_class c
                     where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
                       and (has_sequence_privilege('anon', c.oid, 'USAGE, SELECT, UPDATE')
                            or has_sequence_privilege('authenticated', c.oid, 'USAGE, SELECT, UPDATE')))),

    -- ---- default privileges: objetos FUTUROS criados pelo postgres (o papel das migrations) nascem fechados ----
    (90, 'default_privileges_do_postgres_em_public_sem_anon_nem_authenticated',
         not exists (select 1 from pg_default_acl d
                     cross join lateral aclexplode(d.defaclacl) a
                     where d.defaclrole = 'postgres'::regrole
                       and d.defaclnamespace = 'public'::regnamespace
                       and a.grantee in (select oid from pg_roles where rolname in ('anon', 'authenticated')))),
    -- O Postgres dá EXECUTE a PUBLIC em função nova por padrão; só o default GLOBAL (sem schema) o retira.
    -- Exige a linha global para funções (se ela não existir, o padrão de fábrica vale e PUBLIC executa).
    (91, 'default_global_de_funcoes_do_postgres_sem_execute_para_public',
         exists (select 1 from pg_default_acl d
                 where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0 and d.defaclobjtype = 'f')
         and not exists (select 1 from pg_default_acl d
                         cross join lateral aclexplode(d.defaclacl) a
                         where d.defaclrole = 'postgres'::regrole and d.defaclnamespace = 0
                           and d.defaclobjtype = 'f' and a.grantee = 0)),

    -- ---- registro imutável de correção de preço (D5): authenticated só lê ----
    (95, 'registro_de_correcao_sem_escrita_para_authenticated',
         coalesce(
           not (has_table_privilege('authenticated', to_regclass('public.ingrediente_preco_correcao'), 'INSERT, UPDATE, DELETE, TRUNCATE')
                or has_any_column_privilege('authenticated', to_regclass('public.ingrediente_preco_correcao'), 'INSERT, UPDATE'))
           and has_table_privilege('authenticated', to_regclass('public.ingrediente_preco_correcao'), 'SELECT'),
           false))
)
select nome || '|' || case when coalesce(ok, false) then 'OK' else 'FALHA' end
from (
  select ordem, nome, ok from verificacoes
  union all
  -- A última linha resume tudo: só é OK se TODAS as verificações forem OK (nulo conta como FALHA).
  select 9999, 'RESULTADO_GERAL', bool_and(coalesce(ok, false)) from verificacoes
) todas
order by ordem;

-- NOTA: sem `rollback;` aqui de propósito. A transação é somente leitura (nada foi escrito) e termina
-- sem commit quando o psql fecha a conexão, o que a desfaz. Assim a ÚLTIMA linha impressa é o
-- RESULTADO_GERAL (o psql imprimiria "ROLLBACK" depois dele). No SQL Editor do painel, rode `rollback;`
-- sozinho depois de ler o resultado.
