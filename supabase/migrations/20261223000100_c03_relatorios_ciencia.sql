-- C-03. Reversão e implantação em docs/delegacao/C-03-execucao.md.
create table public.report_snapshots (
  id uuid primary key,
  organization_id uuid not null,
  project_id uuid not null,
  kind text not null check (kind in ('progress_weekly', 'progress_monthly', 'photo')),
  period_start date not null,
  period_end date not null,
  data jsonb not null,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  pdf_sha256 text check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  pdf_size_bytes bigint check (pdf_size_bytes between 5 and 15728640),
  publish_to_client boolean not null,
  generated_at timestamptz,
  -- Retirada do portal (publicado por engano): o registro e a ciência ficam; cliente e links deixam de ver.
  withdrawn_at timestamptz,
  withdrawn_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  unique (organization_id, project_id, id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  check (period_end >= period_start),
  check ((withdrawn_at is null) = (withdrawn_by is null) and (withdrawn_at is null or pdf_sha256 is not null)),
  check ((pdf_sha256 is null) = (generated_at is null) and (pdf_sha256 is null) = (pdf_size_bytes is null))
);
create index report_snapshots_project_idx on public.report_snapshots (organization_id, project_id, created_at desc);

create table app.report_pdf_leases (
  report_id uuid primary key references public.report_snapshots(id),
  token uuid not null,
  expires_at timestamptz not null
);

create table public.shared_links (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null,
  project_id uuid not null,
  report_snapshot_id uuid not null,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  access_count bigint not null default 0 check (access_count >= 0),
  window_started_at timestamptz not null default now(),
  window_count integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  foreign key (organization_id, project_id, report_snapshot_id)
    references public.report_snapshots(organization_id, project_id, id)
);
create index shared_links_report_idx on public.shared_links (organization_id, project_id, report_snapshot_id);

create table public.customer_acknowledgments (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null,
  project_id uuid not null,
  client_id uuid not null,
  profile_id uuid not null references auth.users(id),
  report_snapshot_id uuid,
  project_update_id uuid,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  content_version text not null,
  acknowledged_at timestamptz not null default now(),
  ip inet,
  user_agent text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  foreign key (organization_id, project_id, client_id)
    references public.project_clients(organization_id, project_id, client_id),
  foreign key (organization_id, project_id, report_snapshot_id)
    references public.report_snapshots(organization_id, project_id, id),
  foreign key (organization_id, project_id, project_update_id)
    references public.project_updates(organization_id, project_id, id),
  check (num_nonnulls(report_snapshot_id, project_update_id) = 1),
  unique nulls not distinct (profile_id, report_snapshot_id, project_update_id, content_hash, content_version)
);
create index customer_acknowledgments_project_idx
  on public.customer_acknowledgments (organization_id, project_id, acknowledged_at desc);

do $$
declare relation regclass;
begin
  foreach relation in array array['public.report_snapshots'::regclass, 'public.shared_links'::regclass,
    'public.customer_acknowledgments'::regclass, 'app.report_pdf_leases'::regclass] loop
    execute format('alter table %s enable row level security', relation);
    execute format('alter table %s force row level security', relation);
    execute format('revoke all on %s from public, anon, authenticated, service_role', relation);
    execute format('create trigger immutable_truncate before truncate on %s
      for each statement execute function app.prevent_change()', relation);
  end loop;
end;
$$;

grant select (id, organization_id, project_id, kind, period_start, period_end, pdf_sha256, publish_to_client,
  generated_at, withdrawn_at, created_at) on public.report_snapshots to authenticated;
grant select (id, organization_id, project_id, report_snapshot_id, expires_at, revoked_at, access_count,
  created_at) on public.shared_links to authenticated;
grant select (id, organization_id, project_id, client_id, profile_id, report_snapshot_id, project_update_id,
  content_hash, content_version, acknowledged_at) on public.customer_acknowledgments to authenticated;
create policy report_snapshots_internal_read on public.report_snapshots for select to authenticated
  using (pdf_sha256 is not null and app.can_read_project_internal(organization_id, project_id));
create policy shared_links_managers_read on public.shared_links for select to authenticated
  using (app.can_manage_projects(organization_id));
create policy customer_acknowledgments_admin_read on public.customer_acknowledgments for select to authenticated
  using (app.has_role(organization_id, array['admin']::public.member_role[]));

create function app.c03_guard_snapshot()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Só duas mudanças: finalizar o PDF (uma vez) e retirar do portal (uma vez, depois de finalizado).
  if tg_op = 'UPDATE' and old.pdf_sha256 is null and new.pdf_sha256 is not null and
    (to_jsonb(old) - array['pdf_sha256','pdf_size_bytes','generated_at','updated_at']) is not distinct from
    (to_jsonb(new) - array['pdf_sha256','pdf_size_bytes','generated_at','updated_at']) then
    return new;
  end if;
  if tg_op = 'UPDATE' and old.pdf_sha256 is not null and old.withdrawn_at is null and new.withdrawn_at is not null and
    (to_jsonb(old) - array['withdrawn_at','withdrawn_by','updated_at']) is not distinct from
    (to_jsonb(new) - array['withdrawn_at','withdrawn_by','updated_at']) then
    return new;
  end if;
  raise exception 'Snapshot de relatório imutável' using errcode = '42501';
end;
$$;
create trigger guard_snapshot before update or delete on public.report_snapshots
  for each row execute function app.c03_guard_snapshot();
create trigger immutable before update or delete on public.customer_acknowledgments
  for each row execute function app.prevent_change();
-- Link: só revogar (uma vez) e contar acessos. Validade, hash e relatório não mudam; link não é apagado.
create function app.c03_guard_link()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE'
    and (old.revoked_at is null or new.revoked_at is not distinct from old.revoked_at)
    and (to_jsonb(old) - array['revoked_at','access_count','window_started_at','window_count','updated_at'])
      is not distinct from
      (to_jsonb(new) - array['revoked_at','access_count','window_started_at','window_count','updated_at']) then
    return new;
  end if;
  raise exception 'Link de relatório imutável' using errcode = '42501';
end;
$$;
create trigger guard_link before update or delete on public.shared_links
  for each row execute function app.c03_guard_link();
-- A trilha da ciência preserva os metadados na tabela restrita, sem duplicar IP e user-agent no log.
create function app.c03_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'shared_links' and tg_op = 'UPDATE'
    and (to_jsonb(new)->'revoked_at') is not distinct from (to_jsonb(old)->'revoked_at') then
    return new;
  end if;
  insert into public.audit_logs (organization_id, actor_id, table_name, row_id, action, old_data, new_data)
  values (new.organization_id, auth.uid(), tg_table_name, new.id::text, tg_op,
    case when tg_op = 'UPDATE' then to_jsonb(old) - array['token_hash','data','ip','user_agent'] end,
    to_jsonb(new) - array['token_hash','data','ip','user_agent']);
  return new;
end;
$$;
create trigger audit after insert or update on public.report_snapshots for each row execute function app.c03_audit();
create trigger audit after insert or update on public.shared_links for each row execute function app.c03_audit();
create trigger audit after insert on public.customer_acknowledgments for each row execute function app.c03_audit();

create function app.c03_active_project(p_org uuid, p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.projects p join public.organizations o on o.id = p.organization_id
    where p.organization_id = p_org and p.id = p_project
      and p.archived_at is null and p.status <> 'archived'
      and o.archived_at is null and o.suspended_at is null
  )
$$;

create function app.c03_assert_manager(p_org uuid, p_project uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_manage_projects(p_org) or not app.c03_active_project(p_org, p_project) then
    raise exception 'Relatório indisponível' using errcode = '42501';
  end if;
end;
$$;

create function app.c03_set_actor(p_actor uuid)
returns void language plpgsql set search_path = '' as $$
begin
  if p_actor is null then raise exception 'Usuário inválido' using errcode = '42501'; end if;
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
end;
$$;

create function app.c03_report_key(p_org uuid, p_project uuid, p_report uuid)
returns text language sql immutable set search_path = '' as $$
  select 'org/' || p_org || '/project/' || p_project || '/reports/' || p_report || '/display'
$$;

create function app.c03_report_source(p_org uuid, p_project uuid, p_kind text, p_from date, p_to date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'version', 1, 'kind', p_kind, 'from', p_from, 'to', p_to,
    'company', o.name, 'color', o.brand_color,
    'logo', (select jsonb_build_object('key', logo.name, 'mime', logo.metadata->>'mimetype',
      'etag', logo.metadata->>'eTag')
      from storage.objects logo where logo.bucket_id = 'org-files'
        and logo.name = coalesce(o.settings->>'report_logo_key', o.logo_path)
        and logo.name ~ ('^org/' || p_org || '/branding/[a-zA-Z0-9_-]+\.(png|jpeg|jpg|webp)$')
        and logo.metadata->>'mimetype' in ('image/jpeg', 'image/png', 'image/webp')
        and logo.metadata->>'eTag' is not null),
    'project', p.name, 'code', p.code,
    'clients', coalesce((select jsonb_agg(c.name order by c.id)
      from public.project_clients pc join public.clients c on c.organization_id = pc.organization_id and c.id = pc.client_id
      where pc.organization_id = p_org and pc.project_id = p_project and pc.archived_at is null and c.archived_at is null), '[]'::jsonb),
    'responsibilities', coalesce((select jsonb_agg(jsonb_build_object('name', t.professional_name, 'type', t.type,
      'number', t.number) order by t.registered_on, t.id)
      from public.technical_responsibilities t where t.organization_id = p_org and t.project_id = p_project
        and t.status::text <> 'cancelled'
        and t.registered_on <= p_to and (t.closed_on is null or t.closed_on >= p_from)), '[]'::jsonb),
    'progress_snapshot_id', s.id, 'progress_at', s.taken_at,
    'physical', s.physical_percent, 'validated', s.validated_percent,
    'weights_defaulted', coalesce(s.weights_defaulted, false),
    'services', coalesce((select jsonb_agg(jsonb_build_object('name', n.value->>'name',
      'stage', case when (parent.value->>'visible_to_client')::boolean and (parent.value->>'active')::boolean
        and app.wbs_node_client_visible(p_org, p_project, (parent.value->>'id')::uuid) then parent.value->>'name' end,
      'status', n.value->>'op_status', 'physical', n.value->'physical', 'validated', n.value->'validated') order by n.ordinality)
      from jsonb_array_elements(s.tree) with ordinality n
      left join jsonb_array_elements(s.tree) parent(value) on parent.value->>'id' = n.value->>'parent_id'
      where n.value->>'kind' = 'service' and (n.value->>'visible_to_client')::boolean
        and (n.value->>'active')::boolean and n.value->>'op_status' not in ('cancelled', 'not_applicable')
        and app.wbs_node_client_visible(p_org, p_project, (n.value->>'id')::uuid)), '[]'::jsonb),
    'photos', coalesce((select jsonb_agg(jsonb_build_object('key', a.storage_key, 'hash', a.sha256_stored,
      'mime', a.mime, 'description', a.description, 'at', coalesce(a.captured_at, a.uploaded_at))
      order by coalesce(a.captured_at, a.uploaded_at), a.id)
      from public.attachments a where a.organization_id = p_org and a.project_id = p_project
        and a.kind = 'photo' and a.upload_status = 'complete' and a.visible_to_client
        and (coalesce(a.captured_at, a.uploaded_at) at time zone 'America/Sao_Paulo')::date between p_from and p_to
        and (not exists (select 1 from public.attachment_links l where l.attachment_id = a.id and l.target_type = 'wbs_node')
          or exists (select 1 from public.attachment_links l where l.attachment_id = a.id and l.target_type = 'wbs_node'
            and app.wbs_node_client_visible(p_org, p_project, l.target_id)))), '[]'::jsonb)
  )
  from public.projects p join public.organizations o on o.id = p.organization_id
  left join lateral (
    select ps.* from public.progress_snapshots ps
    where ps.organization_id = p_org and ps.project_id = p_project and ps.published
      and ps.published_at <= now() and (ps.taken_at at time zone 'America/Sao_Paulo')::date <= p_to
    order by ps.taken_at desc, ps.id desc limit 1
  ) s on true
  where p.organization_id = p_org and p.id = p_project
$$;

create function public.prepare_report_pdf(p_actor uuid, p_org uuid, p_project uuid, p_report uuid,
  p_kind text, p_from date, p_to date, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.report_snapshots; v_source jsonb; v_token uuid;
begin
  perform app.c03_set_actor(p_actor);
  perform app.c03_assert_manager(p_org, p_project);
  if p_report is null or p_kind is null or p_kind not in ('progress_weekly','progress_monthly','photo')
    or p_from is null or p_to is null or p_publish is null or p_to < p_from
    -- Semanal: até 7 dias; mensal e fotográfico: até 31 (sem CASE no fim da linha: a CLI do Supabase corta ali).
    or p_to - p_from > (case when p_kind = 'progress_weekly' then 6 else 30 end)
    or p_to > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Período ou tipo de relatório inválido' using errcode = '23514';
  end if;
  if not exists (select 1 from public.report_snapshots where id = p_report) then
    v_source := app.c03_report_source(p_org, p_project, p_kind, p_from, p_to);
    if jsonb_array_length(v_source->'photos') > 60 then
      raise exception 'Período com mais de 60 fotos. Selecione um intervalo menor.' using errcode = '23514';
    end if;
    insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end,
      data, content_hash, publish_to_client, created_by)
    values (p_report, p_org, p_project, p_kind, p_from, p_to, v_source, app.sha256_jsonb(v_source), p_publish, p_actor)
    on conflict (id) do nothing;
  end if;
  select * into r from public.report_snapshots where id = p_report for update;
  if not found or (r.organization_id, r.project_id, r.kind, r.period_start, r.period_end, r.publish_to_client)
    is distinct from (p_org, p_project, p_kind, p_from, p_to, p_publish) then
    raise exception 'Relatório indisponível' using errcode = '42501';
  end if;
  if r.pdf_sha256 is null then
    insert into app.report_pdf_leases as l (report_id, token, expires_at)
    values (r.id, gen_random_uuid(), clock_timestamp() + interval '2 minutes')
    on conflict (report_id) do update set token = excluded.token, expires_at = excluded.expires_at
    where l.expires_at <= clock_timestamp()
    returning token into v_token;
  end if;
  return jsonb_build_object('id', r.id, 'createdAt', r.created_at, 'leaseToken', v_token,
    'source', case when v_token is not null then r.data end, 'pdfSha256', r.pdf_sha256);
end;
$$;

create function public.finalize_report_pdf(p_actor uuid, p_org uuid, p_project uuid, p_report uuid, p_lease uuid,
  p_size bigint, p_sha256 text)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.report_snapshots; v_now jsonb;
begin
  perform app.c03_set_actor(p_actor);
  perform app.c03_assert_manager(p_org, p_project);
  select * into r from public.report_snapshots
  where id = p_report and organization_id = p_org and project_id = p_project for update;
  if not found then raise exception 'Relatório indisponível' using errcode = '42501'; end if;
  if r.pdf_sha256 is not null then return r.pdf_sha256; end if;
  if not exists (select 1 from app.report_pdf_leases where report_id = p_report and token = p_lease
    and expires_at > clock_timestamp()) then
    raise exception 'Reserva de geração indisponível' using errcode = '42501';
  end if;
  if p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$' or p_size is null or p_size not between 5 and 15728640
    or not exists (select 1 from storage.objects where bucket_id = 'org-files'
      and name = app.c03_report_key(p_org, p_project, p_report)
      and metadata->>'size' = p_size::text and metadata->>'mimetype' = 'application/pdf') then
    raise exception 'PDF indisponível no armazenamento' using errcode = '23514';
  end if;
  -- Fotos são congeladas na preparação: uma foto ocultada ao cliente depois disso não pode ser publicada.
  v_now := app.c03_report_source(p_org, p_project, r.kind, r.period_start, r.period_end)->'photos';
  if exists (select 1 from jsonb_array_elements(r.data->'photos') f
    where not exists (select 1 from jsonb_array_elements(v_now) c where c->>'key' = f->>'key' and c->>'hash' = f->>'hash')) then
    raise exception 'Uma foto deixou de ser visível ao cliente. Gere o relatório de novo.' using errcode = '23514';
  end if;
  update public.report_snapshots set pdf_sha256 = p_sha256, pdf_size_bytes = p_size, generated_at = r.created_at, updated_at = now()
  where id = p_report;
  delete from app.report_pdf_leases where report_id = p_report;
  perform app.chain_append(p_org, 'report_snapshots', p_report, p_sha256);
  return p_sha256;
end;
$$;

create function public.release_report_pdf(p_actor uuid, p_org uuid, p_project uuid, p_report uuid, p_lease uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  perform app.c03_set_actor(p_actor);
  perform app.c03_assert_manager(p_org, p_project);
  perform 1 from public.report_snapshots where id = p_report and organization_id = p_org
    and project_id = p_project and pdf_sha256 is null for update;
  if not found then return false; end if;
  delete from app.report_pdf_leases where report_id = p_report and token = p_lease;
  return found;
end;
$$;

create function app.c03_protect_report_object()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and (new.bucket_id, new.name, new.version, new.metadata)
    is not distinct from (old.bucket_id, old.name, old.version, old.metadata) then return new; end if;
  if old.name ~ '^org/[0-9a-f-]{36}/project/[0-9a-f-]{36}/reports/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/display$' then
    -- Imutável a partir da finalização: antes disso, a retentativa sob reserva pode regravar o arquivo.
    if exists (select 1 from public.report_snapshots r where r.id = split_part(old.name, '/', 6)::uuid
      and r.pdf_sha256 is not null and old.name = app.c03_report_key(r.organization_id, r.project_id, r.id)) then
      raise exception 'Arquivo de relatório imutável' using errcode = '42501';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger protect_c03_report_object before update or delete on storage.objects
  for each row when (old.bucket_id = 'org-files' and split_part(old.name, '/', 5) = 'reports')
  execute function app.c03_protect_report_object();

create function public.get_report_pdf(p_actor uuid, p_report uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare r public.report_snapshots;
begin
  perform app.c03_set_actor(p_actor);
  select * into r from public.report_snapshots where id = p_report and pdf_sha256 is not null;
  if not found or not (
    app.can_read_project_internal(r.organization_id, r.project_id) or
    (r.publish_to_client and r.withdrawn_at is null and app.c03_active_project(r.organization_id, r.project_id)
      and app.can_access_portal_project(r.organization_id, r.project_id))
  ) then raise exception 'Relatório indisponível' using errcode = '42501'; end if;
  return app.c03_report_key(r.organization_id, r.project_id, r.id);
end;
$$;

create function public.create_report_link(p_report uuid, p_days integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.report_snapshots; v_token text; v_id uuid;
begin
  select * into r from public.report_snapshots where id = p_report and pdf_sha256 is not null and publish_to_client
    and withdrawn_at is null;
  if not found then raise exception 'Relatório indisponível' using errcode = '42501'; end if;
  perform app.c03_assert_manager(r.organization_id, r.project_id);
  if p_days is null or p_days not between 1 and 30 then
    raise exception 'Validade deve ser de 1 a 30 dias' using errcode = '23514';
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.shared_links (organization_id, project_id, report_snapshot_id, token_hash, expires_at, created_by)
  values (r.organization_id, r.project_id, r.id, encode(extensions.digest(v_token, 'sha256'), 'hex'),
    now() + make_interval(days => p_days), auth.uid()) returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token);
end;
$$;

create function public.revoke_report_link(p_link uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare l public.shared_links;
begin
  select * into l from public.shared_links where id = p_link;
  if not found or not app.can_manage_projects(l.organization_id) then
    raise exception 'Link indisponível' using errcode = '42501';
  end if;
  update public.shared_links set revoked_at = now(), updated_at = now() where id = p_link and revoked_at is null;
  return true;
end;
$$;

create function public.resolve_report_link(p_token text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare l public.shared_links; v_now timestamptz; v_reset boolean;
begin
  if p_token is null or p_token !~ '^[0-9a-f]{64}$' then return null; end if;
  select * into l from public.shared_links where token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex') for update;
  v_now := clock_timestamp();
  if not found or l.revoked_at is not null or l.expires_at <= v_now
    or not app.c03_active_project(l.organization_id, l.project_id)
    or not exists (select 1 from public.report_snapshots r where r.id = l.report_snapshot_id
      and r.organization_id = l.organization_id and r.project_id = l.project_id
      and r.publish_to_client and r.pdf_sha256 is not null and r.withdrawn_at is null) then return null; end if;
  v_reset := l.window_started_at <= v_now - interval '1 minute';
  if not v_reset and l.window_count >= 30 then return jsonb_build_object('rateLimited', true); end if;
  update public.shared_links set access_count = access_count + 1, updated_at = v_now,
    window_started_at = case when v_reset then v_now else window_started_at end,
    window_count = case when v_reset then 1 else window_count + 1 end
  where id = l.id;
  return jsonb_build_object('key', app.c03_report_key(l.organization_id, l.project_id, l.report_snapshot_id),
    'expiresAt', l.expires_at);
end;
$$;

-- Retira do portal um relatório publicado por engano: cliente e links deixam de ver; registro e ciências ficam.
create function public.withdraw_report(p_report uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare r public.report_snapshots;
begin
  select * into r from public.report_snapshots where id = p_report and pdf_sha256 is not null for update;
  if not found or not app.can_manage_projects(r.organization_id) then
    raise exception 'Relatório indisponível' using errcode = '42501';
  end if;
  if r.withdrawn_at is null then
    update public.report_snapshots set withdrawn_at = now(), withdrawn_by = auth.uid(), updated_at = now()
    where id = p_report;
  end if;
  return true;
end;
$$;

create function app.c03_ack_client(p_org uuid, p_project uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select pc.client_id from public.project_clients pc
  join public.clients c on c.organization_id = pc.organization_id and c.id = pc.client_id
  where pc.organization_id = p_org and pc.project_id = p_project and pc.can_acknowledge
    and pc.archived_at is null and c.archived_at is null and c.profile_id = auth.uid()
    and app.can_access_portal_project(p_org, p_project)
  order by pc.client_id limit 1
$$;

create function public.portal_list_reports(p_project uuid)
returns table (id uuid, kind text, period_start date, period_end date, generated_at timestamptz,
  content_hash text, content_version text, can_acknowledge boolean, acknowledged_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select r.id, r.kind, r.period_start, r.period_end, r.generated_at, r.pdf_sha256, r.data->>'version',
    app.c03_ack_client(r.organization_id, r.project_id) is not null, a.acknowledged_at
  from public.report_snapshots r
  left join public.customer_acknowledgments a on a.report_snapshot_id = r.id and a.profile_id = auth.uid()
  where r.project_id = p_project and r.publish_to_client and r.pdf_sha256 is not null and r.withdrawn_at is null
    and app.c03_active_project(r.organization_id, r.project_id)
    and app.can_access_portal_project(r.organization_id, r.project_id)
  order by r.generated_at desc, r.id desc
$$;

create function app.c03_update_hash(p_update public.project_updates)
returns text language sql stable set search_path = '' as $$
  select app.sha256_jsonb(jsonb_build_object('id', p_update.id, 'title', p_update.title,
    'body', p_update.body, 'type', p_update.type, 'published_at', extract(epoch from p_update.published_at)))
$$;

create function public.portal_update_ack_state(p_project uuid, p_update uuid, p_title text, p_body text,
  p_type text, p_published_at timestamptz)
returns table (content_hash text, content_version text, can_acknowledge boolean, acknowledged_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select h.hash, extract(epoch from u.updated_at)::text, app.c03_ack_client(u.organization_id, u.project_id) is not null, a.acknowledged_at
  from public.project_updates u cross join lateral (select app.c03_update_hash(u) as hash) h
  left join public.customer_acknowledgments a on a.project_update_id = u.id and a.profile_id = auth.uid()
    and a.content_hash = h.hash and a.content_version = extract(epoch from u.updated_at)::text
  where u.id = p_update and u.project_id = p_project and u.archived_at is null and u.published_at <= now()
    and (u.title, u.body, u.type::text, date_trunc('milliseconds', u.published_at))
      = (p_title, p_body, p_type, date_trunc('milliseconds', p_published_at))
    and app.can_access_portal_project(u.organization_id, u.project_id)
$$;

create function public.portal_acknowledge(p_project uuid, p_target_type text, p_target uuid,
  p_content_hash text, p_content_version text)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  r public.report_snapshots; u public.project_updates; v_org uuid; v_client uuid; v_hash text; v_version text;
  v_report uuid; v_update uuid; v_at timestamptz; v_id uuid;
begin
  if p_target_type = 'report_snapshot' then
    select * into r from public.report_snapshots where id = p_target and project_id = p_project
      and publish_to_client and pdf_sha256 is not null and withdrawn_at is null;
    v_org := r.organization_id; v_hash := r.pdf_sha256; v_version := r.data->>'version'; v_report := r.id;
  elsif p_target_type = 'project_update' then
    select * into u from public.project_updates where id = p_target and project_id = p_project
      and archived_at is null and published_at <= now() for share;
    v_org := u.organization_id; v_hash := app.c03_update_hash(u); v_version := extract(epoch from u.updated_at)::text; v_update := u.id;
  end if;
  v_client := case when app.c03_active_project(v_org, p_project) then app.c03_ack_client(v_org, p_project) end;
  if v_client is null then raise exception 'Ciência indisponível' using errcode = '42501'; end if;
  -- Trava depois da checagem de permissão: a retirada espera a ciência (ou a ciência vê a retirada).
  if v_report is not null then
    perform 1 from public.report_snapshots where id = v_report and withdrawn_at is null for update;
    if not found then raise exception 'Ciência indisponível' using errcode = '42501'; end if;
  end if;
  if v_hash is distinct from p_content_hash or v_version is distinct from p_content_version then
    raise exception 'O conteúdo foi atualizado. Reabra antes de registrar ciência.' using errcode = '40001';
  end if;
  insert into public.customer_acknowledgments (organization_id, project_id, client_id, profile_id,
    report_snapshot_id, project_update_id, content_hash, content_version, ip, user_agent, created_by)
  values (v_org, p_project, v_client, auth.uid(), v_report, v_update, v_hash, v_version,
    app.request_ip(), app.request_user_agent(), auth.uid())
  on conflict do nothing returning id, acknowledged_at into v_id, v_at;
  if v_id is not null then
    perform app.chain_append(v_org, 'customer_acknowledgments', v_id, v_hash);
  else
    select a.acknowledged_at into v_at from public.customer_acknowledgments a where a.profile_id = auth.uid()
      and a.report_snapshot_id is not distinct from v_report and a.project_update_id is not distinct from v_update
      and a.content_hash = v_hash and a.content_version = v_version;
  end if;
  return v_at;
end;
$$;

revoke execute on function app.c03_guard_snapshot(), app.c03_audit(), app.c03_active_project(uuid,uuid),
  app.c03_assert_manager(uuid,uuid), app.c03_set_actor(uuid), app.c03_report_key(uuid,uuid,uuid),
  app.c03_report_source(uuid,uuid,text,date,date), app.c03_protect_report_object(), app.c03_ack_client(uuid,uuid),
  app.c03_update_hash(public.project_updates) from public, anon, authenticated, service_role;
revoke execute on function public.prepare_report_pdf(uuid,uuid,uuid,uuid,text,date,date,boolean),
  public.finalize_report_pdf(uuid,uuid,uuid,uuid,uuid,bigint,text),
  public.release_report_pdf(uuid,uuid,uuid,uuid,uuid), public.get_report_pdf(uuid,uuid),
  public.resolve_report_link(text) from public, anon, authenticated;
grant execute on function public.prepare_report_pdf(uuid,uuid,uuid,uuid,text,date,date,boolean),
  public.finalize_report_pdf(uuid,uuid,uuid,uuid,uuid,bigint,text),
  public.release_report_pdf(uuid,uuid,uuid,uuid,uuid), public.get_report_pdf(uuid,uuid),
  public.resolve_report_link(text) to service_role;
revoke execute on function public.withdraw_report(uuid) from public, anon, service_role;
grant execute on function public.withdraw_report(uuid) to authenticated;
revoke execute on function app.c03_guard_link() from public, anon, authenticated, service_role;
revoke execute on function public.create_report_link(uuid,integer), public.revoke_report_link(uuid),
  public.portal_list_reports(uuid), public.portal_update_ack_state(uuid,uuid,text,text,text,timestamptz),
  public.portal_acknowledge(uuid,text,uuid,text,text) from public, anon, service_role;
grant execute on function public.create_report_link(uuid,integer), public.revoke_report_link(uuid),
  public.portal_list_reports(uuid), public.portal_update_ack_state(uuid,uuid,text,text,text,timestamptz),
  public.portal_acknowledge(uuid,text,uuid,text,text) to authenticated;
