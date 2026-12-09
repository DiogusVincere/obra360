-- Módulo 7a — FVS (ficha de verificação de serviço) e não conformidades. Backlog E9/E10 (US-25 a US-28).
-- O que entra:
-- - Modelos de FVS da empresa com versões: rascunho editável, versão publicada imutável. A inspeção guarda a
--   versão usada, então editar o modelo depois não muda inspeções antigas.
-- - Inspeção de serviço: só quem tem can_validate (admin ou engenheiro) inicia e conclui. Item N/A exige
--   justificativa; aprovar com item não conforme é bloqueado; reprovar exige motivo e abre NC vinculada.
--   Ao concluir, a FVS fica imutável com SHA-256, carimbo do servidor e encadeamento no integrity_ledger.
--   Reinspeção é nova FVS (attempt + 1); a anterior fica intacta.
-- - Qualidade do serviço: approved/rejected só pela FVS; rejected → in_correction → awaiting_reinspection pela
--   equipe com permissão de atualizar serviços.
-- - NC: open → analysis → correcting → awaiting_reinspection → resolved → closed (engenheiro fecha), com histórico.
-- - Aprovar exige que as NC de FVS do serviço já estejam em reinspeção, resolvidas, fechadas ou canceladas; resolver
--   NC de FVS exige reinspeção aprovada depois dela. FVS em andamento pode ser descartada (com motivo e trilha).
-- O que fica para o 7b (depois do módulo 4b na main): fotos na FVS e na NC, item com foto obrigatória e regra de
-- obra oculta sem foto. Até lá, item com foto obrigatória não é aceito no modelo.
-- Escrita somente por RPC (security definer); leitura pela equipe interna da obra. Cliente não lê nada daqui.
-- service_role só lê: nem o papel de serviço grava fora das RPCs. Auditoria sem texto livre (LGPD; o log é imutável).
-- RPC confere permissão antes de travar e de novo depois. Serviço e NC usam a mesma ordem de travas (serviço, depois
-- FVS ou NC), para aprovação e volta da NC à correção não se cruzarem.
--
-- Reversão (base vazia ou cópia descartável):
--   drop function public.create_inspection_template(uuid, text, text), public.save_inspection_template_draft(uuid, jsonb, timestamptz),
--     public.publish_inspection_template(uuid), public.archive_inspection_template(uuid),
--     public.start_inspection(uuid, uuid), public.save_inspection_answers(uuid, jsonb, text),
--     public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity),
--     public.discard_inspection(uuid, text), public.change_quality_status(uuid, public.service_quality_status, text),
--     public.create_nonconformity(uuid, uuid, text, text, public.nc_severity, public.nc_origin, uuid, date, boolean, uuid),
--     public.update_nonconformity(uuid, text, text, public.nc_severity, uuid, date, text, text, boolean),
--     public.change_nonconformity_status(uuid, public.nc_status, text);
--   drop function app.can_validate_quality(uuid), app.assert_nc_responsible(uuid, uuid, uuid), app.inspection_payload(uuid, timestamptz, public.inspection_status, text), app.inspection_stale(public.inspections), app.close_inspection(uuid, public.inspection_status, text), app.guard_inspection_template_version(), app.guard_inspection_template_item(),
--     app.guard_inspection(), app.guard_inspection_answer(), app.guard_nonconformity();
--   drop table public.nonconformities, public.inspection_answers, public.inspections, public.inspection_template_items,
--     public.inspection_template_versions, public.inspection_templates;
--   drop type public.nc_status, public.nc_severity, public.nc_origin, public.inspection_answer, public.inspection_status;
--   restaurar os checks de status_history (entity in ('wbs_node'); field in ('op_status','quality_status','requires_inspection')),
--     só se não houver linhas de NC no histórico.

-- discarded: FVS em andamento abandonada (quem iniciou saiu, serviço reaberto); fica registrada, nunca apagada.
create type public.inspection_status as enum ('draft', 'approved', 'rejected', 'discarded');
create type public.inspection_answer as enum ('conforming', 'non_conforming', 'not_applicable');
create type public.nc_origin as enum ('fvs', 'inspection_visit', 'client', 'other');
create type public.nc_severity as enum ('low', 'medium', 'high', 'critical');
-- cancelled: NC registrada por engano (motivo obrigatório); fica registrada, nunca apagada.
create type public.nc_status as enum ('open', 'analysis', 'correcting', 'awaiting_reinspection', 'resolved', 'closed',
  'cancelled');

-- Quem aprova ou reprova FVS: admin ou engenheiro ativo com can_validate (empresa não suspensa, via has_role).
create function app.can_validate_quality(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select app.has_role(p_org, array['admin', 'engineer']::public.member_role[]) and exists (
    select 1 from public.organization_members m
    where m.organization_id = p_org and m.profile_id = auth.uid() and m.status = 'active' and m.can_validate
  );
$$;
revoke execute on function app.can_validate_quality(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- Modelos de FVS
-- ---------------------------------------------------------------------------------------------------------------
create table public.inspection_templates (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id),
  archived_at timestamptz,
  name text not null check (length(trim(name)) between 1 and 120),
  service_category text check (length(service_category) <= 120),
  -- Modelo de exemplo: a tela mostra "Sugestão — validar com o RT".
  is_demo boolean not null default false,
  unique (organization_id, id)
);
create index inspection_templates_org_idx on public.inspection_templates (organization_id, name);

create table public.inspection_template_versions (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id),
  template_id uuid not null,
  version int not null check (version >= 1),
  published_at timestamptz,
  published_by uuid references auth.users(id),
  unique (organization_id, id),
  unique (template_id, version),
  foreign key (organization_id, template_id) references public.inspection_templates(organization_id, id)
);
create index inspection_template_versions_org_idx on public.inspection_template_versions (organization_id, template_id, version);
-- Um rascunho por modelo.
create unique index inspection_template_versions_draft_idx on public.inspection_template_versions (template_id)
  where published_at is null;

create table public.inspection_template_items (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id),
  version_id uuid not null,
  position int not null check (position >= 1),
  -- Texto do engenheiro (nunca norma transcrita).
  text text not null check (length(trim(text)) between 1 and 500),
  requires_photo boolean not null default false,
  required boolean not null default true,
  unique (organization_id, id),
  unique (version_id, position),
  foreign key (organization_id, version_id) references public.inspection_template_versions(organization_id, id)
);
create index inspection_template_items_org_idx on public.inspection_template_items (organization_id, version_id, position);

