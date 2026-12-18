-- US-22 · RDO: serviços da EAP executados no dia e fotos do dia, ambos opcionais para fechar o RDO.
-- Execução e verificação: docs/delegacao/US-22-execucao.md.
--
-- [HIPÓTESE] a confirmar com o Renan (pergunta R7): as duas seções são opcionais para fechar o RDO.
-- O que o fechamento confere é só a consistência: foto vinculada precisa estar registrada e completa no servidor.
--
-- Reversão documentada (só com banco sem RDO fechado que contenha serviços ou fotos, pois RDO fechado é imutável e
-- seu hash depende desse conteúdo; em ambiente com dados, reverta a interface e mantenha o banco):
--   1. Esvaziar as duas tabelas (somente rascunhos; os gatilhos de imutabilidade exigem desabilitá-los na manutenção).
--   2. Remover public.save_daily_report_draft com 22 parâmetros (os 20 anteriores mais jsonb, jsonb).
--   3. Recriar, a partir de 20261220000100_us22_rdo_equipamentos.sql, public.save_daily_report_draft (20 parâmetros),
--      seus grants, app.rdo_close_payload e public.close_daily_report.
--   4. Apagar as duas linhas de app.data_export_tables e remover as tabelas public.daily_report_photos e public.daily_report_services e as funções
--      app.rdo_guard_photo() e app.rdo_guard_service().
--
-- Fotos: o identificador da foto nasce no aparelho e a foto sobe pela fila offline (attachment.upload), em ordem
-- independente do rascunho. Por isso o vínculo NÃO tem chave estrangeira para attachments: o rascunho pode chegar antes da
-- foto. Unicidade e gatilho valem só dentro da empresa e da obra, para a resposta não revelar nem reservar foto alheia:
-- o identificador de outra obra se comporta como o de uma foto ainda não enviada. O fechamento exige a foto registrada
-- e completa na mesma empresa e obra. A leitura sempre junta pelos três campos.

create table public.daily_report_services (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null,
  project_id uuid not null,
  daily_report_id uuid not null,
  wbs_node_id uuid not null,
  -- Nome do serviço no momento do último rascunho, copiado do servidor: o RDO fechado não muda se a EAP for renomeada.
  node_name text not null check (length(trim(node_name)) between 1 and 200),
  note text check (length(note) <= 500 and note !~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  unique (daily_report_id, wbs_node_id),
  foreign key (organization_id, project_id, daily_report_id)
    references public.daily_reports(organization_id, project_id, id),
  foreign key (organization_id, project_id, wbs_node_id)
    references public.wbs_nodes(organization_id, project_id, id)
);
create index daily_report_services_report_idx
  on public.daily_report_services (organization_id, project_id, daily_report_id);

create table public.daily_report_photos (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null,
  project_id uuid not null,
  daily_report_id uuid not null,
  attachment_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  unique (organization_id, project_id, attachment_id),
  foreign key (organization_id, project_id, daily_report_id)
    references public.daily_reports(organization_id, project_id, id)
);
create index daily_report_photos_report_idx
  on public.daily_report_photos (organization_id, project_id, daily_report_id);

alter table public.daily_report_services enable row level security;
alter table public.daily_report_services force row level security;
alter table public.daily_report_photos enable row level security;
alter table public.daily_report_photos force row level security;
revoke all on public.daily_report_services, public.daily_report_photos from public, anon, authenticated, service_role;
grant select on public.daily_report_services, public.daily_report_photos to authenticated;
create policy daily_report_services_select on public.daily_report_services for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy daily_report_photos_select on public.daily_report_photos for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));

create trigger audit after insert or update or delete on public.daily_report_services
  for each row execute function app.audit_c01_redacted('note');
create trigger audit after insert or update or delete on public.daily_report_photos
  for each row execute function app.audit();
create trigger set_updated_at before update on public.daily_report_services
  for each row execute function app.set_updated_at();
create trigger immutable_truncate before truncate on public.daily_report_services
  for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.daily_report_photos
  for each statement execute function app.prevent_change();
