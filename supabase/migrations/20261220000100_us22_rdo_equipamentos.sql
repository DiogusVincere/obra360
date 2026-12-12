-- US-22 · RDO: equipamentos e anotações livres opcionais.
-- Execução e verificação: docs/delegacao/US-22-execucao.md.
--
-- Reversão documentada (só com banco sem RDO fechado que contenha equipamentos ou anotações novas, pois RDO
-- fechado é imutável e seu hash depende desse conteúdo; em ambiente com dados, reverta a interface e mantenha o banco):
--   1. delete from public.daily_report_entries where type = 'equipment';  (somente rascunhos)
--   2. update public.daily_reports set materials_note = null, visits_note = null, occurrences_note = null,
--        pending_note = null, next_day_plan = null;  (somente rascunhos)
--   3. drop function public.save_daily_report_draft(uuid, uuid, uuid, date, integer, public.daily_report_weather,
--        public.daily_report_weather, boolean, boolean, jsonb, boolean, text, text, uuid, jsonb, text, text, text, text, text);
--   4. Recriar, a partir de 20261210000100_c02_rdo.sql, public.save_daily_report_draft (14 parâmetros), seus grants,
--      app.rdo_close_payload, public.close_daily_report e o gatilho audit de public.daily_reports.
--   5. alter table public.daily_report_entries drop constraint daily_report_entries_type_check,
--        add constraint daily_report_entries_type_check check (type = 'workforce');
--   6. alter table public.daily_reports drop column materials_note, drop column visits_note,
--        drop column occurrences_note, drop column pending_note, drop column next_day_plan;
--   7. alter table public.daily_report_entries drop constraint daily_report_entries_quantity_max;
--
-- Revisão (achados externos do PR #29): quantity já recusa NaN e Infinity (em numeric, NaN é maior que Infinity e falha
-- em `quantity < 'Infinity'`); o teto abaixo evita valores absurdos que o hash e o PDF teriam de carregar.
-- status e no_activity são NOT NULL (status é enum draft/closed), então não há guarda aberta por NULL. As funções daqui
-- exigem auth.uid() não nulo de forma explícita. Os gatilhos do RDO não têm exceção por papel nem lista de bloqueio
-- ampla: forbid_change_when('status','closed') cobre um enum de dois valores e rdo_guard_entry exige RDO em rascunho.

alter table public.daily_report_entries drop constraint daily_report_entries_type_check;
alter table public.daily_report_entries
  add constraint daily_report_entries_type_check check (type in ('workforce', 'equipment'));

-- Quantidade finita (já garantida pela constraint original) e com teto de 100000 por linha.
alter table public.daily_report_entries
  add constraint daily_report_entries_quantity_max check (quantity <= 100000);

