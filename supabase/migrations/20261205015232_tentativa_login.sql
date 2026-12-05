-- =====================================================================================
-- Migration — contador de falhas de login (Fase 3, plano 03-03, decisão B2; Q2, Q3 e Q4 do 017)
-- =====================================================================================
-- O PROBLEMA. Quem erra a senha várias vezes precisa ser freado (robô testando senhas), sem trancar a dona
-- para sempre. O Supabase Auth, no plano gratuito, não conta falhas por e-mail nem por IP. Então o nosso
-- servidor (SSR) conta, e o lugar certo para guardar a contagem é o Postgres: ela sobrevive a reinício,
-- vale para todas as cópias do servidor ao mesmo tempo e pode ser consultada com SQL.
--
-- AS REGRAS (Q4). Janela de 1 hora que DESLIZA. Desafio (Turnstile visível) a partir de 4 falhas do mesmo
-- e-mail OU 10 do mesmo IP. Espera a partir da 6ª falha do e-mail: 30 s, dobrando (60, 120, 240, 480), teto de
-- 600 s. Nunca bloqueio permanente: passada a hora, a contagem some sozinha. Login certo zera o e-mail.
--
-- COMO O BANCO FICA ARRUMADO:
--     interno.tentativa_login        a tabela (fora da API; ninguém do app lê nem escreve)
--     public.login_situacao          RPC: "preciso mostrar desafio? preciso esperar quanto?"      (anon + authenticated)
--     public.login_registrar_falha   RPC: soma uma falha e limpa o que é velho                    (anon + authenticated)
--     public.login_registrar_sucesso RPC: zera as falhas de um e-mail (só com sessão)             (authenticated)
-- A tabela fica em `interno` e as funções em `public` porque o PostgREST (a API) só enxerga o schema
-- `public`: uma função só vira RPC se morar lá. A tabela, não: se estivesse em `public` com RLS errado, a
-- API a exporia. Assim a ÚNICA porta para a tabela são estas 3 funções.
--
-- Conceitos de banco usados aqui, na ordem em que aparecem:
--
-- * HMAC, e por que o segredo NÃO fica no banco (Q3). O banco nunca vê o e-mail nem o IP. O servidor calcula
--   HMAC-SHA-256(segredo, e-mail) e manda só o resultado: 64 caracteres hexadecimais (o "hash"). HMAC é um
--   hash com chave: sem o segredo, ninguém recalcula o hash de um e-mail conhecido, nem descobre o e-mail a
--   partir do hash (um SHA-256 simples seria quebrado testando e-mails comuns). Se o segredo morasse no
--   banco, quem lesse o banco leria também o segredo, e a proteção acabaria. Consequência: o banco não
--   consegue conferir "este hash é do e-mail da usuária logada" (ver o resíduo na função de sucesso).
--
-- * JANELA DESLIZANTE com `count(*) filter (where ...)`. Em vez de um contador que zera na virada da hora
--   (um robô esperaria 59 min e teria o dobro de tentativas), contamos as linhas dos ÚLTIMOS 60 min a partir
--   de AGORA: `ocorrido_em > now() - interval '1 hour'`. Cada falha "sai" da conta 60 min depois de
--   acontecer. `count(*) filter (where chave_tipo = 'email')` conta só um subconjunto das linhas lidas, e
--   permite calcular dois totais (e-mail e IP) numa única passada pela tabela.
--
-- * ÍNDICE COMPOSTO e a ORDEM das colunas. O índice é (chave_tipo, chave_hash, ocorrido_em DESC). A consulta
--   fixa as duas primeiras por IGUALDADE (`chave_tipo = 'email' and chave_hash = X`) e só depois pede uma FAIXA
--   (`ocorrido_em > ...`). Regra de ouro: colunas de igualdade primeiro, coluna de faixa por último. Com a
--   ordem invertida, o Postgres não consegue "pular" direto para as linhas daquele e-mail. O DESC põe as
--   falhas mais novas primeiro, que são as que a consulta quer.
--
-- * SECURITY DEFINER + `set search_path = ''`. A função roda com os poderes do DONO (postgres), não de quem
--   chama: é assim que `anon` (que não tem acesso a nada) consegue gravar uma falha. É poderoso, então a
--   superfície é mínima: a função faz só uma coisa, valida o que recebe e nunca monta SQL com texto do
--   cliente. O `search_path` vazio fecha um ataque clássico: sem ele, o chamador poderia criar um objeto com o
--   mesmo nome de algo que a função usa (uma tabela, uma função) num schema que ele controla, e a função
--   executaria o objeto falso COM OS PODERES DO DONO. Com o caminho vazio, todo nome precisa vir qualificado
--   (interno.tentativa_login, auth.uid()) e nada é resolvido por "o primeiro que aparecer".
--
-- * `revoke execute ... from public`. Ao criar uma função, o Postgres dá EXECUTE a PUBLIC (todo papel). A
--   migration tira isso e concede só a quem precisa (`grant execute ... to anon, authenticated`).
--
-- * RLS ligado SEM policy = ninguém lê. Com RLS ligado e nenhuma policy, a regra padrão é negar tudo para quem
--   passa pelo RLS. As funções SECURITY DEFINER rodam como dono da tabela, que ignora o RLS por padrão, então
--   elas enxergam a tabela e o resto do mundo não. (O revoke de GRANT e o schema sem USAGE já fecham antes;
--   o RLS é a terceira camada.)
--
-- * LIMPEZA POR IDADE. Dado que não serve mais não deve ficar guardado (LGPD, e tabela pequena é tabela
--   rápida). A limpeza acontece dentro da função de falha: toda falha apaga o que tem mais de 24 h. Não
--   precisa de agendador (cron) nem de extensão; só gasta uma exclusão por falha, e há um índice para ela.
-- =====================================================================================

