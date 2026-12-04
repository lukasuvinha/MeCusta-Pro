-- =====================================================================================
-- Migration — regra da data de vigência do preço (Fase 2, plano 02-06, decisão D6)
-- =====================================================================================
-- O PROBLEMA. O preço que vale hoje é "o mais recente com vigente_desde <= agora" (view
-- v_ingrediente_custo_atual). Se a dona pudesse lançar um preço com data de meses atrás, esse
-- preço entraria no histórico "por baixo" dos mais novos ou, pior, viraria o vigente em retrospecto
-- e reescreveria em silêncio o custo de tudo que já foi calculado. Na Fase 6 isso ainda faria o
-- custo de hoje discordar das vendas já gravadas.
--
-- A REGRA (D6):
--   * data FUTURA é livre: é um reajuste agendado, só passa a valer quando a data chegar;
--   * data PASSADA só até 1 dia atrás: a tolerância cobre fuso horário e quem lança o preço no
--     dia seguinte à compra;
--   * o admin (postgres, usado por migrations, seed e Studio) e a service_role continuam livres:
--     o seed reproduz a planilha com datas antigas. A regra vale só para quem vem pela API
--     como usuária logada (papel `authenticated`).
--
-- Conceitos de banco usados aqui:
-- * TRIGGER BEFORE INSERT: função que o Postgres chama ANTES de gravar a linha. Ela pode
--   alterar a linha (return new) ou recusar o comando (raise exception). Serve para regras que
--   um CHECK não consegue expressar, como "depende de QUEM está inserindo" e "depende de now()"
--   (um CHECK com now() é desaconselhado: o Postgres exige que a condição seja imutável para
--   validá-la de novo ao restaurar um backup, e now() muda a cada dia).
-- * SECURITY INVOKER (o padrão) x SECURITY DEFINER: INVOKER executa com o papel de QUEM CHAMOU;
--   DEFINER executa com o papel do DONO da função. A regra precisa saber quem chamou, e
--   `current_user` devolve o papel efetivo da sessão. O PostgREST faz `SET LOCAL ROLE
--   authenticated` em cada requisição da usuária, então ali `current_user = 'authenticated'`.
--   Se esta função fosse DEFINER, `current_user` viraria sempre `postgres` (o dono) e a regra
--   NUNCA valeria. Por isso ela é INVOKER, de propósito.
-- * `set search_path = ''`: o search_path é a lista de schemas onde o Postgres procura nomes sem
--   prefixo. Vazio, ele só encontra o que estiver qualificado (public.x, pg_catalog.x). Isso
--   impede que alguém plante um objeto homônimo em outro schema para desviar a função. É boa
--   prática em toda função, e o meta-teste do 01_estrutura exige.
-- * Imutabilidade do UPDATE: não há trigger para UPDATE porque `vigente_desde` já não tem
--   privilégio de UPDATE para `authenticated` (grant por coluna, plano 02-04). Quem lançou a data
--   errada lança outro preço com a data certa.
--
-- ARMADILHA DA ORDEM DOS GUARDAS. Num INSERT, o Postgres faz nesta ordem: privilégio (GRANT),
-- triggers BEFORE, e SÓ DEPOIS o WITH CHECK da policy de RLS. Logo, uma usuária que não pertence
-- à confeitaria, ao tentar uma data inválida, recebe a mensagem desta regra (23514) e não a do
-- RLS (42501). Isso não vaza nada, desde que a mensagem NÃO cite dado da linha: por isso o texto
-- abaixo é fixo. Se a mensagem incluísse o ingrediente ou o preço, seria um vazamento.
-- =====================================================================================

create function public.limitar_vigente_desde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- `now()` é o início da transação; `interval '1 day'` é a tolerância da D6.
  -- check_violation = SQLSTATE 23514, o mesmo código de um CHECK que falha: a tela e os testes
  -- tratam como "valor inválido".
  if current_user = 'authenticated' and new.vigente_desde < now() - interval '1 day' then
    raise exception 'vigente_desde não pode ser anterior a 1 dia atrás'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

comment on function public.limitar_vigente_desde() is
  'D6: a dona (papel authenticated) não lança preço com vigente_desde anterior a 1 dia atrás. INVOKER de propósito (usa current_user).';

-- Função de trigger não precisa de EXECUTE para quem dispara o trigger (a checagem de
-- privilégio acontece só no CREATE TRIGGER). Tirar o EXECUTE impede que ela vire RPC pela API
-- (o PostgREST expõe toda função de `public` que o papel pode executar). Ver 71_grants.
revoke all on function public.limitar_vigente_desde() from public, anon, authenticated;

create trigger ingrediente_preco_limita_vigente_desde
  before insert on public.ingrediente_preco
  for each row execute function public.limitar_vigente_desde();