-- ---------------------------------------------------------------------------------------------------------------
-- Inspeções (FVS) e respostas
-- ---------------------------------------------------------------------------------------------------------------
create table public.inspections (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  wbs_node_id uuid not null,
  template_version_id uuid not null,
  attempt int not null check (attempt >= 1),
  status public.inspection_status not null default 'draft',
  notes text check (length(notes) <= 2000),
  reason text check (length(reason) <= 1000),
  result_at timestamptz,
  result_by uuid references auth.users(id),
  content_hash text,
  chain_hash text,
  -- Conteúdo exato que gerou o content_hash (nome do serviço, modelo, papel e respostas no momento do resultado).
  payload jsonb,
  previous_inspection_id uuid references public.inspections(id),
  unique (organization_id, id),
  unique (organization_id, wbs_node_id, attempt),
  foreign key (organization_id, project_id, wbs_node_id) references public.wbs_nodes(organization_id, project_id, id),
  foreign key (organization_id, template_version_id) references public.inspection_template_versions(organization_id, id),
  check ((status = 'draft') = (result_at is null and content_hash is null and chain_hash is null and result_by is null
    and payload is null))
);
create index inspections_node_idx on public.inspections (organization_id, project_id, wbs_node_id, attempt);
-- Uma FVS em andamento por serviço.
create unique index inspections_draft_idx on public.inspections (organization_id, wbs_node_id) where status = 'draft';

create table public.inspection_answers (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid() references auth.users(id),
  inspection_id uuid not null,
  item_id uuid not null,
  answer public.inspection_answer not null,
  justification text check (length(justification) <= 1000),
  check (answer <> 'conforming' or justification is null),
  unique (inspection_id, item_id),
  foreign key (organization_id, inspection_id) references public.inspections(organization_id, id),
  foreign key (organization_id, item_id) references public.inspection_template_items(organization_id, id)
);
create index inspection_answers_org_idx on public.inspection_answers (organization_id, inspection_id);

