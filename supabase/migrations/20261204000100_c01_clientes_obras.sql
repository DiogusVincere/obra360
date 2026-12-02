-- C-01 · Clientes, obras e documentos.
-- Reversão e execução: docs/delegacao/C-01-execucao.md.

create type public.person_type as enum ('PF', 'PJ');
create type public.project_type as enum ('residential_new', 'renovation', 'extension', 'commercial', 'condominium', 'other');
create type public.contract_mode as enum ('administration', 'lump_sum', 'unit_price', 'labor_only', 'consulting');
create type public.project_status as enum ('planning', 'awaiting_start', 'in_progress', 'suspended', 'completed', 'in_warranty', 'archived', 'cancelled');
create type public.attachment_kind as enum ('document');
create type public.attachment_upload_status as enum ('pending', 'complete', 'failed');
create type public.document_category as enum ('design', 'technical_responsibility', 'legal', 'contract', 'memorial', 'report_test', 'safety', 'manual', 'other');
create type public.technical_responsibility_type as enum ('ART', 'RRT', 'TRT');
create type public.technical_activity as enum ('design_architecture', 'design_structure', 'design_installations', 'execution', 'supervision', 'technical_direction', 'report', 'consulting');
create type public.technical_responsibility_status as enum ('active', 'closed', 'replaced', 'cancelled');

create function app.audit_c01_redacted()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  before_data jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - tg_argv end;
  after_data jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - tg_argv end;
begin
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data, actor_id)
  values (
    coalesce(after_data ->> 'organization_id', before_data ->> 'organization_id')::uuid,
    tg_table_name, coalesce(after_data ->> 'id', before_data ->> 'id'), tg_op, before_data, after_data, auth.uid()
  );
  return null;
end;
$$;
revoke execute on function app.audit_c01_redacted() from public, anon, authenticated;

create table public.clients (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  name text not null check (length(trim(name)) > 0),
  person_type public.person_type not null,
  document_number_masked text,
  email text,
  phone text,
  address jsonb,
  notes text,
  profile_id uuid,
  archived_at timestamptz,
  unique (organization_id, id),
  unique (organization_id, profile_id),
  foreign key (organization_id, profile_id) references public.organization_members(organization_id, profile_id)
);
alter table public.clients enable row level security;
alter table public.clients force row level security;
alter table public.invitations add constraint invitations_c01_client_fk
  foreign key (organization_id, client_id) references public.clients(organization_id, id);
revoke all on public.clients from public, anon, authenticated;
grant select on public.clients to authenticated;
create trigger audit after insert or update or delete on public.clients
  for each row execute function app.audit_c01_redacted('name', 'email', 'phone', 'address', 'notes', 'document_number_masked');
create trigger forbid_org_change before update on public.clients
  for each row execute function app.forbid_org_change();
create trigger set_updated_at before update on public.clients
  for each row execute function app.set_updated_at();

create table public.projects (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  code text not null check (length(trim(code)) > 0),
  name text not null check (length(trim(name)) > 0),
  description text,
  type public.project_type not null,
  contract_mode public.contract_mode not null,
  financed boolean not null default false,
  financing_agent text,
  address jsonb not null default '{}',
  property_registration text,
  built_area numeric check (built_area >= 0),
  permit_number text,
  permit_expires_on date,
  approved_project boolean not null default false,
  approved_on date,
  cno text,
  planned_start date,
  planned_end date,
  actual_start date,
  actual_end date,
  handover_on date,
  warranty_until date,
  status public.project_status not null default 'planning',
  client_visibility jsonb not null default 'null'::jsonb check (jsonb_typeof(client_visibility) = 'object'),
  archived_at timestamptz,
  unique (organization_id, id),
  unique (organization_id, code),
  check (planned_end >= planned_start),
  check (actual_end >= actual_start),
  check (warranty_until >= handover_on)
);
alter table public.projects enable row level security;
revoke all on public.projects from public, anon, authenticated;
grant select on public.projects to authenticated;
create trigger audit after insert or update or delete on public.projects
  for each row execute function app.audit();
create trigger forbid_org_change before update on public.projects
  for each row execute function app.forbid_org_change();
create trigger set_updated_at before update on public.projects
  for each row execute function app.set_updated_at();

