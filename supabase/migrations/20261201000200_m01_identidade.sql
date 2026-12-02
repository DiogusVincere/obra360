-- Módulo 1 — Fundação · identidade, organizações, membros, auditoria e integridade
-- Reversão: drop table (ordem inversa) + drop type + drop function app.has_role/app.is_member/app.audit/app.chain_append.

-- ---------------------------------------------------------------- tipos
create type public.member_role as enum ('admin', 'engineer', 'collaborator', 'client');
create type public.member_status as enum ('active', 'suspended', 'revoked');
create type public.professional_council as enum ('CREA', 'CAU', 'CFT', 'CRT');
create type public.legal_document_kind as enum ('terms', 'privacy', 'dpa');

-- ---------------------------------------------------------------- organizations
create table public.organizations (
  id          uuid primary key default app.uuid_v7(),
  name        text not null check (length(trim(name)) between 2 and 160),
  legal_name  text,
  cnpj        text check (cnpj is null or cnpj ~ '^[0-9]{14}$'),
  logo_path   text,
  brand_color text check (brand_color is null or brand_color ~ '^#[0-9a-fA-F]{6}$'),
  settings    jsonb not null default '{"require_photo_hidden_work": true, "revalidate_on_change": false}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  created_by  uuid not null default auth.uid() references auth.users (id),
  archived_at timestamptz
);

-- ---------------------------------------------------------------- profiles (1:1 auth.users, sem organização)
create table public.profiles (
  id                   uuid primary key references auth.users (id) on delete restrict,
  full_name            text not null default '',
  phone                text,
  professional_council public.professional_council,
  council_number       text,
  council_uf           char(2) check (council_uf is null or council_uf ~ '^[A-Z]{2}$'),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function app.handle_new_user();

-- ---------------------------------------------------------------- organization_members
create table public.organization_members (
  id               uuid primary key default app.uuid_v7(),
  organization_id  uuid not null references public.organizations (id),
  profile_id       uuid not null references public.profiles (id),
  role             public.member_role not null,
  can_validate     boolean not null default false,
  can_publish      boolean not null default false,
  can_manage_users boolean not null default false,
  status           public.member_status not null default 'active',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  created_by       uuid not null default auth.uid() references auth.users (id),
  unique (organization_id, profile_id),
  -- cliente nunca recebe permissões internas
  check (role <> 'client' or (not can_validate and not can_publish and not can_manage_users)),
  check (can_manage_users = false or role in ('admin', 'engineer'))
);
create index organization_members_profile_idx on public.organization_members (profile_id);

-- ---------------------------------------------------------------- helpers de RLS (security definer evita recursão de RLS)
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
  );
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
  );
$$;

-- Membro interno (não cliente)
create or replace function app.is_staff(p_org uuid)
returns boolean
language sql
stable
set search_path = ''
as $$
  select app.has_role(p_org, array['admin', 'engineer', 'collaborator']::public.member_role[]);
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
  );
$$;

grant execute on all functions in schema app to authenticated, service_role;

-- ---------------------------------------------------------------- invitations
create table public.invitations (
  id              uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations (id),
  email           text not null check (email = lower(trim(email)) and email like '%_@_%'),
  role            public.member_role not null,
  client_id       uuid, -- FK para public.clients adicionada no módulo 2 (C-01)
  token_hash      text not null unique,
  expires_at      timestamptz not null,
  used_at         timestamptz,
  used_by         uuid references auth.users (id),
  revoked_at      timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  created_by      uuid not null default auth.uid() references auth.users (id)
);
create index invitations_org_idx on public.invitations (organization_id);
create index invitations_created_by_idx on public.invitations (created_by, created_at);

-- ---------------------------------------------------------------- documentos legais (plataforma, não tenant)
create table public.legal_documents (
  id           uuid primary key default app.uuid_v7(),
  kind         public.legal_document_kind not null,
  version      text not null,
  content      text not null,
  content_hash text not null default '', -- calculado por trigger (app.legal_document_hash)
  is_draft     boolean not null default true,
  published_at timestamptz not null default now(),
  unique (kind, version)
);

create or replace function app.legal_document_hash()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.content_hash := encode(extensions.digest(convert_to(new.content, 'UTF8'), 'sha256'), 'hex');
  return new;
end;
$$;
create trigger legal_document_hash before insert on public.legal_documents
  for each row execute function app.legal_document_hash();

-- ---------------------------------------------------------------- terms_acceptances (imutável)
create table public.terms_acceptances (
  id                uuid primary key default app.uuid_v7(),
  organization_id   uuid not null references public.organizations (id),
  profile_id        uuid not null references public.profiles (id),
  legal_document_id uuid not null references public.legal_documents (id),
  content_hash      text not null,
  chain_hash        text not null,
  accepted_at       timestamptz not null default now(),
  ip                inet,
  user_agent        text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  created_by        uuid not null default auth.uid() references auth.users (id),
  unique (organization_id, profile_id, legal_document_id)
);
create index terms_acceptances_org_idx on public.terms_acceptances (organization_id);

