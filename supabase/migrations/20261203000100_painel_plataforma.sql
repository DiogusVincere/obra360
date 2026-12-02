-- Painel da plataforma (ADR-0009): administradores da plataforma, suspensão de empresa, avisos e publicação de termos.
-- O administrador da plataforma NÃO ganha leitura nas tabelas de negócio: só funções platform_* com agregados.
-- Reversão:
--   drop function public.platform_is_admin(), public.platform_overview(), public.platform_organizations(),
--     public.platform_set_suspension(uuid, boolean, text), public.platform_create_announcement(text, text, text, timestamptz),
--     public.platform_archive_announcement(uuid), public.platform_publish_legal_document(public.legal_document_kind, text, text, boolean),
--     app.assert_platform_admin(), app.org_is_suspended(uuid);
--   reaplicar public.accept_invitation (20261202000100) e public.get_invitation (20261201000300);
--   drop table public.platform_announcements; reaplicar app.is_member/has_role/can_manage_users de 20261201000200;
--   drop function app.is_platform_admin(); drop table app.platform_admins;
--   alter table public.organizations drop column suspended_at, drop column suspended_reason.

-- ---------------------------------------------------------------- administradores da plataforma
-- Schema app não é exposto pela API; nenhum papel de aplicação tem privilégio na tabela. Inclusão só por SQL de dono:
--   insert into app.platform_admins (profile_id, note) select id, 'motivo' from auth.users where email = '...';
create table app.platform_admins (
  profile_id uuid primary key references public.profiles (id),
  note       text,
  created_at timestamptz not null default now()
);
revoke all on app.platform_admins from public, anon, authenticated;
alter table app.platform_admins enable row level security; -- sem políticas: só o dono (funções definer) lê

create or replace function app.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() is not null and exists (select 1 from app.platform_admins a where a.profile_id = auth.uid());
$$;
revoke execute on function app.is_platform_admin() from public, anon;
grant execute on function app.is_platform_admin() to authenticated;

create or replace function app.assert_platform_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app.is_platform_admin() then
    raise exception 'Acesso restrito à administração da plataforma' using errcode = 'insufficient_privilege';
  end if;
end;
$$;
revoke execute on function app.assert_platform_admin() from public, anon, authenticated;

-- ---------------------------------------------------------------- suspensão de empresa
alter table public.organizations
  add column suspended_at timestamptz,
  add column suspended_reason text check (suspended_reason is null or length(suspended_reason) <= 500);
-- Colunas fora do grant de UPDATE por coluna: o administrador da empresa não altera a própria suspensão.

create or replace function app.org_is_suspended(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.organizations o where o.id = p_org and o.suspended_at is not null);
$$;
revoke execute on function app.org_is_suspended(uuid) from public, anon, authenticated;

-- Empresa suspensa: nenhum membro passa nas checagens de acesso (vale para todas as políticas e RPCs).
create or replace function app.is_member(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.profile_id = auth.uid() and m.status = 'active'
  ) and not exists (select 1 from public.organizations o where o.id = p_org and o.suspended_at is not null);
$$;