alter table public.daily_reports
  add column materials_note text check (length(materials_note) <= 2000 and materials_note !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M'),
  add column visits_note text check (length(visits_note) <= 2000 and visits_note !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M'),
  add column occurrences_note text check (length(occurrences_note) <= 2000 and occurrences_note !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M'),
  add column pending_note text check (length(pending_note) <= 2000 and pending_note !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M'),
  add column next_day_plan text check (length(next_day_plan) <= 2000 and next_day_plan !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M');

-- Texto livre fica fora da auditoria genérica, como as demais observações.
drop trigger audit on public.daily_reports;
create trigger audit after insert or update or delete on public.daily_reports
  for each row execute function app.audit_c01_redacted('morning_note', 'afternoon_note', 'closed_by_name',
    'materials_note', 'visits_note', 'occurrences_note', 'pending_note', 'next_day_plan');

-- Equipamentos e anotações entram no hash somente quando existem: o hash dos RDOs já fechados continua reproduzível.
create or replace function app.rdo_close_payload(p_report public.daily_reports, p_closed_at timestamptz, p_closed_by uuid)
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
        and e.project_id = p_report.project_id and e.daily_report_id = p_report.id and e.type = 'workforce'
    ), '[]'::jsonb)
  )
  || coalesce((
    select jsonb_build_object('equipment', jsonb_agg(jsonb_build_object('id', e.id, 'role_name', e.role_name,
      'own_or_third', e.own_or_third, 'quantity', trim_scale(e.quantity), 'created_by', e.created_by) order by e.id))
    from public.daily_report_entries e where e.organization_id = p_report.organization_id
      and e.project_id = p_report.project_id and e.daily_report_id = p_report.id and e.type = 'equipment'
    having count(*) > 0
  ), '{}'::jsonb)
  || case when p_report.materials_note is not null then jsonb_build_object('materials_note', p_report.materials_note) else '{}'::jsonb end
  || case when p_report.visits_note is not null then jsonb_build_object('visits_note', p_report.visits_note) else '{}'::jsonb end
  || case when p_report.occurrences_note is not null then jsonb_build_object('occurrences_note', p_report.occurrences_note) else '{}'::jsonb end
  || case when p_report.pending_note is not null then jsonb_build_object('pending_note', p_report.pending_note) else '{}'::jsonb end
  || case when p_report.next_day_plan is not null then jsonb_build_object('next_day_plan', p_report.next_day_plan) else '{}'::jsonb end;
$$;

-- p_equipment null preserva os equipamentos; array os substitui. Nota null não altera; texto vazio limpa.
drop function public.save_daily_report_draft(uuid, uuid, uuid, date, integer, public.daily_report_weather,
  public.daily_report_weather, boolean, boolean, jsonb, boolean, text, text, uuid);

create function public.save_daily_report_draft(
  p_org uuid, p_project uuid, p_report uuid, p_date date, p_revision integer,
  p_morning public.daily_report_weather default null, p_afternoon public.daily_report_weather default null,
  p_workable_morning boolean default null, p_workable_afternoon boolean default null, p_workforce jsonb default '[]',
  p_no_activity boolean default false, p_morning_note text default null, p_afternoon_note text default null,
  p_operation uuid default null,
  p_equipment jsonb default null, p_materials_note text default null, p_visits_note text default null,
  p_occurrences_note text default null, p_pending_note text default null, p_next_day_plan text default null
)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  draft public.daily_reports;
  receipt app.daily_report_draft_operations;
  request_digest text;
  affected int;
begin
  if auth.uid() is null then
    raise exception 'Sem permissão para gravar o RDO' using errcode = '42501';
  end if;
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
  if p_equipment is not null then
    if jsonb_typeof(p_equipment) <> 'array' then
      raise exception 'Informe os equipamentos como uma lista' using errcode = '23514';
    end if;
    if jsonb_array_length(p_equipment) > 200 then
      raise exception 'Informe até 200 linhas de equipamentos por RDO' using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_to_recordset(p_equipment) as item(id uuid) group by id having count(*) > 1) then
      raise exception 'Há linhas de equipamentos repetidas' using errcode = '23514';
    end if;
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
    -- Sem os campos novos o digest é o mesmo de antes: recibos de envios antigos continuam confirmáveis.
    request_digest := app.sha256_jsonb(jsonb_build_array(p_date, p_revision, p_morning, p_afternoon,
      p_workable_morning, p_workable_afternoon, p_workforce, p_no_activity, p_morning_note, p_afternoon_note)
      || case when p_equipment is null and p_materials_note is null and p_visits_note is null
          and p_occurrences_note is null and p_pending_note is null and p_next_day_plan is null then '[]'::jsonb
        else jsonb_build_array(p_equipment, p_materials_note, p_visits_note, p_occurrences_note, p_pending_note, p_next_day_plan) end);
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

  insert into public.daily_report_entries (id, organization_id, project_id, daily_report_id, type, role_name, own_or_third, quantity)
  select e.id, p_org, p_project, p_report, 'workforce', trim(e.role_name), e.own_or_third, e.quantity
  from jsonb_to_recordset(p_workforce) as e(id uuid, role_name text, own_or_third public.daily_report_workforce_kind, quantity numeric)
  on conflict (id) do update set role_name = excluded.role_name, own_or_third = excluded.own_or_third, quantity = excluded.quantity
  where daily_report_entries.organization_id = excluded.organization_id
    and daily_report_entries.project_id = excluded.project_id and daily_report_entries.daily_report_id = excluded.daily_report_id
    and daily_report_entries.type = 'workforce';
  get diagnostics affected = row_count;
  if affected <> jsonb_array_length(p_workforce) then
    raise exception 'Linha de efetivo indisponível para este RDO' using errcode = '42501';
  end if;

  delete from public.daily_report_entries e
  where e.organization_id = p_org and e.project_id = p_project and e.daily_report_id = p_report and e.type = 'workforce'
    and not exists (select 1 from jsonb_to_recordset(p_workforce) as item(id uuid) where item.id = e.id);

  if p_equipment is not null then
    insert into public.daily_report_entries (id, organization_id, project_id, daily_report_id, type, role_name, own_or_third, quantity)
    select e.id, p_org, p_project, p_report, 'equipment', trim(e.role_name), e.own_or_third, e.quantity
    from jsonb_to_recordset(p_equipment) as e(id uuid, role_name text, own_or_third public.daily_report_workforce_kind, quantity numeric)
    on conflict (id) do update set role_name = excluded.role_name, own_or_third = excluded.own_or_third, quantity = excluded.quantity
    where daily_report_entries.organization_id = excluded.organization_id
      and daily_report_entries.project_id = excluded.project_id and daily_report_entries.daily_report_id = excluded.daily_report_id
      and daily_report_entries.type = 'equipment';
    get diagnostics affected = row_count;
    if affected <> jsonb_array_length(p_equipment) then
      raise exception 'Linha de equipamento indisponível para este RDO' using errcode = '42501';
    end if;

    delete from public.daily_report_entries e
    where e.organization_id = p_org and e.project_id = p_project and e.daily_report_id = p_report and e.type = 'equipment'
      and not exists (select 1 from jsonb_to_recordset(p_equipment) as item(id uuid) where item.id = e.id);
  end if;

  update public.daily_reports
  set weather_morning = p_morning, weather_afternoon = p_afternoon,
    workable_morning = p_workable_morning, workable_afternoon = p_workable_afternoon,
    no_activity = p_no_activity,
    morning_note = nullif(regexp_replace(p_morning_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''),
    afternoon_note = nullif(regexp_replace(p_afternoon_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), ''),
    materials_note = case when p_materials_note is null then materials_note
      else nullif(regexp_replace(p_materials_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
    visits_note = case when p_visits_note is null then visits_note
      else nullif(regexp_replace(p_visits_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
    occurrences_note = case when p_occurrences_note is null then occurrences_note
      else nullif(regexp_replace(p_occurrences_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
    pending_note = case when p_pending_note is null then pending_note
      else nullif(regexp_replace(p_pending_note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
    next_day_plan = case when p_next_day_plan is null then next_day_plan
      else nullif(regexp_replace(p_next_day_plan, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '') end,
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

-- O efetivo positivo do fechamento considera só linhas de efetivo; equipamento não substitui pessoas.
create or replace function public.close_daily_report(p_report uuid, p_revision integer)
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
  if actor is null then
    raise exception 'Sem permissão para gravar o RDO' using errcode = '42501';
  end if;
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
    and project_id = report.project_id and daily_report_id = report.id and type = 'workforce' and quantity > 0) into has_workforce;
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

revoke execute on function app.rdo_close_payload(public.daily_reports, timestamptz, uuid) from public, anon, authenticated;
revoke execute on function
  public.save_daily_report_draft(uuid, uuid, uuid, date, integer, public.daily_report_weather, public.daily_report_weather, boolean, boolean, jsonb, boolean, text, text, uuid, jsonb, text, text, text, text, text),
  public.close_daily_report(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function
  public.save_daily_report_draft(uuid, uuid, uuid, date, integer, public.daily_report_weather, public.daily_report_weather, boolean, boolean, jsonb, boolean, text, text, uuid, jsonb, text, text, text, text, text),
  public.close_daily_report(uuid, integer) to authenticated;
