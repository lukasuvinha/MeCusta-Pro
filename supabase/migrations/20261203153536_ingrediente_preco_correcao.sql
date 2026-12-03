-- =====================================================================================
-- Migration — registro imutável de correções de preço + view de impacto (Fase 2, plano 02-06, D5)
-- =====================================================================================
-- O PROBLEMA. O preço de embalagem é editável (D5): quem digitou 67,90 em vez de 6,79 precisa
-- consertar. Mas editar sem rastro reescreve o passado sem ninguém saber: o custo de ontem muda e
-- ninguém consegue dizer quando, por quem, nem de quanto para quanto. A solução: TODA correção de
-- qtd_embalagem ou preco_embalagem grava uma linha num REGISTRO que ninguém edita nem apaga, e uma
-- view diz "corrigir este ingrediente muda N receitas e M produtos" (a tela da Fase 4 mostra isso
-- ANTES de salvar).
--
-- Conceitos de banco usados aqui, na ordem em que aparecem:
--
-- * TRIGGER BEFORE x AFTER. Trigger é uma função que o Postgres chama sozinho quando acontece
--   INSERT, UPDATE ou DELETE. BEFORE roda ANTES de gravar e pode alterar ou recusar a linha
--   (usado na imutabilidade e na regra da data). AFTER roda DEPOIS que a linha já foi gravada: serve
--   para "registrar o que aconteceu". O registro de correção é AFTER de propósito: só faz sentido
--   anotar a correção se o UPDATE do preço realmente valeu (se ele falhar por outro motivo, a
--   transação inteira volta e a linha do registro também some).
--
-- * SECURITY DEFINER. Uma função normal (INVOKER) roda com os poderes de QUEM CHAMOU. A função de
--   registro precisa INSERIR numa tabela onde a dona NÃO tem INSERT (é essa a ideia: se a dona
--   pudesse inserir, poderia forjar linhas). Então a função roda com os poderes do DONO dela
--   (postgres): SECURITY DEFINER. É poderoso, por isso a função é blindada em quatro frentes:
--     1) `set search_path = ''` e todos os nomes qualificados (public.x, auth.x): ninguém planta
--        um objeto homônimo para desviar a função;
--     2) sem EXECUTE para anon, authenticated nem PUBLIC: não dá para chamá-la nem pela API;
--     3) mora no schema `interno`, que a API não expõe (config.toml expõe só `public`) e onde
--        anon/authenticated nem têm USAGE: mesmo um descuido futuro de GRANT não a torna uma RPC
--        (decisão OQ1; o meta-teste do 71 proíbe SECURITY DEFINER em public);
--     4) não aceita parâmetro do cliente: grava `auth.uid()`, que o servidor lê do JWT já validado.
--
-- * Por que a imutabilidade é por TRIGGER e não só por GRANT. Faltar GRANT de UPDATE/DELETE barra a
--   dona, mas não barra a service_role (que tem tudo por padrão) nem um acidente do próprio dono
--   (postgres). Um trigger BEFORE que sempre recusa barra todos. TRUNCATE não passa por trigger de
--   linha (é um comando de tabela inteira), então há um segundo trigger, BEFORE TRUNCATE, por comando.
--   LIMITE REAL (decisão a confirmar 10): o dono da tabela (postgres) consegue desligar o trigger
--   de propósito (`alter table ... disable trigger`). É o limite de qualquer banco: quem manda na
--   tabela manda nas regras dela. Só o admin tem esse papel (Studio/CLI), nunca o app.
--
-- * `corrigido_por` SEM FK para auth.users. Uma FK com ON DELETE SET NULL/CASCADE tentaria alterar
--   ou apagar o registro (bloqueado pelo trigger) e uma RESTRICT impediria apagar a usuária. O uuid
--   solto é o que não conflita com a imutabilidade. É NULO quando o admin (sem JWT) corrige o preço.
--
-- * FK RESTRICT para o preço. O ingrediente_preco normalmente é apagado em cascata junto com o
--   ingrediente (D4). Com correção registrada isso não pode acontecer: o RESTRICT faz o DELETE do
--   ingrediente falhar (23503), e o caminho passa a ser ARQUIVAR (caso de abuso 8).
-- =====================================================================================

