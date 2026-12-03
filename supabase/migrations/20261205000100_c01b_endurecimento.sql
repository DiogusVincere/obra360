-- C-01b · Endurecimento de permissões, anexos e convites.
-- Reversão documentada em docs/delegacao/C-01b-endurecimento.md.

alter table public.projects force row level security;
alter table public.technical_responsibilities force row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-files', 'org-files', false, 15728640, array['application/pdf'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

alter table public.projects add constraint projects_client_visibility_flags_check check (
  client_visibility ?& array['costs', 'invoices']
  and client_visibility - array['costs', 'invoices'] = '{}'::jsonb
  and jsonb_typeof(client_visibility->'costs') = 'boolean'
  and jsonb_typeof(client_visibility->'invoices') = 'boolean'
) not valid;

-- Preserve booleanos válidos. Um valor ausente ou inválido fica oculto.
update public.projects
set client_visibility = jsonb_build_object(
  'costs', case when jsonb_typeof(client_visibility->'costs') = 'boolean' then (client_visibility->>'costs')::boolean else false end,
  'invoices', case when jsonb_typeof(client_visibility->'invoices') = 'boolean' then (client_visibility->>'invoices')::boolean else false end
)
where not (
  client_visibility ?& array['costs', 'invoices']
  and client_visibility - array['costs', 'invoices'] = '{}'::jsonb
  and jsonb_typeof(client_visibility->'costs') = 'boolean'
  and jsonb_typeof(client_visibility->'invoices') = 'boolean'
);
alter table public.projects validate constraint projects_client_visibility_flags_check;

-- Revogação de acesso em vínculo: só arquiva o vínculo e/ou desliga permissões. Nada mais muda.
create function app.c01_is_access_revocation(p_old jsonb, p_new jsonb)
returns boolean language sql immutable set search_path = '' as $$
  select (p_old - array['archived_at', 'can_publish', 'can_update_services', 'can_acknowledge', 'updated_at'])
       = (p_new - array['archived_at', 'can_publish', 'can_update_services', 'can_acknowledge', 'updated_at'])
    and (p_new->'archived_at' = p_old->'archived_at'
      or (p_old->>'archived_at' is null and p_new->>'archived_at' is not null))
    and not exists (
      select 1 from unnest(array['can_publish', 'can_update_services', 'can_acknowledge']) k
      where p_new ? k and p_new->k is distinct from p_old->k and p_new->k <> 'false'::jsonb
    );
$$;
revoke execute on function app.c01_is_access_revocation(jsonb, jsonb) from public, anon, authenticated;

create function app.guard_c01_parent_archive()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Manutenção sem usuário e migrações preservam acesso aos dados históricos.
  if auth.uid() is null then return new; end if;
  if not app.is_member(new.organization_id) then
    raise exception 'Organização indisponível' using errcode = '42501';
  end if;
  -- LGPD: revogar acesso funciona mesmo com empresa ou obra arquivada. A RLS do vínculo decide quem pode.
  if tg_op = 'UPDATE' and tg_table_name in ('project_members', 'project_clients')
    and app.c01_is_access_revocation(to_jsonb(old), to_jsonb(new)) then
    return new;
  end if;

  perform 1 from public.organizations o where o.id = new.organization_id and o.archived_at is null for share;
  if not found then raise exception 'Organização arquivada ou indisponível' using errcode = '42501'; end if;

  if tg_table_name not in ('clients', 'projects') then
    if not app.can_read_project_internal(new.organization_id, new.project_id) then
      raise exception 'Obra indisponível' using errcode = '42501';
    end if;
    perform 1 from public.projects p
    where p.organization_id = new.organization_id and p.id = new.project_id
      and p.archived_at is null and p.status <> 'archived' for share;
    if not found then raise exception 'Obra arquivada ou indisponível' using errcode = '42501'; end if;
  end if;
  return new;
end;
$$;
revoke execute on function app.guard_c01_parent_archive() from public, anon, authenticated;

create trigger guard_parent_archive before insert or update on public.clients
  for each row execute function app.guard_c01_parent_archive();
create trigger guard_parent_archive before insert or update on public.projects
  for each row execute function app.guard_c01_parent_archive();
create trigger guard_parent_archive before insert or update on public.project_clients
  for each row execute function app.guard_c01_parent_archive();
create trigger guard_parent_archive before insert or update on public.project_members
  for each row execute function app.guard_c01_parent_archive();
create trigger guard_parent_archive before insert or update on public.technical_responsibilities
  for each row execute function app.guard_c01_parent_archive();
create trigger guard_parent_archive before insert or update on public.documents
  for each row execute function app.guard_c01_parent_archive();
create trigger guard_parent_archive before insert or update on public.document_versions
  for each row execute function app.guard_c01_parent_archive();
create trigger guard_parent_archive before insert or update on public.attachments
  for each row execute function app.guard_c01_parent_archive();

create policy projects_block_archived_update on public.projects as restrictive for update to authenticated
  using (archived_at is null and status <> 'archived') with check (true);

