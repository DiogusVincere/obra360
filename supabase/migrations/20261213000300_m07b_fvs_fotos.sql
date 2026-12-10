-- Módulo 7b — Fotos como evidência da FVS e da NC; foto obrigatória por item; serviço oculto sem foto.
--
-- O que o sistema faz: guarda quais fotos do serviço (módulo 4b) sustentam cada item da FVS e cada NC, inclui a
-- referência e o SHA-256 dessas fotos no conteúdo com hash da FVS, e bloqueia a conclusão quando falta foto exigida
-- pelo modelo ou, com `settings.require_photo_hidden_work`, a aprovação de serviço oculto sem foto.
-- O que continua com o profissional habilitado: decidir quais itens exigem foto e se a foto basta como evidência.
--
-- A foto é sempre enviada pelo fluxo do 4b (vinculada ao serviço, fila offline, hash no aparelho). Aqui só se
-- escolhe, entre as fotos do serviço, quais entram na FVS ou na NC. Assim a evidência não tem outro caminho de envio.
--
-- Travas: FVS (como as respostas); NC (como a edição). service_role: só leitura. Auditoria: só ids, sem texto livre.
--
-- Reversão:
--   drop function public.add_inspection_photo(uuid, uuid, uuid), public.remove_inspection_photo(uuid, uuid, uuid),
--     public.add_nonconformity_photo(uuid, uuid), app.inspection_photo_refs(uuid, uuid),
--     app.check_inspection_photos() cascade, app.guard_inspection_photo() cascade;
--   drop table public.inspection_photos, public.nonconformity_photos;
--   e recriar save_inspection_template_draft e app.inspection_payload como na migração 20261211000100.
--   FVS concluída com payload formato 2 continua válida: o hash é do payload gravado, não recalculado.

-- ---------------------------------------------------------------------------------------------------------------
-- Tabelas
-- ---------------------------------------------------------------------------------------------------------------
create table public.inspection_photos (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  inspection_id uuid not null,
  -- Nulo: foto geral da FVS (ex.: serviço oculto). Preenchido: evidência daquele item.
  item_id uuid,
  attachment_id uuid not null,
  foreign key (organization_id, inspection_id) references public.inspections(organization_id, id),
  foreign key (organization_id, item_id) references public.inspection_template_items(organization_id, id),
  foreign key (organization_id, project_id, attachment_id) references public.attachments(organization_id, project_id, id)
);
create unique index inspection_photos_unique_idx on public.inspection_photos
  (inspection_id, coalesce(item_id, '00000000-0000-0000-0000-000000000000'::uuid), attachment_id);
create index inspection_photos_org_idx on public.inspection_photos (organization_id, inspection_id);

create table public.nonconformity_photos (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  nonconformity_id uuid not null,
  attachment_id uuid not null,
  unique (nonconformity_id, attachment_id),
  foreign key (organization_id, nonconformity_id) references public.nonconformities(organization_id, id),
  foreign key (organization_id, project_id, attachment_id) references public.attachments(organization_id, project_id, id)
);
create index nonconformity_photos_org_idx on public.nonconformity_photos (organization_id, nonconformity_id);

-- FVS: muda só em rascunho, travando a FVS (a conclusão calcula o hash com a FVS travada).
create function app.guard_inspection_photo()
returns trigger language plpgsql set search_path = '' as $$
declare
  i uuid := case when tg_op = 'INSERT' then new.inspection_id else old.inspection_id end;
begin
  if tg_op = 'UPDATE' then
    raise exception 'Vínculo de foto não muda; retire e anexe de novo' using errcode = 'insufficient_privilege';
  end if;
  perform 1 from public.inspections x where x.id = i and x.status = 'draft' for update;
  if not found then
    raise exception 'FVS concluída é imutável; a correção é uma nova inspeção' using errcode = 'insufficient_privilege';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger immutable before insert or update or delete on public.inspection_photos
  for each row execute function app.guard_inspection_photo();
create trigger immutable before update or delete on public.nonconformity_photos
  for each row execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.inspection_photos
  for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.nonconformity_photos
  for each statement execute function app.prevent_change();
create trigger forbid_org_change before update on public.inspection_photos
  for each row execute function app.forbid_org_change();
create trigger audit after insert or update or delete on public.inspection_photos
  for each row execute function app.audit();
create trigger audit after insert or update or delete on public.nonconformity_photos
  for each row execute function app.audit();
