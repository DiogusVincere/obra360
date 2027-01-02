-- Convites, ciência de relatório, fotos de serviço oculto e perfil novo.
--
-- 1. Serviço oculto: record_project_photo recusa foto comum em serviço marcado como oculto; a FVS de serviço oculto
--    só é aprovada com ao menos uma foto de serviço oculto (com o arquivo original). Foto que já estava na fila do
--    aparelho, tirada antes de o serviço virar oculto, é recusada e fica na fila como envio com erro (não some).
-- 2. Ciência de relatório: get_report_pdf registra em app.report_pdf_opens que aquele cliente abriu o PDF, e
--    portal_acknowledge exige esse registro (errcode 55000). Quem abriu antes desta migração abre de novo e pronto.
-- 3. create_client_invitation recusa e-mail que já é de membro ativo da empresa com outro papel; convite de
--    administrador só é revogado (ou substituído por outro convite) por administrador.
-- 4. app.handle_new_user não copia full_name do metadado enviado pelo cliente: o nome vem do cadastro da empresa, do
--    convite ou do perfil.
-- 5. public.published_reports_with_photo: relatórios publicados que contêm a foto (aviso antes de ocultá-la).
--
-- Reversão: recriar record_project_photo (20270107000300), app.check_inspection_photos (20261213000300),
-- get_report_pdf e portal_acknowledge (20261223000100), create_client_invitation (20261204000100),
-- create_invitation (20261221000100), revoke_invitation (20261201000300) e app.handle_new_user (20261201000200) a
-- partir das migrações anteriores; drop function public.published_reports_with_photo(uuid); drop table
-- app.report_pdf_opens.

