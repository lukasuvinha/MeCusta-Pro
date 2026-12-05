-- =====================================================================================
-- Migration — quem ativou o app autenticador (TOTP) só usa os dados com sessão aal2
-- (Fase 3, plano 03-06, AUTH-08; pedido do Lukas em 2026-12-04)
-- =====================================================================================
-- O PROBLEMA. A senha sozinha pode vazar (reuso em outro site, phishing, trojan). Por isso a dona pode ATIVAR, se quiser,
-- um segundo fator: o código de 6 dígitos que muda a cada 30 s num app autenticador (TOTP). Mas atenção: a chave `anon`
-- do Supabase é pública e a API fala com o mundo inteiro. Um atacante com a senha roubada NÃO precisa passar pela nossa
-- tela de "digite o código": ele chama a API direto, faz o login só com a senha e lê os dados. Se a exigência do código
-- ficasse só na tela, ela seria enfeite. A exigência tem de morar onde os dados moram: aqui, no Postgres.
--
-- Conceitos de banco usados, na ordem em que aparecem:
--
-- * O CLAIM `aal` DO JWT. O JWT (o "crachá" que o Auth entrega depois do login) leva um campo `aal`, de "authenticator
--   assurance level" (nível de garantia da autenticação):
--       aal1  a sessão nasceu só da senha (um fator);
--       aal2  a sessão passou também pelo código do app autenticador (dois fatores).
--   O PostgREST (a API) coloca o JWT inteiro numa variável de sessão do Postgres a cada requisição, e `auth.jwt()` o lê.
--   O claim é assinado pelo Auth: quem tem só a senha não consegue fabricar um JWT aal2, e um JWT adulterado nem passa
--   na conferência de assinatura do PostgREST.
--
-- * POLICY PERMISSIVE x RESTRICTIVE. Até aqui todas as nossas policies são PERMISSIVE (o padrão): quando há várias para
--   o mesmo comando, o Postgres as combina com OR ("a linha passa se QUALQUER policy deixar"). É assim que a policy de
--   "linha da minha confeitaria" abre as linhas. Uma policy RESTRICTIVE funciona ao contrário: combina com AND com o
--   resultado das permissivas ("e, ALÉM DISSO, esta também tem de deixar"). Ela nunca abre nada, só estreita. É a
--   ferramenta certa para uma exigência que vale para tudo, como "sessão aal2 para quem ativou o TOTP": se escrevêssemos
--   mais uma permissiva, ela seria somada por OR às outras e a linha continuaria visível por causa da policy de
--   confeitaria. (O pgTAP 84 tem o ataque que prova isso, e o 72 vigia a forma das policies.)
--
-- * `auth.mfa_factors` E O STATUS `verified`. Quando a dona escaneia o QR code, o Auth cria um fator com status
--   `unverified` ("o segredo foi entregue, mas ninguém provou que o app dela gera os códigos certos"). Só quando ela digita
--   um código correto o fator vira `verified`. Se um fator `unverified` já exigisse aal2, quem leu o QR code e desistiu
--   (ou o atacante que só abriu a tela de ativar) trancaria a conta: ela nunca conseguiria o aal2, porque nunca confirmou.
--   Por isso só `status = 'verified'` conta.
--
-- * POR QUE UMA FUNÇÃO SECURITY DEFINER. A policy roda com os direitos de QUEM CONSULTA (o papel `authenticated`), e
--   `authenticated` não pode (e não deve) ler `auth.mfa_factors`, que guarda o SEGREDO do TOTP de todas as usuárias. A
--   função roda com os direitos do DONO (postgres), lê a tabela do Auth e devolve só 'aal1' ou 'aal2' sobre a PRÓPRIA
--   usuária (`auth.uid()` vem do JWT de quem chamou; a função não aceita parâmetro, então não há como perguntar sobre
--   outra pessoa). `set search_path = ''` + nomes qualificados fecham o ataque do objeto homônimo (ver a migration do
--   contador de login). A função mora em `interno`, que a API não enxerga: `authenticated` ganha só EXECUTE (o Postgres
--   confere EXECUTE quando a policy roda, e não precisa de USAGE no schema para isso).
--
-- * `(select ...)` EM VOLTA DA FUNÇÃO. Embrulhar a chamada num subselect faz o Postgres avaliá-la UMA vez por consulta
--   (um "initplan") em vez de uma vez por linha. Sem isso, ler 500 linhas consultaria `auth.mfa_factors` 500 vezes.
--
-- * UM `FOR ALL` RESTRITIVO CABE (e é o certo aqui). A regra do projeto é "uma policy por comando" para as
--   permissivas, porque cada comando tem a sua condição de dono. A restritiva é a MESMA exigência para os 4 comandos
--   (SELECT, INSERT, UPDATE, DELETE), então uma só, `for all`, evita esquecer um deles. Num `for all` só com USING, o
--   Postgres usa a mesma expressão como WITH CHECK nos INSERT/UPDATE.
--
-- * COMPORTAMENTO QUE NÃO MUDA. Quem nunca ativou o TOTP (ou só leu o QR code e desistiu) segue com aal1 e vê tudo como
--   antes. Quem ativou e já está em aal2 vê tudo como antes: a restritiva não afrouxa nem aperta o isolamento por
--   confeitaria (as permissivas continuam mandando nele). As funções `login_*` do contador de login (SECURITY DEFINER,
--   tabela em `interno`) não passam por estas policies: funcionam com a sessão aal1 que existe logo depois da senha.
--
-- * TABELA FUTURA. O meta-teste do `72_policies` percorre o catálogo e reprova qualquer tabela de `public` sem a
--   restritiva: quem criar a tabela de vendas na Fase 6 é obrigado a escrever a sua `<tabela>_exige_aal2` na mesma migration.
-- =====================================================================================