revoke execute on function app.guard_inspection_photo() from public, anon, authenticated;

alter table public.inspection_photos enable row level security;
alter table public.inspection_photos force row level security;
alter table public.nonconformity_photos enable row level security;
alter table public.nonconformity_photos force row level security;
revoke all on public.inspection_photos, public.nonconformity_photos from public, anon, authenticated, service_role;
grant select on public.inspection_photos, public.nonconformity_photos to authenticated, service_role;
create policy inspection_photos_select on public.inspection_photos for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy nonconformity_photos_select on public.nonconformity_photos for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));

-- ---------------------------------------------------------------------------------------------------------------
-- Foto obrigatória por item passa a ser aceita no modelo
-- ---------------------------------------------------------------------------------------------------------------
create or replace function public.save_inspection_template_draft(p_template uuid, p_items jsonb, p_base timestamptz default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  t public.inspection_templates;
  v uuid;
  v_updated timestamptz;
  n int;
begin
  select * into t from public.inspection_templates where id = p_template;
  if not found or not app.can_manage_projects(t.organization_id) then
    raise exception 'Sem permissão para alterar o modelo de FVS' using errcode = 'insufficient_privilege';
  end if;
  select * into t from public.inspection_templates where id = p_template for update;
  if t.archived_at is not null
     or not exists (select 1 from public.organizations o where o.id = t.organization_id and o.archived_at is null for share) then
    raise exception 'Modelo ou empresa arquivados não são alterados' using errcode = 'check_violation';
  end if;
  if not app.can_manage_projects(t.organization_id) then
    raise exception 'Sem permissão para alterar o modelo de FVS' using errcode = 'insufficient_privilege';
  end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' then
    raise exception 'Itens inválidos' using errcode = 'invalid_parameter_value';
  end if;
  n := jsonb_array_length(p_items);
  if n = 0 or n > 100 then
    raise exception 'O modelo precisa ter de 1 a 100 itens' using errcode = 'check_violation';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) e
             where jsonb_typeof(e) <> 'object' or length(trim(coalesce(e ->> 'text', ''))) = 0) then
    raise exception 'Todo item precisa de texto' using errcode = 'check_violation';
  end if;

  select tv.id, tv.updated_at into v, v_updated from public.inspection_template_versions tv
  where tv.organization_id = t.organization_id and tv.template_id = t.id and tv.published_at is null;
  if found and p_base is not null and v_updated is distinct from p_base then
    raise exception 'O rascunho foi alterado por outra pessoa. Recarregue a página antes de salvar.'
      using errcode = 'check_violation';
  end if;
  -- A tela abriu um rascunho que não existe mais: outra pessoa o publicou.
  if not found and p_base is not null and p_base <> '-infinity' then
    raise exception 'O rascunho foi publicado por outra pessoa. Recarregue a página antes de salvar.'
      using errcode = 'check_violation';
  end if;
  if not found then
    insert into public.inspection_template_versions (organization_id, template_id, version)
    select t.organization_id, t.id, coalesce(max(tv.version), 0) + 1 from public.inspection_template_versions tv
    where tv.template_id = t.id
    returning id into v;
  end if;
  delete from public.inspection_template_items where version_id = v;
  insert into public.inspection_template_items (organization_id, version_id, position, text, requires_photo, required)
  select t.organization_id, v, e.ord::int, trim(e.item ->> 'text'),
    coalesce((e.item ->> 'requires_photo')::boolean, false), coalesce((e.item ->> 'required')::boolean, true)
  from jsonb_array_elements(p_items) with ordinality as e(item, ord);
  update public.inspection_template_versions set updated_at = now() where id = v;
  return v;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Conteúdo com hash (formato 2): inclui as fotos (id e SHA-256 do original enviado) por item e gerais
-- ---------------------------------------------------------------------------------------------------------------
create function app.inspection_photo_refs(p_inspection uuid, p_item uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('attachment_id', a.id, 'sha256', a.sha256_original)
    order by a.id), '[]'::jsonb)
  from public.inspection_photos p join public.attachments a on a.id = p.attachment_id
  where p.inspection_id = p_inspection and p.item_id is not distinct from p_item;
$$;
revoke execute on function app.inspection_photo_refs(uuid, uuid) from public, anon, authenticated;

