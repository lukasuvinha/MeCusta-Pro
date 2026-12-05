-- =====================================================================================
-- 84_mfa_aal2 — quem ativou o app autenticador só usa os dados com sessão aal2 (Fase 3, plano 03-06, AUTH-08)
-- =====================================================================================
-- A PERGUNTA DO ATACANTE: "roubei a senha da Ana. A API do Supabase é pública (a chave anon está em todo site). Se ela
-- ativou o código do app autenticador (TOTP), eu ainda leio ou altero os dados dela só com a senha?"
-- A RESPOSTA TEM DE SER NÃO, e a garantia tem de estar no BANCO, não só na tela: a tela de "digite o código" é só conforto,
-- porque o atacante nem passa por ela, fala direto com a API.
--
-- COMO O BANCO SABE. O JWT que o Auth emite carrega o claim `aal` (authenticator assurance level):
--     aal1 = a sessão nasceu só da senha;     aal2 = senha + código do app autenticador (o 2º fator).
-- Cada tabela de dados tem uma policy RESTRICTIVE (migration 20261205130000_mfa_exige_aal2): as policies comuns
-- (PERMISSIVE) somam por OR ("passa se QUALQUER uma deixar"), a restritiva soma por AND ("e TAMBÉM esta tem de deixar").
-- Ela exige aal2 só de quem tem um fator VERIFICADO em auth.mfa_factors; quem nunca ativou segue com aal1.
--
-- O QUE ESTE ARQUIVO PROVA, e como o teste se protege de passar pelo motivo errado:
--   * Ana (fator verificado) com aal1: lê 0 linhas em TODAS as 15 relações (tabelas e views) e não grava em nenhuma;
--     o controle positivo é a MESMA Ana com aal2, que lê e grava normalmente (então o payload é válido e o que barrou foi o aal);
--   * o isolamento NÃO afrouxa: Ana com aal2 continua sem ver nada da B;
--   * Bia (sem fator) segue com aal1; fator NÃO verificado (QR lido, código nunca digitado) não exige aal2;
--   * JWT sem o claim `aal`, ou com valor estranho ('AAL2', 'aal3', ''), conta como aal1;
--   * o nível exigido é lido AO VIVO: ativar, confirmar ou remover o fator muda o resultado na hora;
--   * as funções do contador de login (chamadas com a sessão aal1 logo depois da senha) continuam funcionando.
-- Cada ataque de escrita confere também, depois, como postgres, que NADA mudou no banco.
-- O meta-teste "tabela futura sem a restritiva reprova" mora no 72.
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(70);

-- ---- preparação como postgres (ignora o RLS) ----
select tests.criar_usuaria('ana@exemplo.test', 'aaaaaaaa-0000-0000-0000-000000000001');
select tests.criar_usuaria('bia@exemplo.test', 'bbbbbbbb-0000-0000-0000-000000000001');
insert into public.membro (confeitaria_id, user_id, papel) values
  ('00000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000001', 'dona'),
  ('00000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000001', 'dona');
-- A Ana ativou o app autenticador e confirmou o código: fator VERIFICADO. A Bia nunca ativou.
select tests.criar_fator_totp('aaaaaaaa-0000-0000-0000-000000000001', 'verified');

-- Alvos criados pelo teste, sem dependentes (um UPDATE em linha do seed bateria em índice único ou FK, e o ataque
-- "falharia" por constraint e não por segurança).
insert into public.ingrediente (id, confeitaria_id, nome, unidade) values
  ('7a000000-0000-0000-0000-000000000084', '00000000-0000-0000-0000-00000000000a', 'Alvo da A (MFA)', 'g'),
  ('7b000000-0000-0000-0000-000000000084', '00000000-0000-0000-0000-00000000000b', 'Alvo da B (MFA)', 'g');

