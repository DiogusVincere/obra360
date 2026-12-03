-- Módulo 3 — EAP e progresso (US-09 parcial, US-10, US-12, US-13, US-14). ADR-0002.
-- Templates (US-09 "aplicar template", US-11) ficam para a parte B do módulo.
--
-- Regras (modelo de domínio §3; espelhadas em src/features/wbs/progress.ts):
-- - Só serviços (folhas) têm execução; grupo = Σ(peso × progresso) / Σ(peso) dos filhos que contam.
-- - Não contam: serviço cancelado ou N/A, nó inativo, grupo sem nenhum filho que conte. Nada conta → null ("—").
-- - Todos os filhos que contam com peso 0 → média simples, sinalizada (weights_defaulted).
-- - Validado: serviço concluído vale 100, senão 0. Concluído = finished ∧ (¬requires_inspection ∨ approved).
--
-- Escrita: estrutura (nome, posição, pai, planejamento) por grants de coluna para admin/engenheiro.
-- Progresso, status e peso só por RPC, que grava o histórico append-only.
--
-- Reversão (base vazia ou cópia descartável):
--   select cron.unschedule('obra360-weekly-progress-snapshots');  -- se agendado
--   drop function public.set_requires_inspection(uuid, boolean, text), public.set_planned_quantity(uuid, numeric, text),
--     public.get_published_progress(uuid, uuid), public.publish_progress_snapshot(uuid),
--     public.take_progress_snapshot(uuid, public.progress_snapshot_kind), public.get_project_progress(uuid, uuid),
--     public.duplicate_wbs_subtree(uuid), public.convert_wbs_service_to_group(uuid),
--     public.set_wbs_weight(uuid, numeric, text), public.change_service_status(uuid, public.service_op_status, text),
--     public.update_service_progress(uuid, numeric, numeric, text, public.progress_source, timestamptz, uuid);
--   drop function app.take_weekly_progress_snapshots(), app.snapshot_project(uuid, public.progress_snapshot_kind),
--     app.compute_wbs_progress(uuid);
--   drop table public.progress_snapshots, public.status_history, public.weight_changes, public.progress_entries,
--     public.wbs_nodes;
--   drop function app.wbs_nodes_before_write(), app.wbs_nodes_cascade_path(), app.wbs_nodes_status_history(),
--     app.guard_snapshot_change(), app.can_update_project_services(uuid, uuid), app.wbs_today();
--   drop type public.progress_snapshot_kind, public.progress_source, public.service_quality_status,
--     public.service_op_status, public.measurement_method, public.wbs_node_kind;

create extension if not exists ltree with schema extensions;

create type public.wbs_node_kind as enum ('group', 'service');
create type public.measurement_method as enum ('percent', 'quantity', 'milestones');
create type public.service_op_status as enum
  ('not_started', 'in_progress', 'finished', 'suspended', 'cancelled', 'not_applicable');
create type public.service_quality_status as enum
  ('not_applicable', 'awaiting_inspection', 'approved', 'rejected', 'in_correction', 'awaiting_reinspection');
create type public.progress_source as enum ('field', 'admin', 'sync');
create type public.progress_snapshot_kind as enum ('weekly', 'manual', 'report');

-- Data civil da obra (exibição e datas reais em America/Sao_Paulo).
create function app.wbs_today()
returns date language sql stable set search_path = '' as $$
  select (now() at time zone 'America/Sao_Paulo')::date;
$$;