create or replace function app.inspection_payload(p_inspection uuid, p_stamp timestamptz, p_result public.inspection_status,
  p_reason text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'format', 2,
    'inspection_id', i.id, 'organization_id', i.organization_id, 'project_id', i.project_id,
    'wbs_node_id', i.wbs_node_id, 'service_name', n.name, 'attempt', i.attempt,
    'previous_inspection_id', i.previous_inspection_id, 'template_version_id', i.template_version_id,
    'template_name', t.name, 'template_version', v.version,
    'result', p_result, 'reason', p_reason, 'notes', i.notes, 'inspector_id', i.created_by,
    'inspector_role', (select m.role from public.organization_members m
      where m.organization_id = i.organization_id and m.profile_id = i.created_by),
    'result_at', p_stamp,
    'answers', coalesce((
      select jsonb_agg(jsonb_build_object('position', it.position, 'item_id', it.id, 'text', it.text,
        'required', it.required, 'requires_photo', it.requires_photo, 'answer', a.answer,
        'justification', a.justification, 'photos', app.inspection_photo_refs(i.id, it.id)) order by it.position)
      from public.inspection_template_items it
      left join public.inspection_answers a on a.inspection_id = i.id and a.item_id = it.id
      where it.version_id = i.template_version_id), '[]'::jsonb),
    'photos', app.inspection_photo_refs(i.id, null))
  from public.inspections i
  join public.wbs_nodes n on n.id = i.wbs_node_id
  join public.inspection_template_versions v on v.id = i.template_version_id
  join public.inspection_templates t on t.id = v.template_id
  where i.id = p_inspection;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- Regras de conclusão: checadas quando a FVS sai do rascunho (dentro de conclude_inspection, com serviço e FVS
-- travados). Descarte não exige foto.
-- ---------------------------------------------------------------------------------------------------------------
create function app.check_inspection_photos()
returns trigger language plpgsql set search_path = '' as $$
declare
  n public.wbs_nodes;
  missing text;
begin
  if old.status <> 'draft' or new.status not in ('approved', 'rejected') then return new; end if;
  select string_agg(it.position::text, ', ' order by it.position) into missing
  from public.inspection_template_items it
  join public.inspection_answers a on a.inspection_id = new.id and a.item_id = it.id
  where it.version_id = new.template_version_id and it.requires_photo and a.answer <> 'not_applicable'
    and not exists (select 1 from public.inspection_photos p where p.inspection_id = new.id and p.item_id = it.id);
  if missing is not null then
    raise exception 'Anexe foto aos itens que exigem foto (itens %)', missing using errcode = 'check_violation';
  end if;
  if new.status = 'approved' then
    select * into n from public.wbs_nodes where id = new.wbs_node_id;
    if n.is_hidden_work
       and coalesce((select (o.settings ->> 'require_photo_hidden_work')::boolean from public.organizations o
         where o.id = new.organization_id), true)
       and not exists (select 1 from public.inspection_photos p where p.inspection_id = new.id) then
      raise exception 'Serviço oculto: anexe ao menos uma foto antes de aprovar' using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function app.check_inspection_photos() from public, anon, authenticated;
create trigger require_photos before update of status on public.inspections
  for each row execute function app.check_inspection_photos();

-- ---------------------------------------------------------------------------------------------------------------
-- RPCs
-- ---------------------------------------------------------------------------------------------------------------
-- Foto do mesmo serviço, já enviada por completo.
create function app.service_photo_ok(p_org uuid, p_project uuid, p_node uuid, p_attachment uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.attachments a
    join public.attachment_links l on l.organization_id = a.organization_id and l.attachment_id = a.id
    where a.id = p_attachment and a.organization_id = p_org and a.project_id = p_project
      and a.kind::text = 'photo' and a.upload_status = 'complete'
      and l.target_type = 'wbs_node' and (p_node is null or l.target_id = p_node));
$$;
revoke execute on function app.service_photo_ok(uuid, uuid, uuid, uuid) from public, anon, authenticated;