-- O schema `interno` já existe desde o registro de correção (migration 20261203153536). `if not exists` só
-- documenta a dependência e deixa esta migration rodar sozinha num banco novo.
create schema if not exists interno;
revoke all on schema interno from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- A tabela: uma linha por falha e por tipo de chave
-- -------------------------------------------------------------------------------------
-- Cada falha de login grava DUAS linhas (uma 'email', uma 'ip'). Poderia ser uma linha com duas colunas,
-- mas aí cada contador precisaria de um índice próprio e a consulta ficaria com dois ramos; com o par
-- (tipo, hash) a mesma consulta e o mesmo índice servem aos dois contadores.
create table interno.tentativa_login (
  id          bigint generated always as identity primary key,
  chave_tipo  text        not null,
  chave_hash  text        not null,
  ocorrido_em timestamptz not null default now(),

  -- Lista fechada (allowlist): só estes dois tipos existem.
  constraint tentativa_login_tipo_check check (chave_tipo in ('email', 'ip')),
  -- 64 hexadecimais minúsculos = o HMAC-SHA-256. Rede de segurança no banco: mesmo que uma função esqueça de
  -- validar, ou um dia alguém insira por outro caminho, texto livre (e-mail, IP, 10 000 caracteres) é recusado.
  constraint tentativa_login_hash_check check (chave_hash ~ '^[0-9a-f]{64}$')
);

comment on table interno.tentativa_login is
  'Falhas de login (B2). Uma linha por falha e por tipo (email/ip), com o HMAC do e-mail ou do IP; nunca o valor em texto. Só as funções public.login_* acessam. Apagada após 24 h.';
comment on column interno.tentativa_login.chave_hash is
  'HMAC-SHA-256 (hex minúsculo, 64 caracteres) calculado pelo servidor com segredo que o banco nunca vê.';

-- Índice da janela deslizante: igualdade (tipo, hash) primeiro, faixa (instante) por último, mais novo primeiro.
create index tentativa_login_chave_idx
  on interno.tentativa_login (chave_tipo, chave_hash, ocorrido_em desc);

-- Índice da limpeza: `delete ... where ocorrido_em < agora - 24 h` olha só o instante. O índice acima começa por
-- (chave_tipo, chave_hash), então não ajuda aqui: sem este, cada falha varreria a tabela inteira.
create index tentativa_login_ocorrido_em_idx
  on interno.tentativa_login (ocorrido_em);