-- -------------------------------------------------------------------------------------
-- A função: "que nível de garantia a sessão desta usuária precisa ter?"
-- -------------------------------------------------------------------------------------
create function interno.aal_exigido()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  -- 'aal2' se a usuária que chamou tem ao menos um fator VERIFICADO (de qualquer tipo); 'aal1' se não tem nenhum
  -- (ou se não há sessão: auth.uid() nulo não casa com nenhuma linha). `stable` porque, dentro de uma consulta, a resposta
  -- não muda: o Postgres pode reaproveitá-la.
  select case
           when exists (select 1
                          from auth.mfa_factors f
                         where f.user_id = (select auth.uid())
                           and f.status = 'verified')
           then 'aal2'
           else 'aal1'
         end
$$;

comment on function interno.aal_exigido() is
  'MFA (AUTH-08): "aal2" se a usuária da sessão tem um fator verificado em auth.mfa_factors, senão "aal1". SECURITY DEFINER para ler a tabela do Auth; só devolve o nível da PRÓPRIA usuária. Usada pelas policies *_exige_aal2.';

-- Nasce com EXECUTE para PUBLIC (todo papel). Tira e concede só a quem precisa: as policies rodam como `authenticated`.
-- `anon` não recebe: visitante não tem policy nenhuma em lugar nenhum.
revoke all on function interno.aal_exigido() from public, anon, authenticated;
grant execute on function interno.aal_exigido() to authenticated;

-- -------------------------------------------------------------------------------------
-- Uma policy RESTRICTIVE por tabela de dados (as 10 de `public`)
-- -------------------------------------------------------------------------------------
-- A expressão, lida em voz alta: "o JWT desta requisição é aal2, OU esta usuária não tem fator verificado (aal1 basta)".
-- JWT sem o claim `aal` dá NULL em `(select auth.jwt() ->> 'aal') = 'aal2'`, e `NULL or falso` é falso/NULL (a linha NÃO
-- passa): claim ausente ou estranho ('AAL2', 'aal3', '') conta como aal1. A comparação é exata, sem tentar adivinhar.
-- (Para quem não tem fator, `aal_exigido()` vale 'aal1' e a segunda metade libera.)

create policy confeitaria_exige_aal2 on public.confeitaria
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

-- `membro` também: as policies das outras tabelas consultam `membro` (subconsulta "minhas confeitarias"), e essa
-- subconsulta passa pelo RLS de `membro`. Com aal1 num fator verificado, a subconsulta volta vazia e nega de novo:
-- uma segunda trava, de graça. Mas cada tabela tem a sua restritiva mesmo assim: não se depende de efeito colateral.
create policy membro_exige_aal2 on public.membro
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

create policy categoria_exige_aal2 on public.categoria
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

create policy ingrediente_exige_aal2 on public.ingrediente
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

create policy ingrediente_preco_exige_aal2 on public.ingrediente_preco
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

create policy ingrediente_preco_correcao_exige_aal2 on public.ingrediente_preco_correcao
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

create policy receita_exige_aal2 on public.receita
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

create policy receita_ingrediente_exige_aal2 on public.receita_ingrediente
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

create policy custo_fixo_exige_aal2 on public.custo_fixo
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

create policy produto_exige_aal2 on public.produto
  as restrictive for all to authenticated
  using ((select auth.jwt() ->> 'aal') = 'aal2' or (select interno.aal_exigido()) = 'aal1');

-- As views (`v_*`) não precisam de policy: são `security_invoker`, então leem as tabelas de cima COMO a usuária, e as
-- restritivas das tabelas valem para elas. O pgTAP 84 conta as 5 views entre as 15 relações que devem dar 0 linhas.
-- As tabelas de `interno` (contador de login) não têm acesso da API: RLS ligado, sem policy, sem GRANT.