create trigger immutable before update on public.daily_report_photos
  for each row execute function app.prevent_change();
-- RDO fechado trava inserção, alteração e exclusão (a mesma guarda do efetivo).
create trigger guard_entry before insert or update or delete on public.daily_report_services
  for each row execute function app.rdo_guard_entry();
create trigger guard_entry before insert or update or delete on public.daily_report_photos
  for each row execute function app.rdo_guard_entry();

create function app.rdo_guard_service()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.wbs_node_id is distinct from old.wbs_node_id then
      raise exception 'O serviço do RDO não pode ser trocado' using errcode = '42501';
    end if;
    return new;
  end if;
  -- A regra vale ao criar o vínculo: linha já gravada continua salvável se o nó virar grupo ou for inativado.
  if exists (select 1 from public.daily_report_services e where e.id = new.id
    and e.daily_report_id = new.daily_report_id and e.wbs_node_id = new.wbs_node_id) then
    return new;
  end if;
  if not exists (select 1 from public.wbs_nodes n where n.organization_id = new.organization_id
    and n.project_id = new.project_id and n.id = new.wbs_node_id and n.kind = 'service') then
    raise exception 'Serviço da EAP inexistente nesta obra' using errcode = '23503';
  end if;
  return new;
end;
$$;
create trigger guard_service before insert or update on public.daily_report_services
  for each row execute function app.rdo_guard_service();

create function app.rdo_guard_photo()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Foto ainda não registrada é aceita (a fila pode enviar o rascunho antes). Só a própria obra é consultada.
  if exists (select 1 from public.attachments a where a.id = new.attachment_id
    and a.organization_id = new.organization_id and a.project_id = new.project_id and a.kind::text <> 'photo') then
    raise exception 'Foto indisponível para este RDO' using errcode = '42501';
  end if;
  return new;
end;
$$;
create trigger guard_photo before insert on public.daily_report_photos
  for each row execute function app.rdo_guard_photo();
revoke execute on function app.rdo_guard_service(), app.rdo_guard_photo() from public, anon, authenticated;