-- Quem atualiza progresso e status de execução: admin/engenheiro, ou colaborador vinculado à obra com permissão.
create function app.can_update_project_services(p_org uuid, p_project uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.can_manage_projects(p_org) or (
    app.has_role(p_org, array['collaborator']::public.member_role[]) and exists (
      select 1 from public.project_members m
      where m.organization_id = p_org and m.project_id = p_project and m.profile_id = auth.uid()
        and m.archived_at is null and m.can_update_services
    )
  );
$$;
revoke execute on function app.can_update_project_services(uuid, uuid) from public, anon;
grant execute on function app.can_update_project_services(uuid, uuid) to authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Nós da EAP
-- ---------------------------------------------------------------------------------------------------------------
create table public.wbs_nodes (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  parent_id uuid,
  kind public.wbs_node_kind not null,
  path extensions.ltree not null default ''::extensions.ltree,
  position int not null default 0,
  name text not null check (length(trim(name)) between 1 and 200),
  description text check (length(description) <= 4000),
  weight numeric not null default 1 check (weight >= 0 and weight < 'Infinity'),
  active boolean not null default true,
  -- Somente serviços:
  measurement_method public.measurement_method,
  unit text check (length(unit) <= 20),
  planned_qty numeric check (planned_qty < 'Infinity'),
  executed_qty numeric check (executed_qty < 'Infinity'),
  percent numeric check (percent between 0 and 100 and percent <> 'NaN'),
  op_status public.service_op_status,
  quality_status public.service_quality_status,
  requires_inspection boolean,
  is_hidden_work boolean,
  -- Planejamento:
  visible_to_client boolean not null default false,
  responsible_id uuid,
  planned_start date,
  planned_end date,
  actual_start date,
  actual_end date,
  priority smallint check (priority between 1 and 5),
  unique (organization_id, project_id, id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  foreign key (organization_id, project_id, parent_id) references public.wbs_nodes(organization_id, project_id, id),
  foreign key (organization_id, responsible_id) references public.organization_members(organization_id, profile_id),
  check (parent_id is distinct from id),
  check (planned_start is null or planned_end is null or planned_end >= planned_start),
  check (actual_start is null or actual_end is null or actual_end >= actual_start),
  constraint wbs_nodes_kind_fields check (
    (kind = 'group' and measurement_method is null and unit is null and planned_qty is null and executed_qty is null
      and percent is null and op_status is null and quality_status is null and requires_inspection is null
      and is_hidden_work is null)
    or (kind = 'service' and measurement_method is not null and percent is not null and op_status is not null
      and quality_status is not null and requires_inspection is not null and is_hidden_work is not null
      and (measurement_method <> 'quantity' or (planned_qty is not null and planned_qty > 0
        and executed_qty is not null and executed_qty >= 0))
      and (requires_inspection or quality_status = 'not_applicable'))
  )
);
create index wbs_nodes_parent_idx on public.wbs_nodes (organization_id, project_id, parent_id, position);
create index wbs_nodes_path_idx on public.wbs_nodes using gist (path extensions.gist_ltree_ops);
alter table public.wbs_nodes enable row level security;
alter table public.wbs_nodes force row level security;
revoke all on public.wbs_nodes from public, anon, authenticated;
grant select on public.wbs_nodes to authenticated;
grant insert (id, organization_id, project_id, parent_id, kind, position, name, description, weight,
  measurement_method, unit, planned_qty, requires_inspection, is_hidden_work, visible_to_client, responsible_id,
  planned_start, planned_end, priority) on public.wbs_nodes to authenticated;
grant update (parent_id, position, name, description, active, measurement_method, unit, planned_qty,
  requires_inspection, is_hidden_work, visible_to_client, responsible_id, planned_start, planned_end,
  actual_start, actual_end, priority) on public.wbs_nodes to authenticated;

-- Normaliza campos por tipo, mantém o caminho (ltree) e impede serviço com filhos e ciclos.
-- Obra aberta para escrita da EAP: empresa e obra não arquivadas, obra não cancelada (alinhado ao C-01b).
-- FOR SHARE serializa com o arquivamento (UPDATE na obra ou na empresa espera o commit).
create function app.project_open_for_wbs(p_org uuid, p_project uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  return exists (select 1 from public.projects p join public.organizations o on o.id = p.organization_id
    where p.organization_id = p_org and p.id = p_project and o.archived_at is null
      and p.archived_at is null and p.status not in ('archived', 'cancelled') for share);
end;
$$;
revoke execute on function app.project_open_for_wbs(uuid, uuid) from public, anon;
grant execute on function app.project_open_for_wbs(uuid, uuid) to authenticated;

-- O nó e todos os ancestrais estão ativos. Grupo inativo tira a subárvore do cálculo, da escrita e do cliente.
create function app.wbs_chain_active(p_org uuid, p_project uuid, p_path extensions.ltree)
returns boolean language sql stable security definer set search_path = '' as $$
  select not exists (select 1 from public.wbs_nodes a
    where a.organization_id = p_org and a.project_id = p_project
      and a.path operator(extensions.@>) p_path and not a.active);
$$;
revoke execute on function app.wbs_chain_active(uuid, uuid, extensions.ltree) from public, anon, authenticated;

create function app.wbs_nodes_before_write()
returns trigger language plpgsql set search_path = '' as $$
declare
  parent record;
begin
  -- Serializa mudanças de estrutura por obra (evita ciclo com dois "mover" simultâneos).
  perform pg_advisory_xact_lock(hashtext(new.project_id::text));
  if tg_op = 'INSERT' then
    if new.kind = 'service' then
      new.percent := 0;
      new.executed_qty := case when new.measurement_method = 'quantity' then 0 end;
      new.op_status := 'not_started';
      new.quality_status := 'not_applicable';
      new.requires_inspection := coalesce(new.requires_inspection, false);
      new.is_hidden_work := coalesce(new.is_hidden_work, false);
      new.actual_start := null;
      new.actual_end := null;
    else
      new.measurement_method := null; new.unit := null; new.planned_qty := null; new.executed_qty := null;
      new.percent := null; new.op_status := null; new.quality_status := null;
      new.requires_inspection := null; new.is_hidden_work := null;
    end if;
  else
    -- Depois de execução registrada, planejado e inspeção só mudam por RPC com justificativa.
    if old.kind = 'service' and new.kind = 'service'
      and coalesce(current_setting('app.wbs_rpc', true), '') <> 'on'
      and (new.planned_qty is distinct from old.planned_qty or new.requires_inspection is distinct from old.requires_inspection)
      and (old.op_status <> 'not_started' or exists (
        select 1 from public.progress_entries e where e.organization_id = old.organization_id and e.wbs_node_id = old.id)) then
      raise exception 'Depois de execução registrada, quantidade planejada e exigência de inspeção mudam só com justificativa'
        using errcode = 'check_violation';
    end if;
    if new.measurement_method is distinct from old.measurement_method and old.kind = 'service' and new.kind = 'service' then
      if old.op_status <> 'not_started' or exists (
        select 1 from public.progress_entries e
        where e.organization_id = old.organization_id and e.wbs_node_id = old.id
      ) then
        raise exception 'Não é possível trocar o método de medição depois de registrar execução'
          using errcode = 'check_violation';
      end if;
      new.executed_qty := case when new.measurement_method = 'quantity' then 0 end;
      new.percent := 0;
    end if;
  end if;

  if tg_op = 'INSERT' or new.parent_id is distinct from old.parent_id then
    if new.parent_id is null then
      new.path := extensions.text2ltree('n' || replace(new.id::text, '-', ''));
    else
      select n.kind, n.path into parent from public.wbs_nodes n
      where n.organization_id = new.organization_id and n.project_id = new.project_id and n.id = new.parent_id;
      if not found then
        raise exception 'Nó pai não encontrado nesta obra' using errcode = 'foreign_key_violation';
      end if;
      if parent.kind = 'service' then
        raise exception 'Serviço não pode ter subitens. Converta o serviço em grupo antes.'
          using errcode = 'check_violation';
      end if;
      if tg_op = 'UPDATE' and parent.path operator(extensions.<@) old.path then
        raise exception 'Não é possível mover um nó para dentro dele mesmo' using errcode = 'check_violation';
      end if;
      new.path := parent.path operator(extensions.||) extensions.text2ltree('n' || replace(new.id::text, '-', ''));
    end if;
  end if;
  return new;
end;
$$;
create trigger before_write before insert or update on public.wbs_nodes
  for each row execute function app.wbs_nodes_before_write();

-- Ao mover um nó (troca de parent_id), os descendentes acompanham o novo caminho. O gatilho é por parent_id
-- porque o caminho é recalculado no BEFORE e não aparece na lista SET do UPDATE.
create function app.wbs_nodes_cascade_path()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.wbs_nodes d
  set path = new.path operator(extensions.||) extensions.subpath(d.path, extensions.nlevel(old.path))
  where d.organization_id = new.organization_id and d.project_id = new.project_id
    and d.path operator(extensions.<@) old.path and d.id <> new.id;
  return null;
end;
$$;
revoke execute on function app.wbs_nodes_cascade_path() from public, anon, authenticated;
create trigger cascade_path after update of parent_id on public.wbs_nodes
  for each row when (old.path is distinct from new.path) execute function app.wbs_nodes_cascade_path();

create trigger audit after insert or update or delete on public.wbs_nodes
  for each row execute function app.audit();
create trigger forbid_org_change before update on public.wbs_nodes
  for each row execute function app.forbid_org_change();
create trigger set_updated_at before update on public.wbs_nodes
  for each row execute function app.set_updated_at();

-- ---------------------------------------------------------------------------------------------------------------
-- Históricos append-only
-- ---------------------------------------------------------------------------------------------------------------
create table public.progress_entries (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  wbs_node_id uuid not null,
  percent_before numeric not null check (percent_before between 0 and 100),
  percent_after numeric not null check (percent_after between 0 and 100),
  executed_qty_before numeric,
  executed_qty_after numeric check (executed_qty_after >= 0),
  justification text check (length(justification) <= 1000),
  source public.progress_source not null,
  client_created_at timestamptz,
  client_entry_id uuid,
  unique (organization_id, project_id, id),
  unique (organization_id, client_entry_id),
  foreign key (organization_id, project_id, wbs_node_id) references public.wbs_nodes(organization_id, project_id, id),
  -- Redução (de percentual ou de quantidade) exige justificativa.
  constraint progress_entries_reduction_justified check (
    (percent_after >= percent_before and coalesce(executed_qty_after >= executed_qty_before, true))
    or length(trim(coalesce(justification, ''))) > 0
  )
);
create index progress_entries_node_idx on public.progress_entries (organization_id, wbs_node_id, created_at);

create table public.weight_changes (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  wbs_node_id uuid not null,
  weight_before numeric not null,
  weight_after numeric not null check (weight_after >= 0 and weight_after < 'Infinity'),
  reason text not null check (length(trim(reason)) between 1 and 1000),
  unique (organization_id, project_id, id),
  foreign key (organization_id, project_id, wbs_node_id) references public.wbs_nodes(organization_id, project_id, id)
);
create index weight_changes_node_idx on public.weight_changes (organization_id, wbs_node_id, created_at);

-- Histórico de status (genérico; neste módulo só nós da EAP). created_by nulo = processo do sistema.
create table public.status_history (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id),
  project_id uuid not null,
  entity text not null check (entity in ('wbs_node')),
  entity_id uuid not null,
  field text not null check (field in ('op_status', 'quality_status', 'requires_inspection')),
  from_value text,
  to_value text not null,
  reason text check (length(reason) <= 1000),
  unique (organization_id, project_id, id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id)
);
create index status_history_entity_idx on public.status_history (organization_id, entity, entity_id, created_at);

create table public.progress_snapshots (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id),
  project_id uuid not null,
  taken_at timestamptz not null default now(),
  kind public.progress_snapshot_kind not null,
  physical_percent numeric check (physical_percent between 0 and 100),
  validated_percent numeric check (validated_percent between 0 and 100),
  weights_defaulted boolean not null default false,
  tree jsonb not null check (jsonb_typeof(tree) = 'array'),
  published boolean not null default false,
  published_at timestamptz,
  published_by uuid references auth.users(id),
  unique (organization_id, project_id, id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  check (kind = 'weekly' or created_by is not null),
  check (published = (published_at is not null) and published = (published_by is not null))
);
create index progress_snapshots_project_idx on public.progress_snapshots (organization_id, project_id, taken_at desc);

do $$
declare t text;
begin
  foreach t in array array['progress_entries', 'weight_changes', 'status_history', 'progress_snapshots'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create policy %I on public.%I for select to authenticated
      using (app.can_read_project_internal(organization_id, project_id))', t || '_select', t);
    execute format('create trigger immutable_truncate before truncate on public.%I
      for each statement execute function app.prevent_change()', t);
  end loop;
  foreach t in array array['progress_entries', 'weight_changes', 'status_history'] loop
    execute format('create trigger immutable before update or delete on public.%I
      for each row execute function app.prevent_change()', t);
  end loop;
  foreach t in array array['progress_entries', 'weight_changes'] loop
    execute format('create trigger audit after insert on public.%I
      for each row execute function app.audit()', t);
  end loop;
end;
$$;

-- Snapshot é imutável; a única mudança aceita é publicar (false → true), uma vez.
create function app.guard_snapshot_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and not old.published and new.published
    and (to_jsonb(old) - array['published', 'published_at', 'published_by', 'updated_at'])
      = (to_jsonb(new) - array['published', 'published_at', 'published_by', 'updated_at']) then
    new.updated_at := now();
    return new;
  end if;
  raise exception 'Snapshot de progresso é imutável' using errcode = 'insufficient_privilege';
end;
$$;
create trigger immutable before update or delete on public.progress_snapshots
  for each row execute function app.guard_snapshot_change();
create trigger audit after insert or update on public.progress_snapshots
  for each row execute function app.audit();

-- Toda mudança de status de nó entra no histórico; o motivo vem da RPC (app.status_reason).
create function app.wbs_nodes_status_history()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  why text := nullif(current_setting('app.status_reason', true), '');
begin
  if new.op_status is distinct from old.op_status and new.op_status is not null then
    insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
    values (new.organization_id, new.project_id, 'wbs_node', new.id, 'op_status', old.op_status::text, new.op_status::text, why, auth.uid());
  end if;
  if new.quality_status is distinct from old.quality_status and new.quality_status is not null then
    insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
    values (new.organization_id, new.project_id, 'wbs_node', new.id, 'quality_status', old.quality_status::text, new.quality_status::text, why, auth.uid());
  end if;
  if new.requires_inspection is distinct from old.requires_inspection and new.requires_inspection is not null then
    insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
    values (new.organization_id, new.project_id, 'wbs_node', new.id, 'requires_inspection', old.requires_inspection::text, new.requires_inspection::text, why, auth.uid());
  end if;
  return null;
end;
$$;
revoke execute on function app.wbs_nodes_status_history() from public, anon, authenticated;
create trigger status_history after update of op_status, quality_status, requires_inspection on public.wbs_nodes
  for each row execute function app.wbs_nodes_status_history();

-- ---------------------------------------------------------------------------------------------------------------
-- Políticas de escrita da estrutura (admin/engenheiro, obra não arquivada)
-- ---------------------------------------------------------------------------------------------------------------
create policy wbs_nodes_select on public.wbs_nodes for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy wbs_nodes_insert on public.wbs_nodes for insert to authenticated
  with check (
    app.can_manage_projects(organization_id) and created_by = auth.uid()
    and app.project_open_for_wbs(organization_id, project_id)
  );
create policy wbs_nodes_update on public.wbs_nodes for update to authenticated
  using (app.can_manage_projects(organization_id))
  with check (
    app.can_manage_projects(organization_id) and app.project_open_for_wbs(organization_id, project_id)
  );

-- ---------------------------------------------------------------------------------------------------------------
-- Cálculo de progresso: fonte da verdade (ADR-0002). Mesmo contrato de src/features/wbs/progress.ts.
-- Retorna uma linha por nó e uma linha da obra (node_id nulo).
-- ---------------------------------------------------------------------------------------------------------------
create function app.compute_wbs_progress(p_project uuid)
returns table (node_id uuid, physical numeric, validated numeric, weights_defaulted boolean)
language plpgsql stable security definer set search_path = '' as $$
declare
  res jsonb := '{}';
  r record;
  phys numeric;
  val numeric;
  def boolean;
  qty int;
  sw numeric;
  swp numeric;
  swv numeric;
  ap numeric;
  av numeric;
begin
  -- Folhas primeiro: quando um grupo é visitado, todos os filhos já estão em "res".
  for r in
    select n.* from public.wbs_nodes n where n.project_id = p_project
    order by extensions.nlevel(n.path) desc
  loop
    if r.kind = 'service' then
      def := false;
      if r.op_status in ('cancelled', 'not_applicable') then
        phys := null;
        val := null;
      else
        phys := case when r.measurement_method = 'quantity'
          then least(r.executed_qty / r.planned_qty * 100, 100) else r.percent end;
        val := case when r.op_status = 'finished' and (not r.requires_inspection or r.quality_status = 'approved')
          then 100 else 0 end;
      end if;
    else
      select count(*), sum(x.w), sum(x.w * x.p), sum(x.w * x.v), avg(x.p), avg(x.v)
        into qty, sw, swp, swv, ap, av
      from jsonb_each(res) e
      cross join lateral (select (e.value ->> 'w')::numeric w, (e.value ->> 'p')::numeric p,
        (e.value ->> 'v')::numeric v) x
      where e.value ->> 'parent' = r.id::text and (e.value ->> 'a')::boolean and x.p is not null;
      if qty = 0 then phys := null; val := null; def := false;
      elsif sw = 0 then phys := ap; val := av; def := true;
      else phys := swp / sw; val := swv / sw; def := false;
      end if;
    end if;
    res := res || jsonb_build_object(r.id::text, jsonb_build_object(
      'p', phys, 'v', val, 'd', def, 'a', r.active, 'w', r.weight, 'parent', r.parent_id));
  end loop;

  return query
    select e.key::uuid, (e.value ->> 'p')::numeric, (e.value ->> 'v')::numeric, (e.value ->> 'd')::boolean
    from jsonb_each(res) e;

  select count(*), sum(x.w), sum(x.w * x.p), sum(x.w * x.v), avg(x.p), avg(x.v)
    into qty, sw, swp, swv, ap, av
  from jsonb_each(res) e
  cross join lateral (select (e.value ->> 'w')::numeric w, (e.value ->> 'p')::numeric p,
    (e.value ->> 'v')::numeric v) x
  where e.value ->> 'parent' is null and (e.value ->> 'a')::boolean and x.p is not null;
  if qty = 0 then node_id := null; physical := null; validated := null; weights_defaulted := false;
  elsif sw = 0 then node_id := null; physical := ap; validated := av; weights_defaulted := true;
  else node_id := null; physical := swp / sw; validated := swv / sw; weights_defaulted := false;
  end if;
  return next;
end;
$$;
revoke execute on function app.compute_wbs_progress(uuid) from public, anon, authenticated;

create function public.get_project_progress(p_org uuid, p_project uuid)
returns table (node_id uuid, physical numeric, validated numeric, weights_defaulted boolean)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.projects p where p.organization_id = p_org and p.id = p_project)
    or not app.can_read_project_internal(p_org, p_project) then
    raise exception 'Sem acesso a esta obra' using errcode = 'insufficient_privilege';
  end if;
  return query select * from app.compute_wbs_progress(p_project);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- RPCs de campo e de gestão
-- ---------------------------------------------------------------------------------------------------------------
create function public.update_service_progress(
  p_node uuid, p_percent numeric default null, p_executed_qty numeric default null,
  p_justification text default null, p_source public.progress_source default 'field',
  p_client_created_at timestamptz default null, p_client_entry_id uuid default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
  entry uuid;
  new_percent numeric;
  new_qty numeric;
  reduction boolean;
begin
  select * into n from public.wbs_nodes where id = p_node for update;
  if not found or not app.can_update_project_services(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para atualizar este serviço' using errcode = 'insufficient_privilege';
  end if;

  -- Reenvio da fila offline: mesma entrada não é aplicada duas vezes.
  if p_client_entry_id is not null then
    select e.id into entry from public.progress_entries e
    where e.organization_id = n.organization_id and e.client_entry_id = p_client_entry_id
      and e.wbs_node_id = n.id and e.created_by = auth.uid();
    if found then return entry; end if;
    if exists (select 1 from public.progress_entries e
      where e.organization_id = n.organization_id and e.client_entry_id = p_client_entry_id) then
      raise exception 'Identificador de envio já usado em outro registro' using errcode = 'unique_violation';
    end if;
  end if;
  if p_source = 'admin' and not app.can_manage_projects(n.organization_id) then
    raise exception 'Origem "admin" é reservada a admin e engenheiro' using errcode = 'insufficient_privilege';
  end if;

  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe atualização' using errcode = 'check_violation';
  end if;
  if n.kind <> 'service' then
    raise exception 'Só serviços recebem execução; o progresso do grupo é calculado' using errcode = 'check_violation';
  end if;
  if not app.wbs_chain_active(n.organization_id, n.project_id, n.path) then
    raise exception 'Serviço inativo, ou dentro de grupo inativo, não recebe atualização' using errcode = 'check_violation';
  end if;
  if n.op_status not in ('not_started', 'in_progress') then
    raise exception 'Serviço com status % não recebe atualização de progresso', n.op_status using errcode = 'check_violation';
  end if;

  if n.measurement_method = 'quantity' then
    if p_executed_qty is null or p_executed_qty < 0 or p_executed_qty >= 'Infinity' or p_executed_qty = 'NaN' then
      raise exception 'Informe a quantidade executada (zero ou mais)' using errcode = 'invalid_parameter_value';
    end if;
    new_qty := p_executed_qty;
    new_percent := least(p_executed_qty / n.planned_qty * 100, 100);
    reduction := new_qty < n.executed_qty;
  else
    if p_percent is null or p_percent < 0 or p_percent > 100 or p_percent = 'NaN' then
      raise exception 'O percentual precisa estar entre 0 e 100' using errcode = 'invalid_parameter_value';
    end if;
    new_percent := p_percent;
    reduction := p_percent < n.percent;
  end if;
  if reduction and length(trim(coalesce(p_justification, ''))) = 0 then
    raise exception 'Para reduzir o progresso, escreva a justificativa.' using errcode = 'check_violation';
  end if;

  insert into public.progress_entries (organization_id, project_id, wbs_node_id, percent_before, percent_after,
    executed_qty_before, executed_qty_after, justification, source, client_created_at, client_entry_id)
  values (n.organization_id, n.project_id, n.id, n.percent, new_percent,
    n.executed_qty, new_qty, nullif(trim(p_justification), ''), p_source, p_client_created_at, p_client_entry_id)
  returning id into entry;

  perform set_config('app.status_reason', 'Início automático ao registrar progresso', true);
  update public.wbs_nodes
  set percent = new_percent,
      executed_qty = case when n.measurement_method = 'quantity' then new_qty else executed_qty end,
      op_status = case when n.op_status = 'not_started' and new_percent > 0 then 'in_progress'::public.service_op_status else op_status end,
      actual_start = case when n.op_status = 'not_started' and new_percent > 0 then coalesce(actual_start, app.wbs_today()) else actual_start end
  where id = n.id;
  perform set_config('app.status_reason', '', true);
  return entry;
end;
$$;

-- Máquina de estados do status operacional (backlog, "Serviço — status operacional").
create function public.change_service_status(p_node uuid, p_to public.service_op_status, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
  manager boolean;
  updater boolean;
  needs_manager boolean;
  needs_reason boolean := false;
  why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into n from public.wbs_nodes where id = p_node for update;
  if not found or not app.can_read_project_internal(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  if n.kind <> 'service' then
    raise exception 'Grupo não tem status de execução' using errcode = 'check_violation';
  end if;
  if not app.wbs_chain_active(n.organization_id, n.project_id, n.path) then
    raise exception 'Serviço inativo, ou dentro de grupo inativo, não muda de status' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe atualização' using errcode = 'check_violation';
  end if;
  manager := app.can_manage_projects(n.organization_id);
  updater := app.can_update_project_services(n.organization_id, n.project_id);

  if (n.op_status, p_to) in (('not_started', 'in_progress'), ('in_progress', 'finished')) then
    needs_manager := false;
  elsif n.op_status in ('not_started', 'in_progress', 'suspended') and p_to in ('suspended', 'cancelled', 'not_applicable')
      and n.op_status <> p_to then
    needs_manager := true; needs_reason := true;
  elsif (n.op_status, p_to) = ('suspended', 'in_progress') then
    needs_manager := true;
  elsif (n.op_status, p_to) = ('finished', 'in_progress') then
    needs_manager := true; needs_reason := true;
  -- Desfazer N/A ou cancelado (decisão de 02/12/2026): volta ao estado coerente com o executado.
  elsif n.op_status in ('cancelled', 'not_applicable')
      and p_to = (case when n.percent > 0 then 'in_progress' else 'not_started' end)::public.service_op_status then
    needs_manager := true; needs_reason := true;
  else
    raise exception 'Transição de status inválida: % → %', n.op_status, p_to using errcode = 'check_violation';
  end if;

  if (needs_manager and not manager) or (not needs_manager and not updater) then
    raise exception 'Seu papel não permite esta mudança de status' using errcode = 'insufficient_privilege';
  end if;
  if needs_reason and why is null then
    raise exception 'Escreva a justificativa desta mudança de status' using errcode = 'check_violation';
  end if;

  -- Por quantidade, concluir exige a quantidade final lançada (ou o planejado ajustado com justificativa).
  if p_to = 'finished' and n.measurement_method = 'quantity' and n.executed_qty < n.planned_qty then
    raise exception 'Lance a quantidade executada final antes de concluir. Se o escopo diminuiu, ajuste o planejado com justificativa.'
      using errcode = 'check_violation';
  end if;
  -- Concluir ajusta o percentual a 100%, com registro no histórico de progresso.
  if p_to = 'finished' and n.percent < 100 then
    insert into public.progress_entries (organization_id, project_id, wbs_node_id, percent_before, percent_after,
      executed_qty_before, executed_qty_after, justification, source)
    values (n.organization_id, n.project_id, n.id, n.percent, 100, n.executed_qty, n.executed_qty,
      'Ajuste automático ao concluir o serviço', case when manager then 'admin' else 'field' end::public.progress_source);
  end if;

  perform set_config('app.status_reason', coalesce(why, ''), true);
  update public.wbs_nodes
  set op_status = p_to,
      percent = case when p_to = 'finished' then 100 else percent end,
      quality_status = case
        when p_to = 'finished' and requires_inspection and quality_status = 'not_applicable'
          then 'awaiting_inspection'::public.service_quality_status
        -- Reabrir invalida a inspeção anterior: ao concluir de novo, volta a aguardar inspeção.
        when n.op_status = 'finished' and p_to = 'in_progress' and requires_inspection
          then 'not_applicable'::public.service_quality_status
        else quality_status end,
      actual_start = case when p_to = 'in_progress' then coalesce(actual_start, app.wbs_today()) else actual_start end,
      actual_end = case when p_to = 'finished' then app.wbs_today()
        when p_to = 'in_progress' then null else actual_end end
  where id = n.id;
  perform set_config('app.status_reason', '', true);
end;
$$;

create function public.set_wbs_weight(p_node uuid, p_weight numeric, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
begin
  select * into n from public.wbs_nodes where id = p_node for update;
  if not found or not app.can_manage_projects(n.organization_id) then
    raise exception 'Sem permissão para alterar o peso' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não pode ser alterada' using errcode = 'check_violation';
  end if;
  if p_weight is null or p_weight < 0 or p_weight >= 'Infinity' or p_weight = 'NaN' then
    raise exception 'Peso não pode ser negativo' using errcode = 'check_violation';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Escreva o motivo da mudança de peso' using errcode = 'check_violation';
  end if;
  if p_weight = n.weight then return; end if;
  insert into public.weight_changes (organization_id, project_id, wbs_node_id, weight_before, weight_after, reason)
  values (n.organization_id, n.project_id, n.id, n.weight, p_weight, trim(p_reason));
  update public.wbs_nodes set weight = p_weight where id = n.id;
end;
$$;

-- US-09: serviço que recebe subitem vira grupo, somente se ainda não tem execução registrada.
create function public.convert_wbs_service_to_group(p_node uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
begin
  select * into n from public.wbs_nodes where id = p_node for update;
  if not found or not app.can_manage_projects(n.organization_id) then
    raise exception 'Sem permissão para alterar a EAP' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não pode ser alterada' using errcode = 'check_violation';
  end if;
  if n.kind <> 'service' then
    raise exception 'O nó já é um grupo' using errcode = 'check_violation';
  end if;
  if n.op_status <> 'not_started' or n.percent <> 0 or n.quality_status <> 'not_applicable' or exists (
    select 1 from public.progress_entries e where e.organization_id = n.organization_id and e.wbs_node_id = n.id
  ) then
    raise exception 'Serviço com execução registrada não pode virar grupo' using errcode = 'check_violation';
  end if;
  update public.wbs_nodes
  set kind = 'group', measurement_method = null, unit = null, planned_qty = null, executed_qty = null,
      percent = null, op_status = null, quality_status = null, requires_inspection = null, is_hidden_work = null
  where id = n.id;
end;
$$;

-- US-10: duplica o nó e a subárvore logo após o original. Serviços copiados começam sem execução.
create function public.duplicate_wbs_subtree(p_node uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  root public.wbs_nodes;
  r record;
  ids jsonb := '{}';
  new_id uuid;
begin
  select * into root from public.wbs_nodes where id = p_node;
  if not found or not app.can_manage_projects(root.organization_id) then
    raise exception 'Sem permissão para alterar a EAP' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(root.organization_id, root.project_id) then
    raise exception 'Obra arquivada ou cancelada não pode ser alterada' using errcode = 'check_violation';
  end if;
  update public.wbs_nodes set position = position + 1
  where organization_id = root.organization_id and project_id = root.project_id
    and parent_id is not distinct from root.parent_id and position > root.position;
  for r in
    select n.* from public.wbs_nodes n
    where n.organization_id = root.organization_id and n.project_id = root.project_id
      and n.path operator(extensions.<@) root.path
    order by extensions.nlevel(n.path), n.position
  loop
    new_id := app.uuid_v7();
    ids := ids || jsonb_build_object(r.id::text, new_id);
    insert into public.wbs_nodes (id, organization_id, project_id, parent_id, kind, position, name, description,
      weight, active, measurement_method, unit, planned_qty, requires_inspection, is_hidden_work, visible_to_client,
      responsible_id, planned_start, planned_end, priority)
    values (new_id, r.organization_id, r.project_id,
      case when r.id = root.id then r.parent_id else (ids ->> r.parent_id::text)::uuid end,
      r.kind, case when r.id = root.id then r.position + 1 else r.position end,
      case when r.id = root.id then left(r.name || ' (cópia)', 200) else r.name end,
      r.description, r.weight, r.active, r.measurement_method, r.unit, r.planned_qty, r.requires_inspection,
      r.is_hidden_work, r.visible_to_client, r.responsible_id, r.planned_start, r.planned_end, r.priority);
  end loop;
  return (ids ->> root.id::text)::uuid;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Snapshots (US-14) e leitura do cliente
-- ---------------------------------------------------------------------------------------------------------------
create function app.snapshot_project(p_project uuid, p_kind public.progress_snapshot_kind)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  result uuid;
begin
  -- Um único cálculo alimenta totais e árvore (mesma fotografia).
  with c as materialized (select * from app.compute_wbs_progress(p_project)),
  total as (select * from c where c.node_id is null)
  insert into public.progress_snapshots (organization_id, project_id, kind, physical_percent, validated_percent,
    weights_defaulted, tree, created_by)
  select pr.organization_id, pr.id, p_kind, t.physical, t.validated, coalesce(t.weights_defaulted, false),
    coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', n.id, 'parent_id', n.parent_id, 'kind', n.kind, 'name', n.name, 'position', n.position,
        'weight', n.weight, 'active', n.active, 'op_status', n.op_status, 'visible_to_client', n.visible_to_client,
        'physical', c.physical, 'validated', c.validated, 'weights_defaulted', c.weights_defaulted
      ) order by extensions.nlevel(n.path), n.position)
      from public.wbs_nodes n join c on c.node_id = n.id
      where n.project_id = p_project
    ), '[]'::jsonb),
    auth.uid()
  from public.projects pr cross join total t
  where pr.id = p_project
  returning id into result;
  return result;
end;
$$;
revoke execute on function app.snapshot_project(uuid, public.progress_snapshot_kind) from public, anon, authenticated;

create function public.take_progress_snapshot(p_project uuid, p_kind public.progress_snapshot_kind default 'manual')
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  proj public.projects;
begin
  select * into proj from public.projects where id = p_project for share;
  if not found or not app.can_manage_projects(proj.organization_id) then
    raise exception 'Sem permissão para registrar snapshot' using errcode = 'insufficient_privilege';
  end if;
  if p_kind = 'weekly' then
    raise exception 'Snapshot semanal é gerado pelo sistema' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(proj.organization_id, p_project) then
    raise exception 'Obra arquivada ou cancelada não recebe snapshot' using errcode = 'check_violation';
  end if;
  return app.snapshot_project(p_project, p_kind);
end;
$$;

-- Domingo 23h (America/Sao_Paulo): uma foto por obra em andamento que tenha EAP.
create function app.take_weekly_progress_snapshots()
returns int language plpgsql security definer set search_path = '' as $$
declare
  p record;
  total int := 0;
begin
  perform pg_advisory_xact_lock(hashtext('obra360-weekly-progress-snapshots'));
  for p in
    select pr.id from public.projects pr
    join public.organizations o on o.id = pr.organization_id
    where pr.archived_at is null and pr.status in ('awaiting_start', 'in_progress', 'suspended')
      and o.archived_at is null and o.suspended_at is null
      and exists (select 1 from public.wbs_nodes n where n.project_id = pr.id)
      and not exists (select 1 from public.progress_snapshots s
        where s.project_id = pr.id and s.kind = 'weekly' and s.taken_at > now() - interval '6 days')
  loop
    begin
      perform app.snapshot_project(p.id, 'weekly');
      total := total + 1;
    exception when others then
      raise warning 'Snapshot semanal falhou na obra %: %', p.id, sqlerrm;
    end;
  end loop;
  return total;
end;
$$;
revoke execute on function app.take_weekly_progress_snapshots() from public, anon, authenticated;

create function public.publish_progress_snapshot(p_snapshot uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s public.progress_snapshots;
begin
  select * into s from public.progress_snapshots where id = p_snapshot for update;
  if not found or not (app.can_manage_projects(s.organization_id) or (
    app.has_role(s.organization_id, array['collaborator']::public.member_role[]) and exists (
      select 1 from public.project_members m
      where m.organization_id = s.organization_id and m.project_id = s.project_id and m.profile_id = auth.uid()
        and m.archived_at is null and m.can_publish))) then
    raise exception 'Sem permissão para publicar o progresso' using errcode = 'insufficient_privilege';
  end if;
  if s.published then return; end if;
  perform pg_advisory_xact_lock(hashtext(s.project_id::text));
  if not app.project_open_for_wbs(s.organization_id, s.project_id) then
    raise exception 'Obra arquivada ou cancelada não publica progresso' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.progress_snapshots o where o.organization_id = s.organization_id
      and o.project_id = s.project_id and o.published and o.taken_at > s.taken_at) then
    raise exception 'Já existe fotografia mais recente publicada' using errcode = 'check_violation';
  end if;
  update public.progress_snapshots
  set published = true, published_at = now(), published_by = auth.uid()
  where id = s.id;
end;
$$;

-- Cliente vê só o último snapshot publicado e só os nós marcados como visíveis (modelo de domínio §3 item 5).
create function public.get_published_progress(p_org uuid, p_project uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  s public.progress_snapshots;
begin
  if not (app.can_read_project_client(p_org, p_project) or app.can_read_project_internal(p_org, p_project)) then
    raise exception 'Sem acesso a esta obra' using errcode = 'insufficient_privilege';
  end if;
  select * into s from public.progress_snapshots
  where organization_id = p_org and project_id = p_project and published
  order by taken_at desc, id desc limit 1;
  if not found then return null; end if;
  -- Nó aparece se estava visível, ativo (com os ancestrais) e não cancelado/N/A na fotografia E continua
  -- visível e ativo (com os ancestrais) hoje
  -- (desmarcar revoga na hora). Hierarquia e ordem vêm da fotografia; o pai exibido é o ancestral visível
  -- mais próximo nela, para a árvore do cliente não ficar órfã.
  return jsonb_build_object(
    'taken_at', s.taken_at, 'published_at', s.published_at,
    'physical', s.physical_percent, 'validated', s.validated_percent, 'weights_defaulted', s.weights_defaulted,
    'nodes', coalesce((
      with recursive snap as (
        select (t.e ->> 'id')::uuid as id, (t.e ->> 'parent_id')::uuid as parent_id, t.e, t.o
        from jsonb_array_elements(s.tree) with ordinality as t(e, o)
      ),
      chain as (
        select sn.id as node_id, sn.parent_id as anc from snap sn
        union all
        select c.node_id, sn.parent_id from chain c join snap sn on sn.id = c.anc
      ),
      vis as (
        select sn.* from snap sn
        join public.wbs_nodes n on n.organization_id = p_org and n.project_id = p_project and n.id = sn.id
        where (sn.e ->> 'visible_to_client')::boolean and (sn.e ->> 'active')::boolean
          and coalesce(sn.e ->> 'op_status', '') not in ('cancelled', 'not_applicable')
          and n.visible_to_client and app.wbs_chain_active(p_org, p_project, n.path)
          and not exists (select 1 from chain c join snap a on a.id = c.anc
            where c.node_id = sn.id and not (a.e ->> 'active')::boolean)
      ),
      up as (
        select v.id as node_id, v.parent_id as anc from vis v
        union all
        select u.node_id, sn.parent_id from up u join snap sn on sn.id = u.anc
        where not exists (select 1 from vis x where x.id = u.anc)
      )
      select jsonb_agg(jsonb_build_object('id', v.id,
        'parent_id', (select u.anc from up u join vis a on a.id = u.anc where u.node_id = v.id limit 1),
        'kind', v.e ->> 'kind', 'name', v.e ->> 'name', 'position', (v.e ->> 'position')::int,
        'physical', (v.e ->> 'physical')::numeric, 'validated', (v.e ->> 'validated')::numeric)
        order by v.o)
      from vis v
    ), '[]'::jsonb)
  );
end;
$$;

-- Planejado alterado depois de execução: só com justificativa, recalculando o percentual e gravando histórico.
create function public.set_planned_quantity(p_node uuid, p_planned numeric, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
  new_percent numeric;
begin
  select * into n from public.wbs_nodes where id = p_node for update;
  if not found or not app.can_manage_projects(n.organization_id) then
    raise exception 'Sem permissão para alterar o planejado' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não pode ser alterada' using errcode = 'check_violation';
  end if;
  if n.kind <> 'service' or n.measurement_method <> 'quantity' then
    raise exception 'Só serviço medido por quantidade tem quantidade planejada' using errcode = 'check_violation';
  end if;
  if p_planned is null or not (p_planned > 0) or p_planned >= 'Infinity' then
    raise exception 'Quantidade planejada precisa ser maior que zero' using errcode = 'check_violation';
  end if;
  if length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Escreva o motivo da mudança do planejado' using errcode = 'check_violation';
  end if;
  if not app.wbs_chain_active(n.organization_id, n.project_id, n.path) then
    raise exception 'Serviço inativo, ou dentro de grupo inativo, não muda o planejado' using errcode = 'check_violation';
  end if;
  if n.op_status in ('cancelled', 'not_applicable') then
    raise exception 'Serviço cancelado ou N/A não muda o planejado. Desfaça o status antes.' using errcode = 'check_violation';
  end if;
  if p_planned = n.planned_qty then return; end if;
  if n.op_status = 'finished' and n.executed_qty < p_planned then
    raise exception 'Serviço concluído: reabra o serviço antes de aumentar o planejado acima do executado'
      using errcode = 'check_violation';
  end if;
  new_percent := least(n.executed_qty / p_planned * 100, 100);
  insert into public.progress_entries (organization_id, project_id, wbs_node_id, percent_before, percent_after,
    executed_qty_before, executed_qty_after, justification, source)
  values (n.organization_id, n.project_id, n.id, n.percent, new_percent, n.executed_qty, n.executed_qty,
    left('Planejado de ' || n.planned_qty || ' para ' || p_planned || ': ' || trim(p_reason), 1000), 'admin');
  perform set_config('app.wbs_rpc', 'on', true);
  update public.wbs_nodes set planned_qty = p_planned, percent = new_percent where id = n.id;
  perform set_config('app.wbs_rpc', '', true);
end;
$$;

-- Ligar/desligar inspeção depois de execução: com justificativa; serviço concluído passa a aguardar inspeção.
create function public.set_requires_inspection(p_node uuid, p_required boolean, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
begin
  select * into n from public.wbs_nodes where id = p_node for update;
  if not found or not app.can_manage_projects(n.organization_id) then
    raise exception 'Sem permissão para alterar a exigência de inspeção' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não pode ser alterada' using errcode = 'check_violation';
  end if;
  if n.kind <> 'service' then
    raise exception 'Grupo não tem inspeção' using errcode = 'check_violation';
  end if;
  if not app.wbs_chain_active(n.organization_id, n.project_id, n.path) then
    raise exception 'Serviço inativo, ou dentro de grupo inativo, não muda a exigência de inspeção' using errcode = 'check_violation';
  end if;
  if n.op_status in ('cancelled', 'not_applicable') then
    raise exception 'Serviço cancelado ou N/A não muda a exigência de inspeção' using errcode = 'check_violation';
  end if;
  if p_required is null or length(trim(coalesce(p_reason, ''))) = 0 then
    raise exception 'Escreva o motivo' using errcode = 'check_violation';
  end if;
  if p_required = n.requires_inspection then return; end if;
  perform set_config('app.wbs_rpc', 'on', true);
  perform set_config('app.status_reason', trim(p_reason), true);
  update public.wbs_nodes
  set requires_inspection = p_required,
      quality_status = case when p_required and op_status = 'finished'
        then 'awaiting_inspection'::public.service_quality_status
        else 'not_applicable'::public.service_quality_status end
  where id = n.id;
  perform set_config('app.wbs_rpc', '', true);
  perform set_config('app.status_reason', '', true);
end;
$$;

revoke execute on function app.wbs_today(), app.wbs_nodes_before_write(), app.guard_snapshot_change()
  from public, anon, authenticated;

do $$
declare f text;
begin
  foreach f in array array[
    'public.get_project_progress(uuid, uuid)',
    'public.update_service_progress(uuid, numeric, numeric, text, public.progress_source, timestamptz, uuid)',
    'public.change_service_status(uuid, public.service_op_status, text)',
    'public.set_wbs_weight(uuid, numeric, text)',
    'public.convert_wbs_service_to_group(uuid)',
    'public.duplicate_wbs_subtree(uuid)',
    'public.take_progress_snapshot(uuid, public.progress_snapshot_kind)',
    'public.publish_progress_snapshot(uuid)',
    'public.get_published_progress(uuid, uuid)',
    'public.set_planned_quantity(uuid, numeric, text)',
    'public.set_requires_inspection(uuid, boolean, text)'
  ] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- Agendamento semanal: domingo 23h em America/Sao_Paulo = segunda 02h UTC (sem horário de verão desde 2019).
-- Sem pg_cron no ambiente, a migração segue e o agendamento fica como pendência de implantação.
do $$
begin
  create extension if not exists pg_cron;
  perform cron.schedule('obra360-weekly-progress-snapshots', '0 2 * * 1',
    'select app.take_weekly_progress_snapshots()');
exception when others then
  raise warning 'pg_cron indisponível; agende app.take_weekly_progress_snapshots() na implantação (%).', sqlerrm;
end;
$$;
