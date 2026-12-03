-- =====================================================================================
-- Migration — membro (vínculo entre usuária e confeitaria) — Fase 2
-- =====================================================================================
-- É a tabela que responde "esta usuária é dona de qual confeitaria?". Todas as policies
-- de RLS das outras tabelas perguntam isto a ela (subconsulta direta, decisão D1).
--
-- Conceitos:
-- * Tabela de vínculo N:N: uma usuária pode ter várias confeitarias (D11) e uma
--   confeitaria pode ter várias usuárias. Cada par (confeitaria, usuária) é uma linha.
-- * PRIMARY KEY composta (confeitaria_id, user_id): o PAR é único (sem vínculo duplicado).
--   A PK cria um índice ordenado por confeitaria_id primeiro, então ela NÃO ajuda a buscar
--   por user_id; por isso há o índice membro_user_idx, que é o que as policies usam.
-- * FK para auth.users: auth.users é a tabela do Supabase Auth (quem faz login). O JWT da
--   usuária carrega o id dela no campo "sub"; auth.uid() devolve esse valor dentro do banco.
-- * ON DELETE RESTRICT nas duas FKs: não se apaga usuária nem confeitaria que ainda tenha
--   vínculo. O admin desfaz o vínculo antes (assim ninguém perde acesso sem querer).
-- * RLS (Row Level Security): o banco filtra as linhas por usuária. Sem policy, ninguém vê nada.
-- * GRANT x policy são duas camadas: o GRANT diz "este papel pode usar SELECT nesta tabela";
--   a policy diz "e quais LINHAS ele enxerga". Precisa das duas.
-- * (select auth.uid()) em vez de auth.uid() solto: o `select` faz o Postgres calcular o valor
--   UMA vez por consulta (InitPlan) em vez de uma vez por linha. Mesmo resultado, bem mais rápido.
-- =====================================================================================

create table public.membro (
  confeitaria_id  uuid not null references public.confeitaria (id) on delete restrict,
  user_id         uuid not null references auth.users (id) on delete restrict,
  -- Só existe o papel 'dona' no MVP (D10). "ajudante" fica para depois; quando existir,
  -- troca-se este CHECK por uma migration nova.
  papel           text not null,
  criado_em       timestamptz not null default now(),

  constraint membro_pkey primary key (confeitaria_id, user_id),
  constraint membro_papel_valido check (papel in ('dona'))
);

-- A PK serve para "quem são as donas desta confeitaria"; as policies fazem o contrário:
-- "quais confeitarias são desta usuária" (where user_id = ...). Este índice atende essa busca.
create index membro_user_idx on public.membro (user_id, confeitaria_id);

comment on table public.membro is 'Vínculo usuária-confeitaria. Só o admin (postgres) cria; o app apenas lê o próprio vínculo.';
comment on column public.membro.papel is 'Papel da usuária na confeitaria. No MVP só existe dona.';

-- RLS ligado na mesma migration que cria a tabela (regra do projeto).
alter table public.membro enable row level security;

-- Tabela nova nasce com os grants padrão do Supabase para anon/authenticated/service_role
-- (inclusive INSERT, UPDATE, DELETE, TRUNCATE e MAINTAIN). Tiramos tudo de quem vem pela API
-- e devolvemos só o que cabe.
revoke all on public.membro from anon, authenticated;

-- D2: a dona só LÊ o próprio vínculo. Não existe GRANT nem policy de INSERT/UPDATE/DELETE,
-- então "me colocar como dona da confeitaria dela" é recusado antes mesmo do RLS (42501).
-- O admin cria o vínculo como postgres, pelo Studio ou SQL (caso de abuso 4, achado A3 da auditoria 004).
grant select on public.membro to authenticated;

-- Esta policy é o que faz a subconsulta das OUTRAS policies funcionar:
--   * sem ela (RLS ligado e nenhuma policy) a subconsulta devolve vazio e a dona não vê NADA;
--   * sem o GRANT SELECT acima, toda policy das outras tabelas falharia com "permission denied for table membro".
-- Não há recursão: esta policy só compara user_id com auth.uid(), sem consultar outra tabela.
-- `to authenticated` é obrigatório: sem `to`, a policy valeria para PUBLIC e incluiria o anon.
create policy membro_select_proprio on public.membro
  for select to authenticated
  using (user_id = (select auth.uid()));

-- O meta-teste do 01_estrutura exige este trigger em toda tabela de negócio. Aqui ele é
-- defesa em profundidade: mesmo que um dia alguém abra UPDATE em membro, o vínculo não "muda
-- de confeitaria" (seria uma tomada de confeitaria disfarçada).
create trigger membro_confeitaria_imutavel
  before update of confeitaria_id on public.membro
  for each row execute function public.impedir_troca_de_confeitaria();
