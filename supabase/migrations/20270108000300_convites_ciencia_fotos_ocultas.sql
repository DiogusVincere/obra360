-- Convites, ciência de relatório, fotos de serviço oculto e perfil novo.
--
-- 1. Serviço oculto: a FVS de serviço oculto só é aprovada com ao menos uma foto de serviço oculto (com o arquivo
--    original). Foto comum que chega da fila (tirada sem rede ou num app antigo, com o serviço já oculto) continua
--    sendo registrada como foto comum: recusar perderia o único registro; ela só não conta como evidência.
-- 2. Ciência de relatório: get_report_pdf registra em app.report_pdf_opens que aquele cliente pediu o PDF, e
--    portal_acknowledge exige esse registro (errcode 55000). O registro vale como "pediu o PDF" (o servidor entregou o
--    link), não como prova de leitura. Quem pediu antes desta migração pede de novo e pronto.
-- 3. create_invitation (e, por ela, o convite do cadastro de clientes) recusa convite de cliente para e-mail que já é de
--    membro ativo da empresa com outro papel; convite de
--    administrador só é revogado (ou substituído por outro convite) por administrador.
-- 4. app.handle_new_user não copia full_name do metadado enviado pelo cliente: o nome vem do cadastro da empresa, do
--    convite ou do perfil.
-- 5. public.published_reports_with_photo: relatórios publicados que contêm a foto (aviso antes de ocultá-la).
--
-- Reversão: recriar app.check_inspection_photos (20261213000300),
-- get_report_pdf e portal_acknowledge (20261223000100),
-- create_invitation (20261221000100), revoke_invitation (20261201000300) e app.handle_new_user (20261201000200) a
-- partir das migrações anteriores; drop function public.published_reports_with_photo(uuid); drop table
-- app.report_pdf_opens.

-- ---------------------------------------------------------------- 1. serviço oculto
create or replace function app.check_inspection_photos()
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
       and not exists (select 1 from public.inspection_photos p join public.attachments a on a.id = p.attachment_id
         where p.inspection_id = new.id and a.is_hidden_work and a.original_key is not null) then
      raise exception 'Serviço oculto: anexe ao menos uma foto de serviço oculto (com o arquivo original) antes de aprovar'
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------- 2. ciência só depois de abrir o PDF
create table app.report_pdf_opens (
  report_id uuid not null references public.report_snapshots(id),
  profile_id uuid not null references auth.users(id),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  primary key (report_id, profile_id)
);
alter table app.report_pdf_opens enable row level security;
alter table app.report_pdf_opens force row level security;
revoke all on app.report_pdf_opens from public, anon, authenticated, service_role;


create or replace function public.get_report_pdf(p_actor uuid, p_report uuid)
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
  -- Cliente (quem não lê a obra por dentro): a abertura fica registrada para a ciência (portal_acknowledge).
  if not app.can_read_project_internal(r.organization_id, r.project_id) then
    insert into app.report_pdf_opens as o (report_id, profile_id, organization_id, created_by)
    values (r.id, p_actor, r.organization_id, p_actor)
    on conflict (report_id, profile_id) do update set updated_at = now();
  end if;
  return app.c03_report_key(r.organization_id, r.project_id, r.id);
end;
$$;

