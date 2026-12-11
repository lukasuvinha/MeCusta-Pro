-- =====================================================================================
-- mfa_pendente — F10 da auditoria 019 (Fase 3.1, plano 04, decisão P8)
-- =====================================================================================
-- O PROBLEMA (019, F10, BAIXA): o middleware decidia "esta sessão aal1 precisa do código?" perguntando ao supabase-js
-- `getAuthenticatorAssuranceLevel()`, que lê os fatores do USUÁRIO GRAVADO NO COOKIE. Esse usuário é só JSON codificado em
-- base64, sem assinatura: quem tem o cookie pode editá-lo. Com `user.factors = []`, a dona com a senha vazada (aal1) passava
-- pelo portão e via as páginas do app (vazias: o banco barra os dados por aal2, plano 03-06).
--
-- Conceito: DICA x PROVA. O JWT (access token) é ASSINADO pelo Auth: o claim `aal` dele não se forja sem a chave. O resto do
-- cookie é dica. A decisão de segurança só pode usar prova. Aqui ela usa duas:
--   - `auth.jwt() ->> 'aal'`: o nível da sessão, do token que o PostgREST já conferiu;
--   - `interno.aal_exigido()`: 'aal2' se a usuária tem fator VERIFICADO em auth.mfa_factors (a tabela do Auth, lida AO VIVO).
-- Pendente = exige aal2 e a sessão não é aal2.
--
-- SECURITY DEFINER pelo mesmo motivo da aal_exigido (ler auth.mfa_factors); sem parâmetro (só responde sobre quem chama);
-- só `authenticated` executa. Entra na exceção nomeada do meta-teste 71.
-- =====================================================================================
create function public.mfa_pendente()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select auth.jwt() ->> 'aal') is distinct from 'aal2'
     and interno.aal_exigido() = 'aal2'
$$;

comment on function public.mfa_pendente() is
  'F10 (019): true se a usuária da sessão tem fator TOTP verificado e o JWT ainda é aal1 (falta o código). Usa só o JWT conferido e auth.mfa_factors, nunca o cookie. Só authenticated.';

revoke all on function public.mfa_pendente() from public, anon, authenticated;
grant execute on function public.mfa_pendente() to authenticated;