-- O registro de correção de preço nasce vazio: sem uma linha nele, "0 linhas" não provaria nada naquela tabela (mesmo
-- preparo do 78). Uma correção de verdade em cada confeitaria; como postgres o trigger grava a linha.
update public.ingrediente_preco set preco_embalagem = preco_embalagem + 1
  where id = (select ip.id from public.ingrediente_preco ip
              where ip.confeitaria_id = '00000000-0000-0000-0000-00000000000a' order by ip.id limit 1);
update public.ingrediente_preco set preco_embalagem = preco_embalagem + 1
  where id = (select ip.id from public.ingrediente_preco ip
              where ip.confeitaria_id = '00000000-0000-0000-0000-00000000000b' order by ip.id limit 1);

-- Conta as linhas de TODA tabela e view de public com os direitos de QUEM CHAMA (mesma função do 78).
create function tests.contar_relacoes(p_confeitaria uuid default null)
returns table (rel text, n bigint)
language plpgsql
as $$
declare
  r record;
  v bigint;
begin
  for r in
    select c.relname::text as nome from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v')
    order by c.relname
  loop
    if p_confeitaria is null then
      execute format('select count(*) from public.%I', r.nome) into v;
    else
      execute format('select count(*) from public.%I where %I = $1', r.nome,
                     case when r.nome = 'confeitaria' then 'id' else 'confeitaria_id' end)
        using p_confeitaria into v;
    end if;
    rel := r.nome;
    n := v;
    return next;
  end loop;
end;
$$;
grant execute on function tests.contar_relacoes(uuid) to authenticated;

-- Tenta um UPDATE "sem mudança" (`set coluna = coluna`, sem WHERE) em TODA tabela em que a usuária tem permissão de
-- atualizar alguma coluna, e devolve quantas linhas cada UPDATE alcançou. Se o RLS esconde as linhas, o UPDATE não dá erro:
-- só alcança 0 linhas. Sem mudar valor nenhum, nenhum trigger de regra de negócio é acionado.
create function tests.tocar_tabelas()
returns table (tabela text, afetadas bigint)
language plpgsql
as $$
declare
  r record;
  v bigint;
begin
  for r in
    select c.relname::text as nome,
           (select a.attname::text from pg_attribute a
             where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
               and has_column_privilege('authenticated', c.oid, a.attnum, 'UPDATE')
             order by a.attnum limit 1) as coluna
      from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
     order by c.relname
  loop
    continue when r.coluna is null;
    execute format('update public.%I set %I = %I', r.nome, r.coluna, r.coluna);
    get diagnostics v = row_count;
    tabela := r.nome;
    afetadas := v;
    return next;
  end loop;
end;
$$;
grant execute on function tests.tocar_tabelas() to authenticated;

-- Idem para DELETE sem WHERE, nas tabelas em que existe o privilégio de apagar (custo_fixo e receita_ingrediente, D4).
create function tests.apagar_tabelas()
returns table (tabela text, afetadas bigint)
language plpgsql
as $$
declare
  r record;
  v bigint;
begin
  for r in
    select c.relname::text as nome from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and has_table_privilege('authenticated', c.oid, 'DELETE')
     order by c.relname
  loop
    execute format('delete from public.%I', r.nome);
    get diagnostics v = row_count;
    tabela := r.nome;
    afetadas := v;
    return next;
  end loop;
end;
$$;
grant execute on function tests.apagar_tabelas() to authenticated;

-- Gabarito: o que existe de verdade na A e na B, lido como postgres.
create temp table foto_a as select * from tests.contar_relacoes('00000000-0000-0000-0000-00000000000a');
create temp table foto_b as select * from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b');
grant select on foto_a, foto_b to authenticated;

-- Controles de que o gabarito não é vácuo: sem eles, "0 linhas com aal1" poderia ser só a tabela vazia.
select is_empty($$ select rel from foto_a where n = 0 $$,
  'controle: a confeitaria A tem linhas em TODAS as 15 relações (senão "0 linhas" não provaria o aal2)');