-- A FK composta (confeitaria_id, ingrediente_preco_id) precisa de uma UNIQUE em
-- ingrediente_preco (confeitaria_id, id) como alvo: FK só aponta para PRIMARY KEY ou UNIQUE.
-- (id já é único; o par é "redundante" de propósito, como em `ingrediente`.) A FK composta
-- garante que a correção da A só aponta para um preço da A (caso 3, ligação cruzada).
alter table public.ingrediente_preco
  add constraint ingrediente_preco_confeitaria_id_id_key unique (confeitaria_id, id);

create table public.ingrediente_preco_correcao (
  id                    uuid primary key default gen_random_uuid(),
  confeitaria_id        uuid not null references public.confeitaria (id) on delete restrict,
  ingrediente_preco_id  uuid not null,
  -- Mesmos domínios das colunas de ingrediente_preco: o registro guarda exatamente o que o preço guardava.
  qtd_antiga            public.quantidade not null,
  preco_antigo          public.dinheiro   not null,
  qtd_nova              public.quantidade not null,
  preco_novo            public.dinheiro   not null,
  corrigido_por         uuid,
  corrigido_em          timestamptz not null default now(),

  constraint ingrediente_preco_correcao_preco_fk
    foreign key (confeitaria_id, ingrediente_preco_id)
    references public.ingrediente_preco (confeitaria_id, id) on delete restrict
);

-- Índice do lado "filho" da FK (o Postgres não cria sozinho): serve a "quais correções tem este
-- preço" e evita varrer a tabela quando se tenta apagar um preço.
create index ingrediente_preco_correcao_preco_idx
  on public.ingrediente_preco_correcao (confeitaria_id, ingrediente_preco_id);

comment on table public.ingrediente_preco_correcao is
  'Registro IMUTÁVEL de correções de preço (D5). Só o trigger de ingrediente_preco escreve; ninguém edita, apaga nem esvazia.';
comment on column public.ingrediente_preco_correcao.corrigido_por is
  'auth.uid() de quem corrigiu; NULO se foi o admin (sem JWT). Sem FK de propósito (conflitaria com a imutabilidade).';

-- RLS ligado na mesma migration que cria a tabela.
alter table public.ingrediente_preco_correcao enable row level security;

-- Tabela nova nasce sem privilégio para anon/authenticated (default privileges da grants_base),
-- mas o revoke explícito deixa a matriz legível aqui. Só SELECT para quem vem da API; NENHUM
-- INSERT/UPDATE/DELETE/TRUNCATE: quem escreve é o trigger SECURITY DEFINER.
revoke all on public.ingrediente_preco_correcao from anon, authenticated;
grant select on public.ingrediente_preco_correcao to authenticated;

-- Forma única da policy (D1): subconsulta direta em `membro`, auth.uid() embrulhado em (select ...).
create policy ingrediente_preco_correcao_select on public.ingrediente_preco_correcao
  for select to authenticated
  using (confeitaria_id in (select m.confeitaria_id from public.membro m where m.user_id = (select auth.uid())));

-- Exigido pelo meta-teste do 01_estrutura (toda tabela de negócio tem este trigger). Aqui é
-- redundante (o registro já é imutável), mas custa nada e mantém a regra única.
create trigger ingrediente_preco_correcao_confeitaria_imutavel
  before update of confeitaria_id on public.ingrediente_preco_correcao
  for each row execute function public.impedir_troca_de_confeitaria();

-- -------------------------------------------------------------------------------------
-- Schema interno: fora de `public`, que é o único exposto pela API.
-- -------------------------------------------------------------------------------------
create schema if not exists interno;
-- Schema novo já nasce sem USAGE para os papéis da API; o revoke explícito documenta a intenção
-- e protege se alguém mudar os default privileges no futuro.
revoke all on schema interno from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- Quem escreve no registro: a função do trigger de correção
-- -------------------------------------------------------------------------------------
create function interno.registrar_correcao_de_preco()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- `old` é a linha antes do UPDATE e `new` depois. Tudo qualificado (public., auth.) porque o
  -- search_path é vazio. auth.uid() lê o JWT da sessão (request.jwt.claims), que o PostgREST
  -- preencheu com a usuária já autenticada; continua valendo dentro de SECURITY DEFINER porque
  -- é uma variável de sessão, não o papel. Sem JWT (admin) devolve NULL, e é isso que gravamos.
  insert into public.ingrediente_preco_correcao
    (confeitaria_id, ingrediente_preco_id, qtd_antiga, preco_antigo, qtd_nova, preco_novo, corrigido_por)
  values
    (old.confeitaria_id, old.id, old.qtd_embalagem, old.preco_embalagem,
     new.qtd_embalagem, new.preco_embalagem, auth.uid());
  return null;  -- trigger AFTER: o valor de retorno é ignorado