-- ---------------------------------------------------------------------------------------------------------------
-- Não conformidades
-- ---------------------------------------------------------------------------------------------------------------
create table public.nonconformities (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  wbs_node_id uuid,
  inspection_id uuid,
  origin public.nc_origin not null,
  title text not null check (length(trim(title)) between 1 and 200),
  description text check (length(description) <= 4000),
  severity public.nc_severity not null default 'medium',
  responsible_id uuid references auth.users(id),
  due_on date,
  probable_cause text check (length(probable_cause) <= 2000),
  corrective_action text check (length(corrective_action) <= 2000),
  status public.nc_status not null default 'open',
  closed_at timestamptz,
  closed_by uuid references auth.users(id),
  -- Visibilidade ao cliente: a tela alerta quando NC alta ou crítica fica oculta (dever de informar).
  visible_to_client boolean not null default false,
  unique (organization_id, id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  foreign key (organization_id, project_id, wbs_node_id) references public.wbs_nodes(organization_id, project_id, id),
  foreign key (organization_id, inspection_id) references public.inspections(organization_id, id),
  check ((origin = 'fvs') = (inspection_id is not null)),
  check ((status in ('closed', 'cancelled')) = (closed_at is not null and closed_by is not null))
);
create index nonconformities_project_idx on public.nonconformities (organization_id, project_id, status);

-- Histórico de status da NC no mesmo status_history da EAP.
alter table public.status_history drop constraint status_history_entity_check;
alter table public.status_history add constraint status_history_entity_check
  check (entity in ('wbs_node', 'nonconformity'));
alter table public.status_history drop constraint status_history_field_check;
alter table public.status_history add constraint status_history_field_check
  check (field in ('op_status', 'quality_status', 'requires_inspection', 'nc_status'));

-- ---------------------------------------------------------------------------------------------------------------
-- Imutabilidade
-- ---------------------------------------------------------------------------------------------------------------
create function app.guard_inspection_template_version()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.published_at is not null then
    raise exception 'Versão publicada de modelo de FVS é imutável' using errcode = 'insufficient_privilege';
  end if;
  if (new.template_id, new.version) is distinct from (old.template_id, old.version) then
    raise exception 'Versão de modelo não muda de modelo nem de número' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
create trigger immutable before update or delete on public.inspection_template_versions
  for each row execute function app.guard_inspection_template_version();

-- Itens só mudam enquanto a versão é rascunho.
create function app.guard_inspection_template_item()
returns trigger language plpgsql set search_path = '' as $$
declare
  v uuid := case when tg_op = 'INSERT' then new.version_id else old.version_id end;
begin
  if tg_op = 'UPDATE' and new.version_id is distinct from old.version_id then
    raise exception 'Item não muda de versão' using errcode = 'insufficient_privilege';
  end if;
  if exists (select 1 from public.inspection_template_versions tv where tv.id = v and tv.published_at is not null) then
    raise exception 'Versão publicada de modelo de FVS é imutável' using errcode = 'insufficient_privilege';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger immutable before insert or update or delete on public.inspection_template_items
  for each row execute function app.guard_inspection_template_item();

-- FVS: rascunho só muda observações e resultado; concluída é imutável; nunca é apagada.
create function app.guard_inspection()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.status <> 'draft' then
    raise exception 'FVS concluída é imutável; a correção é uma nova inspeção' using errcode = 'insufficient_privilege';
  end if;
  if (new.project_id, new.wbs_node_id, new.template_version_id, new.attempt, new.created_by, new.created_at,
      new.previous_inspection_id)
     is distinct from (old.project_id, old.wbs_node_id, old.template_version_id, old.attempt, old.created_by,
      old.created_at, old.previous_inspection_id) then
    raise exception 'Identidade da FVS não muda' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
create trigger immutable before update or delete on public.inspections
  for each row execute function app.guard_inspection();

create function app.guard_inspection_answer()
returns trigger language plpgsql set search_path = '' as $$
declare
  i uuid := case when tg_op = 'INSERT' then new.inspection_id else old.inspection_id end;
begin
  if tg_op = 'UPDATE' and (new.inspection_id, new.item_id) is distinct from (old.inspection_id, old.item_id) then
    raise exception 'Resposta não muda de FVS nem de item' using errcode = 'insufficient_privilege';
  end if;
  -- Trava a FVS: a conclusão (que também a trava) não calcula o hash no meio de uma escrita de resposta.
  perform 1 from public.inspections x where x.id = i and x.status = 'draft' for update;
  if not found then
    raise exception 'FVS concluída é imutável; a correção é uma nova inspeção' using errcode = 'insufficient_privilege';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger immutable before insert or update or delete on public.inspection_answers
  for each row execute function app.guard_inspection_answer();

-- NC: nunca apagada; fechada não muda; origem e vínculos fixos.
create function app.guard_nonconformity()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.status in ('closed', 'cancelled') then
    raise exception 'NC fechada ou cancelada é imutável e NC não é apagada' using errcode = 'insufficient_privilege';
  end if;
  if (new.project_id, new.wbs_node_id, new.inspection_id, new.origin, new.created_by, new.created_at)
     is distinct from (old.project_id, old.wbs_node_id, old.inspection_id, old.origin, old.created_by, old.created_at) then
    raise exception 'Origem e vínculos da NC não mudam' using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;
create trigger immutable before update or delete on public.nonconformities
  for each row execute function app.guard_nonconformity();

create trigger immutable_truncate before truncate on public.inspection_template_versions
  for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.inspection_template_items
  for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.inspections
  for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.inspection_answers
  for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.nonconformities
  for each statement execute function app.prevent_change();
create trigger immutable_truncate before truncate on public.inspection_templates
  for each statement execute function app.prevent_change();

create trigger set_updated_at before update on public.inspection_templates for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.inspection_template_versions for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.inspection_template_items for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.inspections for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.inspection_answers for each row execute function app.set_updated_at();
create trigger set_updated_at before update on public.nonconformities for each row execute function app.set_updated_at();
create trigger forbid_org_change before update on public.inspection_templates for each row execute function app.forbid_org_change();
create trigger forbid_org_change before update on public.inspection_template_versions for each row execute function app.forbid_org_change();
create trigger forbid_org_change before update on public.inspection_template_items for each row execute function app.forbid_org_change();
create trigger forbid_org_change before update on public.inspections for each row execute function app.forbid_org_change();
create trigger forbid_org_change before update on public.inspection_answers for each row execute function app.forbid_org_change();
create trigger forbid_org_change before update on public.nonconformities for each row execute function app.forbid_org_change();
create trigger audit after insert or update or delete on public.inspection_templates for each row execute function app.audit();
create trigger audit after insert or update or delete on public.inspection_template_versions for each row execute function app.audit();
-- Auditoria sem texto livre (LGPD: pode citar pessoas e o log é imutável). Ficam ids, estados, datas e hashes;
-- o conteúdo assinado da FVS fica no payload da própria FVS, e o histórico de status guarda os motivos.
create trigger audit after insert or update or delete on public.inspections
  for each row execute function app.audit_c01_redacted('notes', 'reason', 'payload');
create trigger audit after insert or update or delete on public.nonconformities
  for each row execute function app.audit_c01_redacted('title', 'description', 'probable_cause', 'corrective_action');
create trigger audit after insert or update or delete on public.inspection_answers
  for each row execute function app.audit_c01_redacted('justification');

revoke execute on function app.guard_inspection_template_version(), app.guard_inspection_template_item(),
  app.guard_inspection(), app.guard_inspection_answer(), app.guard_nonconformity() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------------------------
-- RLS: leitura pela equipe interna; escrita só por RPC
-- ---------------------------------------------------------------------------------------------------------------
alter table public.inspection_templates enable row level security;
alter table public.inspection_templates force row level security;
alter table public.inspection_template_versions enable row level security;
alter table public.inspection_template_versions force row level security;
alter table public.inspection_template_items enable row level security;
alter table public.inspection_template_items force row level security;
alter table public.inspections enable row level security;
alter table public.inspections force row level security;
alter table public.inspection_answers enable row level security;
alter table public.inspection_answers force row level security;
alter table public.nonconformities enable row level security;
alter table public.nonconformities force row level security;

revoke all on public.inspection_templates, public.inspection_template_versions, public.inspection_template_items,
  public.inspections, public.inspection_answers, public.nonconformities from public, anon, authenticated, service_role;
grant select on public.inspection_templates, public.inspection_template_versions, public.inspection_template_items,
  public.inspections, public.inspection_answers, public.nonconformities to authenticated, service_role;

create policy inspection_templates_select on public.inspection_templates for select to authenticated
  using (app.is_staff(organization_id));
create policy inspection_template_versions_select on public.inspection_template_versions for select to authenticated
  using (app.is_staff(organization_id));
create policy inspection_template_items_select on public.inspection_template_items for select to authenticated
  using (app.is_staff(organization_id));
create policy inspections_select on public.inspections for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy inspection_answers_select on public.inspection_answers for select to authenticated
  using (exists (select 1 from public.inspections i where i.organization_id = inspection_answers.organization_id
    and i.id = inspection_answers.inspection_id and app.can_read_project_internal(i.organization_id, i.project_id)));
create policy nonconformities_select on public.nonconformities for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));

-- ---------------------------------------------------------------------------------------------------------------
-- RPCs: modelos
-- ---------------------------------------------------------------------------------------------------------------
create function public.create_inspection_template(p_org uuid, p_name text, p_category text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  tpl uuid := app.uuid_v7();
begin
  if not app.can_manage_projects(p_org) then
    raise exception 'Sem permissão para criar modelo de FVS' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.organizations o where o.id = p_org and o.archived_at is null for share) then
    raise exception 'Empresa arquivada não recebe modelos novos' using errcode = 'check_violation';
  end if;
  if not app.can_manage_projects(p_org) then
    raise exception 'Sem permissão para criar modelo de FVS' using errcode = 'insufficient_privilege';
  end if;
  if length(trim(coalesce(p_name, ''))) = 0 then
    raise exception 'Informe o nome do modelo' using errcode = 'check_violation';
  end if;
  insert into public.inspection_templates (id, organization_id, name, service_category)
  values (tpl, p_org, trim(p_name), nullif(trim(p_category), ''));
  insert into public.inspection_template_versions (organization_id, template_id, version)
  values (p_org, tpl, 1);
  return tpl;