select cmp_ok((select count(*)::int from foto_b where n > 0), '>=', 4,
  'controle: a confeitaria B tem linhas em ao menos 4 relações');

-- ======================= 1. a função que diz o nível exigido =======================
-- É SECURITY DEFINER porque `authenticated` não pode ler auth.mfa_factors (e não deve): a função lê por ela e devolve só
-- 'aal1' ou 'aal2' sobre a PRÓPRIA usuária (auth.uid()). O search_path fixo fecha o ataque do objeto homônimo.
select has_function('interno', 'aal_exigido', array[]::name[], 'a função interno.aal_exigido() existe');
select ok((select p.prosecdef from pg_proc p where p.oid = 'interno.aal_exigido()'::regprocedure),
  'interno.aal_exigido() é SECURITY DEFINER (lê auth.mfa_factors, que o papel authenticated não lê)');
select ok((select coalesce(array_to_string(p.proconfig, ',') like '%search_path=%', false)
             from pg_proc p where p.oid = 'interno.aal_exigido()'::regprocedure),
  'interno.aal_exigido() tem search_path fixo (SECURITY DEFINER sem isso é sequestrável)');
select ok(not has_function_privilege('anon', 'interno.aal_exigido()', 'EXECUTE'),
  'anon (visitante) não executa interno.aal_exigido()');
select ok(has_function_privilege('authenticated', 'interno.aal_exigido()', 'EXECUTE'),
  'authenticated executa interno.aal_exigido() (as policies rodam com os direitos de quem consulta)');

-- O nível exigido, com o JWT de cada pessoa (como postgres: só o claim `sub` importa para a função).
select set_config('request.jwt.claims', json_build_object('sub', 'aaaaaaaa-0000-0000-0000-000000000001')::text, true);
select is(interno.aal_exigido(), 'aal2', 'Ana (fator verificado): o nível exigido é aal2');
select set_config('request.jwt.claims', json_build_object('sub', 'bbbbbbbb-0000-0000-0000-000000000001')::text, true);
select is(interno.aal_exigido(), 'aal1', 'Bia (sem fator): o nível exigido é aal1');
select set_config('request.jwt.claims', '', true);
select is(interno.aal_exigido(), 'aal1', 'sem sessão (sem sub): o nível exigido é aal1 (não há quem exigir; quem barra visitante é o GRANT)');

-- ======================= 2. Ana, fator verificado, sessão aal1 (o ataque: só a senha) =======================
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 $$,
  'ATAQUE: Ana com aal1 não lê NENHUMA linha em nenhuma das 15 relações (nem das tabelas nem das views)');
select is_empty($$ select rel from tests.contar_relacoes('00000000-0000-0000-0000-00000000000a') where n > 0 $$,
  'ATAQUE: nem filtrando pelo id da própria confeitaria (a policy restritiva vale para a linha, qualquer WHERE)');
select is((select count(*)::int from public.membro), 0,
  'ATAQUE: Ana com aal1 não lê nem o vínculo dela (membro): sem ele as outras policies também negariam');
select is((select count(*)::int from public.confeitaria), 0, 'ATAQUE: Ana com aal1 não lê o nome da própria confeitaria');

-- escrita: INSERT
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', 'MFA aal1 ingrediente', 'g') $$,
  '42501', 'new row violates row-level security policy for table "ingrediente"',
  'ATAQUE: Ana com aal1 não cria ingrediente (a restritiva barra o INSERT)');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('00000000-0000-0000-0000-00000000000a', 'MFA aal1 custo', 10, 0.5) $$,
  '42501', 'new row violates row-level security policy for table "custo_fixo"',
  'ATAQUE: Ana com aal1 não cria custo fixo');
select throws_ok($$ insert into public.categoria (confeitaria_id, nome)
                    values ('00000000-0000-0000-0000-00000000000a', 'MFA aal1 categoria') $$,
  '42501', 'new row violates row-level security policy for table "categoria"',
  'ATAQUE: Ana com aal1 não cria categoria');