create or replace function public.portal_acknowledge(p_project uuid, p_target_type text, p_target uuid,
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
  if v_report is not null and not exists (select 1 from app.report_pdf_opens o
      where o.report_id = v_report and o.profile_id = auth.uid())
    -- Ciência já registrada (inclusive antes desta regra): a retentativa devolve o mesmo registro.
    and not exists (select 1 from public.customer_acknowledgments a where a.profile_id = auth.uid()
      and a.report_snapshot_id = v_report and a.content_hash = v_hash and a.content_version = v_version) then
    raise exception 'Abra o PDF do relatório antes de registrar ciência. Se você abriu antes da última atualização do sistema, toque de novo em "Carregar PDF" e abra o relatório: isso basta.'
      using errcode = '55000';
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

-- ---------------------------------------------------------------- 3. convites
create or replace function public.create_invitation(
  p_org uuid,
  p_email text,
  p_role public.member_role,
  p_ttl_hours int default 72,
  p_can_validate boolean default false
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
  if coalesce(app.can_manage_users(p_org), false) is not true then
    raise exception 'Sem permissão para convidar' using errcode = 'insufficient_privilege';
  end if;
  if p_role = 'admin' and coalesce(app.has_role(p_org, array['admin']::public.member_role[]), false) is not true then
    raise exception 'Somente administradores convidam administradores' using errcode = 'insufficient_privilege';
  end if;
  -- Compartilhe a chave com a chamada de convite do cadastro de clientes.
  perform pg_advisory_xact_lock(hashtextextended('client-invitation:' || p_org || ':' || lower(trim(p_email)), 0));
  perform pg_advisory_xact_lock(hashtextextended('invitation-actor:' || auth.uid(), 0));
  if coalesce(not app.org_is_suspended(p_org), false) is not true then
    raise exception 'Esta empresa está com o acesso suspenso.' using errcode = 'check_violation';
  end if;
  if coalesce(app.can_manage_users(p_org), false) is not true
    or (p_role = 'admin' and coalesce(app.has_role(p_org, array['admin']::public.member_role[]), false) is not true) then
    raise exception 'Sem permissão para convidar' using errcode = '42501';
  end if;
  if coalesce(p_can_validate, false) then
    if coalesce(app.has_role(p_org, array['admin']::public.member_role[]), false) is not true
      and not exists (
        select 1 from public.organization_members m
        where m.organization_id = p_org and m.profile_id = auth.uid()
          and m.status = 'active' and m.can_validate
      ) then
      raise exception 'Você não pode conceder validação de serviços' using errcode = 'insufficient_privilege';
    end if;
    if p_role not in ('admin', 'engineer') then
      raise exception 'Só administrador ou engenheiro pode validar serviços' using errcode = 'check_violation';
    end if;
  end if;
  if (select count(*) from public.invitations i
      where i.created_by = auth.uid() and i.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Limite de 10 convites por hora atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  if exists (select 1 from public.organizations o where o.id = p_org and o.archived_at is not null) then
    raise exception 'Organização arquivada' using errcode = 'check_violation';
  end if;
  -- Convite de cliente para quem já é da equipe com outro papel nunca poderia ser aceito (o aceite não troca o papel).
  -- Vale também para o cadastro de clientes, que chama esta função; a conta de cliente que já existe é vinculada antes.
  if p_role = 'client' and exists (select 1 from public.organization_members m join auth.users u on u.id = m.profile_id
      where m.organization_id = p_org and m.status = 'active' and m.role <> 'client'
        and lower(u.email) = lower(trim(p_email))) then
    raise exception 'Este e-mail já é de um membro ativo da equipe desta empresa. Use outro e-mail para o cliente.'
      using errcode = '23514';
  end if;
  -- Substituir convite de administrador pendente é revogá-lo: só administrador.
  if exists (select 1 from public.invitations i where i.organization_id = p_org and i.email = lower(trim(p_email))
      and i.used_at is null and i.revoked_at is null and i.expires_at > now() and i.role = 'admin')
    and coalesce(app.has_role(p_org, array['admin']::public.member_role[]), false) is not true then
    raise exception 'Já existe um convite de administrador pendente para este e-mail. Só um administrador pode substituí-lo.'
      using errcode = '42501';
  end if;
  -- um único convite válido por e-mail e organização
  update public.invitations set revoked_at = now()
  where organization_id = p_org and email = lower(trim(p_email)) and used_at is null and revoked_at is null;

  insert into public.invitations (organization_id, email, role, token_hash, expires_at, created_by, can_validate)
  values (p_org, lower(trim(p_email)), p_role, app.token_hash(v_token), v_exp, auth.uid(), coalesce(p_can_validate, false))
  returning id into v_id;

  return query select v_id, v_token, v_exp;
end;
$$;

create or replace function public.revoke_invitation(p_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_role public.member_role;
begin
  select i.organization_id, i.role into v_org, v_role from public.invitations i where i.id = p_invitation_id;
  if v_org is null or not app.can_manage_users(v_org) then
    raise exception 'Convite não encontrado' using errcode = 'no_data_found';
  end if;
  if v_role = 'admin' and coalesce(app.has_role(v_org, array['admin']::public.member_role[]), false) is not true then
    raise exception 'Só um administrador revoga convite de administrador.' using errcode = '42501';
  end if;
  update public.invitations set revoked_at = now()
  where id = p_invitation_id and revoked_at is null and used_at is null;
end;
$$;

-- ---------------------------------------------------------------- 4. perfil novo
create or replace function app.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, full_name)
  -- O metadado vem de quem se cadastra: o nome não é copiado dele (aparecia para a equipe e no RDO como se fosse conferido).
  values (new.id, '')
  on conflict (id) do nothing;
  return new;
end;
$$;

-- ---------------------------------------------------------------- 5. relatórios publicados que contêm a foto
create function public.published_reports_with_photo(p_attachment uuid)
returns table (id uuid, kind text, period_start date, period_end date)
language plpgsql stable security definer set search_path = '' as $$
declare v_photo public.attachments;
begin
  select * into v_photo from public.attachments x where x.id = p_attachment and x.kind::text = 'photo';
  if not found or not app.can_manage_projects(v_photo.organization_id) then
    raise exception 'Sem permissão para consultar esta foto' using errcode = '42501';
  end if;
  return query
    select r.id, r.kind, r.period_start, r.period_end from public.report_snapshots r
    where r.organization_id = v_photo.organization_id and r.project_id = v_photo.project_id and r.publish_to_client
      and r.pdf_sha256 is not null and r.withdrawn_at is null
      and exists (select 1 from jsonb_array_elements(coalesce(r.data -> 'photos', '[]'::jsonb)) p
        where p ->> 'key' = v_photo.storage_key)
    order by r.period_start, r.id;
end;
$$;
revoke execute on function public.published_reports_with_photo(uuid) from public, anon, service_role;
grant execute on function public.published_reports_with_photo(uuid) to authenticated;