create or replace function app.has_role(p_org uuid, p_roles public.member_role[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.profile_id = auth.uid() and m.status = 'active'
      and m.role = any (p_roles)
  ) and not exists (select 1 from public.organizations o where o.id = p_org and o.suspended_at is not null);
$$;

create or replace function app.can_manage_users(p_org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.profile_id = auth.uid() and m.status = 'active'
      and (m.role = 'admin' or (m.role = 'engineer' and m.can_manage_users))
  ) and not exists (select 1 from public.organizations o where o.id = p_org and o.suspended_at is not null);
$$;

-- ---------------------------------------------------------------- avisos da plataforma
-- Tabela da plataforma (não pertence a uma empresa): sem organization_id, ver ADR-0009.
create table public.platform_announcements (
  id          uuid primary key default app.uuid_v7(),
  title       text not null check (length(trim(title)) between 3 and 120),
  body        text not null check (length(trim(body)) between 3 and 2000),
  level       text not null default 'info' check (level in ('info', 'warning')),
  starts_at   timestamptz not null default now(),
  ends_at     timestamptz check (ends_at is null or ends_at > starts_at),
  archived_at timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid not null default auth.uid() references auth.users (id)
);
create index platform_announcements_active_idx on public.platform_announcements (starts_at desc) where archived_at is null;
alter table public.platform_announcements enable row level security;
create trigger set_updated_at before update on public.platform_announcements for each row execute function app.set_updated_at();
create trigger audit after insert or update or delete on public.platform_announcements for each row execute function app.audit();

create policy platform_announcements_select on public.platform_announcements for select to authenticated
  using (
    app.is_platform_admin()
    or (archived_at is null and starts_at <= now() and (ends_at is null or ends_at > now()))
  );
revoke all on public.platform_announcements from public, anon, authenticated;
grant select on public.platform_announcements to authenticated;

-- ---------------------------------------------------------------- RPCs do painel
create or replace function public.platform_is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_platform_admin();
$$;

create or replace function public.platform_overview()
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v jsonb;
begin
  perform app.assert_platform_admin();
  select jsonb_build_object(
    'organizations', (select count(*) from public.organizations),
    'organizations_suspended', (select count(*) from public.organizations where suspended_at is not null),
    'users', (select count(*) from auth.users where deleted_at is null),
    'users_confirmed', (select count(*) from auth.users where deleted_at is null and email_confirmed_at is not null),
    'active_7d', (select count(*) from auth.users where last_sign_in_at > now() - interval '7 days'),
    'active_30d', (select count(*) from auth.users where last_sign_in_at > now() - interval '30 days'),
    'members_by_role', (
      select coalesce(jsonb_object_agg(role, n), '{}'::jsonb)
      from (select role, count(*) as n from public.organization_members where status = 'active' group by role) r),
    'invitations_open', (
      select count(*) from public.invitations
      where used_at is null and revoked_at is null and expires_at > now()),
    'organizations_by_month', (
      select coalesce(jsonb_agg(jsonb_build_object('month', to_char(m, 'YYYY-MM'), 'count', n) order by m), '[]'::jsonb)
      from (
        select gs as m, (select count(*) from public.organizations o
                         where date_trunc('month', o.created_at at time zone 'America/Sao_Paulo') = gs) as n
        from generate_series(date_trunc('month', now() at time zone 'America/Sao_Paulo') - interval '5 months',
                             date_trunc('month', now() at time zone 'America/Sao_Paulo'), interval '1 month') gs
      ) x)
  ) into v;
  return v;
end;
$$;

-- Uma linha por empresa, só com agregados. Nenhum dado pessoal (nome, e-mail, telefone, registro) sai daqui.
create or replace function public.platform_organizations()
returns table (
  id uuid,
  name text,
  created_at timestamptz,
  suspended_at timestamptz,
  suspended_reason text,
  admins bigint,
  engineers bigint,
  collaborators bigint,
  clients bigint,
  members_suspended bigint,
  invitations_open bigint,
  last_sign_in_at timestamptz,
  last_activity_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_admin();
  return query
  select o.id, o.name, o.created_at, o.suspended_at, o.suspended_reason,
         count(*) filter (where m.status = 'active' and m.role = 'admin'),
         count(*) filter (where m.status = 'active' and m.role = 'engineer'),
         count(*) filter (where m.status = 'active' and m.role = 'collaborator'),
         count(*) filter (where m.status = 'active' and m.role = 'client'),
         count(*) filter (where m.status = 'suspended'),
         (select count(*) from public.invitations i
          where i.organization_id = o.id and i.used_at is null and i.revoked_at is null and i.expires_at > now()),
         date_trunc('day', max(u.last_sign_in_at) filter (where m.status = 'active')), -- dia, não o instante de uma pessoa
         (select max(l.at) from public.audit_logs l where l.organization_id = o.id)
  from public.organizations o
  left join public.organization_members m on m.organization_id = o.id
  left join auth.users u on u.id = m.profile_id
  group by o.id
  order by o.created_at desc;
end;
$$;

create or replace function public.platform_set_suspension(p_org uuid, p_suspend boolean, p_reason text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_admin();
  if p_suspend and nullif(trim(p_reason), '') is null then
    raise exception 'Informe o motivo da suspensão' using errcode = 'check_violation';
  end if;
  update public.organizations
  set suspended_at = case when p_suspend then coalesce(suspended_at, now()) end,
      suspended_reason = case when p_suspend then trim(p_reason) end
  where id = p_org;
  if not found then
    raise exception 'Empresa não encontrada' using errcode = 'no_data_found';
  end if;
end;
$$;

create or replace function public.platform_create_announcement(p_title text, p_body text, p_level text default 'info',
                                                               p_ends_at timestamptz default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.assert_platform_admin();
  insert into public.platform_announcements (title, body, level, ends_at)
  values (trim(p_title), trim(p_body), coalesce(p_level, 'info'), p_ends_at)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.platform_archive_announcement(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.assert_platform_admin();
  update public.platform_announcements set archived_at = now() where id = p_id and archived_at is null;
end;
$$;

-- Nova versão de documento legal (documentos são imutáveis; publicar = inserir versão).
create or replace function public.platform_publish_legal_document(p_kind public.legal_document_kind, p_version text,
                                                                  p_content text, p_is_draft boolean default false)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.assert_platform_admin();
  if length(trim(coalesce(p_version, ''))) not between 1 and 40 or length(trim(coalesce(p_content, ''))) < 20 then
    raise exception 'Versão (até 40 caracteres) e texto (mínimo 20 caracteres) são obrigatórios' using errcode = 'check_violation';
  end if;
  insert into public.legal_documents (kind, version, content, is_draft)
  values (p_kind, trim(p_version), p_content, coalesce(p_is_draft, false))
  returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- convites de empresa suspensa
-- accept_invitation não usa os helpers de acesso: precisa checar a suspensão explicitamente (revisão RLS do painel).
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
  v_docs uuid[];
begin
  select * into v_inv from public.invitations i where i.token_hash = app.token_hash(p_token) for update;
  if v_inv.id is null or v_inv.revoked_at is not null or v_inv.used_at is not null or v_inv.expires_at <= now() then
    raise exception 'Convite inválido, expirado ou já utilizado' using errcode = 'check_violation';
  end if;
  if v_inv.email is distinct from v_email then
    raise exception 'Este convite foi enviado para outro e-mail' using errcode = 'insufficient_privilege';
  end if;
  -- quem convidou ainda precisa ter autoridade para conceder este papel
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
  if app.org_is_suspended(v_inv.organization_id) then
    raise exception 'Esta empresa está com o acesso suspenso. Fale com quem convidou você.' using errcode = 'check_violation';
  end if;
  -- membro suspenso só volta por reativação explícita de um administrador
  if exists (select 1 from public.organization_members m
             where m.organization_id = v_inv.organization_id and m.profile_id = v_uid and m.status = 'suspended') then
    raise exception 'Seu acesso a esta organização está suspenso. Fale com o administrador.' using errcode = 'insufficient_privilege';
  end if;
  v_docs := app.assert_latest_documents(p_document_ids, array['terms', 'privacy']::public.legal_document_kind[]);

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

  foreach v_doc in array v_docs loop
    perform app.record_acceptance(v_inv.organization_id, v_doc);
  end loop;
  return v_inv.organization_id;
end;
$$;

-- get_invitation (anon): empresa suspensa não revela o nome e o convite aparece como indisponível.
create or replace function public.get_invitation(p_token text)
returns table (organization_name text, role public.member_role, email_hint text, status text)
language sql
stable
security definer
set search_path = ''
as $$
  select case when o.suspended_at is null then o.name end,
         i.role,
         left(i.email, 2) || '***@' || split_part(i.email, '@', 2),
         case
           when o.suspended_at is not null then 'unavailable'
           when i.revoked_at is not null then 'revoked'
           when i.used_at is not null then 'used'
           when i.expires_at <= now() then 'expired'
           else 'valid'
         end
  from public.invitations i
  join public.organizations o on o.id = i.organization_id
  where i.token_hash = app.token_hash(p_token);
$$;

revoke execute on function public.platform_is_admin(), public.platform_overview(), public.platform_organizations(),
  public.platform_set_suspension(uuid, boolean, text),
  public.platform_create_announcement(text, text, text, timestamptz),
  public.platform_archive_announcement(uuid),
  public.platform_publish_legal_document(public.legal_document_kind, text, text, boolean)
  from public, anon;
grant execute on function public.platform_is_admin(), public.platform_overview(), public.platform_organizations(),
  public.platform_set_suspension(uuid, boolean, text),
  public.platform_create_announcement(text, text, text, timestamptz),
  public.platform_archive_announcement(uuid),
  public.platform_publish_legal_document(public.legal_document_kind, text, text, boolean)
  to authenticated;