-- escrita: UPDATE e DELETE (o RLS não dá erro, esconde as linhas: o UPDATE/DELETE alcança 0 linhas)
select is((select count(*)::int from tests.tocar_tabelas()), 8,
  'controle: o UPDATE genérico percorre as 8 tabelas em que há permissão de atualizar coluna');
select is_empty($$ select tabela from tests.tocar_tabelas() where afetadas > 0 $$,
  'ATAQUE: Ana com aal1 não atualiza NENHUMA linha em nenhuma das 8 tabelas');
select is((select count(*)::int from tests.apagar_tabelas()), 2,
  'controle: o DELETE genérico percorre as 2 tabelas em que há permissão de apagar');
select is_empty($$ select tabela from tests.apagar_tabelas() where afetadas > 0 $$,
  'ATAQUE: Ana com aal1 não apaga NENHUMA linha (custo_fixo e receita_ingrediente)');
select is_empty($$ update public.ingrediente set nome = 'Trocado com aal1' where id = '7a000000-0000-0000-0000-000000000084' returning 1 $$,
  'ATAQUE: Ana com aal1 não renomeia o alvo dela (UPDATE com WHERE também passa pela policy)');

-- as funções do contador de login rodam com a sessão aal1 (logo depois da senha, antes do código): não podem quebrar
select lives_ok($$ select public.login_registrar_sucesso(encode(sha256('mfa-teste'::bytea), 'hex')) $$,
  'a função de "login certo" funciona com sessão aal1 (o servidor a chama antes de pedir o código)');
select lives_ok($$ select public.login_aviso_dona_devido(encode(sha256('mfa-teste'::bytea), 'hex')) $$,
  'a função do aviso à dona funciona com sessão aal1');
select tests.sair();

-- nada mudou no banco (conferido como postgres)
select is((select count(*)::int from public.ingrediente where nome in ('MFA aal1 ingrediente', 'Trocado com aal1')), 0,
  'conferido como postgres: nenhum ingrediente criado nem renomeado pela Ana com aal1');
select is((select count(*)::int from public.custo_fixo where nome = 'MFA aal1 custo')
        + (select count(*)::int from public.categoria where nome = 'MFA aal1 categoria'), 0,
  'conferido como postgres: nenhum custo fixo nem categoria criado pela Ana com aal1');
select cmp_ok((select count(*)::int from public.custo_fixo where confeitaria_id = '00000000-0000-0000-0000-00000000000a'), '>', 0,
  'conferido como postgres: os custos fixos da A seguem lá (o DELETE sem WHERE do aal1 não apagou nada)');

-- ======================= 3. JWT sem aal ou com aal estranho conta como aal1 =======================
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 $$,
  'Ana com JWT SEM o claim aal (nulo): lê 0 linhas (claim ausente = aal1, nunca aal2)');
select tests.sair();
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'AAL2');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 $$,
  'Ana com aal = "AAL2" (maiúsculas): lê 0 linhas (comparação exata, sem adivinhar)');
select tests.sair();
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal3');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 $$,
  'Ana com aal = "aal3" (valor que não existe): lê 0 linhas');
select tests.sair();
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', '');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 $$,
  'Ana com aal vazio: lê 0 linhas');
select tests.sair();

-- ======================= 3b. cada restritiva se sustenta SOZINHA (sem a trava de `membro`) =======================
-- ACHADO DESTE PLANO: as policies permissivas de todas as tabelas consultam `membro` ("minhas confeitarias"), e essa
-- subconsulta passa pela restritiva de `membro`. Com aal1 num fator verificado, a subconsulta volta VAZIA, e por isso
-- as seções acima ficariam verdes mesmo que a restritiva de uma tabela qualquer sumisse: a trava de `membro` cobriria.
-- Isso é defesa em profundidade, mas esconde um furo: o teste não notaria a restritiva faltando (mutação sobrevivente).
-- Então aqui o teste REMOVE a trava de `membro` (dentro da transação; o rollback a devolve) e repete o ataque: se as
-- outras tabelas ainda dão 0 linhas, é porque cada uma tem a PRÓPRIA restritiva funcionando.
drop policy membro_exige_aal2 on public.membro;

