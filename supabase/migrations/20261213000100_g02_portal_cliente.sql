-- Brief G-02 (Fase B) — Portal do cliente (leitura isolada e linha do tempo publicada).
-- Modelo de domínio §2 (project_updates) e §3 regra 5 (visibilidade do cliente).
--
-- O que esta migração adiciona (sem alterar migrações já mergeadas):
-- 1. Tabela public.project_updates (linha do tempo curada para o cliente), com RLS + FORCE RLS,
--    auditoria append-only e políticas de escrita apenas para admin/engenheiro (cliente não lê a tabela
--    diretamente; lê apenas publicações via RPC SECURITY DEFINER).
-- 2. RPCs SECURITY DEFINER (set search_path = '') específicas do portal do cliente:
--    - public.portal_list_projects()
--    - public.portal_get_project(p_project uuid)
--    - public.portal_list_project_photos(p_project uuid, p_hidden_only boolean, p_group_id uuid, p_node_id uuid, p_limit int, p_offset int)
--    - public.portal_list_project_updates(p_project uuid, p_type public.project_update_type, p_limit int, p_offset int)
--    - public.portal_list_project_documents(p_project uuid)
--    Todas verificam app.can_access_portal_project (vínculo ativo do cliente + obra não arquivada + empresa ativa/não suspensa),
--    nunca expõem cálculo ao vivo de progresso (somente último progress_snapshots com published = true),
--    nunca expõem original_key, GPS, pesos internos, rascunhos ou colunas internas da obra, e devolvem 0 linhas
--    tanto para obra de outro cliente quanto para ID inexistente (sem revelar existência).
--
-- Reversão (base vazia ou cópia descartável):
--   drop function if exists
--     public.portal_list_project_documents(uuid),
--     public.portal_list_project_updates(uuid, public.project_update_type, integer, integer),
--     public.portal_list_project_photos(uuid, boolean, uuid, uuid, integer, integer),
--     public.portal_get_project(uuid),
--     public.portal_list_projects();
--   drop function if exists
--     app.can_access_portal_project(uuid, uuid),
--     app.portal_address_summary(jsonb);
--   drop table if exists public.project_updates;
--   drop type if exists public.project_update_type;

-- ---------------------------------------------------------------------------------------------------------------
-- Linha do tempo publicada ao cliente (project_updates — modelo de domínio §2)
-- ---------------------------------------------------------------------------------------------------------------
create type public.project_update_type as enum (
  'milestone', 'progress', 'photos', 'validation', 'issue', 'document', 'schedule', 'report', 'delivery'
);