create table public.project_clients (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  client_id uuid not null,
  can_acknowledge boolean not null default false,
  archived_at timestamptz,
  unique (organization_id, project_id, client_id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  foreign key (organization_id, client_id) references public.clients(organization_id, id)
);
alter table public.project_clients enable row level security;
alter table public.project_clients force row level security;
revoke all on public.project_clients from public, anon, authenticated;
grant select on public.project_clients to authenticated;
create trigger audit after insert or update or delete on public.project_clients
  for each row execute function app.audit();
create trigger forbid_org_change before update on public.project_clients
  for each row execute function app.forbid_org_change();
create trigger set_updated_at before update on public.project_clients
  for each row execute function app.set_updated_at();

create table public.project_members (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  profile_id uuid not null,
  can_update_services boolean not null default false,
  can_publish boolean not null default false,
  archived_at timestamptz,
  unique (organization_id, project_id, profile_id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  foreign key (organization_id, profile_id) references public.organization_members(organization_id, profile_id)
);
alter table public.project_members enable row level security;
alter table public.project_members force row level security;
revoke all on public.project_members from public, anon, authenticated;
grant select on public.project_members to authenticated;
create trigger audit after insert or update or delete on public.project_members
  for each row execute function app.audit();
create trigger forbid_org_change before update on public.project_members
  for each row execute function app.forbid_org_change();
create trigger set_updated_at before update on public.project_members
  for each row execute function app.set_updated_at();

create table public.attachments (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  kind public.attachment_kind not null default 'document' check (kind = 'document'),
  storage_key text generated always as ('org/' || organization_id || '/project/' || project_id || '/' || id || '/display') stored unique,
  mime text not null default 'application/pdf' check (mime = 'application/pdf'),
  size_bytes bigint not null check (size_bytes between 5 and 15728640),
  sha256_original text not null check (sha256_original ~ '^[0-9a-f]{64}$'),
  sha256_stored text not null check (sha256_stored = sha256_original),
  uploaded_at timestamptz,
  author_id uuid not null default auth.uid() references auth.users(id),
  upload_status public.attachment_upload_status not null default 'pending',
  unique (organization_id, project_id, id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  check ((upload_status = 'complete') = (uploaded_at is not null))
);
alter table public.attachments enable row level security;
alter table public.attachments force row level security;
revoke all on public.attachments from public, anon, authenticated;
grant select on public.attachments to authenticated;
create trigger audit after insert or update or delete on public.attachments
  for each row execute function app.audit();
create function app.guard_attachment_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'UPDATE' or old.upload_status <> 'pending' or new.upload_status <> 'complete'
    or (to_jsonb(old) - array['upload_status', 'storage_key']) is distinct from
       (to_jsonb(new) - array['upload_status', 'storage_key']) then
    raise exception 'Anexo imutável' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'org-files' and name = old.storage_key) then
    raise exception 'Arquivo pendente de envio' using errcode = '23514';
  end if;
  -- Somente o servidor escreve os carimbos da transição.
  new.uploaded_at := now();
  new.updated_at := now();
  return new;
end;
$$;
revoke execute on function app.guard_attachment_change() from public, anon, authenticated;
create trigger immutable before update or delete on public.attachments
  for each row execute function app.guard_attachment_change();
create trigger immutable_truncate before truncate on public.attachments
  for each statement execute function app.prevent_change();

create table public.documents (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  category public.document_category not null,
  title text not null check (length(trim(title)) > 0),
  visible_to_client boolean not null default false,
  published_version_id uuid,
  published_at timestamptz,
  archived_at timestamptz,
  unique (organization_id, project_id, id),
  check (visible_to_client = (published_version_id is not null) and visible_to_client = (published_at is not null)),
  foreign key (organization_id, project_id) references public.projects(organization_id, id)
);
alter table public.documents enable row level security;
alter table public.documents force row level security;
revoke all on public.documents from public, anon, authenticated;
grant select on public.documents to authenticated;
create trigger audit after insert or update or delete on public.documents
  for each row execute function app.audit_c01_redacted('title');
create trigger forbid_org_change before update on public.documents
  for each row execute function app.forbid_org_change();
create trigger set_updated_at before update on public.documents
  for each row execute function app.set_updated_at();

create table public.document_versions (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  document_id uuid not null,
  version int not null check (version > 0),
  attachment_id uuid not null unique,
  notes text,
  unique (organization_id, project_id, id),
  unique (organization_id, project_id, document_id, version),
  unique (organization_id, project_id, document_id, id),
  constraint document_versions_document_fk foreign key (organization_id, project_id, document_id)
    references public.documents(organization_id, project_id, id),
  foreign key (organization_id, project_id, attachment_id) references public.attachments(organization_id, project_id, id)
);
alter table public.document_versions enable row level security;
alter table public.document_versions force row level security;
revoke all on public.document_versions from public, anon, authenticated;
grant select on public.document_versions to authenticated;
create trigger audit after insert or update or delete on public.document_versions
  for each row execute function app.audit_c01_redacted('notes');
create trigger forbid_org_change before update on public.document_versions
  for each row execute function app.forbid_org_change();
create trigger immutable before update or delete on public.document_versions
  for each row execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.document_versions
  for each statement execute function app.prevent_change();

alter table public.documents add constraint documents_published_version_fk
  foreign key (organization_id, project_id, id, published_version_id)
  references public.document_versions(organization_id, project_id, document_id, id);

create table public.technical_responsibilities (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  type public.technical_responsibility_type not null,
  number text not null check (length(trim(number)) > 0),
  professional_name text not null check (length(trim(professional_name)) > 0),
  profile_id uuid,
  council public.professional_council not null,
  uf text not null check (uf in ('AC','AL','AP','AM','BA','CE','DF','ES','GO','MA','MT','MS','MG','PA',
    'PB','PR','PE','PI','RJ','RN','RS','RO','RR','SC','SP','SE','TO')),
  activities public.technical_activity[] not null check (cardinality(activities) > 0 and array_position(activities, null) is null),
  registered_on date not null,
  closed_on date,
  status public.technical_responsibility_status not null default 'active',
  parent_id uuid,
  document_version_id uuid,
  unique (organization_id, project_id, id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  foreign key (organization_id, profile_id) references public.organization_members(organization_id, profile_id),
  foreign key (organization_id, project_id, parent_id) references public.technical_responsibilities(organization_id, project_id, id),
  foreign key (organization_id, project_id, document_version_id) references public.document_versions(organization_id, project_id, id),
  check (parent_id is distinct from id),
  check (closed_on >= registered_on),
  check (status <> 'active' or closed_on is null),
  check ((type = 'ART' and council = 'CREA') or (type = 'RRT' and council = 'CAU')
    or (type = 'TRT' and council in ('CFT', 'CRT')))
);
alter table public.technical_responsibilities enable row level security;
revoke all on public.technical_responsibilities from public, anon, authenticated;
grant select on public.technical_responsibilities to authenticated;
create trigger audit after insert or update or delete on public.technical_responsibilities
  for each row execute function app.audit_c01_redacted('professional_name', 'profile_id', 'number');
create trigger forbid_org_change before update on public.technical_responsibilities
  for each row execute function app.forbid_org_change();
create trigger set_updated_at before update on public.technical_responsibilities
  for each row execute function app.set_updated_at();

create function app.prevent_responsibility_cycle()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.parent_id is null then return new; end if;
  perform pg_advisory_xact_lock(hashtextextended('technical-responsibility:' || new.project_id, 0));
  if exists (
    with recursive ancestors(id) as (
      select new.parent_id
      union
      select r.parent_id from public.technical_responsibilities r join ancestors a on a.id = r.id
      where r.organization_id = new.organization_id and r.project_id = new.project_id and r.parent_id is not null
    )
    select 1 from ancestors where id = new.id
  ) then
    raise exception 'O vínculo entre registros principais cria um ciclo' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger prevent_responsibility_cycle before insert or update of parent_id on public.technical_responsibilities
  for each row execute function app.prevent_responsibility_cycle();

create index project_clients_client_idx on public.project_clients (organization_id, client_id);
create index project_members_profile_idx on public.project_members (organization_id, profile_id);
create index technical_responsibilities_active_idx on public.technical_responsibilities (organization_id, project_id)
  where status = 'active';

create function app.default_client_visibility(p_mode public.contract_mode)
returns jsonb language sql immutable set search_path = '' as $$
  select jsonb_build_object('costs', p_mode = 'administration', 'invoices', p_mode = 'administration');
$$;

create function app.set_project_defaults()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
    and new.contract_mode is distinct from old.contract_mode
    and new.client_visibility = old.client_visibility
    and old.client_visibility = app.default_client_visibility(old.contract_mode) then
    new.client_visibility := app.default_client_visibility(new.contract_mode);
  end if;
  new.client_visibility := coalesce(nullif(new.client_visibility, 'null'::jsonb), app.default_client_visibility(new.contract_mode));
  return new;
end;
$$;

create trigger project_defaults before insert or update of contract_mode on public.projects
  for each row execute function app.set_project_defaults();

create function app.can_manage_projects(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role(p_org, array['admin', 'engineer']::public.member_role[]);
$$;

create function app.can_read_project_internal(p_org uuid, p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_manage_projects(p_org) or (
    app.has_role(p_org, array['collaborator']::public.member_role[]) and exists (
      select 1 from public.project_members m
      where m.organization_id = p_org and m.project_id = p_project
        and m.profile_id = auth.uid() and m.archived_at is null
    )
  );
$$;

create function app.can_read_project_client(p_org uuid, p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role(p_org, array['client']::public.member_role[]) and exists (
    select 1 from public.project_clients pc
    join public.clients c on c.organization_id = pc.organization_id and c.id = pc.client_id
    join public.projects p on p.organization_id = pc.organization_id and p.id = pc.project_id
    where pc.organization_id = p_org and pc.project_id = p_project and pc.archived_at is null
      and c.profile_id = auth.uid() and c.archived_at is null and p.archived_at is null
      and p.status <> 'archived'
  );
$$;

create function app.can_read_client_internal(p_org uuid, p_client uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_manage_projects(p_org) or exists (
    select 1 from public.project_clients pc
    where pc.organization_id = p_org and pc.client_id = p_client and pc.archived_at is null
      and app.can_read_project_internal(p_org, pc.project_id)
  );
$$;

grant execute on function app.can_manage_projects(uuid), app.can_read_project_internal(uuid, uuid),
  app.can_read_client_internal(uuid, uuid)
  to authenticated;

create policy clients_select on public.clients for select to authenticated
  using (app.can_read_client_internal(organization_id, id));
-- O portal usará uma projeção própria da obra. As colunas internas ficam com a equipe.
create policy projects_select on public.projects for select to authenticated
  using (app.can_read_project_internal(organization_id, id));
create policy project_clients_select on public.project_clients for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy project_members_select on public.project_members for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy technical_responsibilities_select on public.technical_responsibilities for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy documents_select on public.documents for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy document_versions_select on public.document_versions for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy attachments_select on public.attachments for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));

create function public.list_published_project_documents(p_org uuid, p_project uuid)
returns table (
  document_id uuid, title text, category public.document_category, version_id uuid,
  version int, attachment_id uuid, published_at timestamptz
)
language sql stable security definer set search_path = '' as $$
  select d.id, d.title, d.category, v.id, v.version, a.id, d.published_at
  from public.documents d
  join public.document_versions v on v.organization_id = d.organization_id and v.project_id = d.project_id
    and v.document_id = d.id and v.id = d.published_version_id
  join public.attachments a on a.organization_id = v.organization_id and a.project_id = v.project_id
    and a.id = v.attachment_id and a.upload_status = 'complete'
  where d.organization_id = p_org and d.project_id = p_project
    and d.visible_to_client and d.archived_at is null and app.can_read_project_client(p_org, p_project)
  order by d.title, d.id;
$$;

create function public.can_download_project_pdf(p_attachment uuid, p_staff_only boolean default false)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attachments a
  where a.id = p_attachment and a.upload_status = 'complete' and (
    app.can_read_project_internal(a.organization_id, a.project_id) or (
      not p_staff_only and app.can_read_project_client(a.organization_id, a.project_id) and exists (
        select 1 from public.document_versions v join public.documents d
          on d.organization_id = v.organization_id and d.project_id = v.project_id
          and d.id = v.document_id and d.published_version_id = v.id
        where v.organization_id = a.organization_id and v.project_id = a.project_id
          and v.attachment_id = a.id and d.visible_to_client and d.archived_at is null
      )
    )
  ));
$$;

create function public.set_project_document_publication(p_document uuid, p_version uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.documents d
  set visible_to_client = p_version is not null, published_version_id = p_version,
    published_at = case when p_version is not null then now() end
  where d.id = p_document and d.archived_at is null and app.can_manage_projects(d.organization_id)
    and (p_version is null or exists (
      select 1 from public.document_versions v join public.attachments a
        on a.organization_id = v.organization_id and a.project_id = v.project_id and a.id = v.attachment_id
      where v.organization_id = d.organization_id and v.project_id = d.project_id and v.document_id = d.id
        and v.id = p_version and a.upload_status = 'complete'
    ));
  if not found then raise exception 'Documento ou versão indisponível para publicação' using errcode = '42501'; end if;
end;
$$;

revoke execute on function public.can_download_project_pdf(uuid, boolean), public.list_published_project_documents(uuid, uuid),
  public.set_project_document_publication(uuid, uuid) from public, anon, authenticated;
grant execute on function public.can_download_project_pdf(uuid, boolean), public.list_published_project_documents(uuid, uuid),
  public.set_project_document_publication(uuid, uuid) to authenticated;

create policy clients_insert on public.clients for insert to authenticated
  with check (app.can_manage_projects(organization_id) and created_by = auth.uid());
create policy clients_update on public.clients for update to authenticated
  using (app.can_manage_projects(organization_id)) with check (app.can_manage_projects(organization_id));
grant insert (organization_id, name, person_type, email, phone, address, notes, archived_at) on public.clients to authenticated;
grant update (name, person_type, email, phone, address, notes, archived_at) on public.clients to authenticated;

create policy projects_insert on public.projects for insert to authenticated
  with check (app.can_manage_projects(organization_id) and created_by = auth.uid());
create policy projects_update on public.projects for update to authenticated
  using (app.can_manage_projects(organization_id)) with check (app.can_manage_projects(organization_id));
grant insert (organization_id, code, name, description, type, contract_mode, financed, financing_agent, address, property_registration, built_area, permit_number, permit_expires_on, approved_project, approved_on, cno, planned_start, planned_end, actual_start, actual_end, handover_on, warranty_until, status, client_visibility, archived_at) on public.projects to authenticated;
grant update (code, name, description, type, contract_mode, financed, financing_agent, address, property_registration, built_area, permit_number, permit_expires_on, approved_project, approved_on, cno, planned_start, planned_end, actual_start, actual_end, handover_on, warranty_until, status, client_visibility, archived_at) on public.projects to authenticated;

create policy project_clients_insert on public.project_clients for insert to authenticated
  with check (app.can_manage_projects(organization_id) and created_by = auth.uid());
create policy project_clients_update on public.project_clients for update to authenticated
  using (app.can_manage_projects(organization_id)) with check (app.can_manage_projects(organization_id));
grant insert (organization_id, project_id, client_id, can_acknowledge, archived_at) on public.project_clients to authenticated;
grant update (can_acknowledge, archived_at) on public.project_clients to authenticated;

create policy project_members_insert on public.project_members for insert to authenticated
  with check (app.can_manage_projects(organization_id) and created_by = auth.uid());
create policy project_members_update on public.project_members for update to authenticated
  using (app.can_manage_projects(organization_id)) with check (app.can_manage_projects(organization_id));
grant insert (organization_id, project_id, profile_id, can_update_services, can_publish, archived_at) on public.project_members to authenticated;
grant update (can_update_services, can_publish, archived_at) on public.project_members to authenticated;

create policy technical_responsibilities_insert on public.technical_responsibilities for insert to authenticated
  with check (app.can_manage_projects(organization_id) and created_by = auth.uid());
create policy technical_responsibilities_update on public.technical_responsibilities for update to authenticated
  using (app.can_manage_projects(organization_id)) with check (app.can_manage_projects(organization_id));
grant insert (organization_id, project_id, type, number, professional_name, profile_id, council, uf, activities, registered_on, closed_on, status, parent_id, document_version_id) on public.technical_responsibilities to authenticated;
grant update (type, number, professional_name, profile_id, council, uf, activities, registered_on, closed_on, status, parent_id, document_version_id) on public.technical_responsibilities to authenticated;

create policy documents_insert on public.documents for insert to authenticated
  with check (app.can_manage_projects(organization_id) and created_by = auth.uid());
create policy documents_update on public.documents for update to authenticated
  using (app.can_manage_projects(organization_id)) with check (app.can_manage_projects(organization_id));
grant insert (organization_id, project_id, category, title, archived_at) on public.documents to authenticated;
grant update (category, title, archived_at) on public.documents to authenticated;

create view public.project_indicators with (security_invoker = true) as
select p.organization_id, p.id as project_id,
  (p.archived_at is null and p.status = 'in_progress' and not exists (
    select 1 from public.technical_responsibilities r where r.organization_id = p.organization_id
      and r.project_id = p.id and r.status = 'active' and 'execution' = any(r.activities)
  )) as missing_execution_responsibility,
  (permit.monitored and coalesce(p.permit_expires_on < today.local_date, false)) as permit_expired,
  (permit.monitored and coalesce(p.permit_expires_on between today.local_date and today.local_date + 30, false)) as permit_expiring,
  (p.archived_at is null and p.status in ('completed', 'in_warranty') and exists (
    select 1 from public.technical_responsibilities r where r.organization_id = p.organization_id
      and r.project_id = p.id and r.status = 'active'
  )) as closure_reminder
from public.projects p
cross join (select (now() at time zone 'America/Sao_Paulo')::date as local_date) today
cross join lateral (
  select p.archived_at is null and p.status not in ('completed', 'in_warranty', 'archived', 'cancelled') as monitored
) permit;

revoke all on public.project_indicators from public, anon, authenticated;
grant select on public.project_indicators to authenticated;

-- A máscara é persistida. Dígitos ocultos nunca entram em tabelas ou na auditoria.
create function app.mask_client_document(p_type public.person_type, p_document text)
returns text language plpgsql immutable set search_path = '' as $$
declare
  normalized text := upper(regexp_replace(trim(p_document), '[./ -]', '', 'g'));
begin
  if nullif(trim(p_document), '') is null then return null; end if;
  if (p_type = 'PF' and normalized !~ '^[0-9]{11}$')
    or (p_type = 'PJ' and normalized !~ '^[A-Z0-9]{12}[0-9]{2}$') then
    raise exception 'Confira o formato do CPF ou CNPJ' using errcode = '22023';
  end if;
  if p_type = 'PF' then
    return '***.' || substring(normalized, 4, 3) || '.' || substring(normalized, 7, 3) || '-**';
  end if;
  return '**.' || substring(normalized, 3, 3) || '.' || substring(normalized, 6, 3) || '/****-**';
end;
$$;

create function public.set_client_document(p_org uuid, p_client uuid, p_document text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage_projects(p_org) then
    raise exception 'Sem permissão para alterar o documento' using errcode = '42501';
  end if;
  update public.clients set document_number_masked = app.mask_client_document(person_type, p_document)
  where organization_id = p_org and id = p_client;
  if not found then raise exception 'Cliente indisponível' using errcode = '42501'; end if;
end;
$$;

-- Mantém a máscara coerente se PF/PJ mudar sem enviar um novo documento.
create function app.clear_client_document_on_type_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.person_type is distinct from new.person_type then new.document_number_masked := null; end if;
  return new;
end;
$$;
create trigger clear_client_document_on_type_change before update of person_type on public.clients
  for each row execute function app.clear_client_document_on_type_change();

create function app.guard_linked_client_email()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.profile_id is not null and lower(trim(new.email)) is distinct from lower(trim(old.email)) then
    raise exception 'Revogue o acesso do cliente antes de alterar o e-mail' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger guard_linked_client_email before update of email on public.clients
  for each row execute function app.guard_linked_client_email();

create function public.save_client(
  p_org uuid, p_name text, p_type public.person_type, p_client uuid default null,
  p_email text default null, p_phone text default null, p_notes text default null, p_document text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare result uuid;
begin
  if not app.can_manage_projects(p_org) then
    raise exception 'Sem permissão para salvar o cliente' using errcode = '42501';
  end if;
  if p_client is null then
    insert into public.clients (organization_id, name, person_type, email, phone, notes)
    values (p_org, p_name, p_type, p_email, p_phone, p_notes) returning id into result;
  else
    update public.clients set name = p_name, person_type = p_type, email = p_email, phone = p_phone, notes = p_notes
    where organization_id = p_org and id = p_client returning id into result;
    if not found then raise exception 'Cliente indisponível' using errcode = '42501'; end if;
  end if;
  if p_document is not null then perform public.set_client_document(p_org, result, p_document); end if;
  return result;
end;
$$;

create function public.create_client_invitation(p_org uuid, p_client uuid)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  target public.clients;
  created record;
  existing_profile uuid;
begin
  if not app.can_manage_users(p_org) then
    raise exception 'Sem permissão para convidar' using errcode = '42501';
  end if;
  if exists (select 1 from public.organizations where id = p_org and archived_at is not null) then
    raise exception 'Organização arquivada' using errcode = '23514';
  end if;
  select * into target from public.clients where organization_id = p_org and id = p_client
    and archived_at is null;
  if not found or nullif(trim(target.email), '') is null or target.profile_id is not null then
    raise exception 'O cliente precisa estar ativo, ter e-mail e não ter conta vinculada' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('client-invitation:' || p_org || ':' || lower(trim(target.email)), 0));
  -- Contas ativas da Fundação já passaram pelo fluxo de aceite e verificação de e-mail.
  select m.profile_id into existing_profile from public.organization_members m
  join auth.users u on u.id = m.profile_id
  where m.organization_id = p_org and m.role = 'client' and m.status = 'active'
    and lower(u.email) = lower(trim(target.email)) and u.email_confirmed_at is not null and not u.is_anonymous;
  if existing_profile is not null then
    if exists (select 1 from public.clients where organization_id = p_org and profile_id = existing_profile and id <> p_client) then
      raise exception 'A conta já está vinculada a outro cliente desta organização' using errcode = '23514';
    end if;
    begin
      update public.clients set profile_id = existing_profile
      where organization_id = p_org and id = p_client and profile_id is null and archived_at is null
        and lower(trim(email)) = lower(trim(target.email));
    exception when unique_violation then
      raise exception 'A conta já está vinculada a outro cliente desta organização' using errcode = '23514';
    end;
    if not found then raise exception 'O cadastro do cliente mudou. Atualize a tela.' using errcode = '23514'; end if;
    return;
  end if;
  select * into created from public.create_invitation(p_org, target.email, 'client');
  update public.invitations i set client_id = p_client where i.id = created.invitation_id;
  return query select created.invitation_id, created.token, created.expires_at;
end;
$$;

create function app.bind_client_invitation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'client' and new.client_id is not null and old.used_at is null and new.used_at is not null then
    update public.clients c set profile_id = new.used_by
    where c.organization_id = new.organization_id and c.id = new.client_id
      and c.profile_id is null and c.archived_at is null and lower(trim(c.email)) = new.email;
    if not found then raise exception 'O cadastro do cliente mudou. Peça um novo convite.' using errcode = '23514'; end if;
  end if;
  return new;
end;
$$;

create trigger bind_client_invitation after update of used_at on public.invitations
  for each row execute function app.bind_client_invitation();

create function public.revoke_client_access(p_org uuid, p_client uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage_users(p_org) then
    raise exception 'Sem permissão para revogar acesso' using errcode = '42501';
  end if;
  update public.invitations set revoked_at = now()
  where organization_id = p_org and client_id = p_client and used_at is null and revoked_at is null;
  update public.organization_members m set status = 'revoked'
  from public.clients c
  where c.organization_id = p_org and c.id = p_client and c.profile_id = m.profile_id
    and m.organization_id = c.organization_id and m.role = 'client' and m.status = 'active';
  update public.clients set profile_id = null where organization_id = p_org and id = p_client;
end;
$$;

grant execute on function app.default_client_visibility(public.contract_mode) to authenticated, service_role;
revoke execute on function public.save_client(uuid, text, public.person_type, uuid, text, text, text, text)
  from public, anon, authenticated;
grant execute on function public.save_client(uuid, text, public.person_type, uuid, text, text, text, text)
  to authenticated;
revoke execute on function public.set_client_document(uuid, uuid, text),
  public.create_client_invitation(uuid, uuid), public.revoke_client_access(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.set_client_document(uuid, uuid, text),
  public.create_client_invitation(uuid, uuid), public.revoke_client_access(uuid, uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-files', 'org-files', false, 15728640, array['application/pdf'])
on conflict (id) do update set public = false;

create table app.project_pdf_uploads (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null,
  project_id uuid not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  cleanup_claimed_at timestamptz,
  foreign key (organization_id, project_id) references public.projects(organization_id, id)
);
alter table app.project_pdf_uploads enable row level security;
revoke all on app.project_pdf_uploads from public, anon, authenticated;
create index project_pdf_uploads_actor_idx on app.project_pdf_uploads (created_by, created_at);
create index project_pdf_uploads_org_idx on app.project_pdf_uploads (organization_id, created_at);

create function public.reserve_project_pdf(p_actor uuid, p_org uuid, p_project uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare reserved uuid;
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  if not app.can_manage_projects(p_org) or not exists (
    select 1 from public.projects where organization_id = p_org and id = p_project
  ) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('project-pdf:org:' || p_org, 0));
  perform pg_advisory_xact_lock(hashtextextended('project-pdf:actor:' || p_actor, 0));
  -- Serializa a reserva com a suspensão da empresa e o arquivamento.
  perform 1 from public.organizations where id = p_org and suspended_at is null for share;
  if not found then raise exception 'Obra indisponível para envio' using errcode = '42501'; end if;
  perform 1 from public.organizations where id = p_org and archived_at is null;
  if not found then raise exception 'Organização arquivada' using errcode = '23514'; end if;
  perform 1 from public.projects where organization_id = p_org and id = p_project
    and archived_at is null and status <> 'archived' for share;
  if not found then raise exception 'Obra arquivada' using errcode = '23514'; end if;
  if not app.can_manage_projects(p_org) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  if (select count(*) from app.project_pdf_uploads where created_by = p_actor and created_at > now() - interval '1 hour') >= 60
    or (select count(*) from app.project_pdf_uploads where organization_id = p_org and created_at > now() - interval '1 hour') >= 180 then
    raise exception 'Limite de envios atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  insert into app.project_pdf_uploads (organization_id, project_id, created_by)
    values (p_org, p_project, p_actor) returning id into reserved;
  return reserved;
end;
$$;

create function public.expired_project_pdf_uploads()
returns table (id uuid, object_key text, has_attachment boolean)
language plpgsql security definer set search_path = '' as $$
declare claimed_ids uuid[];
begin
  with candidates as (
    select u.id from app.project_pdf_uploads u
    where u.created_at < now() - interval '7 days'
      and (u.cleanup_claimed_at is null or u.cleanup_claimed_at < now() - interval '15 minutes')
    order by u.created_at limit 200 for update skip locked
  ), claimed as (
    update app.project_pdf_uploads u set cleanup_claimed_at = now()
    from candidates c where c.id = u.id returning u.id
  )
  select array_agg(claimed.id) into claimed_ids from claimed;

  -- Leia os anexos após adquirir a reserva, com o estado confirmado mais recente.
  return query
    select u.id, 'org/' || u.organization_id || '/project/' || u.project_id || '/' || u.id || '/display',
      exists (select 1 from public.attachments a where a.id = u.id)
    from app.project_pdf_uploads u where u.id = any(claimed_ids);
end;
$$;

create function public.clear_expired_project_pdf_upload(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from app.project_pdf_uploads where id = p_id and cleanup_claimed_at is not null;
$$;

revoke execute on function public.reserve_project_pdf(uuid, uuid, uuid),
  public.expired_project_pdf_uploads(), public.clear_expired_project_pdf_upload(uuid) from public, anon, authenticated;
grant execute on function public.reserve_project_pdf(uuid, uuid, uuid),
  public.expired_project_pdf_uploads(), public.clear_expired_project_pdf_upload(uuid) to service_role;

-- Somente a função de servidor escreve no bucket. Ela valida e calcula o hash dos bytes.
-- O banco confirma novamente o papel, vínculo e objeto antes de publicar a versão.
create function public.record_project_pdf(
  p_actor uuid, p_org uuid, p_project uuid, p_attachment uuid, p_size bigint, p_hash text,
  p_document uuid, p_title text, p_category public.document_category, p_visible boolean, p_notes text,
  p_require_internal boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  target public.documents;
  next_version int;
  result uuid;
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  if not app.can_manage_projects(p_org) then
    raise exception 'Sem permissão para enviar documentos' using errcode = '42501';
  end if;
  perform 1 from public.organizations where id = p_org and suspended_at is null for share;
  if not found then raise exception 'Sem permissão para enviar documentos' using errcode = '42501'; end if;
  perform 1 from public.organizations where id = p_org and archived_at is null;
  if not found then raise exception 'Organização arquivada' using errcode = '23514'; end if;
  perform 1 from public.projects where organization_id = p_org and id = p_project
    and archived_at is null and status <> 'archived' for share;
  if not found then raise exception 'Obra arquivada' using errcode = '23514'; end if;
  perform 1 from app.project_pdf_uploads where id = p_attachment and organization_id = p_org
    and project_id = p_project and created_by = p_actor
    and cleanup_claimed_at is null and created_at >= clock_timestamp() - interval '7 days' for update;
  if not found then raise exception 'Reserva de envio indisponível' using errcode = '42501'; end if;
  if p_require_internal and p_visible then
    raise exception 'O PDF deve ser registrado como documento interno' using errcode = '23514';
  end if;

  if not exists (
    select 1 from storage.objects
    where bucket_id = 'org-files' and name = 'org/' || p_org || '/project/' || p_project || '/' || p_attachment || '/display'
  ) then
    raise exception 'Arquivo pendente de envio' using errcode = '23514';
  end if;

  if p_document is null then
    insert into public.documents (organization_id, project_id, title, category)
    values (p_org, p_project, p_title, p_category)
    returning * into target;
  else
    select * into target from public.documents where organization_id = p_org and project_id = p_project
      and id = p_document and archived_at is null for update;
    if not found then raise exception 'Documento indisponível' using errcode = '42501'; end if;
    if p_require_internal and target.visible_to_client then
      raise exception 'O documento foi publicado. Atualize a tela antes de substituir o PDF' using errcode = '23514';
    end if;
  end if;

  if not app.can_manage_projects(p_org) then
    raise exception 'Sem permissão para enviar documentos' using errcode = '42501';
  end if;
  insert into public.attachments (
    id, organization_id, project_id, size_bytes, sha256_original, sha256_stored, upload_status, uploaded_at
  ) values (p_attachment, p_org, p_project, p_size, p_hash, p_hash, 'complete', now());

  select coalesce(max(v.version), 0) + 1 into next_version
  from public.document_versions v where v.organization_id = p_org and v.project_id = p_project and v.document_id = target.id;

  insert into public.document_versions (organization_id, project_id, document_id, version, attachment_id, notes)
  values (p_org, p_project, target.id, next_version, p_attachment, p_notes) returning id into result;
  if p_visible then
    perform public.set_project_document_publication(target.id, result);
  end if;
  return result;
end;
$$;
revoke execute on function public.record_project_pdf(uuid, uuid, uuid, uuid, bigint, text, uuid, text, public.document_category, boolean, text, boolean)
  from public, anon, authenticated;
grant execute on function public.record_project_pdf(uuid, uuid, uuid, uuid, bigint, text, uuid, text, public.document_category, boolean, text, boolean)
  to service_role;
