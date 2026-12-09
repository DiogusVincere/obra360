-- C-02 · RDO: rascunho, clima, efetivo, fechamento e adendo.
-- Reversão e execução: docs/delegacao/C-02-execucao.md.

create type public.daily_report_status as enum ('draft', 'closed');
create type public.daily_report_weather as enum ('sun', 'cloud', 'rain', 'storm');
create type public.daily_report_workforce_kind as enum ('own', 'third');

create table public.daily_reports (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  project_id uuid not null,
  report_date date not null check (isfinite(report_date) and report_date <= (now() at time zone 'America/Sao_Paulo')::date),
  status public.daily_report_status not null default 'draft',
  weather_morning public.daily_report_weather,
  weather_afternoon public.daily_report_weather,
  workable_morning boolean,
  workable_afternoon boolean,
  morning_note text check (length(morning_note) <= 500 and morning_note !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M'),
  afternoon_note text check (length(afternoon_note) <= 500 and afternoon_note !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M'),
  no_activity boolean not null default false,
  revision integer not null default 0 check (revision >= 0),
  closed_at timestamptz,
  closed_by uuid references auth.users(id),
  closed_by_name text,
  content_hash text check (content_hash ~ '^[0-9a-f]{64}$'),
  prev_chain_hash text check (prev_chain_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  unique (organization_id, project_id, id),
  unique (project_id, report_date),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  check (
    (status = 'draft' and closed_at is null and closed_by is null and closed_by_name is null and content_hash is null and prev_chain_hash is null)
    or (status = 'closed' and closed_at is not null and closed_by is not null and content_hash is not null and prev_chain_hash is not null)
  )
);

create table public.daily_report_entries (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null,
  project_id uuid not null,
  daily_report_id uuid not null,
  type text not null default 'workforce' check (type = 'workforce'),
  role_name text not null check (length(trim(role_name)) between 1 and 120
    and role_name !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M'),
  own_or_third public.daily_report_workforce_kind not null,
  quantity numeric not null check (quantity >= 0 and quantity < 'Infinity' and trunc(quantity) = quantity),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  foreign key (organization_id, project_id, daily_report_id)
    references public.daily_reports(organization_id, project_id, id)
);
create index daily_report_entries_report_idx
  on public.daily_report_entries (organization_id, project_id, daily_report_id);

create table public.daily_report_addenda (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null,
  project_id uuid not null,
  daily_report_id uuid not null,
  text text not null check (length(trim(text)) between 1 and 4000
    and text !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M'),
  author_name text,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  foreign key (organization_id, project_id, daily_report_id)
    references public.daily_reports(organization_id, project_id, id)
);
create index daily_report_addenda_report_idx
  on public.daily_report_addenda (organization_id, project_id, daily_report_id);

-- Metadados da assinatura ficam fora da consulta da equipe e da auditoria genérica.
create table app.daily_report_closure_proofs (
  daily_report_id uuid primary key references public.daily_reports(id),
  ip inet,
  user_agent text
);
alter table app.daily_report_closure_proofs enable row level security;
alter table app.daily_report_closure_proofs force row level security;
revoke all on app.daily_report_closure_proofs from public, anon, authenticated, service_role;
create trigger immutable before update or delete on app.daily_report_closure_proofs
  for each row execute function app.prevent_change();
create trigger immutable_truncate before truncate on app.daily_report_closure_proofs
  for each statement execute function app.prevent_change();

-- Recibo privado da fila. O mesmo envio pode ser confirmado depois de perda de resposta ou de fechamento.
create table app.daily_report_draft_operations (
  id uuid primary key,
  organization_id uuid not null,
  project_id uuid not null,
  daily_report_id uuid not null,
  actor uuid not null references auth.users(id),
  request_hash text not null,
  revision integer not null,
  foreign key (organization_id, project_id, daily_report_id) references public.daily_reports(organization_id, project_id, id)
);
alter table app.daily_report_draft_operations enable row level security;
alter table app.daily_report_draft_operations force row level security;
revoke all on app.daily_report_draft_operations from public, anon, authenticated, service_role;

alter table public.daily_reports enable row level security;
alter table public.daily_reports force row level security;
alter table public.daily_report_entries enable row level security;
alter table public.daily_report_entries force row level security;
alter table public.daily_report_addenda enable row level security;
alter table public.daily_report_addenda force row level security;
revoke all on public.daily_reports, public.daily_report_entries, public.daily_report_addenda
  from public, anon, authenticated, service_role;
grant select on public.daily_reports, public.daily_report_entries, public.daily_report_addenda to authenticated;
create policy daily_reports_select on public.daily_reports for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy daily_report_entries_select on public.daily_report_entries for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy daily_report_addenda_select on public.daily_report_addenda for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));

create trigger audit after insert or update or delete on public.daily_reports
  for each row execute function app.audit_c01_redacted('morning_note', 'afternoon_note', 'closed_by_name');
create trigger audit after insert or update or delete on public.daily_report_entries
  for each row execute function app.audit_c01_redacted('role_name');
create trigger audit after insert or update or delete on public.daily_report_addenda
  for each row execute function app.audit_c01_redacted('text', 'author_name');
create trigger set_updated_at before update on public.daily_reports
  for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.daily_report_entries
  for each row execute function app.set_updated_at();
create trigger immutable_closed before update or delete on public.daily_reports
  for each row execute function app.forbid_change_when('status', 'closed');
create trigger immutable_truncate before truncate on public.daily_reports
  for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.daily_report_entries
  for each statement execute function app.prevent_change();
create trigger immutable before update or delete on public.daily_report_addenda
  for each row execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.daily_report_addenda
  for each statement execute function app.prevent_change();

create function app.rdo_guard_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if (old.id, old.organization_id, old.project_id, old.report_date, old.created_at, old.created_by)
     is distinct from (new.id, new.organization_id, new.project_id, new.report_date, new.created_at, new.created_by) then
    raise exception 'Identidade do RDO imutável' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_identity before update on public.daily_reports
  for each row execute function app.rdo_guard_identity();

create function app.rdo_guard_entry()
returns trigger language plpgsql security definer set search_path = '' as $$
declare parent_status public.daily_report_status;
begin
  if tg_op = 'UPDATE' and (old.id, old.organization_id, old.project_id, old.daily_report_id, old.created_at, old.created_by)
     is distinct from (new.id, new.organization_id, new.project_id, new.daily_report_id, new.created_at, new.created_by) then
    raise exception 'Vínculo de efetivo imutável' using errcode = '42501';
  end if;
  select r.status into parent_status from public.daily_reports r
  where r.organization_id = coalesce(new.organization_id, old.organization_id)
    and r.project_id = coalesce(new.project_id, old.project_id) and r.id = coalesce(new.daily_report_id, old.daily_report_id)
  for update;
  if tg_table_name = 'daily_report_addenda' then
    if parent_status is distinct from 'closed' then
      raise exception 'Adendo exige RDO fechado' using errcode = '23514';
    end if;
  elsif parent_status is distinct from 'draft' then
    raise exception 'RDO fechado ou indisponível. Use um adendo para corrigir.' using errcode = '42501';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
create trigger guard_entry before insert or update or delete on public.daily_report_entries
  for each row execute function app.rdo_guard_entry();
create trigger guard_report before insert on public.daily_report_addenda
  for each row execute function app.rdo_guard_entry();

create function app.assert_rdo_project(p_org uuid, p_project uuid, p_manage boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_read_project_internal(p_org, p_project)
    or (p_manage and not app.can_manage_projects(p_org)) then
    raise exception 'Sem permissão para gravar o RDO' using errcode = '42501';
  end if;
  perform 1 from public.projects p join public.organizations o on o.id = p.organization_id
  where p.organization_id = p_org and p.id = p_project
    and o.archived_at is null and o.suspended_at is null
    and p.archived_at is null and p.status not in ('archived', 'cancelled')
  for share of p, o;
  if not found or not app.can_read_project_internal(p_org, p_project)
    or (p_manage and not app.can_manage_projects(p_org)) then
    raise exception 'Obra indisponível para gravar o RDO' using errcode = '42501';
  end if;
end;
$$;

create function app.rdo_close_payload(p_report public.daily_reports, p_closed_at timestamptz, p_closed_by uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'schema_version', 1, 'id', p_report.id, 'organization_id', p_report.organization_id,
    'project_id', p_report.project_id, 'report_date', p_report.report_date, 'created_by', p_report.created_by,
    'created_at', to_char(p_report.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'closed_at', to_char(p_closed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
    'closed_by', p_closed_by, 'closed_by_name', p_report.closed_by_name,
    'weather_morning', p_report.weather_morning, 'weather_afternoon', p_report.weather_afternoon,
    'workable_morning', p_report.workable_morning, 'workable_afternoon', p_report.workable_afternoon,
    'morning_note', p_report.morning_note, 'afternoon_note', p_report.afternoon_note, 'no_activity', p_report.no_activity,
    'workforce', coalesce((
      select jsonb_agg(jsonb_build_object('id', e.id, 'role_name', e.role_name, 'own_or_third', e.own_or_third,
        'quantity', trim_scale(e.quantity), 'created_by', e.created_by) order by e.id)
      from public.daily_report_entries e where e.organization_id = p_report.organization_id
        and e.project_id = p_report.project_id and e.daily_report_id = p_report.id
    ), '[]'::jsonb)
  );
$$;

-- A versão do relatório evita que um formulário antigo sobrescreva as alterações de outro aparelho.
create function public.save_daily_report_draft(
  p_org uuid, p_project uuid, p_report uuid, p_date date, p_revision integer,
  p_morning public.daily_report_weather default null, p_afternoon public.daily_report_weather default null,
  p_workable_morning boolean default null, p_workable_afternoon boolean default null, p_workforce jsonb default '[]',
  p_no_activity boolean default false, p_morning_note text default null, p_afternoon_note text default null,
  p_operation uuid default null
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  draft public.daily_reports;
  receipt app.daily_report_draft_operations;
  request_digest text;
  affected int;
begin
  perform app.assert_rdo_project(p_org, p_project, false);
  if p_workforce is null or jsonb_typeof(p_workforce) <> 'array' then
    raise exception 'Informe o efetivo como uma lista' using errcode = '23514';
  end if;
  if jsonb_array_length(p_workforce) > 200 then
    raise exception 'Informe até 200 linhas de efetivo por RDO' using errcode = '23514';
  end if;
  if exists (select 1 from jsonb_to_recordset(p_workforce) as item(id uuid) group by id having count(*) > 1) then
    raise exception 'Há linhas de efetivo repetidas' using errcode = '23514';
  end if;

  insert into public.daily_reports (id, organization_id, project_id, report_date)
  values (p_report, p_org, p_project, p_date) on conflict do nothing;
  select * into draft from public.daily_reports r
  where r.organization_id = p_org and r.project_id = p_project and r.report_date = p_date for update;
  if not found then
    raise exception 'Identificador de RDO indisponível' using errcode = '42501';
  end if;
  if draft.id is distinct from p_report then
    raise exception 'Já existe um RDO para esta data. Abra o registro existente.' using errcode = '23505';
  end if;
  perform app.assert_rdo_project(p_org, p_project, false);
  if p_operation is not null then
    request_digest := app.sha256_jsonb(jsonb_build_array(p_date, p_revision, p_morning, p_afternoon,
      p_workable_morning, p_workable_afternoon, p_workforce, p_no_activity, p_morning_note, p_afternoon_note));
    select * into receipt from app.daily_report_draft_operations where id = p_operation;
    if found then
      if (receipt.organization_id, receipt.project_id, receipt.daily_report_id, receipt.actor, receipt.request_hash)
        is distinct from (p_org, p_project, p_report, auth.uid(), request_digest) then
        raise exception 'Identificador de envio indisponível' using errcode = '42501';
      end if;
      return receipt.revision;
    end if;
  end if;
  if draft.status = 'closed' then
    raise exception 'RDO fechado. Use um adendo para corrigir.' using errcode = '42501';
  end if;
  if draft.revision is distinct from p_revision then
    raise exception 'O rascunho mudou. Recarregue o RDO antes de salvar.' using errcode = '40001';
  end if;

  insert into public.daily_report_entries (id, organization_id, project_id, daily_report_id, role_name, own_or_third, quantity)
  select e.id, p_org, p_project, p_report, trim(e.role_name), e.own_or_third, e.quantity
  from jsonb_to_recordset(p_workforce) as e(id uuid, role_name text, own_or_third public.daily_report_workforce_kind, quantity numeric)
  on conflict (id) do update set role_name = excluded.role_name, own_or_third = excluded.own_or_third, quantity = excluded.quantity
  where daily_report_entries.organization_id = excluded.organization_id
    and daily_report_entries.project_id = excluded.project_id and daily_report_entries.daily_report_id = excluded.daily_report_id;
  get diagnostics affected = row_count;
  if affected <> jsonb_array_length(p_workforce) then
    raise exception 'Linha de efetivo indisponível para este RDO' using errcode = '42501';
  end if;

  delete from public.daily_report_entries e
  where e.organization_id = p_org and e.project_id = p_project and e.daily_report_id = p_report
    and not exists (select 1 from jsonb_to_recordset(p_workforce) as item(id uuid) where item.id = e.id);

  update public.daily_reports
  set weather_morning = p_morning, weather_afternoon = p_afternoon,
    workable_morning = p_workable_morning, workable_afternoon = p_workable_afternoon,
    no_activity = p_no_activity,
    morning_note = nullif(regexp_replace(p_morning_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''),
    afternoon_note = nullif(regexp_replace(p_afternoon_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''),
    revision = revision + 1
  where id = draft.id returning revision into affected;
  if p_operation is not null then
    begin
      insert into app.daily_report_draft_operations (id, organization_id, project_id, daily_report_id, actor, request_hash, revision)
      values (p_operation, p_org, p_project, p_report, auth.uid(), request_digest, affected);
    exception when unique_violation then
      raise exception 'Identificador de envio indisponível' using errcode = '42501';
    end;
  end if;
  return affected;
end;
$$;

create function public.close_daily_report(p_report uuid, p_revision integer)
returns text language plpgsql security definer set search_path = '' as $$
declare
  report public.daily_reports;
  actor uuid := auth.uid();
  stamp timestamptz;
  digest text;
  chain text;
  previous_hash text;
  has_workforce boolean;
begin
  select * into report from public.daily_reports where id = p_report;
  if not found then raise exception 'Sem permissão para gravar o RDO' using errcode = '42501'; end if;
  perform app.assert_rdo_project(report.organization_id, report.project_id, true);
  select * into report from public.daily_reports where id = p_report for update;
  if not found then raise exception 'Sem permissão para gravar o RDO' using errcode = '42501'; end if;
  perform app.assert_rdo_project(report.organization_id, report.project_id, true);
  if report.revision is distinct from p_revision then
    raise exception 'O rascunho mudou. Recarregue e confira esta revisão antes de fechar' using errcode = '40001';
  end if;
  if report.status = 'closed' then return report.content_hash; end if;

  if report.weather_morning is null or report.weather_afternoon is null then
    raise exception 'Informe o clima nos dois turnos antes de fechar o RDO' using errcode = '23514';
  end if;
  if (report.workable_morning is false and report.morning_note is null)
    or (report.workable_afternoon is false and report.afternoon_note is null) then
    raise exception 'Informe o motivo dos turnos impraticáveis antes de fechar o RDO' using errcode = '23514';
  end if;
  select exists (select 1 from public.daily_report_entries where organization_id = report.organization_id
    and project_id = report.project_id and daily_report_id = report.id and quantity > 0) into has_workforce;
  if has_workforce and report.no_activity then
    raise exception 'Remova o efetivo positivo ou desmarque Sem atividade no dia' using errcode = '23514';
  end if;
  if not has_workforce and not report.no_activity then
    raise exception 'Informe o efetivo do dia ou marque que não houve atividade' using errcode = '23514';
  end if;

  stamp := now();
  select nullif(trim(full_name), '') into report.closed_by_name from public.profiles where id = actor;
  digest := app.sha256_jsonb(app.rdo_close_payload(report, stamp, actor));
  chain := app.chain_append(report.organization_id, 'daily_reports', p_report, digest);
  select prev_hash into previous_hash from public.integrity_ledger
  where organization_id = report.organization_id and chain_hash = chain order by seq desc limit 1;
  update public.daily_reports set status = 'closed', closed_at = stamp, closed_by = actor,
    closed_by_name = report.closed_by_name, content_hash = digest, prev_chain_hash = previous_hash
  where id = p_report;
  insert into app.daily_report_closure_proofs (daily_report_id, ip, user_agent)
  values (p_report, app.request_ip(),
    case when nullif(current_setting('request.headers', true), '') is not null then app.request_user_agent() end);
  return digest;
end;
$$;

create function public.add_daily_report_addendum(p_report uuid, p_text text, p_id uuid default app.uuid_v7())
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  report public.daily_reports;
  existing public.daily_report_addenda;
  actor uuid := auth.uid();
  stamp timestamptz;
  note text := regexp_replace(p_text, '^[[:space:]]+|[[:space:]]+$', '', 'g');
  digest text;
  signer text;
begin
  select * into report from public.daily_reports where id = p_report;
  if not found then raise exception 'Sem permissão para gravar o RDO' using errcode = '42501'; end if;
  perform app.assert_rdo_project(report.organization_id, report.project_id, true);
  if report.status <> 'closed' then raise exception 'Adendo exige RDO fechado' using errcode = '23514'; end if;
  stamp := now();
  select nullif(trim(full_name), '') into signer from public.profiles where id = actor;

  digest := app.sha256_jsonb(jsonb_build_object(
    'schema_version', 1, 'id', p_id, 'report_id', p_report, 'report_hash', report.content_hash,
    'text', note, 'created_by', actor, 'author_name', signer,
    'created_at', to_char(stamp at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')
  ));
  insert into public.daily_report_addenda (id, organization_id, project_id, daily_report_id, text, content_hash, author_name, created_at, updated_at)
  values (p_id, report.organization_id, report.project_id, p_report, note, digest, signer, stamp, stamp)
  on conflict (id) do nothing;
  if not found then
    select * into existing from public.daily_report_addenda where id = p_id;
    if not found or (existing.daily_report_id, existing.created_by, existing.text) is distinct from (p_report, actor, note) then
      raise exception 'Identificador de adendo indisponível' using errcode = '42501';
    end if;
    return existing.id;
  end if;
  perform app.chain_append(report.organization_id, 'daily_report_addenda', p_id, digest);
  return p_id;
end;
$$;

revoke execute on function app.assert_rdo_project(uuid, uuid, boolean), app.rdo_guard_entry(), app.rdo_guard_identity(),
  app.rdo_close_payload(public.daily_reports, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function
  public.save_daily_report_draft(uuid, uuid, uuid, date, integer, public.daily_report_weather, public.daily_report_weather, boolean, boolean, jsonb, boolean, text, text, uuid),
  public.close_daily_report(uuid, integer), public.add_daily_report_addendum(uuid, text, uuid) from public, anon, authenticated, service_role;
grant execute on function
  public.save_daily_report_draft(uuid, uuid, uuid, date, integer, public.daily_report_weather, public.daily_report_weather, boolean, boolean, jsonb, boolean, text, text, uuid),
  public.close_daily_report(uuid, integer), public.add_daily_report_addendum(uuid, text, uuid) to authenticated;
