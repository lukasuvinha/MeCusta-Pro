-- =====================================================================================
-- login_reservar_tentativa — F2 da auditoria 019 (Fase 3.1, plano 02; decisão P4 de 2026-12-05)
-- =====================================================================================
-- O PROBLEMA (019, F2, MÉDIA): o servidor fazia duas idas ao banco separadas por uma ida ao Auth:
--     1. login_situacao     ("pode tentar?")                -> sim
--     2. Auth               (confere a senha, ~100-200 ms)  -> errada
--     3. login_registrar_falha ("anota a falha")
-- Com 40 requisições ao mesmo tempo, as 40 fazem o passo 1 antes de qualquer uma chegar ao passo 3: todas ouvem "sim".
-- Medido: 40 palpites passaram, quando a escada permitiria 6. É a corrida "conferir e depois agir" (em inglês, TOCTOU:
-- time of check to time of use): entre conferir e agir, o mundo mudou.
--
-- A CORREÇÃO: conferir e anotar viram UMA operação, feita ANTES do Auth e sob uma trava por e-mail.
--
-- * RESERVA em vez de "falha depois". A tentativa é anotada antes de saber se a senha está certa (por isso "reserva").
--   Se o login der certo, login_registrar_sucesso apaga as falhas do e-mail (como sempre) e também a linha de IP desta
--   reserva. Se der errado, a linha já está lá: não existe mais o intervalo em que a falha "ainda não foi contada".
--
-- * pg_advisory_xact_lock(chave). Uma trava "consultiva" do Postgres: não tranca linha nem tabela, tranca um NÚMERO
--   combinado entre quem quer se coordenar. Quem pede um número que outra transação já segura ESPERA na fila até ela
--   terminar. O "xact" quer dizer que a trava some sozinha no fim da transação (commit ou rollback): não há como
--   esquecê-la presa. O número vem de hashtextextended('login:' || hash_do_email, 0): um inteiro de 64 bits a partir do
--   texto. Duas requisições do MESMO e-mail esperam uma pela outra; de e-mails diferentes, não (cada uma tem o seu número).
--   Uma colisão entre dois e-mails (64 bits, rara) só faria um esperar o outro por milissegundos: não abre nada.
--
-- * Por que a contagem enxerga a reserva anterior: em READ COMMITTED (o padrão do Postgres), cada comando dentro da
--   função tira uma "foto" nova do banco. Quem ganhou a trava em segundo lugar só conta DEPOIS de o primeiro ter feito
--   commit, então vê a linha dele. Por isso a função é VOLATILE (o padrão): uma função STABLE poderia reaproveitar a foto.
--
-- * A regra (escada de espera e desafio) não foi copiada: saiu de login_situacao para interno.login_situacao_de, e as
--   duas funções públicas a usam. Regra num lugar só = não tem como as duas discordarem.
--
-- Mudanças de assinatura e o que fica:
-- * login_registrar_sucesso ganha 2 parâmetros OPCIONAIS (hash do IP e id da reserva). Opcionais (default null) para
--   que a chamada antiga, só com o e-mail, continue valendo (recuperação de senha, MFA, limpeza dos testes). Como o
--   tipo dos parâmetros muda, é outra função: a antiga sai com DROP e a nova nasce com os grants dela.
-- * login_registrar_falha FICA (desvio consciente do plano, que a apagava): o app não a usa mais, mas os testes
--   precisam gravar 11 falhas seguidas para chegar ao alerta do administrador, e a reserva não deixa passar da 6ª sem
--   esperar. Ela continua exigindo a prova do Worker (F1) e respeitando o teto, então não abre porta nova.
-- * login_situacao FICA, para o GET da tela (mostrar o desafio antes de o e-mail ser digitado). Só lê.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- A regra, num lugar só
-- -------------------------------------------------------------------------------------
-- Mesma regra da migration tentativa_login (B2): janela de 1 h; desafio com >= 4 falhas do e-mail ou >= 10 do IP;
-- espera de 30 s na 6ª falha do e-mail, dobrando a cada falha, teto de 600 s; a espera conta a partir da ÚLTIMA falha.
-- Sem prova nem validação aqui: quem chama (as funções públicas) já conferiu. Sem EXECUTE para a API.
create function interno.login_situacao_de(
  p_email_hash text,
  p_ip_hash text,
  out desafio boolean,
  out espera_segundos integer
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_falhas_email integer;
  v_falhas_ip    integer;
  v_ultima_email timestamptz;
  v_atraso       integer;
begin
  select count(*)         filter (where chave_tipo = 'email'),
         count(*)         filter (where chave_tipo = 'ip'),
         max(ocorrido_em) filter (where chave_tipo = 'email')
    into v_falhas_email, v_falhas_ip, v_ultima_email
    from interno.tentativa_login
   where ocorrido_em > now() - interval '1 hour'
     and ((chave_tipo = 'email' and chave_hash = p_email_hash)
       or (chave_tipo = 'ip'    and chave_hash = p_ip_hash));

  desafio := v_falhas_email >= 4 or v_falhas_ip >= 10;

  v_atraso := case
                when v_falhas_email < 6 then 0
                else least(600, 30 * (1 << (least(v_falhas_email, 11) - 6)))
              end;

  -- clock_timestamp() e não now(): now() é a hora do INÍCIO da transação, e quem esperou na fila da trava começou
  -- antes de a linha anterior ser gravada. Com now(), a conta "agora - última falha" poderia dar negativa.
  espera_segundos := case
                       when v_atraso = 0 then 0
                       else greatest(0, ceil(v_atraso - extract(epoch from (clock_timestamp() - v_ultima_email))))::integer
                     end;
end;
$$;

comment on function interno.login_situacao_de(text, text) is
  'B2/F2: a regra do contador (desafio e espera) para um par de hashes, num lugar só. Usada por login_situacao e login_reservar_tentativa. Sem EXECUTE para a API.';
revoke all on function interno.login_situacao_de(text, text) from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- login_situacao passa a usar a regra comum (mesma assinatura: create or replace)
-- -------------------------------------------------------------------------------------
-- `create or replace` troca o corpo E os atributos: security definer e search_path repetidos de propósito (armadilha do
-- CLAUDE.md). Grants e comentário da versão anterior ficam.
create or replace function public.login_situacao(
  p_email_hash text,
  p_ip_hash text,
  p_prova text,
  out desafio boolean,
  out espera_segundos integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform interno.login_exigir_prova(p_prova);

  if not interno.login_hash_valido(p_email_hash) or not interno.login_hash_valido(p_ip_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  select s.desafio, s.espera_segundos into desafio, espera_segundos
    from interno.login_situacao_de(p_email_hash, p_ip_hash) s;
end;
$$;

-- -------------------------------------------------------------------------------------
-- login_reservar_tentativa: confere e anota, sob a trava do e-mail
-- -------------------------------------------------------------------------------------
-- Devolve jsonb (um objeto), e não colunas OUT, porque a forma muda com a resposta:
--   permitida: {"permitido": true,  "desafio": <bool>, "espera_segundos": 0, "reserva": <id da linha de IP>,
--               "reserva_email": <id da linha de e-mail>}
--   negada:    {"permitido": false, "desafio": <bool>, "espera_segundos": <n>}         (nada gravado)
create function public.login_reservar_tentativa(p_email_hash text, p_ip_hash text, p_prova text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_situacao record;
  v_reserva  bigint;
  v_reserva_email bigint;
begin
  perform interno.login_exigir_prova(p_prova);   -- 1º a prova (F1), depois o formato

  if not interno.login_hash_valido(p_email_hash) or not interno.login_hash_valido(p_ip_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  -- A trava: daqui até o fim da transação, ninguém mais confere ESTE e-mail.
  perform pg_advisory_xact_lock(hashtextextended('login:' || p_email_hash, 0));

  select s.desafio, s.espera_segundos into v_situacao
    from interno.login_situacao_de(p_email_hash, p_ip_hash) s;

  -- Em espera: responde sem gravar. A conta não sobe sozinha enquanto a dona espera (mesma regra de antes).
  if v_situacao.espera_segundos > 0 then
    return jsonb_build_object('permitido', false, 'desafio', v_situacao.desafio,
                              'espera_segundos', v_situacao.espera_segundos);
  end if;

  -- Teto global (F1) antes de gravar: no teto, nenhuma reserva (o Worker responde 503 e avisa o administrador).
  if interno.login_teto_atingido() then
    raise exception 'teto global' using errcode = '54000';
  end if;

  insert into interno.tentativa_login (chave_tipo, chave_hash) values ('email', p_email_hash)
  returning id into v_reserva_email;
  insert into interno.tentativa_login (chave_tipo, chave_hash) values ('ip', p_ip_hash)
  returning id into v_reserva;

  -- Limpeza por idade (a mesma do F1): IP depois de 1 h, e-mail depois de 24 h.
  delete from interno.tentativa_login
   where (chave_tipo = 'ip' and ocorrido_em < now() - interval '1 hour')
      or ocorrido_em < now() - interval '24 hours';

  return jsonb_build_object('permitido', true, 'desafio', v_situacao.desafio, 'espera_segundos', 0,
                            'reserva', v_reserva, 'reserva_email', v_reserva_email);
end;
$$;

comment on function public.login_reservar_tentativa(text, text, text) is
  'F2 (019): exige a prova do Worker. Sob pg_advisory_xact_lock pelo hash do e-mail, confere a situação; em espera devolve {permitido:false, desafio, espera_segundos} sem gravar; senão grava e-mail + IP e devolve {permitido:true, desafio, espera_segundos:0, reserva, reserva_email}. 54000 "teto global" no teto.';

-- -------------------------------------------------------------------------------------
-- login_registrar_sucesso: também apaga a linha de IP DESTA reserva
-- -------------------------------------------------------------------------------------
-- Por que o hash do IP junto com o id da reserva: os ids são sequenciais (fáceis de chutar). Uma dona logada que chamasse
-- a função direto com ids aleatórios apagaria linhas de IP de outras pessoas (por exemplo, as do robô que a ataca, se
-- fosse o robô quem tivesse uma conta). Exigir também o hash do IP fecha isso: o hash é um HMAC com o segredo do
-- servidor, que ela não tem. A janela de 5 min diz "esta reserva é deste login" (o servidor chama logo depois do Auth).
drop function public.login_registrar_sucesso(text);

create function public.login_registrar_sucesso(p_email_hash text, p_ip_hash text default null, p_reserva bigint default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Exige sessão (segunda trava além do GRANT, como antes).
  if auth.uid() is null then
    raise exception 'sessão exigida' using errcode = '42501';
  end if;

  if not interno.login_hash_valido(p_email_hash) or (p_ip_hash is not null and not interno.login_hash_valido(p_ip_hash)) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  delete from interno.tentativa_login
   where chave_tipo = 'email'
     and chave_hash = p_email_hash;

  -- Só a linha da reserva, só se for do IP informado e recente. Qualquer outra combinação não apaga nada, sem erro.
  if p_ip_hash is not null and p_reserva is not null then
    delete from interno.tentativa_login
     where id = p_reserva
       and chave_tipo = 'ip'
       and chave_hash = p_ip_hash
       and ocorrido_em > now() - interval '5 minutes';
  end if;
end;
$$;

comment on function public.login_registrar_sucesso(text, text, bigint) is
  'B2 + F2: apaga as falhas do e-mail informado e, com hash do IP + reserva, a linha de IP daquela reserva (só se tiver menos de 5 min). Exige sessão. Resíduo: o banco não confere de quem é o hash (o segredo do HMAC fica no servidor).';

-- -------------------------------------------------------------------------------------
-- login_aviso_dona_devido: não conta a reserva do PRÓPRIO login certo
-- -------------------------------------------------------------------------------------
-- Efeito colateral da reserva, pego pela suíte: o login certo também reserva (a senha só é conferida depois), então,
-- quando o servidor pergunta "quantas falhas houve?" logo depois do login certo, a linha de e-mail desta reserva ainda
-- está lá e seria contada como falha. Uma dona sem nenhuma falha receberia "houve 1 tentativa falha". O servidor passa o
-- id da linha de e-mail da reserva, e ela fica fora da conta. Mesmo corpo da migration aviso_login fora isso.
drop function public.login_aviso_dona_devido(text);

create function public.login_aviso_dona_devido(p_email_hash text, p_reserva_email bigint default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_falhas integer;
begin
  if auth.uid() is null then
    raise exception 'sessão exigida' using errcode = '42501';
  end if;
  if not interno.login_hash_valido(p_email_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('aviso:dona:' || p_email_hash, 0));
  delete from interno.aviso_login where enviado_em < now() - interval '24 hours';

  -- `is distinct from` e não `<>`: com p_reserva_email nulo, `id <> null` daria NULL (nenhuma linha contada).
  select count(*) into v_falhas
    from interno.tentativa_login
   where chave_tipo = 'email' and chave_hash = p_email_hash
     and ocorrido_em > now() - interval '24 hours'
     and id is distinct from p_reserva_email;
  if v_falhas = 0 then
    return 0;
  end if;

  if exists (select 1 from interno.aviso_login
              where tipo = 'dona' and chave_hash = p_email_hash
                and enviado_em > now() - interval '24 hours') then
    return 0;
  end if;

  insert into interno.aviso_login (tipo, chave_hash) values ('dona', p_email_hash);
  return v_falhas;
end;
$$;

comment on function public.login_aviso_dona_devido(text, bigint) is
  'Plano 03-05 + F2: devolve N (falhas do e-mail nas últimas 24 h, sem a linha de e-mail da reserva deste login) UMA vez por e-mail e por 24 h; 0 nas outras. Só authenticated, exige sessão. Grava a marca.';

-- -------------------------------------------------------------------------------------
-- Quem pode executar o quê
-- -------------------------------------------------------------------------------------
revoke all on function public.login_aviso_dona_devido(text, bigint) from public, anon, authenticated;
grant execute on function public.login_aviso_dona_devido(text, bigint) to authenticated;
revoke all on function public.login_reservar_tentativa(text, text, text) from public, anon, authenticated;
revoke all on function public.login_registrar_sucesso(text, text, bigint) from public, anon, authenticated;

grant execute on function public.login_reservar_tentativa(text, text, text) to anon, authenticated;
grant execute on function public.login_registrar_sucesso(text, text, bigint) to authenticated;