select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal1');
select is((select count(*)::int from public.membro), 1,
  'controle: sem a trava de membro, Ana com aal1 lê o vínculo dela (1 linha): a subconsulta das outras policies volta a funcionar');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 and rel <> 'membro' $$,
  'ATAQUE (sem a trava de membro): Ana com aal1 segue lendo 0 linhas nas outras 14 relações: cada tabela tem a restritiva dela');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000a', 'MFA sozinha ingrediente', 'g') $$,
  '42501', 'new row violates row-level security policy "ingrediente_exige_aal2" for table "ingrediente"',
  'ATAQUE (sem a trava de membro): a restritiva de ingrediente barra o INSERT sozinha');
select throws_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                    values ('00000000-0000-0000-0000-00000000000a', 'MFA sozinha custo', 10, 0.5) $$,
  '42501', 'new row violates row-level security policy "custo_fixo_exige_aal2" for table "custo_fixo"',
  'ATAQUE (sem a trava de membro): a restritiva de custo_fixo barra o INSERT sozinha');
select throws_ok($$ insert into public.categoria (confeitaria_id, nome)
                    values ('00000000-0000-0000-0000-00000000000a', 'MFA sozinha categoria') $$,
  '42501', 'new row violates row-level security policy "categoria_exige_aal2" for table "categoria"',
  'ATAQUE (sem a trava de membro): a restritiva de categoria barra o INSERT sozinha');
select is_empty($$ select tabela from tests.tocar_tabelas() where afetadas > 0 $$,
  'ATAQUE (sem a trava de membro): Ana com aal1 não atualiza nenhuma linha em nenhuma das 8 tabelas');
select is_empty($$ select tabela from tests.apagar_tabelas() where afetadas > 0 $$,
  'ATAQUE (sem a trava de membro): Ana com aal1 não apaga nenhuma linha');
select tests.sair();

-- E os valores estranhos do claim, também sem a trava de membro (é aqui que a EXPRESSÃO de cada policy é posta à prova).
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 and rel <> 'membro' $$,
  'ATAQUE (sem a trava de membro): JWT sem o claim aal: 0 linhas nas outras 14 relações');
select tests.sair();
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'AAL2');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 and rel <> 'membro' $$,
  'ATAQUE (sem a trava de membro): aal = "AAL2": 0 linhas nas outras 14 relações');
select tests.sair();
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal3');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 and rel <> 'membro' $$,
  'ATAQUE (sem a trava de membro): aal = "aal3": 0 linhas nas outras 14 relações');
select tests.sair();
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', '');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 and rel <> 'membro' $$,
  'ATAQUE (sem a trava de membro): aal vazio: 0 linhas nas outras 14 relações');
select tests.sair();

-- Devolve a trava de `membro` (mesma definição da migration) e confere que voltou: o resto do arquivo conta com ela.
create policy membro_exige_aal2 on public.membro
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');
select is((select count(*)::int from pg_policies where schemaname = 'public' and tablename = 'membro' and policyname = 'membro_exige_aal2'),
  1, 'a trava de membro foi devolvida (o resto do arquivo conta com ela)');

-- ======================= 4. Ana com aal2 (o controle positivo e o isolamento) =======================
select tests.autenticar_como('aaaaaaaa-0000-0000-0000-000000000001', 'aal2');
select is_empty(
  $$ select coalesce(x.rel, f.rel) from tests.contar_relacoes('00000000-0000-0000-0000-00000000000a') x
     full join foto_a f on f.rel = x.rel where x.n is distinct from f.n $$,
  'controle: Ana com aal2 lê EXATAMENTE as linhas da A em todas as 15 relações (mesma contagem do postgres)');
