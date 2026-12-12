-- =====================================================================================
-- alerta_teto_fora_do_agrupamento — A4 da auditoria 022 (Fase 3.1, plano 08, decisão D5 de 2026-12-11)
-- =====================================================================================
-- O PROBLEMA (022, A4): o agrupamento por hora (F8 da 019) deixava sair no máximo 1 e-mail por hora ao administrador,
-- somando conta e teto global. O atacante podia "gastar" o e-mail da hora levando UMA conta inventada ao teto de
-- tentativas e, logo depois, encher o teto global: o alerta do teto (o que mais importa) ficava para o próximo resumo,
-- que sem cron só sai no próximo evento depois da hora. O administrador ficava sem saber do ataque em andamento.
--
-- A CORREÇÃO (D5): o 1º evento de teto global da hora sai SEMPRE, mesmo que já tenha saído um e-mail de conta nessa hora.
--   - Continua valendo no máximo 1 evento de teto por hora (a checagem que já existia): no teto, toda tentativa de login
--     chama esta função, e sem isso a enxurrada de tentativas viraria enxurrada de e-mails.
--   - Pior caso: 2 e-mails por hora (1 de conta + 1 de teto). O de conta continua preso ao agrupamento.
--   - O e-mail do teto também conta como envio: as contas que estavam esperando o resumo vêm somadas nele, e a próxima
--     conta da mesma hora espera, como antes.
--
-- Mesma assinatura: `create or replace`, repetindo security definer e set search_path = '' (armadilha do CLAUDE.md).
-- Grants e comentário anteriores ficam; o comentário é trocado no fim para descrever a regra nova.
-- =====================================================================================

create or replace function public.login_alerta_admin_agrupar(p_tipo text, p_prova text)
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

  -- Uma fila só para todas as chamadas (número fixo): as regras abaixo nunca são conferidas por duas ao mesmo tempo.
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

  -- Já saiu e-mail na última hora: um evento de CONTA espera o próximo resumo. O de teto global (já filtrado acima para
  -- 1 por hora) passa direto (D5): é o sinal de ataque em andamento e não pode ser escondido por um alerta de conta.
  if p_tipo = 'conta' and v_ultimo.id is not null and v_ultimo.enviado_em > now() - interval '1 hour' then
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
  'F8 + P2 (019) + D5 (022): exige a prova do Worker. Anota o evento (conta ou teto_global; teto no máximo 1 por hora). Conta: devolve {enviar:true, contas, teto_global} só se não saiu e-mail na última hora, senão {enviar:false}. Teto global: o 1º da hora devolve enviar:true sempre (no máximo 2 e-mails por hora). Trava global.';