create function public.restore_c01_project(p_org uuid, p_project uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.projects p
  set archived_at = null, status = case when p.status = 'archived' then 'planning' else p.status end
  where p.organization_id = p_org and p.id = p_project
    and (p.archived_at is not null or p.status = 'archived')
    and app.can_manage_projects(p_org);
  if not found then raise exception 'Obra indisponível para restauração' using errcode = '42501'; end if;
end;
$$;
revoke execute on function public.restore_c01_project(uuid, uuid) from public, anon, authenticated;
grant execute on function public.restore_c01_project(uuid, uuid) to authenticated;

create function app.guard_c01_project_member()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and app.c01_is_access_revocation(to_jsonb(old), to_jsonb(new)) then
    return new;
  end if;
  if tg_op = 'INSERT' or new.archived_at is null then
    perform 1 from public.organization_members m
    where m.organization_id = new.organization_id and m.profile_id = new.profile_id
      and m.role = 'collaborator' and m.status = 'active' for share;
    if not found then
      raise exception 'A obra só aceita vínculo com colaborador ativo' using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke execute on function app.guard_c01_project_member() from public, anon, authenticated;
create trigger guard_project_member before insert or update on public.project_members
  for each row execute function app.guard_c01_project_member();

alter policy clients_select on public.clients
  using (app.can_manage_projects(organization_id));

create function public.list_c01_client_contacts(p_org uuid, p_project uuid default null, p_archived boolean default false)
returns table (id uuid, name text, email text, phone text)
language sql stable security definer set search_path = '' as $$
  select c.id, c.name, c.email, c.phone from public.clients c
  where c.organization_id = p_org
    and (p_project is not null or (c.archived_at is not null) = (p_archived and app.can_manage_projects(p_org)))
    -- Quem não gerencia obras só vê clientes ativos: mesmo com vínculo ativo, e p_archived é ignorado.
    and (c.archived_at is null or app.can_manage_projects(p_org))
    and app.can_read_client_internal(p_org, c.id)
    and (p_project is null or (
      app.can_read_project_internal(p_org, p_project) and exists (
        select 1 from public.project_clients pc
        where pc.organization_id = c.organization_id and pc.client_id = c.id
          and pc.project_id = p_project and pc.archived_at is null
      )
    ));
$$;
revoke execute on function public.list_c01_client_contacts(uuid, uuid, boolean) from public, anon, authenticated;
grant execute on function public.list_c01_client_contacts(uuid, uuid, boolean) to authenticated;

create function public.check_c01_pdf_upload(p_org uuid, p_project uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
declare project public.projects;
begin
  if not app.can_manage_projects(p_org) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  select p.* into project from public.projects p where p.organization_id = p_org and p.id = p_project;
  if not found then raise exception 'Obra indisponível para envio' using errcode = '42501'; end if;
  if exists (select 1 from public.organizations o where o.id = p_org and o.archived_at is not null) then
    raise exception 'Organização arquivada' using errcode = '23514';
  end if;
  if project.archived_at is not null or project.status = 'archived' then
    raise exception 'Obra arquivada' using errcode = '23514';
  end if;
end;
$$;
revoke execute on function public.check_c01_pdf_upload(uuid, uuid) from public, anon, authenticated;
grant execute on function public.check_c01_pdf_upload(uuid, uuid) to authenticated;

-- A auditoria da Fundação mantém os atores e metadados e deixa de persistir e-mails novos.
drop trigger audit on public.invitations;
create trigger audit after insert or update or delete on public.invitations
  for each row execute function app.audit_c01_redacted('email', 'token_hash');

create or replace function public.create_invitation(
  p_org uuid,
  p_email text,
  p_role public.member_role,
  p_ttl_hours int default 72
)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := app.new_token();
  v_id uuid;
  v_exp timestamptz := now() + make_interval(hours => least(greatest(p_ttl_hours, 1), 168));
begin
  if not app.can_manage_users(p_org) then
    raise exception 'Sem permissão para convidar' using errcode = 'insufficient_privilege';
  end if;
  if p_role = 'admin' and not app.has_role(p_org, array['admin']::public.member_role[]) then
    raise exception 'Somente administradores convidam administradores' using errcode = 'insufficient_privilege';
  end if;
  -- Compartilhe a chave com a chamada de convite do cadastro de clientes.
  perform pg_advisory_xact_lock(hashtextextended('client-invitation:' || p_org || ':' || lower(trim(p_email)), 0));
  perform pg_advisory_xact_lock(hashtextextended('invitation-actor:' || auth.uid(), 0));
  if not app.can_manage_users(p_org)
    or (p_role = 'admin' and not app.has_role(p_org, array['admin']::public.member_role[])) then
    raise exception 'Sem permissão para convidar' using errcode = '42501';
  end if;
  if (select count(*) from public.invitations i
      where i.created_by = auth.uid() and i.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Limite de 10 convites por hora atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  if exists (select 1 from public.organizations o where o.id = p_org and o.archived_at is not null) then
    raise exception 'Organização arquivada' using errcode = 'check_violation';
  end if;
  -- um único convite válido por e-mail e organização
  update public.invitations set revoked_at = now()
  where organization_id = p_org and email = lower(trim(p_email)) and used_at is null and revoked_at is null;

  insert into public.invitations (organization_id, email, role, token_hash, expires_at, created_by)
  values (p_org, lower(trim(p_email)), p_role, app.token_hash(v_token), v_exp, auth.uid())
  returning id into v_id;

  return query select v_id, v_token, v_exp;
end;
$$;

create or replace function public.record_project_pdf(
  p_actor uuid, p_org uuid, p_project uuid, p_attachment uuid, p_size bigint, p_hash text,
  p_document uuid, p_title text, p_category public.document_category, p_visible boolean, p_notes text,
  p_require_internal boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  target public.documents;
  next_version int;
  result uuid;
  stored_size text;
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

  select o.metadata->>'size' into stored_size from storage.objects o
  where o.bucket_id = 'org-files' and o.name = 'org/' || p_org || '/project/' || p_project || '/' || p_attachment || '/display'
  for share;
  if not found then raise exception 'Arquivo pendente de envio' using errcode = '23514'; end if;
  if stored_size is distinct from p_size::text then
    raise exception 'Tamanho do PDF difere do objeto armazenado' using errcode = '23514';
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