select is_empty($$ select rel from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b') where n > 0 $$,
  'ISOLAMENTO: Ana com aal2 continua sem ler nenhuma linha da B (a restritiva só ACRESCENTA exigência, nunca abre)');
select is_empty(
  $$ select x.rel from tests.contar_relacoes() x join foto_a f on f.rel = x.rel where x.n <> f.n $$,
  'ISOLAMENTO: sem filtro algum, Ana com aal2 enxerga em cada relação só as linhas da A');
select lives_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                   values ('00000000-0000-0000-0000-00000000000a', 'MFA aal2 ingrediente', 'g') $$,
  'controle: Ana com aal2 cria ingrediente (o mesmo payload que o aal1 não conseguiu)');
select lives_ok($$ insert into public.custo_fixo (confeitaria_id, nome, valor_mensal, percentual_confeitaria)
                   values ('00000000-0000-0000-0000-00000000000a', 'MFA aal2 custo', 10, 0.5) $$,
  'controle: Ana com aal2 cria custo fixo');
select lives_ok($$ insert into public.categoria (confeitaria_id, nome)
                   values ('00000000-0000-0000-0000-00000000000a', 'MFA aal2 categoria') $$,
  'controle: Ana com aal2 cria categoria');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000b', 'MFA aal2 na B', 'g') $$,
  '42501', 'new row violates row-level security policy for table "ingrediente"',
  'ISOLAMENTO: Ana com aal2 não cria ingrediente na confeitaria B');
select lives_ok($$ update public.ingrediente set nome = 'Alvo da A editado (MFA)' where id = '7a000000-0000-0000-0000-000000000084' $$,
  'controle: Ana com aal2 renomeia o alvo da A');
select is_empty($$ update public.ingrediente set nome = 'Invasão com aal2' where id = '7b000000-0000-0000-0000-000000000084' returning 1 $$,
  'ISOLAMENTO: Ana com aal2 não renomeia o alvo da B (0 linhas)');
select is((select count(*)::int from tests.tocar_tabelas()), 8, 'controle: o UPDATE genérico percorre as 8 tabelas');
select is_empty($$ select tabela from tests.tocar_tabelas() where afetadas = 0 $$,
  'controle: Ana com aal2 atualiza linhas em TODAS as 8 tabelas (o 0 do aal1 era mesmo o aal, não falta de permissão)');
select is_empty($$ select tabela from tests.apagar_tabelas() where afetadas = 0 $$,
  'controle: Ana com aal2 apaga linhas nas 2 tabelas com DELETE (feito por último; o teste dá rollback)');
select tests.sair();
select is((select nome::text from public.ingrediente where id = '7b000000-0000-0000-0000-000000000084'), 'Alvo da B (MFA)',
  'conferido como postgres: o alvo da B segue com o nome original');

-- ======================= 5. Bia: sem fator, fator não verificado, verificado, removido =======================
-- 5a. nunca ativou: aal1 basta.
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal1');
select is_empty(
  $$ select coalesce(x.rel, f.rel) from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b') x
     full join foto_b f on f.rel = x.rel where x.n is distinct from f.n $$,
  'Bia SEM fator, com aal1: lê EXATAMENTE as linhas da B (quem não ativou o TOTP não é obrigado a nada)');
select is_empty($$ select rel from tests.contar_relacoes('00000000-0000-0000-0000-00000000000a') where n > 0 $$,
  'Bia sem fator: continua sem ler nada da A');
select lives_ok($$ update public.ingrediente set nome = 'Alvo da B editado (MFA)' where id = '7b000000-0000-0000-0000-000000000084' $$,
  'Bia SEM fator, com aal1, edita o alvo da B');
select tests.sair();

