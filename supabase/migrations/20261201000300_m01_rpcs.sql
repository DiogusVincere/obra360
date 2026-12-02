-- Módulo 1 — Fundação · RPCs de onboarding, convites e aceite de termos
-- Reversão: drop function public.create_organization, public.create_invitation, public.revoke_invitation,
--           public.get_invitation, public.accept_invitation, app.record_acceptance, app.assert_latest_documents.

-- ---------------------------------------------------------------- privilégios de funções
-- Postgres concede EXECUTE a PUBLIC por padrão: fechar e liberar explicitamente.
-- (default privileges globais definidos no helpers; aqui revogamos o que o Supabase concede a anon/authenticated em public)
alter default privileges for role postgres in schema public revoke execute on functions from anon, authenticated;
revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function
  app.uuid_v7(), app.sha256_jsonb(jsonb), app.request_ip(), app.request_user_agent(),
  app.is_member(uuid), app.has_role(uuid, public.member_role[]), app.is_staff(uuid), app.can_manage_users(uuid)
  to authenticated, service_role;

-- ---------------------------------------------------------------- helpers internos
-- Garante que o usuário aceitou exatamente as versões vigentes (as que lhe foram exibidas).
create or replace function app.assert_latest_documents(p_document_ids uuid[], p_kinds public.legal_document_kind[])
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind public.legal_document_kind;
  v_latest uuid;
begin
  foreach v_kind in array p_kinds loop
    select d.id into v_latest
    from public.legal_documents d
    where d.kind = v_kind
    order by d.published_at desc, d.id desc
    limit 1;
    if v_latest is null then
      raise exception 'Documento legal "%" não publicado', v_kind using errcode = 'no_data_found';
    end if;
    if not (v_latest = any (coalesce(p_document_ids, '{}'))) then
      raise exception 'É necessário aceitar a versão vigente de "%"', v_kind using errcode = 'check_violation';
    end if;
  end loop;
end;
$$;

