-- =====================================================================================
-- alerta_admin_por_hora — F8 da auditoria 019 + acréscimo do Lukas ao P2 (Fase 3.1, plano 03; decisão P7 de 2026-12-05)
-- =====================================================================================
-- O PROBLEMA (019, F8, BAIXA): o alerta ao administrador sai no máximo 1 vez por CONTA e por 24 h, mas não havia teto no
-- TOTAL. Cada e-mail inventado que chegasse ao teto de tentativas gerava um alerta: 6 e-mails = 6 alertas, 1 000 = 1 000.
-- Uma caixa inundada esconde o alerta que importa (em inglês, "alert fatigue").
--
-- A CORREÇÃO (P7): no máximo 1 e-mail ao administrador por hora, sem cron.
--   - O 1º evento da hora manda o e-mail NA HORA.
--   - Os seguintes na mesma hora só ficam anotados.
--   - O 1º evento depois que a hora fecha manda o resumo ("e mais N contas chegaram ao teto desde o último alerta"). Sem
--     cron, se nenhum evento acontecer depois, o resumo espera (limite aceito até existir o provedor de e-mail real, Q5).
-- E o ACRÉSCIMO do Lukas ao P2: o TETO GLOBAL (F1: 20 000 linhas na última hora) também avisa o administrador, pelo mesmo
-- canal e dentro do mesmo agrupamento. No teto, toda tentativa de login esbarra nele; para a tabela de eventos não crescer
-- como a do F1, no máximo 1 evento de teto global é anotado por hora.
--
-- Duas perguntas, duas funções (desvio consciente do plano, que mudava login_alerta_admin_devido):
--   - "esta CONTA merece alerta?"  -> login_alerta_admin_devido, como antes (1 por conta e por 24 h; testes 82/83 intactos);
--   - "posso mandar e-mail AGORA?" -> login_alerta_admin_agrupar (esta migration), para conta e para teto global.
-- Assim o teto global, que não tem conta, usa só a segunda.
--
-- Conceitos:
--   * Trava GLOBAL (`pg_advisory_xact_lock` com um número fixo): todas as chamadas fazem fila numa trava só. Sem ela, dois
--     Workers no mesmo instante leriam "nenhum envio na última hora" e mandariam 2 e-mails. A fila é curta: a função só
--     conta e grava poucas linhas.
--   * O resumo conta pelo ID do último evento já enviado (`ate_evento_id`), não pelo relógio. Ids crescem sempre; dois
--     eventos no mesmo milissegundo, ou um relógio que volta, não fazem um evento ser contado duas vezes nem sumir.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- Tabelas (em `interno`: a API não enxerga; RLS ligado e sem policy: terceira camada)
-- -------------------------------------------------------------------------------------
create table interno.alerta_admin_evento (
  id          bigint generated always as identity primary key,
  tipo        text        not null,
  ocorrido_em timestamptz not null default now(),
  constraint alerta_admin_evento_tipo_check check (tipo in ('conta', 'teto_global'))
);
comment on table interno.alerta_admin_evento is
  'F8 (019): um evento por conta que chegou ao teto de tentativas (já filtrado por login_alerta_admin_devido) ou por hora de teto global. Sem e-mail nem hash: só o tipo e a hora. Apagado após 7 dias.';
alter table interno.alerta_admin_evento enable row level security;
revoke all on interno.alerta_admin_evento from public, anon, authenticated;
-- "existe teto global na última hora?": tipo por igualdade, hora por faixa.
create index alerta_admin_evento_tipo_idx on interno.alerta_admin_evento (tipo, ocorrido_em desc);

create table interno.alerta_admin_envio (
  id            bigint generated always as identity primary key,
  enviado_em    timestamptz not null default now(),
  -- Até qual evento este e-mail contou. O próximo resumo começa no seguinte.
  ate_evento_id bigint      not null default 0
);
comment on table interno.alerta_admin_envio is
  'F8 (019): um registro por e-mail ao administrador (no máximo 1 por hora). ate_evento_id = último evento incluído. Apagado após 7 dias.';
alter table interno.alerta_admin_envio enable row level security;
revoke all on interno.alerta_admin_envio from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- login_alerta_admin_agrupar
-- -------------------------------------------------------------------------------------
-- Devolve {"enviar": false} ou {"enviar": true, "contas": N, "teto_global": M}, onde N e M contam os eventos desde o último
-- e-mail, INCLUINDO o desta chamada. O Worker monta o texto (aviso-login.ts).
create function public.login_alerta_admin_agrupar(p_tipo text, p_prova text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ultimo  interno.alerta_admin_envio%rowtype;
  v_evento  bigint;
  v_contas  integer;
  v_teto    integer;
begin
  perform interno.login_exigir_prova(p_prova);   -- F1: só o Worker

  if p_tipo is null or p_tipo not in ('conta', 'teto_global') then
    raise exception 'tipo de alerta inválido' using errcode = '22023';
  end if;

  -- Uma fila só para todas as chamadas (número fixo): nunca 2 e-mails na mesma hora.
  perform pg_advisory_xact_lock(hashtextextended('alerta:admin:agrupar', 0));

  -- Limpeza por idade: nada cresce sem limite.
  delete from interno.alerta_admin_evento where ocorrido_em < now() - interval '7 days';
  delete from interno.alerta_admin_envio  where enviado_em  < now() - interval '7 days';

  -- Teto global: no máximo 1 evento por hora (no teto, TODA tentativa de login chama esta função).
  if p_tipo = 'teto_global' and exists (
       select 1 from interno.alerta_admin_evento
        where tipo = 'teto_global' and ocorrido_em > now() - interval '1 hour') then
    return jsonb_build_object('enviar', false);
  end if;

  insert into interno.alerta_admin_evento (tipo) values (p_tipo) returning id into v_evento;

  select * into v_ultimo from interno.alerta_admin_envio order by id desc limit 1;

  -- Já saiu e-mail na última hora: este evento espera o próximo resumo.
  if v_ultimo.id is not null and v_ultimo.enviado_em > now() - interval '1 hour' then
    return jsonb_build_object('enviar', false);
  end if;

  select count(*) filter (where tipo = 'conta'), count(*) filter (where tipo = 'teto_global')
    into v_contas, v_teto
    from interno.alerta_admin_evento
   where id > coalesce(v_ultimo.ate_evento_id, 0);

  insert into interno.alerta_admin_envio (ate_evento_id) values (v_evento);

  return jsonb_build_object('enviar', true, 'contas', v_contas, 'teto_global', v_teto);
end;
$$;

comment on function public.login_alerta_admin_agrupar(text, text) is
  'F8 + P2 (019): exige a prova do Worker. Anota o evento (conta ou teto_global; teto no máximo 1 por hora) e devolve {enviar:true, contas, teto_global} só se não saiu e-mail na última hora; senão {enviar:false}. Trava global.';

revoke all on function public.login_alerta_admin_agrupar(text, text) from public, anon, authenticated;
grant execute on function public.login_alerta_admin_agrupar(text, text) to anon, authenticated;
