-- =====================================================================================
-- Migration — vigente_desde sem infinito e com teto de 1 ano à frente (Fase 2.1, B5 da auditoria 010)
-- =====================================================================================
-- O PROBLEMA (B5)
-- A D6 (migration 20261203153101) só impunha um PISO: a dona não lança preço com mais de 1 dia no
-- passado. O alto era livre. A auditoria 010 mostrou que `'infinity'` e `'294276-01-01'` entravam
-- como vigente_desde. E a dona não apaga um preço nem corrige a data dele (só lança outro), então
-- uma linha assim polui o histórico PARA SEMPRE: o preço "futuro" nunca vence e fica no caminho de
-- qualquer consulta por data. Não é furo de acesso (a dona só afeta a própria confeitaria), é dado
-- ruim permanente: gravidade baixa, mas barato de fechar agora.
--
-- CONCEITOS DE BANCO (para estudo)
--   * timestamptz aceita dois valores especiais: 'infinity' (maior que qualquer data) e
--     '-infinity' (menor que qualquer data). `isfinite(x)` devolve false para eles. O tipo `date`
--     tem os mesmos valores.
--   * CHECK de tabela x trigger: o CHECK é a regra DECLARATIVA, avaliada de novo pelo Postgres
--     quando ele restaura um backup. Por isso a condição precisa ser IMUTÁVEL (mesma entrada, mesmo
--     resultado, para sempre). `isfinite()` é IMMUTABLE (provolatile = 'i'), então cabe num CHECK.
--     `now()` NÃO é imutável (muda a cada dia), então o teto de 1 ano à frente não pode ser um
--     CHECK: ele mora no trigger, que roda só no INSERT, uma vez.
--   * Infinito é barrado para TODOS os papéis (P2), inclusive postgres e service_role: não existe
--     uso legítimo (nem o seed tem), e uma data infinita que o admin gravasse por engano seria tão
--     permanente quanto a da dona. Já o TETO vale só para `authenticated` (a dona), como o piso: o
--     admin e a service_role podem lançar datas finitas distantes (migrations, correções).
--   * `create or replace function` troca o CORPO e também os atributos da função (`set search_path`,
--     `security`), mas preserva o trigger que a chama, o dono e os grants. Por isso a nova versão
--     REPETE `set search_path = ''` e continua SECURITY INVOKER (padrão): se esquecesse, a função
--     ficaria sem search_path fixo e os meta-testes 01, 71 e 18 ficariam vermelhos.
--   * Aritmética de calendário: `interval '1 year'` soma 1 ano de calendário no fuso da sessão (em
--     fevereiro de ano bissexto, por exemplo, não é "365 dias"). Para este teto a diferença de um
--     dia é irrelevante.
--
-- A FRONTEIRA (P3): `vigente_desde > now() + interval '1 year'` é recusado. Exatamente +1 ano
-- passa; +1 ano e 1 segundo não. Dentro de uma mesma transação `now()` é o mesmo valor, por isso o
-- pgTAP consegue testar a fronteira exata.
--
-- A MENSAGEM DO PASSADO FICA IDÊNTICA (byte a byte): o teste 18 a compara. A do teto é um texto
-- novo e FIXO, sem dado da linha.
--
-- ORDEM DOS GUARDAS num INSERT: (1) GRANT por coluna; (2) triggers BEFORE; (3) WITH CHECK da
-- policy de RLS; (4) CHECKs e índices da tabela. Consequências:
--   * A dona nunca chega ao CHECK com infinito: o trigger a barra antes, com a mensagem fixa. O
--     DETAIL do CHECK (que mostra a linha inteira: "Failing row contains ...") só aparece para
--     postgres e service_role, que veem os próprios dados de qualquer jeito. Nada vaza para a dona.
--   * `-infinity` da dona cai na regra do PASSADO (é menor que now() - 1 dia), com a mensagem antiga.
--   * Uma usuária de OUTRA confeitaria que mande infinity para a A recebe a mensagem do teto (23514)
--     e não a do RLS (42501), porque o trigger roda antes. A mensagem é fixa: nada da A vaza.
-- =====================================================================================

-- 1) Infinito nunca, para ninguém. `add constraint ... check` confere as linhas que JÁ existem (o
--    seed tem datas finitas, então passa; se houvesse uma linha infinita o `db reset` falharia aqui).
alter table public.ingrediente_preco
  add constraint ingrediente_preco_vigente_finito
  check (isfinite(vigente_desde));

comment on constraint ingrediente_preco_vigente_finito on public.ingrediente_preco is
  'B5 (Fase 2.1): vigente_desde nunca é infinity nem -infinity, para qualquer papel. O teto de 1 ano é do trigger limitar_vigente_desde, só para a dona.';

-- 2) Piso (D6, mensagem inalterada) e teto (B5), só para a dona.
create or replace function public.limitar_vigente_desde()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- `current_user` é o papel efetivo da sessão: o PostgREST faz SET LOCAL ROLE authenticated a cada
  -- requisição da usuária. Admin (postgres) e service_role passam direto.
  if current_user = 'authenticated' then
    -- Piso (D6): até 1 dia atrás (tolerância de fuso e de lançamento no dia seguinte).
    -- check_violation = SQLSTATE 23514, o mesmo de um CHECK que falha.
    if new.vigente_desde < now() - interval '1 day' then
      raise exception 'vigente_desde não pode ser anterior a 1 dia atrás'
        using errcode = 'check_violation';
    end if;
    -- Teto (B5): no máximo 1 ano à frente. Pega 'infinity' e '294276-01-01' dos payloads da auditoria.
    if new.vigente_desde > now() + interval '1 year' then
      raise exception 'vigente_desde não pode ser posterior a 1 ano à frente'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

comment on function public.limitar_vigente_desde() is
  'D6 + B5: a dona (papel authenticated) não lança preço com vigente_desde anterior a 1 dia atrás nem posterior a 1 ano à frente. INVOKER de propósito (usa current_user).';

-- Repetido de propósito (é idempotente): a função não pode virar RPC pela API. O trigger não exige
-- EXECUTE de quem dispara o INSERT. Ver 71_grants.
revoke all on function public.limitar_vigente_desde() from public, anon, authenticated;

-- O trigger ingrediente_preco_limita_vigente_desde NÃO é recriado: `create or replace` mantém a ligação.