-- Anexa foto do serviço à FVS em andamento (p_item nulo = foto geral). Idempotente.
create function public.add_inspection_photo(p_inspection uuid, p_item uuid, p_attachment uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare ins public.inspections;
begin
  select * into ins from public.inspections where id = p_inspection;
  if not found or ins.created_by is distinct from auth.uid() or not app.can_validate_quality(ins.organization_id)
     or not app.can_read_project_internal(ins.organization_id, ins.project_id) then
    raise exception 'Sem permissão para alterar esta FVS' using errcode = 'insufficient_privilege';
  end if;
  select * into ins from public.inspections where id = p_inspection for update;
  if not app.can_validate_quality(ins.organization_id) then
    raise exception 'Sem permissão para alterar esta FVS' using errcode = 'insufficient_privilege';
  end if;
  if ins.status <> 'draft' then
    raise exception 'FVS concluída é imutável; a correção é uma nova inspeção' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(ins.organization_id, ins.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe inspeção' using errcode = 'check_violation';
  end if;
  if p_item is not null and not exists (select 1 from public.inspection_template_items it
      where it.organization_id = ins.organization_id and it.version_id = ins.template_version_id and it.id = p_item) then
    raise exception 'Item fora do modelo desta FVS' using errcode = 'check_violation';
  end if;
  if not app.service_photo_ok(ins.organization_id, ins.project_id, ins.wbs_node_id, p_attachment) then
    raise exception 'Use uma foto já enviada deste serviço' using errcode = 'check_violation';
  end if;
  insert into public.inspection_photos (organization_id, project_id, inspection_id, item_id, attachment_id)
  values (ins.organization_id, ins.project_id, ins.id, p_item, p_attachment)
  on conflict do nothing;
end;
$$;

-- Retira a foto da FVS em andamento. A foto continua no serviço.
create function public.remove_inspection_photo(p_inspection uuid, p_item uuid, p_attachment uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare ins public.inspections;
begin
  select * into ins from public.inspections where id = p_inspection;
  if not found or ins.created_by is distinct from auth.uid() or not app.can_validate_quality(ins.organization_id)
     or not app.can_read_project_internal(ins.organization_id, ins.project_id) then
    raise exception 'Sem permissão para alterar esta FVS' using errcode = 'insufficient_privilege';
  end if;
  select * into ins from public.inspections where id = p_inspection for update;
  if not app.can_validate_quality(ins.organization_id) then
    raise exception 'Sem permissão para alterar esta FVS' using errcode = 'insufficient_privilege';
  end if;
  if ins.status <> 'draft' then
    raise exception 'FVS concluída é imutável; a correção é uma nova inspeção' using errcode = 'check_violation';
  end if;
  delete from public.inspection_photos
  where inspection_id = ins.id and item_id is not distinct from p_item and attachment_id = p_attachment;
end;
$$;

-- Anexa foto do serviço da NC à NC ainda não encerrada. Sem retirada: evidência.
create function public.add_nonconformity_photo(p_nc uuid, p_attachment uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare nc public.nonconformities;
begin
  select * into nc from public.nonconformities where id = p_nc;
  if not found or not app.can_manage_projects(nc.organization_id)
     or not app.can_read_project_internal(nc.organization_id, nc.project_id) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  select * into nc from public.nonconformities where id = p_nc for update;
  if not app.can_manage_projects(nc.organization_id) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  if nc.status in ('closed', 'cancelled') then
    raise exception 'NC fechada ou cancelada é imutável' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(nc.organization_id, nc.project_id) then
    raise exception 'Obra arquivada ou cancelada: NC só para consulta' using errcode = 'check_violation';
  end if;
  -- NC sem serviço não recebe foto: sem serviço, qualquer foto da obra serviria, e a evidência perderia o vínculo.
  if nc.wbs_node_id is null then
    raise exception 'Vincule a NC a um serviço para anexar fotos' using errcode = 'check_violation';
  end if;
  if not app.service_photo_ok(nc.organization_id, nc.project_id, nc.wbs_node_id, p_attachment) then
    raise exception 'Use uma foto já enviada deste serviço' using errcode = 'check_violation';
  end if;
  insert into public.nonconformity_photos (organization_id, project_id, nonconformity_id, attachment_id)
  values (nc.organization_id, nc.project_id, nc.id, p_attachment)
  on conflict do nothing;
end;
$$;

revoke execute on function public.add_inspection_photo(uuid, uuid, uuid), public.remove_inspection_photo(uuid, uuid, uuid),
  public.add_nonconformity_photo(uuid, uuid) from public, anon;
grant execute on function public.add_inspection_photo(uuid, uuid, uuid), public.remove_inspection_photo(uuid, uuid, uuid),
  public.add_nonconformity_photo(uuid, uuid) to authenticated;