end;
$$;

-- Substitui os itens do rascunho (cria o rascunho da próxima versão se não houver). p_items: [{text, requires_photo, required}].
-- p_base: updated_at do rascunho que a tela carregou ('epoch' se não havia rascunho). Diferente do atual = edição velha.
create function public.save_inspection_template_draft(p_template uuid, p_items jsonb, p_base timestamptz default null)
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
  if exists (select 1 from jsonb_array_elements(p_items) e where coalesce((e ->> 'requires_photo')::boolean, false)) then
    raise exception 'Foto obrigatória por item ainda não está disponível. Salve o modelo sem essa marcação.'
      using errcode = 'feature_not_supported';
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

create function public.publish_inspection_template(p_template uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  t public.inspection_templates;
  v public.inspection_template_versions;
begin
  select * into t from public.inspection_templates where id = p_template;
  if not found or not app.can_manage_projects(t.organization_id) then
    raise exception 'Sem permissão para publicar o modelo de FVS' using errcode = 'insufficient_privilege';
  end if;
  select * into t from public.inspection_templates where id = p_template for update;
  if t.archived_at is not null
     or not exists (select 1 from public.organizations o where o.id = t.organization_id and o.archived_at is null for share) then
    raise exception 'Modelo ou empresa arquivados não são publicados' using errcode = 'check_violation';
  end if;
  if not app.can_manage_projects(t.organization_id) then
    raise exception 'Sem permissão para publicar o modelo de FVS' using errcode = 'insufficient_privilege';
  end if;
  select * into v from public.inspection_template_versions tv
  where tv.organization_id = t.organization_id and tv.template_id = t.id and tv.published_at is null;
  if not found then
    raise exception 'Não há rascunho para publicar' using errcode = 'check_violation';
  end if;
  if not exists (select 1 from public.inspection_template_items i where i.version_id = v.id) then
    raise exception 'O modelo precisa de ao menos um item' using errcode = 'check_violation';
  end if;
  update public.inspection_template_versions
  set published_at = now(), published_by = auth.uid()
  where id = v.id;
  return v.version;
end;
$$;

create function public.archive_inspection_template(p_template uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.inspection_templates;
begin
  select * into t from public.inspection_templates where id = p_template;
  if not found or not app.can_manage_projects(t.organization_id) then
    raise exception 'Sem permissão para arquivar o modelo de FVS' using errcode = 'insufficient_privilege';
  end if;
  select * into t from public.inspection_templates where id = p_template for update;
  if not exists (select 1 from public.organizations o where o.id = t.organization_id and o.archived_at is null for share) then
    raise exception 'Empresa arquivada não altera modelos' using errcode = 'check_violation';
  end if;
  if not app.can_manage_projects(t.organization_id) then
    raise exception 'Sem permissão para arquivar o modelo de FVS' using errcode = 'insufficient_privilege';
  end if;
  if t.archived_at is null then
    update public.inspection_templates set archived_at = now() where id = t.id;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- RPCs: inspeção
-- ---------------------------------------------------------------------------------------------------------------
-- Serviço reaberto (status operacional ou exigência de inspeção mudou) depois que a FVS começou: a FVS ficou velha.
create function app.inspection_stale(p_inspection public.inspections)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.status_history h
    where h.organization_id = p_inspection.organization_id and h.entity = 'wbs_node' and h.entity_id = p_inspection.wbs_node_id
      and h.field in ('op_status', 'requires_inspection') and h.created_at > p_inspection.created_at);
$$;
revoke execute on function app.inspection_stale(public.inspections) from public, anon, authenticated;

-- Fecha a FVS em andamento (aprovada, reprovada ou descartada): congela o conteúdo, calcula o hash e encadeia.
-- Só é chamada pelas RPCs abaixo, depois das travas e das checagens de permissão.
create function app.close_inspection(p_inspection uuid, p_result public.inspection_status, p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  stamp timestamptz := now();
  snap jsonb;
  digest text;
  org uuid;
begin
  snap := app.inspection_payload(p_inspection, stamp, p_result, p_reason);
  digest := app.sha256_jsonb(snap);
  select organization_id into org from public.inspections where id = p_inspection;
  update public.inspections
  set status = p_result, reason = p_reason, result_at = stamp, result_by = auth.uid(), content_hash = digest,
      payload = snap, chain_hash = app.chain_append(org, 'inspection', p_inspection, digest)
  where id = p_inspection;
  return digest;
end;
$$;
revoke execute on function app.close_inspection(uuid, public.inspection_status, text) from public, anon, authenticated;

-- Inicia a FVS do serviço com a última versão publicada do modelo. Já existe uma em andamento: devolve a mesma.
-- FVS em andamento de serviço reaberto depois dela é descartada aqui, com motivo, e uma nova começa.
create function public.start_inspection(p_node uuid, p_template uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
  v public.inspection_template_versions;
  existing uuid;
  old public.inspections;
  last public.inspections;
  new_id uuid := app.uuid_v7();
begin
  select * into n from public.wbs_nodes where id = p_node;
  if not found or not app.can_validate_quality(n.organization_id)
     or not app.can_read_project_internal(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para inspecionar este serviço' using errcode = 'insufficient_privilege';
  end if;
  select * into n from public.wbs_nodes where id = p_node for update;
  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe inspeção' using errcode = 'check_violation';
  end if;
  if n.kind <> 'service' or not app.wbs_chain_active(n.organization_id, n.project_id, n.path) then
    raise exception 'Só serviço ativo recebe inspeção' using errcode = 'check_violation';
  end if;
  for old in select * from public.inspections i
      where i.organization_id = n.organization_id and i.wbs_node_id = n.id and i.status = 'draft' for update loop
    if app.inspection_stale(old) then
      perform app.close_inspection(old.id, 'discarded', 'Serviço reaberto depois do início desta FVS');
    end if;
  end loop;
  -- Papel conferido depois da trava do serviço, antes de devolver a FVS em andamento.
  if not app.can_validate_quality(n.organization_id) then
    raise exception 'Sem permissão para inspecionar este serviço' using errcode = 'insufficient_privilege';
  end if;
  select i.id into existing from public.inspections i
  where i.organization_id = n.organization_id and i.wbs_node_id = n.id and i.status = 'draft'
    and i.created_by = auth.uid();
  if found then return existing; end if;
  if exists (select 1 from public.inspections i
             where i.organization_id = n.organization_id and i.wbs_node_id = n.id and i.status = 'draft') then
    raise exception 'Há uma FVS em andamento por outra pessoa. Ela precisa ser concluída ou descartada antes.'
      using errcode = 'check_violation';
  end if;
  if not n.requires_inspection or n.op_status <> 'finished' then
    raise exception 'Só serviço concluído que exige inspeção recebe FVS' using errcode = 'check_violation';
  end if;
  if n.quality_status not in ('awaiting_inspection', 'awaiting_reinspection') then
    raise exception 'O serviço não está aguardando inspeção. Se foi reprovado, peça a reinspeção depois da correção.'
      using errcode = 'check_violation';
  end if;
  -- Trava o modelo (o arquivamento trava a mesma linha) antes de conferir se está ativo.
  perform 1 from public.inspection_templates t
  where t.id = p_template and t.organization_id = n.organization_id and t.archived_at is null for share;
  if not found then
    raise exception 'Modelo de FVS publicado não encontrado nesta empresa' using errcode = 'foreign_key_violation';
  end if;
  select tv.* into v from public.inspection_template_versions tv
  where tv.template_id = p_template and tv.organization_id = n.organization_id and tv.published_at is not null
  order by tv.version desc limit 1
  for share of tv;
  if not found then
    raise exception 'Modelo de FVS publicado não encontrado nesta empresa' using errcode = 'foreign_key_violation';
  end if;
  -- Papel conferido de novo depois das travas (obra, serviço e modelo).
  if not app.can_validate_quality(n.organization_id) then
    raise exception 'Sem permissão para inspecionar este serviço' using errcode = 'insufficient_privilege';
  end if;
  select * into last from public.inspections i
  where i.organization_id = n.organization_id and i.wbs_node_id = n.id order by i.attempt desc limit 1;
  insert into public.inspections (id, organization_id, project_id, wbs_node_id, template_version_id, attempt,
    previous_inspection_id)
  values (new_id, n.organization_id, n.project_id, n.id, v.id, coalesce(last.attempt, 0) + 1, last.id);
  return new_id;
end;
$$;

-- Grava respostas da FVS em andamento (só quem a iniciou). p_answers: [{item_id, answer, justification}].
create function public.save_inspection_answers(p_inspection uuid, p_answers jsonb, p_notes text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ins public.inspections;
begin
  select * into ins from public.inspections where id = p_inspection;
  if not found or ins.created_by is distinct from auth.uid() or not app.can_validate_quality(ins.organization_id)
     or not app.can_read_project_internal(ins.organization_id, ins.project_id) then
    raise exception 'Sem permissão para alterar esta FVS' using errcode = 'insufficient_privilege';
  end if;
  select * into ins from public.inspections where id = p_inspection for update;
  if ins.status <> 'draft' then
    raise exception 'FVS concluída é imutável; a correção é uma nova inspeção' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(ins.organization_id, ins.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe inspeção' using errcode = 'check_violation';
  end if;
  if not app.can_validate_quality(ins.organization_id) then
    raise exception 'Sem permissão para alterar esta FVS' using errcode = 'insufficient_privilege';
  end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) > 100 then
    raise exception 'Respostas inválidas' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from jsonb_array_elements(p_answers) e
             where not exists (select 1 from public.inspection_template_items it
               where it.organization_id = ins.organization_id and it.version_id = ins.template_version_id
                 and it.id::text = e ->> 'item_id')
                or coalesce(e ->> 'answer', '') not in ('conforming', 'non_conforming', 'not_applicable')) then
    raise exception 'Resposta para item fora deste modelo ou valor inválido' using errcode = 'check_violation';
  end if;
  if (select count(distinct e ->> 'item_id') from jsonb_array_elements(p_answers) e) <> jsonb_array_length(p_answers) then
    raise exception 'Item repetido nas respostas' using errcode = 'check_violation';
  end if;
  insert into public.inspection_answers (organization_id, inspection_id, item_id, answer, justification)
  select ins.organization_id, ins.id, (e ->> 'item_id')::uuid, (e ->> 'answer')::public.inspection_answer,
    case when e ->> 'answer' = 'conforming' then null else nullif(trim(e ->> 'justification'), '') end
  from jsonb_array_elements(p_answers) e
  on conflict (inspection_id, item_id) do update
    set answer = excluded.answer, justification = excluded.justification;
  if p_notes is not null then
    update public.inspections set notes = nullif(trim(p_notes), '') where id = ins.id;
  end if;
end;
$$;

-- Representação canônica (formato 1) da FVS concluída ou descartada, base do SHA-256.
create function app.inspection_payload(p_inspection uuid, p_stamp timestamptz, p_result public.inspection_status,
  p_reason text)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'format', 1,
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
        'required', it.required, 'answer', a.answer, 'justification', a.justification) order by it.position)
      from public.inspection_template_items it
      left join public.inspection_answers a on a.inspection_id = i.id and a.item_id = it.id
      where it.version_id = i.template_version_id), '[]'::jsonb))
  from public.inspections i
  join public.wbs_nodes n on n.id = i.wbs_node_id
  join public.inspection_template_versions v on v.id = i.template_version_id
  join public.inspection_templates t on t.id = v.template_id
  where i.id = p_inspection;