-- RLS ligado na mesma migration que cria a tabela (regra do projeto). Sem policy: ninguém da API a lê.
alter table interno.tentativa_login enable row level security;

-- Nenhum privilégio para a API. (O schema interno também não tem USAGE para eles, mas o revoke explícito
-- documenta a intenção e protege se alguém mudar os default privileges.)
revoke all on interno.tentativa_login from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- Auxiliar: o formato do hash
-- -------------------------------------------------------------------------------------
-- IMMUTABLE = mesmo argumento, mesmo resultado, sempre (o Postgres pode otimizar). `coalesce(..., false)`
-- porque `NULL ~ 'x'` dá NULL (nem verdadeiro nem falso) e queremos NULL = inválido. `$` casa só no fim do
-- texto (não antes de uma quebra de linha final), então 'aaaa...\n' com 64 letras + quebra é recusado.
create function interno.login_hash_valido(p_hash text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(p_hash ~ '^[0-9a-f]{64}$', false)
$$;

comment on function interno.login_hash_valido(text) is
  'true se o texto é um HMAC em hex minúsculo de 64 caracteres. Auxiliar das funções public.login_*; sem EXECUTE para a API.';
revoke all on function interno.login_hash_valido(text) from public, anon, authenticated;

-- -------------------------------------------------------------------------------------
-- login_situacao: "preciso mostrar desafio? preciso esperar?"
-- -------------------------------------------------------------------------------------
-- Parâmetros OUT (desafio, espera_segundos) fazem a função devolver UMA linha com essas duas colunas, e o
-- PostgREST a entrega como um objeto JSON { "desafio": ..., "espera_segundos": ... }.
create function public.login_situacao(
  p_email_hash text,
  p_ip_hash text,
  out desafio boolean,
  out espera_segundos integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_falhas_email integer;
  v_falhas_ip    integer;
  v_ultima_email timestamptz;
  v_atraso       integer;
begin
  -- Valida ANTES de tocar a tabela. 22023 = invalid_parameter_value. A mensagem é FIXA: não devolve o valor
  -- recebido (um texto de 10 000 caracteres não pode voltar ecoado na resposta).
  if not interno.login_hash_valido(p_email_hash) or not interno.login_hash_valido(p_ip_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  -- Uma passada só: as linhas dos últimos 60 min que são deste e-mail OU deste IP, contadas por tipo.
  -- O parêntese do OR é obrigatório: sem ele o `and` da janela só valeria para o segundo ramo.
  select count(*)         filter (where chave_tipo = 'email'),
         count(*)         filter (where chave_tipo = 'ip'),
         max(ocorrido_em) filter (where chave_tipo = 'email')
    into v_falhas_email, v_falhas_ip, v_ultima_email
    from interno.tentativa_login
   where ocorrido_em > now() - interval '1 hour'
     and ((chave_tipo = 'email' and chave_hash = p_email_hash)
       or (chave_tipo = 'ip'    and chave_hash = p_ip_hash));

  -- Desafio: 4 falhas do e-mail OU 10 do IP.
  desafio := v_falhas_email >= 4 or v_falhas_ip >= 10;

  -- Atraso (só por e-mail): 0 até a 5ª falha; 30 s na 6ª; dobra a cada falha; teto de 600 s.
  -- `1 << k` desloca o bit 1 para a esquerda k vezes = 2 elevado a k, em inteiro (6ª: k=0 -> 30 s; 7ª: k=1 -> 60 s).
  -- O `least(..., 11)` limita k ANTES da conta: com 5000 falhas, 1 << 4994 estouraria; assim o maior valor é
  -- 30 * 32 = 960, que o `least(..., 600)` corta no teto.
  v_atraso := case
                when v_falhas_email < 6 then 0
                else least(600, 30 * (1 << (least(v_falhas_email, 11) - 6)))
              end;

  -- O que o servidor mostra é quanto FALTA esperar: o atraso menos o tempo desde a última falha, para cima
  -- (ceil: 29,4 s restantes viram 30, nunca "0 s" com espera ainda valendo), nunca negativo.
  espera_segundos := case
                       when v_atraso = 0 then 0
                       else greatest(0, ceil(v_atraso - extract(epoch from (now() - v_ultima_email))))::integer
                     end;
end;
$$;

comment on function public.login_situacao(text, text) is
  'B2: devolve {desafio, espera_segundos} da janela de 1 h. Desafio: >= 4 falhas do e-mail ou >= 10 do IP. Espera: 30 s na 6ª falha do e-mail, dobrando, teto 600 s. Só lê.';

-- -------------------------------------------------------------------------------------
-- login_registrar_falha: soma uma falha (por e-mail e por IP) e limpa o velho
-- -------------------------------------------------------------------------------------
create function public.login_registrar_falha(p_email_hash text, p_ip_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not interno.login_hash_valido(p_email_hash) or not interno.login_hash_valido(p_ip_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  -- Um único INSERT com duas linhas: ou as duas entram ou nenhuma.
  insert into interno.tentativa_login (chave_tipo, chave_hash)
  values ('email', p_email_hash),
         ('ip',    p_ip_hash);

  -- Limpeza por idade (Q3): nada com mais de 24 h. Usa o índice por instante.
  delete from interno.tentativa_login
   where ocorrido_em < now() - interval '24 hours';
end;
$$;

comment on function public.login_registrar_falha(text, text) is
  'B2: grava 2 linhas (email e ip) e apaga as de mais de 24 h. Chamável por anon: o servidor a usa antes de existir sessão. Recusa hash fora do formato.';

-- -------------------------------------------------------------------------------------
-- login_registrar_sucesso: login certo zera as falhas do e-mail
-- -------------------------------------------------------------------------------------
-- Só `authenticated`: um visitante não pode apagar contagem. O servidor a chama logo DEPOIS de um login certo,
-- já com a sessão da usuária (por isso `authenticated`). Zera SÓ o e-mail, nunca o IP: um robô que tem uma
-- conta própria e faz um login certo de vez em quando não pode limpar com isso o histórico dele contra as
-- contas dos outros.
--
-- RESÍDUO CONHECIDO (para a auditoria da fase): como o segredo do HMAC mora só no servidor, o banco não
-- consegue conferir que o hash recebido é do e-mail da usuária logada. Uma dona logada que SOUBESSE o hash
-- de outro e-mail poderia zerar o contador dele. Mas calcular esse hash exige o segredo do servidor, que ela
-- não tem; e o ganho seria só um atraso a menos para um e-mail que ela já precisaria conhecer. O pgTAP 81
-- documenta o caso (caracterização).
create function public.login_registrar_sucesso(p_email_hash text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Segunda trava, além do GRANT: exige sessão (auth.uid() lê o JWT validado pelo PostgREST). Se alguém um dia
  -- der EXECUTE a anon por engano, a função ainda recusa. 42501 = insufficient_privilege.
  if auth.uid() is null then
    raise exception 'sessão exigida' using errcode = '42501';
  end if;

  if not interno.login_hash_valido(p_email_hash) then
    raise exception 'hash em formato inválido' using errcode = '22023';
  end if;

  delete from interno.tentativa_login
   where chave_tipo = 'email'
     and chave_hash = p_email_hash;
end;
$$;

comment on function public.login_registrar_sucesso(text) is
  'B2: apaga as falhas do e-mail informado (só ele; o IP fica). Exige sessão. Resíduo: o banco não confere de quem é o hash (o segredo do HMAC fica no servidor).';

-- -------------------------------------------------------------------------------------
-- Quem pode executar o quê (a "superfície" pública, mínima e explícita)
-- -------------------------------------------------------------------------------------
revoke all on function public.login_situacao(text, text)         from public, anon, authenticated;
revoke all on function public.login_registrar_falha(text, text)  from public, anon, authenticated;
revoke all on function public.login_registrar_sucesso(text)      from public, anon, authenticated;

grant execute on function public.login_situacao(text, text)        to anon, authenticated;
grant execute on function public.login_registrar_falha(text, text) to anon, authenticated;
grant execute on function public.login_registrar_sucesso(text)     to authenticated;