-- ---------------------------------------------------------------- 1. serviço oculto
create or replace function public.record_project_photo(
  p_actor uuid, p_org uuid, p_project uuid, p_attachment uuid, p_node uuid, p_mime text, p_size bigint,
  p_width integer, p_height integer, p_sha256_original text, p_sha256_stored text, p_captured_at timestamptz,
  p_description text, p_location_text text, p_hidden_work boolean, p_visible boolean, p_has_original boolean,
  p_thumb_size bigint, p_original_size bigint, p_latitude numeric, p_longitude numeric, p_accuracy numeric
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  base text := 'org/' || p_org || '/project/' || p_project || '/' || p_attachment;
  node public.wbs_nodes;
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  -- Permissão e empresa ativa antes de tudo, inclusive da confirmação de reenvio: quem perdeu o acesso não
  -- confirma nada.
  if not app.can_update_project_services(p_org, p_project) then
    raise exception 'Sem permissão para enviar fotos' using errcode = '42501';
  end if;
  perform 1 from public.organizations where id = p_org and suspended_at is null and archived_at is null for share;
  if not found then raise exception 'Sem permissão para enviar fotos' using errcode = '42501'; end if;
  -- Reenvio: a foto já registrada pelo mesmo autor confirma sem gravar de novo.
  if exists (select 1 from public.attachments a where a.id = p_attachment and a.organization_id = p_org
      and a.project_id = p_project and a.created_by = p_actor and a.kind::text = 'photo') then
    return p_attachment;
  end if;
  if not app.project_open_for_wbs(p_org, p_project) then
    raise exception 'Obra arquivada ou cancelada não recebe fotos' using errcode = '23514';
  end if;
  perform 1 from app.project_photo_uploads where id = p_attachment and organization_id = p_org
    and project_id = p_project and created_by = p_actor
    and cleanup_claimed_at is null and created_at >= clock_timestamp() - interval '7 days' for update;
  if not found then raise exception 'Reserva de envio indisponível' using errcode = '42501'; end if;
  -- Outro pedido do mesmo id pode ter registrado enquanto esperávamos a trava.
  if exists (select 1 from public.attachments a where a.id = p_attachment) then return p_attachment; end if;

  select * into node from public.wbs_nodes where id = p_node and organization_id = p_org and project_id = p_project;
  if not found or node.kind <> 'service' then
    raise exception 'Serviço da EAP inexistente nesta obra' using errcode = '23503';
  end if;
  -- Serviço marcado como oculto só recebe foto de serviço oculto (com o original). Foto comum que estava na fila do
  -- aparelho desde antes da marcação é recusada aqui e continua no aparelho, como envio com erro.
  if node.is_hidden_work and not coalesce(p_hidden_work, false) then
    raise exception 'Este serviço agora é serviço oculto: a foto precisa ser tirada como foto de serviço oculto, com o arquivo original. Tire a foto de novo e descarte esta.'
      using errcode = '23514';
  end if;
  -- Serviço oculto é evidência de algo que vai ser coberto: sem o local, a foto não serve para encontrar o ponto.
  if p_hidden_work and coalesce(p_location_text, '') ~ '^\s*$' then
    raise exception 'Em serviço oculto, informe o local (pavimento, cômodo, elemento)' using errcode = '23514';
  end if;
  -- Mesma regra do progresso (M03): serviço inativo, ou dentro de grupo inativo, não recebe foto nova.
  if not node.active or not app.wbs_chain_active(p_org, p_project, node.path) then
    raise exception 'Serviço inativo não recebe fotos' using errcode = '23514';
  end if;
  -- Escolher o que o cliente vê é de admin/engenheiro (US-17).
  if p_visible and not app.can_manage_projects(p_org) then
    raise exception 'Só admin ou engenheiro escolhe fotos visíveis ao cliente' using errcode = '42501';
  end if;
  if coalesce(p_hidden_work, false) <> coalesce(p_has_original, false) then
    raise exception 'Foto de serviço oculto precisa do arquivo original' using errcode = '23514';
  end if;
  if (p_latitude is null) <> (p_longitude is null) then
    raise exception 'Localização incompleta' using errcode = '23514';
  end if;

  if (select o.metadata->>'size' from storage.objects o where o.bucket_id = 'org-files' and o.name = base || '/display')
      is distinct from p_size::text
    or (select o.metadata->>'size' from storage.objects o where o.bucket_id = 'org-files' and o.name = base || '/thumb')
      is distinct from p_thumb_size::text
    or (p_has_original and (select o.metadata->>'size' from storage.objects o
      where o.bucket_id = 'org-files' and o.name = base || '/original') is distinct from p_original_size::text) then
    raise exception 'Arquivo pendente de envio' using errcode = '23514';
  end if;

  perform app.assert_storage_room(p_org,
    p_size + coalesce(p_thumb_size, 0) + case when p_has_original then coalesce(p_original_size, 0) else 0 end, false);
  insert into public.attachments (
    id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored, upload_status, uploaded_at,
    thumb_key, original_key, width, height, captured_at, description, location_text, is_hidden_work, visible_to_client,
    thumb_size_bytes, original_size_bytes
  ) values (
    p_attachment, p_org, p_project, 'photo', p_mime, p_size, p_sha256_original, p_sha256_stored, 'complete', now(),
    base || '/thumb', case when p_has_original then base || '/original' end, p_width, p_height,
    -- Hora de captura informada pelo aparelho: guardada como dado do aparelho, nunca no futuro do servidor.
    case when p_captured_at is not null then least(p_captured_at, now()) end, nullif(trim(p_description), ''), nullif(trim(p_location_text), ''),
    p_hidden_work, p_visible, p_thumb_size, case when p_has_original then p_original_size end
  );
  insert into public.attachment_links (organization_id, project_id, attachment_id, target_type, target_id)
    values (p_org, p_project, p_attachment, 'wbs_node', p_node);
  if p_latitude is not null then
    insert into public.attachment_locations (attachment_id, organization_id, project_id, latitude, longitude, accuracy_m)
      values (p_attachment, p_org, p_project, p_latitude, p_longitude, p_accuracy);
  end if;
  -- Foto registrada: a trava do envio acaba aqui (a limpeza já pode tratar a reserva).
  update app.project_photo_uploads set upload_lease_until = null, upload_lease_token = null where id = p_attachment;
  return p_attachment;
end;
$$;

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
create or replace function public.create_client_invitation(p_org uuid, p_client uuid)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  target public.clients;
  created record;
  existing_profile uuid;
begin
  if not app.can_manage_users(p_org) then
    raise exception 'Sem permissão para convidar' using errcode = '42501';
  end if;
  if exists (select 1 from public.organizations where id = p_org and archived_at is not null) then
    raise exception 'Organização arquivada' using errcode = '23514';
  end if;
  select * into target from public.clients where organization_id = p_org and id = p_client
    and archived_at is null;
  if not found or nullif(trim(target.email), '') is null or target.profile_id is not null then
    raise exception 'O cliente precisa estar ativo, ter e-mail e não ter conta vinculada' using errcode = '23514';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('client-invitation:' || p_org || ':' || lower(trim(target.email)), 0));
  -- E-mail de quem já é da equipe com outro papel: o convite de cliente não pode trocar o papel.
  if exists (select 1 from public.organization_members m join auth.users u on u.id = m.profile_id
      where m.organization_id = p_org and m.status = 'active' and m.role <> 'client'
        and lower(u.email) = lower(trim(target.email))) then
    raise exception 'Este e-mail já é de um membro ativo da equipe desta empresa. Use outro e-mail para o cliente.'
      using errcode = '23514';
  end if;
  -- Contas ativas da Fundação já passaram pelo fluxo de aceite e verificação de e-mail.
  select m.profile_id into existing_profile from public.organization_members m
  join auth.users u on u.id = m.profile_id
  where m.organization_id = p_org and m.role = 'client' and m.status = 'active'
    and lower(u.email) = lower(trim(target.email)) and u.email_confirmed_at is not null and not u.is_anonymous;
  if existing_profile is not null then
    if exists (select 1 from public.clients where organization_id = p_org and profile_id = existing_profile and id <> p_client) then
      raise exception 'A conta já está vinculada a outro cliente desta organização' using errcode = '23514';
    end if;
    begin
      update public.clients set profile_id = existing_profile
      where organization_id = p_org and id = p_client and profile_id is null and archived_at is null
        and lower(trim(email)) = lower(trim(target.email));
    exception when unique_violation then
      raise exception 'A conta já está vinculada a outro cliente desta organização' using errcode = '23514';
    end;
    if not found then raise exception 'O cadastro do cliente mudou. Atualize a tela.' using errcode = '23514'; end if;
    return;
  end if;
  select * into created from public.create_invitation(p_org, target.email, 'client');
  update public.invitations i set client_id = p_client where i.id = created.invitation_id;
  return query select created.invitation_id, created.token, created.expires_at;
end;
$$;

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
  -- Substituir convite de administrador pendente é revogá-lo: só administrador.
  if exists (select 1 from public.invitations i where i.organization_id = p_org and i.email = lower(trim(p_email))
      and i.used_at is null and i.revoked_at is null and i.role = 'admin')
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
