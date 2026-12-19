-- Segundo fator obrigatório para o administrador da plataforma (ADR-0009): o painel só responde a sessão aal2.
-- Reversão: recriar as duas funções como em 20261203000100_painel_plataforma.sql.

create or replace function app.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null
    and coalesce(auth.jwt() ->> 'aal', '') = 'aal2'
    and exists (select 1 from app.platform_admins a where a.profile_id = auth.uid());
$$;

-- Só diz a quem está logado se ELE é administrador, ainda em aal1, para o app oferecer o cadastro do segundo fator.
-- Não libera nada: as RPCs platform_* e as políticas usam app.is_platform_admin().
create or replace function public.platform_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (select 1 from app.platform_admins a where a.profile_id = auth.uid());
$$;
