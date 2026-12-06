-- =====================================================================================
-- 81_tentativa_login_ataques — o contador de login sob ataque (Fase 3, plano 03-03, decisões B2/Q2)
-- =====================================================================================
-- O contador precisa ser chamável por QUALQUER visitante (antes do login ninguém tem sessão), então a
-- superfície é pública por desenho. A pergunta aqui é: o que um atacante com a chave anon (que é pública)
-- consegue fazer com ela? Só o que o desenho permite: somar falha, ler situação. Nada além.
--
-- Cada ataque confere a MENSAGEM do erro, não só o código: 42501 é o mesmo para "sem EXECUTE", "sem USAGE
-- no schema" e "função recusou a sessão", e um ataque pode "falhar" por um motivo que não é o que se quer provar.
--
-- Ordem das defesas, de fora para dentro (cada uma é provada separadamente):
--   1) o schema `interno` não tem USAGE para anon/authenticated (nem a API o expõe);
--   2) a tabela não tem GRANT nenhum e tem RLS ligado sem policy;
--   3) a função de sucesso não tem EXECUTE para anon;
--   4) a função de sucesso ainda recusa quem não tem sessão (auth.uid() nulo);
--   5) toda função valida o formato do hash (64 hex minúsculos) antes de tocar a tabela;
--   6) a tabela tem CHECK de formato (rede de segurança se um INSERT chegar por outro caminho).
-- =====================================================================================
begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- F1 (019, Fase 3.1): as funções login_* chamadas por anon exigem a prova do Worker. Segredo aleatório de teste no Vault,
-- só nesta transação (o rollback devolve o do ambiente de dev, que este teste nunca lê).
delete from vault.secrets where name = 'login_prova_worker';
create temp table prova as select encode(extensions.gen_random_bytes(32), 'hex') as p;
select vault.create_secret((select p from prova), 'login_prova_worker', 'teste pgTAP');
grant select on prova to anon, authenticated;

-- Ponto de partida conhecido: os testes de integração (Vitest) gravam linhas reais pela API, que só somem em 24 h ou no
-- `db reset`. As contagens abaixo partem de uma tabela vazia; este DELETE vale só dentro desta transação (rollback no fim),
-- então nada fora do teste é apagado de verdade.
delete from interno.tentativa_login;

create temp table h as
select encode(sha256('email-a'::bytea), 'hex') as ea, encode(sha256('email-b'::bytea), 'hex') as eb,
       encode(sha256('ip-1'::bytea), 'hex') as i1;
grant select on h to anon, authenticated;

-- Alvo do ataque, criado como postgres: 5 falhas do e-mail "a". Se um ataque conseguir apagar, o teste vê.
select public.login_registrar_falha((select ea from h), (select i1 from h), (select p from prova)) from generate_series(1, 5);
select tests.criar_usuaria('dona-teste@exemplo.test', 'dddddddd-0000-0000-0000-000000000001');

-- ---------------- META: o schema interno inteiro está fechado ----------------
select is_empty(
  $$ select c.relname from pg_class c
     where c.relnamespace = 'interno'::regnamespace and c.relkind in ('r', 'v', 'm', 'p', 'f', 'S')
       and (has_table_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
            or has_table_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER, MAINTAIN')
            or has_any_column_privilege('anon', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')
            or has_any_column_privilege('authenticated', c.oid, 'SELECT, INSERT, UPDATE, REFERENCES')) $$,
  'META: nenhuma relação do schema interno tem privilégio para anon ou authenticated');
select ok(not has_schema_privilege('anon', 'interno', 'USAGE') and not has_schema_privilege('authenticated', 'interno', 'USAGE'),
  'META: anon e authenticated não têm USAGE no schema interno');
select cmp_ok((select count(*)::int from pg_class where relnamespace = 'interno'::regnamespace and relkind = 'r'),
  '>=', 1, 'controle: o meta-teste enxerga ao menos uma tabela em interno (universo não vazio)');

-- ---------------- ATAQUE: anon lê, escreve ou esvazia a tabela ----------------
set local role anon;
select throws_ok($$ select * from interno.tentativa_login $$, '42501', 'permission denied for schema interno',
  'anon não lê a tabela (sem USAGE no schema)');
select throws_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash) values ('email', (select ea from h)) $$,
  '42501', 'permission denied for schema interno', 'anon não insere direto na tabela');
select throws_ok($$ delete from interno.tentativa_login $$, '42501', 'permission denied for schema interno',
  'anon não apaga linhas (zerar o contador do alvo)');
select throws_ok($$ update interno.tentativa_login set ocorrido_em = now() - interval '2 hours' $$,
  '42501', 'permission denied for schema interno', 'anon não recua o carimbo das falhas');
select throws_ok($$ truncate interno.tentativa_login $$, '42501', 'permission denied for schema interno',
  'anon não esvazia a tabela');
