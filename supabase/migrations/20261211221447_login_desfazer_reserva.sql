-- =====================================================================================
-- login_desfazer_reserva — A1/A2 da auditoria 022 (Fase 3.1, plano 07, decisão D1 do 023)
-- =====================================================================================
-- O problema: a reserva (F2) grava a tentativa ANTES de o Auth conferir o CAPTCHA. Um token falso já contava. Isso
-- deixava qualquer visitante encher o teto global (e derrubar o login de todas) ou travar a conta de uma dona, sem
-- resolver CAPTCHA nenhum.
--
-- A correção: quando o Auth responde `captcha_failed` (e SÓ nesse caso; a lista fechada mora no Worker,
-- `deveDesfazerReserva`), o Worker chama esta função, que apaga as 2 linhas daquela reserva. A reserva continua
-- acontecendo antes do Auth, então a trava contra corrida do F2 não muda.
--
-- Por que ela não vira "borracha" de falhas reais (conceito: quem pode apagar o quê):
--   - exige a PROVA do Worker (F1): visitante nenhum chama direto;
--   - apaga por id E hash: os ids são sequenciais (fáceis de chutar), mas o hash é um HMAC com segredo do servidor;
--   - só reserva com menos de 5 min: o Worker chama logo depois do Auth; falha antiga não é deste pedido.
-- Qualquer combinação errada apaga 0 linhas, sem erro (não diz ao chamador o que estava errado).
--
-- `p_reserva` (a linha de IP) pode vir nulo: no modo "teto" do plano 08 a reserva grava só a linha de e-mail.
-- Devolve quantas linhas apagou (0, 1 ou 2): o Worker só usa para o log.
create function public.login_desfazer_reserva(
  p_email_hash text, p_ip_hash text, p_reserva bigint, p_reserva_email bigint, p_prova text)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_apagadas integer;
begin
  perform interno.login_exigir_prova(p_prova);   -- 1º a prova (F1), depois o formato

  if not interno.login_hash_valido(p_email_hash) or not interno.login_hash_valido(p_ip_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  -- Uma instrução só para as duas linhas. `is not distinct from` não serve aqui: id nulo não casa com linha nenhuma, e é
  -- isso que se quer (sem id, nada a apagar daquele tipo).
  delete from interno.tentativa_login
   where ocorrido_em > now() - interval '5 minutes'
     and ((id = p_reserva_email and chave_tipo = 'email' and chave_hash = p_email_hash)
       or (id = p_reserva       and chave_tipo = 'ip'    and chave_hash = p_ip_hash));
  get diagnostics v_apagadas = row_count;
  return v_apagadas;
end;
$$;

comment on function public.login_desfazer_reserva(text, text, bigint, bigint, text) is
  'A1/A2 (022): exige a prova do Worker. Apaga as linhas de e-mail e de IP de UMA reserva (id + hash certos, menos de 5 min) quando o Auth recusou o CAPTCHA. Devolve quantas apagou; combinação errada apaga 0, sem erro.';

-- Nasce sem privilégio (default privileges revogados na Fase 2); o Worker chama com a chave anon, antes de existir
-- sessão. Entra na lista EXATA de exceções do meta-teste 71.
revoke all on function public.login_desfazer_reserva(text, text, bigint, bigint, text) from public, anon, authenticated;
grant execute on function public.login_desfazer_reserva(text, text, bigint, bigint, text) to anon, authenticated;
