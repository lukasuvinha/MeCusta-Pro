-- =====================================================================================
-- login_teto_em_dois_niveis — A1 da auditoria 022 (Fase 3.1, plano 08, decisão D2 de 2026-12-11)
-- =====================================================================================
-- O PROBLEMA (022, A1): o teto global (F1 da 019: 20 000 linhas na última hora) servia para proteger o DISCO do banco,
-- mas a reserva respondia com erro (54000 "teto global") e o Worker devolvia 503 a TODO MUNDO. Quem enchesse o teto com
-- e-mails inventados tirava o login do ar por uma hora, inclusive para a dona com a senha certa. Proteção que vira arma.
--
-- A CORREÇÃO (D2): o teto passa a decidir O QUE GRAVAR, nunca SE O LOGIN SEGUE. Dois níveis:
--
--   1. TETO (o mesmo de antes: 20 000 linhas na última hora). Grava só a linha de E-MAIL e devolve modo 'teto'.
--      - Por que parar o IP e não o e-mail: a enxurrada usa muitos IPs e muitos e-mails, mas quem protege a conta da dona
--        é a escada POR E-MAIL (espera a partir da 6ª falha). Sem ela, um robô poderia mirar uma conta sem espera nenhuma
--        enquanto o teto durasse. A contagem por IP é a que mais cresce na enxurrada e a de menos valor: no teto, o limite
--        por IP do Worker (binding LIMITE_LOGIN, plano 09) continua valendo.
--
--   2. TETO DURO: 300 000 linhas de e-mail guardadas (as 24 h que elas vivem). Não grava nada e devolve modo 'duro'.
--      - É o freio do disco de verdade. As linhas de e-mail vivem 24 h, então um teto "por hora" deixaria a tabela chegar
--        a milhões de linhas. Contando o que está guardado, o tamanho máximo fica conhecido.
--      - Medida da tarefa 08-1 (2026-12-11, Postgres local, tabela temporária com a mesma estrutura e os 3 índices,
--        hashes aleatórios como os HMACs de verdade): 300 000 linhas = 88 MB; 500 000 = 147 MB. O plano pedia no máximo
--        100 MB (o plano grátis do Supabase tem 500 MB de banco inteiro), então o valor proposto (500 000) baixou.
--      - Vale SOZINHO, mesmo com o ritmo da última hora baixo: uma enxurrada lenta (12 500 por hora durante o dia todo)
--        nunca bateria no teto de 1 h e mesmo assim encheria a tabela.
--      - A escada que já existe continua valendo (só leitura): quem já estava em espera continua em espera.
--      - O preço (aceito em D2): no teto duro, palpites novos contra uma conta não sobem a escada. O que segura é o limite
--        por IP do Worker (plano 09) e o alerta ao administrador.
--
-- O 54000 "teto global" deixa de existir. As funções que recebem a reserva já aceitam reserva sem linha de IP (teto) e
-- sem linha nenhuma (duro): login_registrar_sucesso só apaga a linha de IP quando recebe o id (plano 02), e
-- login_desfazer_reserva casa cada linha pelo próprio id (plano 07, pgTAP 90 e 91).
--
-- Custo: contar 300 000 linhas pelo índice leva ~50 ms (medido). Só acontece quando a tabela está desse tamanho, isto é,
-- durante um ataque; no dia a dia a tabela tem poucas linhas e a conta é instantânea.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- O teto duro, num lugar só
-- -------------------------------------------------------------------------------------
-- Usa o índice tentativa_login_chave_idx (chave_tipo primeiro). As 24 h no filtro deixam de fora linhas que a limpeza
-- ainda não apagou (ela roda a cada gravação, e no teto duro não há gravação).
create function interno.login_teto_duro_atingido()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select count(*) >= 300000   -- TETO DURO (D2, medida da 08-1). Mudou aqui? Mude também o pgTAP 91 e o CLAUDE.md.
    from interno.tentativa_login
   where chave_tipo = 'email'
     and ocorrido_em > now() - interval '24 hours'
$$;

comment on function interno.login_teto_duro_atingido() is
  'D2 (022, A1): true com 300 000 linhas de e-mail ou mais nas últimas 24 h em interno.tentativa_login (88 MB medidos). Sem EXECUTE para a API.';
revoke all on function interno.login_teto_duro_atingido() from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- Em que modo gravar: 'normal' (e-mail + IP), 'teto' (só e-mail) ou 'duro' (nada)
-- -------------------------------------------------------------------------------------
-- O teto duro vem primeiro: se ele valer, nem precisa contar a última hora.
create function interno.login_modo_de_gravacao()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when interno.login_teto_duro_atingido() then 'duro'
           when interno.login_teto_atingido()      then 'teto'
           else 'normal'
         end
$$;

comment on function interno.login_modo_de_gravacao() is
  'D2 (022, A1): normal (grava e-mail e IP), teto (20 000 linhas na última hora: só e-mail) ou duro (300 000 de e-mail em 24 h: nada). Sem EXECUTE para a API.';