$$;
revoke execute on function app.inspection_payload(uuid, timestamptz, public.inspection_status, text) from public, anon, authenticated;

-- Conclui a FVS: aprova ou reprova. Reprovação abre NC vinculada. Grava hash, carimbo e encadeamento.
create function public.conclude_inspection(p_inspection uuid, p_result public.inspection_status, p_reason text default null,
  p_severity public.nc_severity default 'medium')
returns text language plpgsql security definer set search_path = '' as $$
declare
  ins public.inspections;
  n public.wbs_nodes;
  stamp timestamptz;
  digest text;
  failed text;
  why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into ins from public.inspections where id = p_inspection;
  if not found or ins.created_by is distinct from auth.uid() or not app.can_validate_quality(ins.organization_id)
     or not app.can_read_project_internal(ins.organization_id, ins.project_id) then
    raise exception 'Sem permissão para concluir esta FVS' using errcode = 'insufficient_privilege';
  end if;
  -- Mesma ordem de travas do início: serviço, depois FVS.
  select * into n from public.wbs_nodes where id = ins.wbs_node_id for update;
  select * into ins from public.inspections where id = p_inspection for update;
  if not app.can_validate_quality(ins.organization_id) then
    raise exception 'Sem permissão para concluir esta FVS' using errcode = 'insufficient_privilege';
  end if;
  if ins.status <> 'draft' then
    if ins.status = p_result then return ins.content_hash; end if;
    raise exception 'FVS já concluída' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(ins.organization_id, ins.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe inspeção' using errcode = 'check_violation';
  end if;
  if not app.wbs_chain_active(n.organization_id, n.project_id, n.path) or not n.requires_inspection
     or n.op_status <> 'finished' or n.quality_status not in ('awaiting_inspection', 'awaiting_reinspection')
     or app.inspection_stale(ins) then
    raise exception 'O serviço foi reaberto ou alterado depois do início desta FVS. Descarte-a e inicie outra.'
      using errcode = 'check_violation';
  end if;
  if p_result not in ('approved', 'rejected') then
    raise exception 'Resultado deve ser aprovado ou reprovado' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from public.inspection_template_items it
             left join public.inspection_answers a on a.inspection_id = ins.id and a.item_id = it.id
             where it.version_id = ins.template_version_id and it.required and a.id is null) then
    raise exception 'Responda todos os itens obrigatórios' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id
             and a.answer = 'not_applicable' and a.justification is null) then
    raise exception 'Item "não se aplica" exige justificativa' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id
             and a.answer = 'non_conforming' and a.justification is null) then
    raise exception 'Descreva o problema de cada item não conforme' using errcode = 'check_violation';
  end if;
  if p_result = 'approved' then
    if exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id and a.answer = 'non_conforming') then
      raise exception 'Há item não conforme: reprove a FVS' using errcode = 'check_violation';
    end if;
    if not exists (select 1 from public.inspection_answers a where a.inspection_id = ins.id and a.answer = 'conforming') then
      raise exception 'Nenhum item foi verificado como conforme: não é possível aprovar' using errcode = 'check_violation';
    end if;
    -- NC aberta por FVS anterior deste serviço precisa ter a correção concluída (em reinspeção ou adiante).
    if exists (select 1 from public.nonconformities nc where nc.organization_id = n.organization_id
               and nc.wbs_node_id = n.id and nc.origin = 'fvs' and nc.status in ('open', 'analysis', 'correcting')) then
      raise exception 'Há NC deste serviço ainda em aberto ou em correção. Leve-a para reinspeção antes de aprovar.'
        using errcode = 'check_violation';
    end if;
  end if;
  if p_result = 'rejected' and why is null then
    raise exception 'Escreva o motivo da reprovação' using errcode = 'check_violation';
  end if;
  -- Papel conferido de novo depois das travas.
  if not app.can_validate_quality(ins.organization_id) then
    raise exception 'Sem permissão para concluir esta FVS' using errcode = 'insufficient_privilege';
  end if;

  digest := app.close_inspection(ins.id, p_result, why);

  perform set_config('app.status_reason', coalesce(why, 'FVS aprovada'), true);
  update public.wbs_nodes
  set quality_status = case when p_result = 'approved' then 'approved' else 'rejected' end::public.service_quality_status
  where id = n.id;
  perform set_config('app.status_reason', '', true);

  if p_result = 'rejected' then
    select string_agg('- ' || it.text || ': ' || a.justification, E'\n' order by it.position) into failed
    from public.inspection_answers a join public.inspection_template_items it on it.id = a.item_id
    where a.inspection_id = ins.id and a.answer = 'non_conforming';
    insert into public.nonconformities (organization_id, project_id, wbs_node_id, inspection_id, origin, title,
      description, severity)
    values (ins.organization_id, ins.project_id, n.id, ins.id, 'fvs', left('Reprovação na FVS: ' || n.name, 200),
      left(why || coalesce(E'\n\nItens não conformes:\n' || failed, ''), 4000), coalesce(p_severity, 'medium'));
  end if;
  return digest;