create or replace function app.record_acceptance(p_org uuid, p_document_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid := app.uuid_v7();
  v_hash text;
begin
  if exists (select 1 from public.terms_acceptances t
             where t.organization_id = p_org and t.profile_id = auth.uid() and t.legal_document_id = p_document_id) then
    return;
  end if;
  select d.content_hash into strict v_hash from public.legal_documents d where d.id = p_document_id;
  insert into public.terms_acceptances
    (id, organization_id, profile_id, legal_document_id, content_hash, chain_hash, ip, user_agent, created_by)
  values
    (v_id, p_org, auth.uid(), p_document_id, v_hash,
     app.chain_append(p_org, 'terms_acceptances', v_id, v_hash),
     app.request_ip(), app.request_user_agent(), auth.uid())
  on conflict (organization_id, profile_id, legal_document_id) do nothing;
end;
$$;

-- B1: só contas com e-mail confirmado (nunca anônimas) criam empresa ou aceitam convite.
create or replace function app.assert_verified_user()
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  if auth.uid() is null or coalesce((auth.jwt() ->> 'is_anonymous')::boolean, false) then
    raise exception 'Autenticação necessária' using errcode = 'insufficient_privilege';
  end if;
  select lower(u.email) into v_email from auth.users u
  where u.id = auth.uid() and u.email is not null and u.email_confirmed_at is not null
    and coalesce(u.is_anonymous, false) = false;
  if v_email is null then
    raise exception 'É necessário um e-mail confirmado' using errcode = 'insufficient_privilege';
  end if;
  return v_email;
end;
$$;

create or replace function app.new_token()
returns text
language sql
volatile
set search_path = ''
as $$
  select translate(encode(extensions.gen_random_bytes(32), 'base64'), '+/=', '-_');
$$;

create or replace function app.token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(extensions.digest(convert_to(p_token, 'UTF8'), 'sha256'), 'hex');
$$;

-- ---------------------------------------------------------------- create_organization
create or replace function public.create_organization(
  p_name text,
  p_document_ids uuid[],
  p_legal_name text default null,
  p_cnpj text default null,
  p_full_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_doc uuid;
begin
  perform app.assert_verified_user();
  if (select count(*) from public.organizations o where o.created_by = v_uid) >= 3 then
    raise exception 'Limite de organizações por usuário atingido' using errcode = 'check_violation';
  end if;
  perform app.assert_latest_documents(p_document_ids, array['terms', 'privacy', 'dpa']::public.legal_document_kind[]);

  insert into public.organizations (name, legal_name, cnpj, created_by)
  values (trim(p_name), nullif(trim(p_legal_name), ''), nullif(regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g'), ''), v_uid)
  returning id into v_org;

  insert into public.organization_members (organization_id, profile_id, role, can_validate, can_publish, can_manage_users, created_by)
  values (v_org, v_uid, 'admin', true, true, true, v_uid);

  if nullif(trim(p_full_name), '') is not null then
    update public.profiles set full_name = trim(p_full_name) where id = v_uid;
  end if;

  foreach v_doc in array p_document_ids loop
    perform app.record_acceptance(v_org, v_doc);
  end loop;
  return v_org;
end;
$$;

-- ---------------------------------------------------------------- create_invitation (token devolvido uma única vez)
create or replace function public.create_invitation(
  p_org uuid,
  p_email text,
  p_role public.member_role,
  p_ttl_hours int default 72
)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := app.new_token();
  v_id uuid;
  v_exp timestamptz := now() + make_interval(hours => least(greatest(p_ttl_hours, 1), 168));
begin
  if not app.can_manage_users(p_org) then
    raise exception 'Sem permissão para convidar' using errcode = 'insufficient_privilege';
  end if;
  if p_role = 'admin' and not app.has_role(p_org, array['admin']::public.member_role[]) then
    raise exception 'Somente administradores convidam administradores' using errcode = 'insufficient_privilege';
  end if;
  if (select count(*) from public.invitations i
      where i.created_by = auth.uid() and i.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Limite de 10 convites por hora atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  if exists (select 1 from public.organizations o where o.id = p_org and o.archived_at is not null) then
    raise exception 'Organização arquivada' using errcode = 'check_violation';
  end if;
  -- um único convite válido por e-mail e organização
  update public.invitations set revoked_at = now()
  where organization_id = p_org and email = lower(trim(p_email)) and used_at is null and revoked_at is null;

  insert into public.invitations (organization_id, email, role, token_hash, expires_at, created_by)
  values (p_org, lower(trim(p_email)), p_role, app.token_hash(v_token), v_exp, auth.uid())
  returning id into v_id;

  return query select v_id, v_token, v_exp;
end;
$$;

-- ---------------------------------------------------------------- revoke_invitation
create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select i.organization_id into v_org from public.invitations i where i.id = p_invitation_id;
  if v_org is null or not app.can_manage_users(v_org) then
    raise exception 'Convite não encontrado' using errcode = 'no_data_found';
  end if;
  update public.invitations set revoked_at = now()
  where id = p_invitation_id and revoked_at is null and used_at is null;
end;
$$;

-- ---------------------------------------------------------------- get_invitation (pré-visualização, sem dados sensíveis)
create or replace function public.get_invitation(p_token text)
returns table (organization_name text, role public.member_role, email_hint text, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select o.name,
         i.role,
         left(i.email, 2) || '***@' || split_part(i.email, '@', 2),
         case
           when i.revoked_at is not null then 'revoked'
           when i.used_at is not null then 'used'
           when i.expires_at <= now() then 'expired'
           else 'valid'
         end
  from public.invitations i
  join public.organizations o on o.id = i.organization_id
  where i.token_hash = app.token_hash(p_token);
$$;

-- ---------------------------------------------------------------- accept_invitation
create or replace function public.accept_invitation(p_token text, p_document_ids uuid[])
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := app.assert_verified_user();
  v_inv public.invitations;
  v_doc uuid;
begin

  select * into v_inv from public.invitations i where i.token_hash = app.token_hash(p_token) for update;
  if v_inv.id is null or v_inv.revoked_at is not null or v_inv.used_at is not null or v_inv.expires_at <= now() then
    raise exception 'Convite inválido, expirado ou já utilizado' using errcode = 'check_violation';
  end if;
  if v_inv.email is distinct from v_email then
    raise exception 'Este convite foi enviado para outro e-mail' using errcode = 'insufficient_privilege';
  end if;
  -- B2: quem convidou ainda precisa ter autoridade para conceder este papel
  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = v_inv.organization_id and m.profile_id = v_inv.created_by and m.status = 'active'
      and (m.role = 'admin' or (v_inv.role <> 'admin' and m.role = 'engineer' and m.can_manage_users))
  ) then
    raise exception 'Convite inválido: quem convidou não tem mais permissão. Peça um novo convite.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.organizations o where o.id = v_inv.organization_id and o.archived_at is not null) then
    raise exception 'Organização arquivada' using errcode = 'check_violation';
  end if;
  -- I6: membro suspenso só volta por reativação explícita de um administrador
  if exists (select 1 from public.organization_members m
             where m.organization_id = v_inv.organization_id and m.profile_id = v_uid and m.status = 'suspended') then
    raise exception 'Seu acesso a esta organização está suspenso. Fale com o administrador.' using errcode = 'insufficient_privilege';
  end if;
  perform app.assert_latest_documents(p_document_ids, array['terms', 'privacy']::public.legal_document_kind[]);

  if exists (select 1 from public.organization_members m
             where m.organization_id = v_inv.organization_id and m.profile_id = v_uid and m.status = 'active') then
    raise exception 'Você já participa desta organização' using errcode = 'unique_violation';
  end if;

  insert into app.trusted_transactions (txid, reason) values (txid_current(), 'accept_invitation');
  insert into public.organization_members (organization_id, profile_id, role, status, created_by)
  values (v_inv.organization_id, v_uid, v_inv.role, 'active', v_inv.created_by)
  on conflict (organization_id, profile_id) do update
    set role = excluded.role, status = 'active',
        can_validate = false, can_publish = false, can_manage_users = false;

  delete from app.trusted_transactions where txid = txid_current();
  update public.invitations set used_at = now(), used_by = v_uid where id = v_inv.id;

  foreach v_doc in array p_document_ids loop
    perform app.record_acceptance(v_inv.organization_id, v_doc);
  end loop;
  return v_inv.organization_id;
end;
$$;

revoke execute on function
  public.create_organization(text, uuid[], text, text, text),
  public.create_invitation(uuid, text, public.member_role, int),
  public.revoke_invitation(uuid),
  public.accept_invitation(text, uuid[]),
  public.get_invitation(text)
  from public, anon;
grant execute on function
  public.create_organization(text, uuid[], text, text, text),
  public.create_invitation(uuid, text, public.member_role, int),
  public.revoke_invitation(uuid),
  public.accept_invitation(text, uuid[]),
  public.get_invitation(text)
  to authenticated;
grant execute on function public.get_invitation(text) to anon;

-- ---------------------------------------------------------------- documentos legais iniciais (RASCUNHOS)
insert into public.legal_documents (kind, version, content, is_draft) values
('terms', '0.1-rascunho',
 'RASCUNHO PARA REVISÃO JURÍDICA — NÃO VIGENTE COMO TEXTO FINAL.' || chr(10) ||
 'Termos de uso da plataforma. A plataforma organiza registros de obra e NÃO assume responsabilidade técnica ' ||
 'pela obra, não emite ART/RRT/TRT e não substitui laudos, inspeções presenciais ou assinatura qualificada. ' ||
 'Texto completo a ser elaborado e revisado por advogado (prompt mestre §33).', true),
('privacy', '0.1-rascunho',
 'RASCUNHO PARA REVISÃO JURÍDICA — NÃO VIGENTE COMO TEXTO FINAL.' || chr(10) ||
 'Política de privacidade. A empresa usuária é controladora dos dados que insere; a plataforma atua como operadora. ' ||
 'Texto completo a ser elaborado e revisado por advogado (prompt mestre §33).', true),
('dpa', '0.1-rascunho',
 'RASCUNHO PARA REVISÃO JURÍDICA — NÃO VIGENTE COMO TEXTO FINAL.' || chr(10) ||
 'Acordo de tratamento de dados (DPA) entre a empresa usuária (controladora) e a plataforma (operadora). ' ||
 'Texto completo a ser elaborado e revisado por advogado (prompt mestre §33).', true);