-- Exportação da empresa (C-04): as duas tabelas saem junto com o RDO (sem coluna sensível além do que o RDO já exporta).
insert into app.data_export_tables (table_name, scope, excluded_columns, included_columns, position) values
  ('daily_report_services', 'organization_id', '{}', '{}', 245),
  ('daily_report_photos', 'organization_id', '{}', '{}', 246);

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
  || case when p_report.next_day_plan is not null then jsonb_build_object('next_day_plan', p_report.next_day_plan) else '{}'::jsonb end
  -- Serviços e fotos entram só quando existem: o hash dos RDOs já fechados continua reproduzível.
  || coalesce((
    select jsonb_build_object('services', jsonb_agg(jsonb_build_object('id', s.id, 'wbs_node_id', s.wbs_node_id,
      'node_name', s.node_name, 'note', s.note, 'created_by', s.created_by) order by s.id))
    from public.daily_report_services s where s.organization_id = p_report.organization_id
      and s.project_id = p_report.project_id and s.daily_report_id = p_report.id
    having count(*) > 0
  ), '{}'::jsonb)
  || coalesce((
    select jsonb_build_object('photos', jsonb_agg(jsonb_build_object('attachment_id', p.attachment_id,
      'sha256_stored', a.sha256_stored, 'description', a.description,
      'captured_at', to_char(a.captured_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
      'created_by', p.created_by) order by p.attachment_id))
    from public.daily_report_photos p
    join public.attachments a on a.id = p.attachment_id and a.organization_id = p.organization_id
      and a.project_id = p.project_id
    where p.organization_id = p_report.organization_id and p.project_id = p_report.project_id
      and p.daily_report_id = p_report.id
    having count(*) > 0
  ), '{}'::jsonb);
$$;

-- A assinatura muda (dois parâmetros no fim): a função anterior sai para não haver sobrecarga ambígua.
drop function public.save_daily_report_draft(uuid, uuid, uuid, date, integer, public.daily_report_weather, public.daily_report_weather, boolean, boolean, jsonb, boolean, text, text, uuid, jsonb, text, text, text, text, text);

create function public.save_daily_report_draft(
  p_org uuid, p_project uuid, p_report uuid, p_date date, p_revision integer,
  p_morning public.daily_report_weather default null, p_afternoon public.daily_report_weather default null,
  p_workable_morning boolean default null, p_workable_afternoon boolean default null, p_workforce jsonb default '[]',
  p_no_activity boolean default false, p_morning_note text default null, p_afternoon_note text default null,
  p_operation uuid default null,
  p_equipment jsonb default null, p_materials_note text default null, p_visits_note text default null,
  p_occurrences_note text default null, p_pending_note text default null, p_next_day_plan text default null,
  p_services jsonb default null, p_photos jsonb default null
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

  if p_services is not null then
    if jsonb_typeof(p_services) <> 'array' then
      raise exception 'Informe os serviços como uma lista' using errcode = '23514';
    end if;
    if jsonb_array_length(p_services) > 100 then
      raise exception 'Informe até 100 serviços por RDO' using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_to_recordset(p_services) as item(id uuid, wbs_node_id uuid)
      group by item.wbs_node_id having count(*) > 1 or item.wbs_node_id is null)
      or exists (select 1 from jsonb_to_recordset(p_services) as item(id uuid) group by id having count(*) > 1 or id is null) then
      raise exception 'Há serviços repetidos ou incompletos' using errcode = '23514';
    end if;
    -- Mesma regra do CHECK da coluna, mas aqui a mensagem não repete o texto digitado (o CHECK o copia para o log).
    if exists (select 1 from jsonb_to_recordset(p_services) as item(note text)
      where length(item.note) > 500 or item.note ~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M') then
      raise exception 'A observação do serviço deve ter até 500 caracteres e não pode conter CPF' using errcode = '23514';
    end if;
  end if;
  if p_photos is not null then
    if jsonb_typeof(p_photos) <> 'array' or exists (select 1 from jsonb_array_elements(p_photos) i where jsonb_typeof(i) <> 'string') then
      raise exception 'Informe as fotos como uma lista de identificadores' using errcode = '23514';
    end if;
    begin
      perform i::uuid from jsonb_array_elements_text(p_photos) i;
    exception when invalid_text_representation then
      raise exception 'Identificador de foto inválido' using errcode = '23514';
    end;
    if jsonb_array_length(p_photos) > 100 then
      raise exception 'Informe até 100 fotos por RDO' using errcode = '23514';
    end if;
    if exists (select 1 from jsonb_array_elements_text(p_photos) i group by i::uuid having count(*) > 1) then
      raise exception 'Há fotos repetidas' using errcode = '23514';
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
      || case when p_services is not null or p_photos is not null then jsonb_build_array(p_equipment, p_materials_note,
          p_visits_note, p_occurrences_note, p_pending_note, p_next_day_plan)
        when p_equipment is null and p_materials_note is null and p_visits_note is null
          and p_occurrences_note is null and p_pending_note is null and p_next_day_plan is null then '[]'::jsonb
        else jsonb_build_array(p_equipment, p_materials_note, p_visits_note, p_occurrences_note, p_pending_note, p_next_day_plan) end
      || case when p_services is null and p_photos is null then '[]'::jsonb
        else jsonb_build_array(p_services, p_photos) end);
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

  if p_services is not null then
    -- Apagar antes de inserir: refazer a linha do mesmo serviço (outro id) não pode bater na unicidade por serviço.
    delete from public.daily_report_services s
    where s.organization_id = p_org and s.project_id = p_project and s.daily_report_id = p_report
      and not exists (select 1 from jsonb_to_recordset(p_services) as item(id uuid) where item.id = s.id);
    insert into public.daily_report_services (id, organization_id, project_id, daily_report_id, wbs_node_id, node_name, note)
    select s.id, p_org, p_project, p_report, s.wbs_node_id, n.name,
      nullif(regexp_replace(s.note, '^[[:space:]]+|[[:space:]]+$', '', 'g'), '')
    from jsonb_to_recordset(p_services) as s(id uuid, wbs_node_id uuid, note text)
    join public.wbs_nodes n on n.organization_id = p_org and n.project_id = p_project and n.id = s.wbs_node_id
      -- Só serviço ativo (ele e os grupos acima) entra em linha nova; a linha já gravada continua salvável.
      and ((n.kind = 'service' and app.wbs_chain_active(p_org, p_project, n.path))
        or exists (select 1 from public.daily_report_services e where e.id = s.id and e.daily_report_id = p_report
          and e.wbs_node_id = s.wbs_node_id))
    on conflict (id) do update set note = excluded.note, node_name = excluded.node_name
    where daily_report_services.organization_id = excluded.organization_id
      and daily_report_services.project_id = excluded.project_id
      and daily_report_services.daily_report_id = excluded.daily_report_id
      and daily_report_services.wbs_node_id = excluded.wbs_node_id;
    get diagnostics affected = row_count;
    if affected <> jsonb_array_length(p_services) then
      raise exception 'Serviço indisponível para este RDO' using errcode = '42501';
    end if;
  end if;

  if p_photos is not null then
    insert into public.daily_report_photos (organization_id, project_id, daily_report_id, attachment_id)
    select p_org, p_project, p_report, i::uuid from jsonb_array_elements_text(p_photos) i
    on conflict (organization_id, project_id, attachment_id) do nothing;
    if (select count(*) from public.daily_report_photos p where p.organization_id = p_org and p.project_id = p_project
      and p.daily_report_id = p_report and p.attachment_id in (select i::uuid from jsonb_array_elements_text(p_photos) i))
      <> jsonb_array_length(p_photos) then
      raise exception 'Foto indisponível para este RDO' using errcode = '42501';
    end if;
    delete from public.daily_report_photos p
    where p.organization_id = p_org and p.project_id = p_project and p.daily_report_id = p_report
      and p.attachment_id not in (select i::uuid from jsonb_array_elements_text(p_photos) i);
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

  -- Foto vinculada precisa estar registrada e completa: a fila envia as fotos e o rascunho em ordens independentes.
  if exists (select 1 from public.daily_report_photos p where p.daily_report_id = report.id and not exists (
    select 1 from public.attachments a where a.id = p.attachment_id and a.organization_id = p.organization_id
      and a.project_id = p.project_id and a.kind::text = 'photo' and a.upload_status = 'complete')) then
    raise exception 'Há fotos do RDO ainda não enviadas ao servidor. Aguarde a sincronização' using errcode = '23514';
  end if;

  -- A legenda vai no PDF ao renderizador externo: mesma regra de CPF dos outros textos livres do RDO.
  if exists (select 1 from public.daily_report_photos p join public.attachments a on a.id = p.attachment_id
    and a.organization_id = p.organization_id and a.project_id = p.project_id
    where p.daily_report_id = report.id and a.description ~ '\m[0-9]{3}[.]?[0-9]{3}[.]?[0-9]{3}[-]?[0-9]{2}\M') then
    raise exception 'A legenda de uma foto do RDO contém CPF. Desvincule a foto antes de fechar' using errcode = '23514';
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
  public.save_daily_report_draft(uuid, uuid, uuid, date, integer, public.daily_report_weather, public.daily_report_weather, boolean, boolean, jsonb, boolean, text, text, uuid, jsonb, text, text, text, text, text, jsonb, jsonb),
  public.close_daily_report(uuid, integer) from public, anon, authenticated, service_role;
grant execute on function
  public.save_daily_report_draft(uuid, uuid, uuid, date, integer, public.daily_report_weather, public.daily_report_weather, boolean, boolean, jsonb, boolean, text, text, uuid, jsonb, text, text, text, text, text, jsonb, jsonb),
  public.close_daily_report(uuid, integer) to authenticated;