end;
$$;

-- Descarta FVS em andamento (quem iniciou ou gestor), com motivo. Fica registrada com hash; o serviço não muda.
create function public.discard_inspection(p_inspection uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  ins public.inspections;
  stamp timestamptz;
  digest text;
  why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into ins from public.inspections where id = p_inspection;
  if not found or not app.can_read_project_internal(ins.organization_id, ins.project_id)
     or not (ins.created_by = auth.uid() or app.can_manage_projects(ins.organization_id)) then
    raise exception 'Sem permissão para descartar esta FVS' using errcode = 'insufficient_privilege';
  end if;
  perform 1 from public.wbs_nodes where id = ins.wbs_node_id for update;
  select * into ins from public.inspections where id = p_inspection for update;
  if ins.status <> 'draft' then
    raise exception 'Só FVS em andamento é descartada' using errcode = 'check_violation';
  end if;
  if not app.project_open_for_wbs(ins.organization_id, ins.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe alteração' using errcode = 'check_violation';
  end if;
  if why is null then
    raise exception 'Escreva o motivo do descarte' using errcode = 'check_violation';
  end if;
  if not (ins.created_by = auth.uid() and app.can_validate_quality(ins.organization_id))
     and not app.can_manage_projects(ins.organization_id) then
    raise exception 'Sem permissão para descartar esta FVS' using errcode = 'insufficient_privilege';
  end if;
  perform app.close_inspection(ins.id, 'discarded', why);
end;
$$;

-- Qualidade do serviço depois da reprovação: correção e pedido de reinspeção (equipe que atualiza serviços).
create function public.change_quality_status(p_node uuid, p_to public.service_quality_status, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
begin
  select * into n from public.wbs_nodes where id = p_node;
  if not found or not app.can_update_project_services(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  select * into n from public.wbs_nodes where id = p_node for update;
  if not app.can_update_project_services(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(n.organization_id, n.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe atualização' using errcode = 'check_violation';
  end if;
  if n.kind <> 'service' or not app.wbs_chain_active(n.organization_id, n.project_id, n.path) then
    raise exception 'Só serviço ativo muda de status de qualidade' using errcode = 'check_violation';
  end if;
  if (n.quality_status, p_to) not in (('rejected', 'in_correction'), ('in_correction', 'awaiting_reinspection')) then
    raise exception 'Mudança de qualidade inválida. Aprovar e reprovar só pela FVS; depois da reprovação: correção e, depois, reinspeção.'
      using errcode = 'check_violation';
  end if;
  if not app.can_update_project_services(n.organization_id, n.project_id) then
    raise exception 'Sem permissão para alterar este serviço' using errcode = 'insufficient_privilege';
  end if;
  perform set_config('app.status_reason', coalesce(nullif(trim(p_reason), ''), ''), true);
  update public.wbs_nodes set quality_status = p_to where id = n.id;
  perform set_config('app.status_reason', '', true);
end;
$$;

-- ---------------------------------------------------------------------------------------------------------------
-- RPCs: não conformidades
-- ---------------------------------------------------------------------------------------------------------------
-- Responsável: admin/engenheiro da empresa ou colaborador vinculado à obra (precisa enxergar a NC).
create function app.assert_nc_responsible(p_org uuid, p_project uuid, p_responsible uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_responsible is not null and not exists (
      select 1 from public.organization_members m where m.organization_id = p_org and m.profile_id = p_responsible
        and m.status = 'active' and (m.role in ('admin', 'engineer') or (m.role = 'collaborator' and exists (
          select 1 from public.project_members pm where pm.organization_id = p_org and pm.project_id = p_project
            and pm.profile_id = p_responsible and pm.archived_at is null)))) then
    raise exception 'Responsável precisa ser da equipe da obra' using errcode = 'check_violation';
  end if;
end;
$$;
revoke execute on function app.assert_nc_responsible(uuid, uuid, uuid) from public, anon, authenticated;

create function public.create_nonconformity(p_project uuid, p_node uuid, p_title text, p_description text default null,
  p_severity public.nc_severity default 'medium', p_origin public.nc_origin default 'inspection_visit',
  p_responsible uuid default null, p_due_on date default null, p_visible_to_client boolean default false,
  p_id uuid default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  p public.projects;
  new_id uuid := coalesce(p_id, app.uuid_v7());
  prior public.nonconformities;
begin
  select * into p from public.projects where id = p_project;
  if not found or not app.can_manage_projects(p.organization_id) then
    raise exception 'Sem permissão para registrar NC nesta obra' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(p.organization_id, p.id) then
    raise exception 'Obra arquivada ou cancelada não recebe NC' using errcode = 'check_violation';
  end if;
  if p_origin = 'fvs' then
    raise exception 'NC de FVS nasce da reprovação da inspeção' using errcode = 'check_violation';
  end if;
  -- Reenvio do mesmo pedido (p_id gerado no aparelho): devolve a NC já criada por esta pessoa nesta obra.
  select * into prior from public.nonconformities where id = new_id and organization_id = p.organization_id;
  if found then
    if not app.can_manage_projects(p.organization_id) then
      raise exception 'Sem permissão para registrar NC nesta obra' using errcode = 'insufficient_privilege';
    end if;
    if prior.project_id = p.id and prior.created_by = auth.uid() then return prior.id; end if;
    raise exception 'Identificador de NC já usado' using errcode = 'unique_violation';
  end if;
  -- Mesma trava da conclusão da FVS: NC do serviço e aprovação não passam uma pela outra.
  if p_node is not null then
    perform 1 from public.wbs_nodes w where w.id = p_node and w.organization_id = p.organization_id for update;
  end if;
  if p_node is not null and not exists (select 1 from public.wbs_nodes w
      where w.organization_id = p.organization_id and w.project_id = p.id and w.id = p_node) then
    raise exception 'Item da EAP não encontrado nesta obra' using errcode = 'foreign_key_violation';
  end if;
  if length(trim(coalesce(p_title, ''))) = 0 then
    raise exception 'Informe o título da NC' using errcode = 'check_violation';
  end if;
  perform app.assert_nc_responsible(p.organization_id, p.id, p_responsible);
  if not app.can_manage_projects(p.organization_id) then
    raise exception 'Sem permissão para registrar NC nesta obra' using errcode = 'insufficient_privilege';
  end if;
  insert into public.nonconformities (id, organization_id, project_id, wbs_node_id, origin, title, description,
    severity, responsible_id, due_on, visible_to_client)
  values (new_id, p.organization_id, p.id, p_node, coalesce(p_origin, 'inspection_visit'), trim(p_title),
    nullif(trim(p_description), ''), coalesce(p_severity, 'medium'), p_responsible, p_due_on,
    coalesce(p_visible_to_client, false))
  on conflict (id) do nothing;
  if found then return new_id; end if;
  -- Dois envios simultâneos do mesmo pedido: o segundo devolve a NC do primeiro.
  select * into prior from public.nonconformities where id = new_id and organization_id = p.organization_id;
  if found and prior.project_id = p.id and prior.created_by = auth.uid() then return prior.id; end if;
  raise exception 'Identificador de NC já usado' using errcode = 'unique_violation';
end;
$$;

create function public.update_nonconformity(p_nc uuid, p_title text, p_description text, p_severity public.nc_severity,
  p_responsible uuid, p_due_on date, p_probable_cause text, p_corrective_action text, p_visible_to_client boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  nc public.nonconformities;
begin
  select * into nc from public.nonconformities where id = p_nc;
  if not found or not app.can_manage_projects(nc.organization_id) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  select * into nc from public.nonconformities where id = p_nc for update;
  if not app.project_open_for_wbs(nc.organization_id, nc.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe alteração' using errcode = 'check_violation';
  end if;
  if nc.status in ('closed', 'cancelled') then
    raise exception 'NC fechada ou cancelada não é alterada' using errcode = 'check_violation';
  end if;
  if nc.status in ('awaiting_reinspection', 'resolved') and length(trim(coalesce(p_corrective_action, ''))) = 0 then
    raise exception 'A ação corretiva não pode ficar vazia depois da correção' using errcode = 'check_violation';
  end if;
  if length(trim(coalesce(p_title, ''))) = 0 then
    raise exception 'Informe o título da NC' using errcode = 'check_violation';
  end if;
  perform app.assert_nc_responsible(nc.organization_id, nc.project_id, p_responsible);
  if not app.can_manage_projects(nc.organization_id) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  update public.nonconformities
  set title = trim(p_title), description = nullif(trim(p_description), ''), severity = coalesce(p_severity, severity),
      responsible_id = p_responsible, due_on = p_due_on, probable_cause = nullif(trim(p_probable_cause), ''),
      corrective_action = nullif(trim(p_corrective_action), ''), visible_to_client = coalesce(p_visible_to_client, false)
  where id = nc.id;
end;
$$;

create function public.change_nonconformity_status(p_nc uuid, p_to public.nc_status, p_reason text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  nc public.nonconformities;
  field_step boolean;
  why text := nullif(trim(coalesce(p_reason, '')), '');
begin
  select * into nc from public.nonconformities where id = p_nc;
  if not found or not (app.can_manage_projects(nc.organization_id)
      or app.can_update_project_services(nc.organization_id, nc.project_id)) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  -- Mesma ordem de travas da conclusão da FVS (serviço, depois NC): aprovação e volta à correção não se cruzam.
  if nc.wbs_node_id is not null then
    perform 1 from public.wbs_nodes w where w.id = nc.wbs_node_id for update;
  end if;
  select * into nc from public.nonconformities where id = p_nc for update;
  -- Equipe de campo com permissão de atualizar serviços leva a NC à correção e pede a reinspeção; o resto é do gestor.
  field_step := found and (nc.status, p_to) in (('analysis', 'correcting'), ('correcting', 'awaiting_reinspection'));
  if not found or not (app.can_manage_projects(nc.organization_id)
      or (field_step and app.can_update_project_services(nc.organization_id, nc.project_id))) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  if not app.project_open_for_wbs(nc.organization_id, nc.project_id) then
    raise exception 'Obra arquivada ou cancelada não recebe alteração' using errcode = 'check_violation';
  end if;
  if not ((nc.status, p_to) in (('open', 'analysis'), ('analysis', 'correcting'), ('correcting', 'awaiting_reinspection'),
      ('awaiting_reinspection', 'resolved'), ('awaiting_reinspection', 'correcting'), ('resolved', 'closed'))
      or (p_to = 'cancelled' and nc.status not in ('closed', 'cancelled'))) then
    raise exception 'Mudança de status da NC inválida para a etapa atual' using errcode = 'check_violation';
  end if;
  if nc.origin = 'fvs' and (nc.status, p_to) = ('awaiting_reinspection', 'correcting') and exists (
      select 1 from public.inspections i join public.inspections r on r.id = nc.inspection_id
      where i.organization_id = nc.organization_id and i.wbs_node_id = nc.wbs_node_id
        and i.status = 'approved' and i.attempt > r.attempt) then
    raise exception 'O serviço já foi aprovado na reinspeção. Registre uma nova NC se houver outro problema.'
      using errcode = 'check_violation';
  end if;
  if p_to = 'resolved' and nc.corrective_action is null then
    raise exception 'Registre a ação corretiva antes de resolver' using errcode = 'check_violation';
  end if;
  -- NC de FVS só se resolve com reinspeção aprovada do serviço depois dela.
  if p_to = 'resolved' and nc.origin = 'fvs' and not exists (
      select 1 from public.inspections i join public.inspections r on r.id = nc.inspection_id
      where i.organization_id = nc.organization_id and i.wbs_node_id = nc.wbs_node_id
        and i.status = 'approved' and i.attempt > r.attempt) then
    raise exception 'NC de FVS só é resolvida depois da reinspeção aprovada' using errcode = 'check_violation';
  end if;
  if why is null and ((nc.status, p_to) = ('awaiting_reinspection', 'correcting') or p_to in ('closed', 'cancelled')) then
    raise exception 'Escreva o motivo desta mudança' using errcode = 'check_violation';
  end if;
  if not (app.can_manage_projects(nc.organization_id)
      or (field_step and app.can_update_project_services(nc.organization_id, nc.project_id))) then
    raise exception 'Sem permissão para alterar esta NC' using errcode = 'insufficient_privilege';
  end if;
  update public.nonconformities
  set status = p_to,
      closed_at = case when p_to in ('closed', 'cancelled') then now() end,
      closed_by = case when p_to in ('closed', 'cancelled') then auth.uid() end
  where id = nc.id;
  insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by)
  values (nc.organization_id, nc.project_id, 'nonconformity', nc.id, 'nc_status', nc.status::text, p_to::text, why, auth.uid());
end;
$$;

revoke execute on function public.create_inspection_template(uuid, text, text), public.save_inspection_template_draft(uuid, jsonb, timestamptz),
  public.publish_inspection_template(uuid), public.archive_inspection_template(uuid),
  public.start_inspection(uuid, uuid), public.save_inspection_answers(uuid, jsonb, text),
  public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity),
  public.discard_inspection(uuid, text), public.change_quality_status(uuid, public.service_quality_status, text),
  public.create_nonconformity(uuid, uuid, text, text, public.nc_severity, public.nc_origin, uuid, date, boolean, uuid),
  public.update_nonconformity(uuid, text, text, public.nc_severity, uuid, date, text, text, boolean),
  public.change_nonconformity_status(uuid, public.nc_status, text)
  from public, anon;
grant execute on function public.create_inspection_template(uuid, text, text), public.save_inspection_template_draft(uuid, jsonb, timestamptz),
  public.publish_inspection_template(uuid), public.archive_inspection_template(uuid),
  public.start_inspection(uuid, uuid), public.save_inspection_answers(uuid, jsonb, text),
  public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity),
  public.discard_inspection(uuid, text), public.change_quality_status(uuid, public.service_quality_status, text),
  public.create_nonconformity(uuid, uuid, text, text, public.nc_severity, public.nc_origin, uuid, date, boolean, uuid),
  public.update_nonconformity(uuid, text, text, public.nc_severity, uuid, date, text, text, boolean),
  public.change_nonconformity_status(uuid, public.nc_status, text)
  to authenticated;