-- ---------------------------------------------------------------- audit_logs (append-only)
create table public.audit_logs (
  id              bigint generated always as identity primary key,
  organization_id uuid references public.organizations (id),
  table_name      text not null,
  row_id          text,
  action          text not null check (action in ('INSERT', 'UPDATE', 'DELETE')),
  old_data        jsonb,
  new_data        jsonb,
  actor_id        uuid,
  at              timestamptz not null default now()
);
create index audit_logs_org_at_idx on public.audit_logs (organization_id, at desc);
create index audit_logs_row_idx on public.audit_logs (table_name, row_id);

-- Colunas nunca gravadas na auditoria (segredos)
create or replace function app.audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - 'token_hash' end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - 'token_hash' end;
  v_org uuid;
begin
  v_org := coalesce(v_new ->> 'organization_id', v_old ->> 'organization_id')::uuid;
  if tg_table_name = 'organizations' then
    v_org := coalesce(v_new ->> 'id', v_old ->> 'id')::uuid;
  end if;
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data, actor_id)
  values (v_org, tg_table_name, coalesce(v_new ->> 'id', v_old ->> 'id'), tg_op, v_old, v_new, auth.uid());
  return null;
end;
$$;

-- ---------------------------------------------------------------- integrity_ledger (ADR-0005: encadeamento por organização)
create table public.integrity_ledger (
  id              bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations (id),
  seq             bigint not null,
  entity          text not null,
  entity_id       uuid not null,
  content_hash    text not null,
  prev_hash       text not null,
  chain_hash      text not null,
  at              timestamptz not null default now(),
  unique (organization_id, seq)
);