create table public.project_updates (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  type public.project_update_type not null,
  title text not null check (length(trim(title)) between 1 and 240),
  body text not null check (length(trim(body)) between 1 and 8000),
  published_at timestamptz,
  author_id uuid not null default auth.uid() references auth.users(id),
  wbs_node_id uuid,
  archived_at timestamptz,
  unique (organization_id, project_id, id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  foreign key (organization_id, project_id, wbs_node_id) references public.wbs_nodes(organization_id, project_id, id)
);

create index project_updates_project_idx
  on public.project_updates (organization_id, project_id, published_at desc nulls last, id desc);

alter table public.project_updates enable row level security;
alter table public.project_updates force row level security;

revoke all on public.project_updates from public, anon, authenticated;
grant select on public.project_updates to authenticated;
grant insert (id, organization_id, project_id, type, title, body, published_at, author_id, wbs_node_id)
  on public.project_updates to authenticated;
grant update (type, title, body, published_at, wbs_node_id, archived_at)
  on public.project_updates to authenticated;

create trigger audit after insert or update or delete on public.project_updates
  for each row execute function app.audit();
create trigger forbid_org_change before update on public.project_updates
  for each row execute function app.forbid_org_change();
create trigger set_updated_at before update on public.project_updates
  for each row execute function app.set_updated_at();

-- Cliente não lê a tabela diretamente (onde há rascunhos); consome apenas public.portal_list_project_updates.
create policy project_updates_select on public.project_updates for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy project_updates_insert on public.project_updates for insert to authenticated
  with check (
    app.can_manage_projects(organization_id)
    and created_by = auth.uid()
    and author_id = auth.uid()
    and app.project_open_for_wbs(organization_id, project_id)
  );
create policy project_updates_update on public.project_updates for update to authenticated
  using (app.can_manage_projects(organization_id))
  with check (
    app.can_manage_projects(organization_id)
    and app.project_open_for_wbs(organization_id, project_id)
  );

-- ---------------------------------------------------------------------------------------------------------------
-- Helpers internos do portal (schema app, não executáveis diretamente por authenticated/anon)
-- ---------------------------------------------------------------------------------------------------------------
create function app.portal_address_summary(p_address jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when p_address is null or jsonb_typeof(p_address) <> 'object' then null
    else coalesce(
      nullif(trim(p_address ->> 'text'), ''),
      nullif(
        concat_ws(
          ' · ',
          nullif(trim(p_address ->> 'neighborhood'), ''),
          nullif(
            concat_ws(
              '/',
              nullif(trim(p_address ->> 'city'), ''),
              nullif(trim(p_address ->> 'state'), '')
            ),
            ''
          )
        ),
        ''
      )
    )
  end;
$$;

-- Acesso efetivo do cliente ao portal: vínculo ativo do cliente na obra + empresa ativa e não suspensa.
create function app.can_access_portal_project(p_org uuid, p_project uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.can_read_project_client(p_org, p_project)
    and exists (
      select 1
      from public.organizations o
      where o.id = p_org
        and o.archived_at is null
        and o.suspended_at is null
    );
$$;

revoke execute on function
  app.portal_address_summary(jsonb),
  app.can_access_portal_project(uuid, uuid)
  from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- RPC 1: Lista de obras vinculadas ao cliente autenticado (somente campos seguros e último snapshot publicado)
-- ---------------------------------------------------------------------------------------------------------------
create function public.portal_list_projects()
returns table (
  project_id uuid,
  organization_id uuid,
  organization_name text,
  organization_brand_color text,
  organization_logo_path text,
  client_name text,
  project_name text,
  status public.project_status,
  address_summary text,
  planned_start date,
  planned_end date,
  actual_start date,
  handover_on date,
  warranty_until date,
  published_physical numeric,
  published_validated numeric,
  published_at timestamptz,
  last_update_title text,
  last_update_published_at timestamptz,
  cover_photo_id uuid
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    p.id as project_id,
    p.organization_id,
    o.name as organization_name,
    o.brand_color as organization_brand_color,
    o.logo_path as organization_logo_path,
    c.name as client_name,
    p.name as project_name,
    p.status,
    app.portal_address_summary(p.address) as address_summary,
    p.planned_start,
    p.planned_end,
    p.actual_start,
    p.handover_on,
    p.warranty_until,
    ps.physical_percent as published_physical,
    ps.validated_percent as published_validated,
    ps.published_at,
    lu.title as last_update_title,
    lu.published_at as last_update_published_at,
    cp.attachment_id as cover_photo_id
  from public.clients c
  join public.project_clients pc
    on pc.organization_id = c.organization_id
   and pc.client_id = c.id
   and pc.archived_at is null
  join public.projects p
    on p.organization_id = pc.organization_id
   and p.id = pc.project_id
  join public.organizations o
    on o.id = p.organization_id
  left join lateral (
    select s.physical_percent, s.validated_percent, s.published_at
    from public.progress_snapshots s
    where s.organization_id = p.organization_id
      and s.project_id = p.id
      and s.published
    order by s.taken_at desc, s.id desc
    limit 1
  ) ps on true
  left join lateral (
    select u.title, u.published_at
    from public.project_updates u
    where u.organization_id = p.organization_id
      and u.project_id = p.id
      and u.published_at is not null
      and u.published_at <= now()
      and u.archived_at is null
    order by u.published_at desc, u.id desc
    limit 1
  ) lu on true
  left join lateral (
    select a.id as attachment_id
    from public.attachments a
    where a.organization_id = p.organization_id
      and a.project_id = p.id
      and a.kind::text = 'photo'
      and a.upload_status = 'complete'
      and a.visible_to_client
      and exists (
        select 1
        from public.attachment_links l
        where l.organization_id = a.organization_id
          and l.project_id = a.project_id
          and l.attachment_id = a.id
          and l.target_type = 'wbs_node'
          and app.wbs_node_client_visible(a.organization_id, a.project_id, l.target_id)
      )
    order by coalesce(a.captured_at, a.uploaded_at) desc, a.id desc
    limit 1
  ) cp on true
  where c.profile_id = auth.uid()
    and c.archived_at is null
    and app.can_access_portal_project(p.organization_id, p.id)
  order by
    case when p.status in ('completed', 'in_warranty', 'cancelled') then 1 else 0 end,
    coalesce(lu.published_at, ps.published_at, p.updated_at) desc,
    p.name asc;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- RPC 2: Detalhes de uma obra no portal + último progress_snapshot publicado (nunca cálculo ao vivo)
-- Devolve 0 linhas se a obra não existe, pertence a outra empresa ou a outro cliente (sem revelar existência).
-- ---------------------------------------------------------------------------------------------------------------
create function public.portal_get_project(p_project uuid)
returns table (
  project_id uuid,
  organization_id uuid,
  organization_name text,
  organization_brand_color text,
  organization_logo_path text,
  client_name text,
  project_name text,
  description text,
  status public.project_status,
  address_summary text,
  planned_start date,
  planned_end date,
  actual_start date,
  actual_end date,
  handover_on date,
  warranty_until date,
  technical_responsible text,
  cover_photo_id uuid,
  published_snapshot jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_snap public.progress_snapshots;
  v_snapshot jsonb := null;
begin
  select p.organization_id
    into v_org
  from public.projects p
  where p.id = p_project
    and app.can_access_portal_project(p.organization_id, p.id);

  if not found then
    return;
  end if;

  select s.*
    into v_snap
  from public.progress_snapshots s
  where s.organization_id = v_org
    and s.project_id = p_project
    and s.published
  order by s.taken_at desc, s.id desc
  limit 1;

  if found then
    v_snapshot := jsonb_build_object(
      'taken_at', v_snap.taken_at,
      'published_at', v_snap.published_at,
      'physical', v_snap.physical_percent,
      'validated', v_snap.validated_percent,
      'nodes', coalesce((
        with recursive snap as (
          select (t.e ->> 'id')::uuid as id, (t.e ->> 'parent_id')::uuid as parent_id, t.e, t.o
          from jsonb_array_elements(v_snap.tree) with ordinality as t(e, o)
        ),
        chain as (
          select sn.id as node_id, sn.parent_id as anc from snap sn
          union all
          select c.node_id, sn.parent_id from chain c join snap sn on sn.id = c.anc
        ),
        vis as (
          select
            sn.id,
            sn.parent_id,
            sn.e,
            sn.o,
            n.is_hidden_work,
            n.requires_inspection
          from snap sn
          join public.wbs_nodes n
            on n.organization_id = v_org
           and n.project_id = p_project
           and n.id = sn.id
          where (sn.e ->> 'visible_to_client')::boolean
            and (sn.e ->> 'active')::boolean
            and coalesce(sn.e ->> 'op_status', '') not in ('cancelled', 'not_applicable')
            and n.visible_to_client
            and n.active
            and coalesce(n.op_status::text, '') not in ('cancelled', 'not_applicable')
            and app.wbs_chain_active(v_org, p_project, n.path)
            and not exists (
              select 1
              from chain c
              join snap a on a.id = c.anc
              where c.node_id = sn.id
                and not (a.e ->> 'active')::boolean
            )
        ),
        up as (
          select v.id as node_id, v.parent_id as anc, 1 as depth from vis v
          union all
          select u.node_id, sn.parent_id, u.depth + 1
          from up u
          join snap sn on sn.id = u.anc
          where not exists (select 1 from vis x where x.id = u.anc)
        )
        select jsonb_agg(
          jsonb_build_object(
            'id', v.id,
            'parent_id', (
              select u.anc
              from up u
              join vis a on a.id = u.anc
              where u.node_id = v.id
              order by u.depth asc
              limit 1
            ),
            'kind', v.e ->> 'kind',
            'name', v.e ->> 'name',
            'position', (v.e ->> 'position')::int,
            'op_status', v.e ->> 'op_status',
            'physical', (v.e ->> 'physical')::numeric,
            'validated', (v.e ->> 'validated')::numeric,
            'is_hidden_work', case when v.e ->> 'kind' = 'service' then coalesce(v.is_hidden_work, false) else false end,
            'requires_inspection', case when v.e ->> 'kind' = 'service' then coalesce(v.requires_inspection, false) else false end,
            'photo_count', case
              when v.e ->> 'kind' = 'service' then (
                select count(*)::int
                from public.attachment_links l
                join public.attachments a
                  on a.organization_id = l.organization_id
                 and a.project_id = l.project_id
                 and a.id = l.attachment_id
                where l.organization_id = v_org
                  and l.project_id = p_project
                  and l.target_type = 'wbs_node'
                  and l.target_id = v.id
                  and a.kind::text = 'photo'
                  and a.upload_status = 'complete'
                  and a.visible_to_client
              )
              else 0
            end
          )
          order by v.o
        )
        from vis v
      ), '[]'::jsonb)
    );
  end if;

  return query
  select
    p.id as project_id,
    p.organization_id,
    o.name as organization_name,
    o.brand_color as organization_brand_color,
    o.logo_path as organization_logo_path,
    c.name as client_name,
    p.name as project_name,
    p.description,
    p.status,
    app.portal_address_summary(p.address) as address_summary,
    p.planned_start,
    p.planned_end,
    p.actual_start,
    p.actual_end,
    p.handover_on,
    p.warranty_until,
    rt.label as technical_responsible,
    cp.attachment_id as cover_photo_id,
    v_snapshot as published_snapshot
  from public.projects p
  join public.organizations o on o.id = p.organization_id
  join public.clients c
    on c.organization_id = p.organization_id
   and c.profile_id = auth.uid()
   and c.archived_at is null
  left join lateral (
    select r.professional_name || ' · ' || r.council::text || '/' || r.uf as label
    from public.technical_responsibilities r
    where r.organization_id = p.organization_id
      and r.project_id = p.id
      and r.status = 'active'
    order by
      case when 'execution'::public.technical_activity = any(r.activities) then 0 else 1 end,
      r.registered_on desc,
      r.id desc
    limit 1
  ) rt on true
  left join lateral (
    select a.id as attachment_id
    from public.attachments a
    where a.organization_id = p.organization_id
      and a.project_id = p.id
      and a.kind::text = 'photo'
      and a.upload_status = 'complete'
      and a.visible_to_client
      and exists (
        select 1
        from public.attachment_links l
        where l.organization_id = a.organization_id
          and l.project_id = a.project_id
          and l.attachment_id = a.id
          and l.target_type = 'wbs_node'
          and app.wbs_node_client_visible(a.organization_id, a.project_id, l.target_id)
      )
    order by coalesce(a.captured_at, a.uploaded_at) desc, a.id desc
    limit 1
  ) cp on true
  where p.organization_id = v_org
    and p.id = p_project;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- RPC 3: Galeria de fotos publicadas da obra (paginada, filtro "Serviços ocultos" e por etapa/serviço)
-- Nunca expõe storage_key, original_key, author_id, sha256 nem GPS.
-- ---------------------------------------------------------------------------------------------------------------
create function public.portal_list_project_photos(
  p_project uuid,
  p_hidden_only boolean default false,
  p_group_id uuid default null,
  p_node_id uuid default null,
  p_limit int default 24,
  p_offset int default 0
)
returns table (
  attachment_id uuid,
  wbs_node_id uuid,
  service_name text,
  group_id uuid,
  group_name text,
  captured_at timestamptz,
  uploaded_at timestamptz,
  description text,
  location_text text,
  is_hidden_work boolean,
  width integer,
  height integer,
  total_count bigint,
  hidden_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_limit int := least(greatest(coalesce(p_limit, 24), 1), 60);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
  v_hidden_total bigint := 0;
begin
  select p.organization_id
    into v_org
  from public.projects p
  where p.id = p_project
    and app.can_access_portal_project(p.organization_id, p.id);

  if not found then
    return;
  end if;

  select count(*)
    into v_hidden_total
  from public.attachments a
  join public.attachment_links l
    on l.organization_id = a.organization_id
   and l.project_id = a.project_id
   and l.attachment_id = a.id
   and l.target_type = 'wbs_node'
  join public.wbs_nodes n
    on n.organization_id = l.organization_id
   and n.project_id = l.project_id
   and n.id = l.target_id
  where a.organization_id = v_org
    and a.project_id = p_project
    and a.kind::text = 'photo'
    and a.upload_status = 'complete'
    and a.visible_to_client
    and app.wbs_node_client_visible(v_org, p_project, n.id)
    and (a.is_hidden_work or coalesce(n.is_hidden_work, false));

  return query
  with visible_photos as (
    select
      a.id as photo_id,
      n.id as node_id,
      n.name as node_name,
      grp.id as top_group_id,
      grp.name as top_group_name,
      a.captured_at as photo_captured_at,
      a.uploaded_at as photo_uploaded_at,
      a.description as photo_description,
      a.location_text as photo_location_text,
      (a.is_hidden_work or coalesce(n.is_hidden_work, false)) as photo_hidden_work,
      a.width as photo_width,
      a.height as photo_height
    from public.attachments a
    join public.attachment_links l
      on l.organization_id = a.organization_id
     and l.project_id = a.project_id
     and l.attachment_id = a.id
     and l.target_type = 'wbs_node'
    join public.wbs_nodes n
      on n.organization_id = l.organization_id
     and n.project_id = l.project_id
     and n.id = l.target_id
    left join lateral (
      select g.id, g.name
      from public.wbs_nodes g
      where g.organization_id = v_org
        and g.project_id = p_project
        and g.kind = 'group'
        and g.visible_to_client
        and g.active
        and g.path operator(extensions.@>) n.path
        and app.wbs_chain_active(v_org, p_project, g.path)
      order by extensions.nlevel(g.path) asc
      limit 1
    ) grp on true
    where a.organization_id = v_org
      and a.project_id = p_project
      and a.kind::text = 'photo'
      and a.upload_status = 'complete'
      and a.visible_to_client
      and app.wbs_node_client_visible(v_org, p_project, n.id)
      and (not coalesce(p_hidden_only, false) or a.is_hidden_work or coalesce(n.is_hidden_work, false))
      and (p_node_id is null or n.id = p_node_id)
      and (
        p_group_id is null
        or exists (
          select 1
          from public.wbs_nodes fg
          where fg.organization_id = v_org
            and fg.project_id = p_project
            and fg.id = p_group_id
            and fg.path operator(extensions.@>) n.path
            and app.wbs_node_client_visible(v_org, p_project, fg.id)
        )
      )
  )
  select
    vp.photo_id as attachment_id,
    vp.node_id as wbs_node_id,
    vp.node_name as service_name,
    vp.top_group_id as group_id,
    vp.top_group_name as group_name,
    vp.photo_captured_at as captured_at,
    vp.photo_uploaded_at as uploaded_at,
    vp.photo_description as description,
    vp.photo_location_text as location_text,
    vp.photo_hidden_work as is_hidden_work,
    vp.photo_width as width,
    vp.photo_height as height,
    count(*) over() as total_count,
    v_hidden_total as hidden_count
  from visible_photos vp
  order by coalesce(vp.photo_captured_at, vp.photo_uploaded_at) desc, vp.photo_id desc
  limit v_limit
  offset v_offset;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- RPC 4: Linha do tempo publicada da obra (somente published_at <= now() e não arquivadas)
-- ---------------------------------------------------------------------------------------------------------------
create function public.portal_list_project_updates(
  p_project uuid,
  p_type public.project_update_type default null,
  p_limit int default 15,
  p_offset int default 0
)
returns table (
  id uuid,
  type public.project_update_type,
  title text,
  body text,
  published_at timestamptz,
  author_name text,
  wbs_node_id uuid,
  wbs_node_name text,
  total_count bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_limit int := least(greatest(coalesce(p_limit, 15), 1), 50);
  v_offset int := greatest(coalesce(p_offset, 0), 0);
begin
  select p.organization_id
    into v_org
  from public.projects p
  where p.id = p_project
    and app.can_access_portal_project(p.organization_id, p.id);

  if not found then
    return;
  end if;

  return query
  select
    u.id,
    u.type,
    u.title,
    u.body,
    u.published_at,
    nullif(trim(pr.full_name), '') as author_name,
    case when n.id is not null then n.id end as wbs_node_id,
    case when n.id is not null then n.name end as wbs_node_name,
    count(*) over() as total_count
  from public.project_updates u
  left join public.profiles pr on pr.id = u.author_id
  left join public.wbs_nodes n
    on n.organization_id = u.organization_id
   and n.project_id = u.project_id
   and n.id = u.wbs_node_id
   and app.wbs_node_client_visible(u.organization_id, u.project_id, n.id)
  where u.organization_id = v_org
    and u.project_id = p_project
    and u.published_at is not null
    and u.published_at <= now()
    and u.archived_at is null
    and (p_type is null or u.type = p_type)
  order by u.published_at desc, u.id desc
  limit v_limit
  offset v_offset;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- RPC 5: Documentos publicados da obra para o cliente (reutiliza list_published_project_documents com guarda de org ativa)
-- ---------------------------------------------------------------------------------------------------------------
create function public.portal_list_project_documents(p_project uuid)
returns table (
  document_id uuid,
  title text,
  category public.document_category,
  version_id uuid,
  version int,
  attachment_id uuid,
  published_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  select p.organization_id
    into v_org
  from public.projects p
  where p.id = p_project
    and app.can_access_portal_project(p.organization_id, p.id);

  if not found then
    return;
  end if;

  return query
  select d.document_id, d.title, d.category, d.version_id, d.version, d.attachment_id, d.published_at
  from public.list_published_project_documents(v_org, p_project) d;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Privilégios explícitos (sentinela RLS: anon e PUBLIC sem acesso)
-- ---------------------------------------------------------------------------------------------------------------
do $$
declare f text;
begin
  foreach f in array array[
    'public.portal_list_projects()',
    'public.portal_get_project(uuid)',
    'public.portal_list_project_photos(uuid, boolean, uuid, uuid, integer, integer)',
    'public.portal_list_project_updates(uuid, public.project_update_type, integer, integer)',
    'public.portal_list_project_documents(uuid)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