select throws_ok($$ select interno.login_hash_valido('x') $$, '42501', 'permission denied for schema interno',
  'anon não chama a função auxiliar do schema interno');
reset role;

select tests.autenticar_como('dddddddd-0000-0000-0000-000000000001');
select throws_ok($$ select * from interno.tentativa_login $$, '42501', 'permission denied for schema interno',
  'authenticated também não lê a tabela');
select throws_ok($$ delete from interno.tentativa_login $$, '42501', 'permission denied for schema interno',
  'authenticated também não apaga linhas direto');
select tests.sair();

-- ---------------- ATAQUE: anon zera o contador pela função de sucesso ----------------
set local role anon;
select throws_ok($$ select public.login_registrar_sucesso((select ea from h)) $$, '42501',
  'permission denied for function login_registrar_sucesso',
  'anon não zera contador (sem EXECUTE na função de sucesso)');
reset role;
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'email' and chave_hash = (select ea from h)), 5,
  'e o contador do alvo continua com as 5 falhas');

-- ---------------- ATAQUE: sessão exigida mesmo com EXECUTE ----------------
-- Papel authenticated, mas SEM claims (auth.uid() nulo): o GRANT deixa passar, a função recusa. É a defesa 4:
-- se alguém um dia der EXECUTE a anon por engano, a função continua exigindo sessão.
set local role authenticated;
select throws_ok($$ select public.login_registrar_sucesso((select ea from h)) $$, '42501', 'sessão exigida',
  'authenticated sem sessão (sem sub no JWT) é recusado pela própria função');
reset role;
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'email' and chave_hash = (select ea from h)), 5,
  'o contador do alvo continua intacto');

-- ---------------- RESÍDUO CONHECIDO (caracterização, não é bug) ----------------
-- Uma dona LOGADA pode zerar o contador de QUALQUER hash que conheça: o banco não consegue conferir que o
-- hash é do e-mail dela, porque o segredo do HMAC mora só no servidor. O que impede o ataque na prática é que
-- calcular o hash de outro e-mail exige esse segredo. O teste existe para que mudar isso seja uma decisão
-- consciente: se um dia o banco passar a conferir o dono, este teste fica vermelho e deve ser trocado.
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000001');
select lives_ok($$ select public.login_registrar_sucesso((select ea from h)) $$,
  'RESÍDUO: authenticated com sessão zera o contador do hash que informar (o banco não sabe de quem é o hash)');
select tests.sair();
select is((select count(*)::int from interno.tentativa_login where chave_tipo = 'email' and chave_hash = (select ea from h)), 0,
  'RESÍDUO: o contador do hash informado foi zerado (documentado para a auditoria)');

-- ---------------- ATAQUE: hash fora do formato (todas as funções, todos os parâmetros) ----------------
-- Esperado: 22023 (invalid_parameter_value) vindo da própria função, ANTES de tocar a tabela.
-- Formatos hostis: curto (63), longo (65), maiúsculo, não hexadecimal, vazio, com espaço, com quebra de linha
-- no fim (o `$` de certas regex aceitaria), 10 000 caracteres (inflar a tabela), e-mail em texto puro e NULL.
create temp table ruins (rotulo text, valor text);
insert into ruins values
  ('63 caracteres',      repeat('a', 63)),
  ('65 caracteres',      repeat('a', 65)),
  ('maiúsculo',          repeat('A', 64)),
  ('não hexadecimal',    repeat('g', 64)),
  ('vazio',              ''),
  ('com espaço no fim',  repeat('a', 63) || ' '),
  ('com quebra de linha', repeat('a', 63) || chr(10)),
  ('10 000 caracteres',  repeat('a', 10000)),
  ('e-mail em texto',    'ana@exemplo.test'),
  ('NULL',               null);
grant select on ruins to anon, authenticated;

-- Conta quantas combinações (hash ruim em cada parâmetro de cada função) NÃO levantaram 22023. Esperado: zero.
-- O DO roda como anon para provar que a validação vale para o papel que o servidor usa.
create temp table escapou (onde text);
grant insert on escapou to anon, authenticated;
set local role anon;
do $$
declare
  r record;
  bom text := encode(sha256('bom'::bytea), 'hex');
  sqlstate_obtido text;