end;
$$;

comment on function interno.registrar_correcao_de_preco() is
  'D5: grava 1 linha em ingrediente_preco_correcao a cada correção de qtd/preço. SECURITY DEFINER, só disparada pelo trigger.';

revoke all on function interno.registrar_correcao_de_preco() from public, anon, authenticated;

-- AFTER UPDATE OF <colunas>: só dispara se o UPDATE citar uma destas colunas (as únicas com
-- grant de UPDATE para a dona, plano 02-04). WHEN: e só se o valor mudou de verdade; um UPDATE que
-- regrava o mesmo valor não é correção e não polui o registro. `is distinct from` compara tratando
-- NULL como valor (aqui as colunas são NOT NULL, mas é o hábito seguro).
create trigger ingrediente_preco_registra_correcao
  after update of qtd_embalagem, preco_embalagem on public.ingrediente_preco
  for each row
  when (old.qtd_embalagem is distinct from new.qtd_embalagem
        or old.preco_embalagem is distinct from new.preco_embalagem)
  execute function interno.registrar_correcao_de_preco();

-- -------------------------------------------------------------------------------------
-- Imutabilidade: UPDATE, DELETE (por linha) e TRUNCATE (por comando) sempre recusados
-- -------------------------------------------------------------------------------------
-- Função INVOKER simples: só levanta o erro. 42501 (insufficient_privilege) porque, para o
-- chamador, o efeito é "você não tem permissão para isto", igual a um GRANT que faltasse.
create function interno.recusar_alteracao_do_registro()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- tg_table_name e tg_op são variáveis do trigger: a tabela e o comando que o disparou.
  raise exception 'registro imutável (%): % não é permitido', tg_table_name, tg_op
    using errcode = 'insufficient_privilege';
end;
$$;

revoke all on function interno.recusar_alteracao_do_registro() from public, anon, authenticated;

create trigger correcao_imutavel_linha
  before update or delete on public.ingrediente_preco_correcao
  for each row execute function interno.recusar_alteracao_do_registro();

-- TRUNCATE apaga a tabela inteira SEM executar triggers de linha: precisa do seu próprio, por comando.
create trigger correcao_imutavel_truncate
  before truncate on public.ingrediente_preco_correcao
  for each statement execute function interno.recusar_alteracao_do_registro();

-- -------------------------------------------------------------------------------------
-- View de impacto: "corrigir este ingrediente muda N receitas e M produtos"
-- -------------------------------------------------------------------------------------
-- Uma linha por ingrediente. LEFT JOIN em toda a cadeia (ingrediente -> composição -> receita ->
-- produto) para que ingrediente sem uso apareça com 0 e 0, em vez de sumir da lista. Só conta
-- receitas e produtos ATIVOS (arquivado_em nulo): arquivado não é afetado por correção de preço
-- na prática. count(distinct ...) porque o join multiplica linhas (uma receita com 2 produtos).
-- security_invoker = true: roda com os direitos de quem consulta, então o RLS das 4 tabelas
-- lidas vale e a dona só vê a própria confeitaria (caso 9). Colunas explícitas, sem select *.
create view public.v_ingrediente_impacto
with (security_invoker = true) as
select
  i.confeitaria_id,
  i.id                      as ingrediente_id,
  i.nome,
  count(distinct r.id)      as qtd_receitas,
  count(distinct p.id)      as qtd_produtos
from public.ingrediente i
left join public.receita_ingrediente ri
       on ri.confeitaria_id = i.confeitaria_id and ri.ingrediente_id = i.id
left join public.receita r
       on r.confeitaria_id = ri.confeitaria_id and r.id = ri.receita_id and r.arquivado_em is null
left join public.produto p
       on p.confeitaria_id = r.confeitaria_id and p.receita_id = r.id and p.arquivado_em is null
group by i.confeitaria_id, i.id, i.nome;

comment on view public.v_ingrediente_impacto is
  'Por ingrediente: quantas receitas e produtos ATIVOS usam. Base do aviso "isto muda N receitas e M produtos" ao corrigir um preço.';

revoke all on public.v_ingrediente_impacto from anon, authenticated;
grant select on public.v_ingrediente_impacto to authenticated;