-- 5b. leu o QR code e NUNCA digitou o código: fator "unverified". Não pode trancar a dona fora (ela nunca terá aal2).
select tests.criar_fator_totp('bbbbbbbb-0000-0000-0000-000000000001', 'unverified');
select set_config('request.jwt.claims', json_build_object('sub', 'bbbbbbbb-0000-0000-0000-000000000001')::text, true);
select is(interno.aal_exigido(), 'aal1', 'Bia com fator NÃO verificado: o nível exigido segue aal1 (só status verified conta)');
select set_config('request.jwt.claims', '', true);
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal1');
select is_empty(
  $$ select coalesce(x.rel, f.rel) from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b') x
     full join foto_b f on f.rel = x.rel where x.n is distinct from f.n $$,
  'Bia com fator NÃO verificado e aal1: lê tudo da B (começar a ativar e desistir não tranca a conta)');
select tests.sair();

-- 5c. confirmou o código: o fator vira "verified" (é o que o Auth faz no verify). Daí em diante, aal1 não basta.
update auth.mfa_factors set status = 'verified' where user_id = 'bbbbbbbb-0000-0000-0000-000000000001';
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal1');
select is_empty($$ select rel from tests.contar_relacoes() where n > 0 $$,
  'Bia, agora com fator VERIFICADO e aal1: lê 0 linhas (o nível exigido é lido AO VIVO, na hora)');
select is_empty($$ select tabela from tests.tocar_tabelas() where afetadas > 0 $$,
  'Bia com fator verificado e aal1 não atualiza nenhuma linha');
select throws_ok($$ insert into public.ingrediente (confeitaria_id, nome, unidade)
                    values ('00000000-0000-0000-0000-00000000000b', 'MFA aal1 da Bia', 'g') $$,
  '42501', 'new row violates row-level security policy for table "ingrediente"',
  'Bia com fator verificado e aal1 não cria ingrediente');
select tests.sair();
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal2');
select is_empty(
  $$ select coalesce(x.rel, f.rel) from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b') x
     full join foto_b f on f.rel = x.rel where x.n is distinct from f.n $$,
  'Bia com fator verificado e aal2: lê EXATAMENTE as linhas da B');
select is_empty($$ select rel from tests.contar_relacoes('00000000-0000-0000-0000-00000000000a') where n > 0 $$,
  'ISOLAMENTO: Bia com aal2 continua sem ler nada da A');
select tests.sair();

-- 5d. desativou o TOTP (o fator some). A sessão aal2 que já existia segue valendo até expirar; uma sessão aal1 volta ao normal.
delete from auth.mfa_factors where user_id = 'bbbbbbbb-0000-0000-0000-000000000001';
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal2');
select is_empty(
  $$ select coalesce(x.rel, f.rel) from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b') x
     full join foto_b f on f.rel = x.rel where x.n is distinct from f.n $$,
  'Bia sem fator mas com um JWT aal2 ainda válido: lê tudo da B (aal2 nunca é "alto demais")');
select tests.sair();
select tests.autenticar_como('bbbbbbbb-0000-0000-0000-000000000001', 'aal1');
select is_empty(
  $$ select coalesce(x.rel, f.rel) from tests.contar_relacoes('00000000-0000-0000-0000-00000000000b') x
     full join foto_b f on f.rel = x.rel where x.n is distinct from f.n $$,
  'Bia depois de desativar o TOTP: com aal1 volta a ler tudo da B');
select tests.sair();

-- ======================= 6. visitante =======================
set local role anon;
select throws_ok($$ select count(*) from public.ingrediente $$, '42501', null,
  'visitante (anon) segue sem ler tabela nenhuma (o GRANT barra antes de qualquer policy)');
select throws_ok($$ select interno.aal_exigido() $$, '42501', null,
  'visitante (anon) não chama interno.aal_exigido() (sem USAGE no schema interno)');
reset role;

select * from finish();
rollback;