begin
  for r in select rotulo, valor from ruins loop
    -- situação: ruim no e-mail, depois ruim no IP
    begin perform public.login_situacao(r.valor, bom, (select p from prova)); insert into escapou values ('situacao/email/' || r.rotulo);
    exception when others then get stacked diagnostics sqlstate_obtido = returned_sqlstate;
      if sqlstate_obtido <> '22023' then insert into escapou values ('situacao/email/' || r.rotulo || '/' || sqlstate_obtido); end if;
    end;
    begin perform public.login_situacao(bom, r.valor, (select p from prova)); insert into escapou values ('situacao/ip/' || r.rotulo);
    exception when others then get stacked diagnostics sqlstate_obtido = returned_sqlstate;
      if sqlstate_obtido <> '22023' then insert into escapou values ('situacao/ip/' || r.rotulo || '/' || sqlstate_obtido); end if;
    end;
    -- falha: idem
    begin perform public.login_registrar_falha(r.valor, bom, (select p from prova)); insert into escapou values ('falha/email/' || r.rotulo);
    exception when others then get stacked diagnostics sqlstate_obtido = returned_sqlstate;
      if sqlstate_obtido <> '22023' then insert into escapou values ('falha/email/' || r.rotulo || '/' || sqlstate_obtido); end if;
    end;
    begin perform public.login_registrar_falha(bom, r.valor, (select p from prova)); insert into escapou values ('falha/ip/' || r.rotulo);
    exception when others then get stacked diagnostics sqlstate_obtido = returned_sqlstate;
      if sqlstate_obtido <> '22023' then insert into escapou values ('falha/ip/' || r.rotulo || '/' || sqlstate_obtido); end if;
    end;
  end loop;
end $$;
reset role;
select is_empty($$ select onde from escapou $$,
  'hash fora do formato (63, 65, maiúsculo, não hex, vazio, espaço, quebra de linha, 10 000, texto, NULL) é recusado com 22023 em situação e falha, nos dois parâmetros');

-- O mesmo para a função de sucesso, como authenticated com sessão.
select tests.autenticar_como('dddddddd-0000-0000-0000-000000000001');
do $$
declare
  r record;
  sqlstate_obtido text;
begin
  for r in select rotulo, valor from ruins loop
    begin perform public.login_registrar_sucesso(r.valor); insert into escapou values ('sucesso/' || r.rotulo);
    exception when others then get stacked diagnostics sqlstate_obtido = returned_sqlstate;
      if sqlstate_obtido <> '22023' then insert into escapou values ('sucesso/' || r.rotulo || '/' || sqlstate_obtido); end if;
    end;
  end loop;
end $$;
select tests.sair();
select is_empty($$ select onde from escapou $$,
  'hash fora do formato é recusado com 22023 também em login_registrar_sucesso');

-- Spot-check com a mensagem, para o 22023 não ser outro erro qualquer.
set local role anon;
select throws_ok($$ select public.login_registrar_falha(repeat('a', 63), repeat('b', 64), (select p from prova)) $$, '22023', 'hash em formato inválido',
  'falha com e-mail de 63 caracteres: 22023 e mensagem esperada');
select throws_ok($$ select public.login_situacao(null, repeat('b', 64), (select p from prova)) $$, '22023', 'hash em formato inválido',
  'situação com e-mail NULL: 22023 e mensagem esperada');
select throws_ok($$ select public.login_registrar_falha(repeat('a', 64), repeat('B', 64), (select p from prova)) $$, '22023', 'hash em formato inválido',
  'falha com IP maiúsculo: 22023');
reset role;
-- A mensagem não pode devolver o valor recebido (10 000 caracteres de volta seria eco gigante e vazamento).
select throws_ok($$ select public.login_registrar_falha(repeat('a', 10000), repeat('b', 64), (select p from prova)) $$, '22023', 'hash em formato inválido',
  'a mensagem de erro é fixa: não ecoa o valor recebido');

-- Nada do que foi recusado chegou à tabela: sobraram só as 5 linhas de IP do alvo preparado no início (a função
-- de sucesso zera o e-mail e deixa o IP, ver 80). Se uma chamada recusada tivesse gravado algo, o total passaria de 5.
select is((select count(*)::int from interno.tentativa_login), 5,
  'nenhuma chamada recusada gravou linha na tabela (só as 5 linhas de IP do alvo preparado)');

-- ---------------- REDE DE SEGURANÇA: CHECK da tabela (se algo gravar por outro caminho) ----------------
select throws_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash) values ('email', repeat('a', 63)) $$,
  '23514', null, 'CHECK da tabela: hash de 63 caracteres recusado mesmo para o dono');
select throws_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash) values ('email', repeat('A', 64)) $$,
  '23514', null, 'CHECK da tabela: hash maiúsculo recusado');
select throws_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash) values ('cpf', repeat('a', 64)) $$,
  '23514', null, 'CHECK da tabela: chave_tipo fora de (email, ip, mfa) recusado');
select throws_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash) values (null, repeat('a', 64)) $$,
  '23502', null, 'NOT NULL: chave_tipo nulo recusado');
select throws_ok($$ insert into interno.tentativa_login (chave_tipo, chave_hash, ocorrido_em) values ('email', repeat('a', 64), null) $$,
  '23502', null, 'NOT NULL: ocorrido_em nulo recusado');

select * from finish();
rollback;