revoke all on function interno.login_modo_de_gravacao() from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- login_reservar_tentativa: o teto escolhe o que gravar
-- -------------------------------------------------------------------------------------
-- Mesma assinatura: `create or replace`. Repetidos de propósito (armadilha do CLAUDE.md): security definer e
-- set search_path = ''. Grants e trava continuam como na migration login_reservar_tentativa.
-- Resposta permitida ganha `modo`; `reserva` (IP) vem null no teto e no duro, `reserva_email` vem null no duro:
--   {"permitido": true, "desafio": <bool>, "espera_segundos": 0, "modo": "normal"|"teto"|"duro",
--    "reserva": <id ou null>, "reserva_email": <id ou null>}
-- Negada (em espera) continua igual, sem gravar.
create or replace function public.login_reservar_tentativa(p_email_hash text, p_ip_hash text, p_prova text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_situacao      record;
  v_modo          text;
  v_reserva       bigint;
  v_reserva_email bigint;
begin
  perform interno.login_exigir_prova(p_prova);   -- 1º a prova (F1), depois o formato

  if not interno.login_hash_valido(p_email_hash) or not interno.login_hash_valido(p_ip_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  -- A trava: daqui até o fim da transação, ninguém mais confere ESTE e-mail (F2).
  perform pg_advisory_xact_lock(hashtextextended('login:' || p_email_hash, 0));

  select s.desafio, s.espera_segundos into v_situacao
    from interno.login_situacao_de(p_email_hash, p_ip_hash) s;

  -- Em espera: responde sem gravar, em QUALQUER modo. É isso que mantém a escada no teto duro.
  if v_situacao.espera_segundos > 0 then
    return jsonb_build_object('permitido', false, 'desafio', v_situacao.desafio,
                              'espera_segundos', v_situacao.espera_segundos);
  end if;

  v_modo := interno.login_modo_de_gravacao();

  if v_modo in ('normal', 'teto') then
    insert into interno.tentativa_login (chave_tipo, chave_hash) values ('email', p_email_hash)
    returning id into v_reserva_email;
  end if;
  if v_modo = 'normal' then
    insert into interno.tentativa_login (chave_tipo, chave_hash) values ('ip', p_ip_hash)
    returning id into v_reserva;
  end if;

  -- Limpeza por idade (a mesma do F1): IP depois de 1 h, e-mail depois de 24 h. Roda em todo modo: no duro, é ela que
  -- devolve a tabela ao normal quando as linhas envelhecem.
  delete from interno.tentativa_login
   where (chave_tipo = 'ip' and ocorrido_em < now() - interval '1 hour')
      or ocorrido_em < now() - interval '24 hours';

  -- jsonb_build_object com bigint nulo grava o null do JSON: o Worker confere modo e ids juntos.
  return jsonb_build_object('permitido', true, 'desafio', v_situacao.desafio, 'espera_segundos', 0,
                            'modo', v_modo, 'reserva', v_reserva, 'reserva_email', v_reserva_email);
end;
$$;

comment on function public.login_reservar_tentativa(text, text, text) is
  'F2 (019) + D2 (022): exige a prova do Worker. Sob pg_advisory_xact_lock pelo hash do e-mail, confere a situação; em espera devolve {permitido:false, desafio, espera_segundos} sem gravar; senão devolve {permitido:true, desafio, espera_segundos:0, modo, reserva, reserva_email}: modo normal grava e-mail e IP; teto (20 000 linhas na última hora) só e-mail (reserva null); duro (300 000 de e-mail em 24 h) nada (os dois null). Nunca recusa por teto.';

-- -------------------------------------------------------------------------------------
-- login_registrar_falha (só dos testes, ver a migration login_reservar_tentativa): mesma regra
-- -------------------------------------------------------------------------------------
-- O app não a chama mais; os testes a usam para subir a escada até o alerta. Segue a mesma regra de modos para não
-- existir um segundo comportamento de teto no banco.
create or replace function public.login_registrar_falha(p_email_hash text, p_ip_hash text, p_prova text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_modo text;
begin
  perform interno.login_exigir_prova(p_prova);

  if not interno.login_hash_valido(p_email_hash) or not interno.login_hash_valido(p_ip_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  v_modo := interno.login_modo_de_gravacao();

  if v_modo in ('normal', 'teto') then
    insert into interno.tentativa_login (chave_tipo, chave_hash) values ('email', p_email_hash);
  end if;
  if v_modo = 'normal' then
    insert into interno.tentativa_login (chave_tipo, chave_hash) values ('ip', p_ip_hash);
  end if;

  delete from interno.tentativa_login
   where (chave_tipo = 'ip' and ocorrido_em < now() - interval '1 hour')
      or ocorrido_em < now() - interval '24 hours';
end;
$$;

comment on function public.login_registrar_falha(text, text, text) is
  'B2 + F1 + D2: exige a prova do Worker; grava e-mail e IP (normal), só e-mail (teto: 20 000 linhas na última hora) ou nada (duro: 300 000 de e-mail em 24 h); apaga IP com mais de 1 h e tudo com mais de 24 h. Só os testes a chamam.';