create or replace function app.chain_append(p_org uuid, p_entity text, p_entity_id uuid, p_content_hash text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_prev text;
  v_seq bigint;
  v_chain text;
begin
  perform pg_advisory_xact_lock(hashtextextended(p_org::text, 0));
  select l.chain_hash, l.seq into v_prev, v_seq
  from public.integrity_ledger l
  where l.organization_id = p_org
  order by l.seq desc
  limit 1;
  v_prev := coalesce(v_prev, repeat('0', 64));
  v_seq := coalesce(v_seq, 0) + 1;
  v_chain := encode(extensions.digest(convert_to(v_prev || '|' || p_entity || '|' || p_entity_id || '|' || p_content_hash, 'UTF8'), 'sha256'), 'hex');
  insert into public.integrity_ledger (organization_id, seq, entity, entity_id, content_hash, prev_hash, chain_hash)
  values (p_org, v_seq, p_entity, p_entity_id, p_content_hash, v_prev, v_chain);
  return v_chain;
end;
$$;
revoke execute on function app.chain_append(uuid, text, uuid, text) from authenticated, anon;

-- ---------------------------------------------------------------- triggers padrão
create trigger set_updated_at before update on public.organizations for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.profiles for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.organization_members for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.invitations for each row execute function app.set_updated_at();

create trigger forbid_org_change before update on public.organization_members for each row execute function app.forbid_org_change();
create trigger forbid_org_change before update on public.invitations for each row execute function app.forbid_org_change();

create trigger audit after insert or update or delete on public.organizations for each row execute function app.audit();
-- profiles não é auditado: não tem organization_id (ninguém leria) e guardaria PII imutável. Ver pendência de ADR de anonimização (LGPD).
create trigger audit after insert or update or delete on public.organization_members for each row execute function app.audit();
create trigger audit after insert or update or delete on public.invitations for each row execute function app.audit();
create trigger audit after insert or update or delete on public.terms_acceptances for each row execute function app.audit();

create trigger immutable before update or delete on public.terms_acceptances for each row execute function app.prevent_change();
create trigger immutable before update or delete on public.audit_logs for each row execute function app.prevent_change();
create trigger immutable before update or delete on public.integrity_ledger for each row execute function app.prevent_change();
create trigger immutable before update or delete on public.legal_documents for each row execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.terms_acceptances for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.audit_logs for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.integrity_ledger for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.legal_documents for each statement execute function app.prevent_change();

-- Transações confiáveis (I5): só funções SECURITY DEFINER do dono escrevem aqui; nenhum papel de aplicação tem acesso.
create table app.trusted_transactions (
  txid bigint primary key,
  reason text not null,
  at timestamptz not null default now()
);
revoke all on app.trusted_transactions from public, anon, authenticated;

-- Proteções de membros: ninguém altera o próprio papel/flags; só admin mexe em admin ou em can_manage_users;
-- a organização nunca fica sem admin ativo.
create or replace function app.guard_member_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_is_admin boolean := app.has_role(old.organization_id, array['admin']::public.member_role[]);
begin
  -- service_role/manutenção, ou transação marcada por RPC confiável (accept_invitation)
  if auth.uid() is null or exists (select 1 from app.trusted_transactions t where t.txid = txid_current()) then
    return new;
  end if;
  if old.profile_id = auth.uid() and (new.role, new.can_validate, new.can_publish, new.can_manage_users, new.status)
       is distinct from (old.role, old.can_validate, old.can_publish, old.can_manage_users, old.status) then
    raise exception 'Não é permitido alterar as próprias permissões' using errcode = 'insufficient_privilege';
  end if;
  if not v_actor_is_admin and (old.role = 'admin' or new.role = 'admin' or new.can_manage_users <> old.can_manage_users) then
    raise exception 'Somente administradores alteram administradores ou a permissão de gerenciar usuários'
      using errcode = 'insufficient_privilege';
  end if;
  if new.profile_id <> old.profile_id then
    raise exception 'profile_id é imutável' using errcode = 'check_violation';
  end if;
  if new.role not in ('admin', 'engineer') then
    new.can_manage_users := false;
  end if;
  perform 1 from public.organization_members m
  where m.organization_id = old.organization_id and m.role = 'admin' and m.status = 'active'
  for update;
  if old.role = 'admin' and old.status = 'active' and (new.role <> 'admin' or new.status <> 'active')
     and not exists (
       select 1 from public.organization_members m
       where m.organization_id = old.organization_id and m.id <> old.id and m.role = 'admin' and m.status = 'active'
     ) then
    raise exception 'A organização precisa de ao menos um administrador ativo' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
create trigger guard_member_change before update on public.organization_members
  for each row execute function app.guard_member_change();

-- ---------------------------------------------------------------- RLS
alter table public.organizations        enable row level security;
alter table public.profiles             enable row level security;
alter table public.organization_members enable row level security;
alter table public.invitations          enable row level security;
alter table public.legal_documents      enable row level security;
alter table public.terms_acceptances    enable row level security;
alter table public.audit_logs           enable row level security;
alter table public.integrity_ledger     enable row level security;

-- organizations: membros leem; admin atualiza; criação só via RPC create_organization
create policy organizations_select on public.organizations for select to authenticated
  using (app.is_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (app.has_role(id, array['admin']::public.member_role[]))
  with check (app.has_role(id, array['admin']::public.member_role[]));

-- profiles: o próprio; equipe interna vê perfis de quem está na mesma organização
create policy profiles_select on public.profiles for select to authenticated
  using (
    id = auth.uid()
    or exists (
      select 1 from public.organization_members m
      where m.profile_id = profiles.id and app.is_staff(m.organization_id)
    )
  );
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- organization_members: equipe vê todos da org; cliente vê só o próprio vínculo
create policy members_select on public.organization_members for select to authenticated
  using (app.is_staff(organization_id) or profile_id = auth.uid());
create policy members_update on public.organization_members for update to authenticated
  using (app.can_manage_users(organization_id))
  with check (app.can_manage_users(organization_id));
-- insert: só via accept_invitation / create_organization; delete: nunca (usar status = revoked)

-- invitations: quem gerencia usuários lê; criação/revogação via RPC
create policy invitations_select on public.invitations for select to authenticated
  using (app.can_manage_users(organization_id));

-- legal_documents: leitura pública (exibidos antes do cadastro)
create policy legal_documents_select on public.legal_documents for select to anon, authenticated
  using (true);

-- terms_acceptances: o próprio titular e admins da org
create policy terms_select on public.terms_acceptances for select to authenticated
  using (profile_id = auth.uid() or app.has_role(organization_id, array['admin']::public.member_role[]));

-- audit_logs e integrity_ledger: só admin lê; ninguém escreve diretamente
create policy audit_select on public.audit_logs for select to authenticated
  using (app.has_role(organization_id, array['admin']::public.member_role[]));
create policy ledger_select on public.integrity_ledger for select to authenticated
  using (app.has_role(organization_id, array['admin']::public.member_role[]));

-- Privilégios mínimos (RLS é a 2ª barreira; estes grants são a 1ª)
revoke all on public.audit_logs, public.integrity_ledger, public.terms_acceptances, public.legal_documents
  from anon, authenticated;
grant select on public.audit_logs, public.integrity_ledger, public.terms_acceptances to authenticated;
grant select on public.legal_documents to anon, authenticated;
revoke insert, delete, truncate on public.organizations, public.organization_members, public.invitations from anon, authenticated;
revoke delete, truncate, insert on public.profiles from anon, authenticated;
revoke all on public.organizations, public.profiles, public.organization_members, public.invitations from anon;
revoke update, references, trigger on public.organizations, public.profiles, public.organization_members, public.invitations
  from authenticated;
grant update (name, legal_name, cnpj, logo_path, brand_color, settings, archived_at) on public.organizations to authenticated;
grant update (role, can_validate, can_publish, can_manage_users, status) on public.organization_members to authenticated;
grant update (full_name, phone, professional_council, council_number, council_uf) on public.profiles to authenticated;

-- token_hash nunca sai do banco
revoke select on public.invitations from authenticated;
grant select (id, organization_id, email, role, client_id, expires_at, used_at, used_by, revoked_at, created_at, updated_at, created_by)
  on public.invitations to authenticated;
revoke update on public.invitations from authenticated;
