-- Módulo 4b — fotos de serviço (US-15, US-16, US-17). ADR-0003 (fila offline) e ADR-0004 (armazenamento).
--
-- Mudança solicitada ao C-01 (dono: Codex), aprovada pelo usuário em 03/12/2026: a tabela compartilhada
-- public.attachments passa a aceitar fotos. Nada do C-01 é editado; esta migração só estende.
--
-- Regras:
-- - O identificador da foto é gerado no aparelho (uuid v7) e é também o identificador do envio da fila:
--   reenviar a mesma foto confirma o registro existente, sem duplicar.
-- - Variantes no bucket privado org-files: display (lado maior até 1920 px, sem EXIF), thumb (~320 px, sem EXIF)
--   e original (só serviço oculto; acesso restrito a admin/engenheiro).
-- - sha256_original: hash do arquivo da câmera, calculado no aparelho antes da compressão. Quando o original é
--   guardado, o servidor confere o hash. sha256_stored: hash da variante display, calculado no servidor.
-- - Localização GPS (quando o arquivo da câmera tem) fica em public.attachment_locations, legível só por
--   admin/engenheiro. A variante display, a única que o cliente recebe, nunca tem EXIF.
-- - Foto é evidência: sem exclusão. Depois de registrada, só muda a visibilidade ao cliente (US-17), com auditoria.
-- - Somente a Edge Function project-photo grava no bucket; o banco confere papel, obra, serviço e objetos.
--
-- O valor 'photo' do enum é usado só como texto nesta migração (o Postgres não deixa usar valor de enum novo
-- na mesma transação em que foi criado).
--
-- Reversão (só em base sem fotos ou cópia descartável: com linhas kind='photo' os checks do C-01 não voltam):
--   drop function public.release_project_photo(uuid, uuid, uuid), public.record_project_photo(uuid, uuid, uuid, uuid, uuid, text, bigint, integer, integer, text,
--     text, timestamptz, text, text, boolean, boolean, boolean, bigint, bigint, numeric, numeric, numeric),
--     public.reserve_project_photo(uuid, uuid, uuid, uuid, uuid), public.expired_project_photo_uploads(),
--     public.clear_expired_project_photo_upload(uuid), public.check_project_photo_upload(uuid, uuid),
--     public.photo_object_key(uuid, text), public.set_photo_visibility(uuid, boolean),
--     public.list_service_photos(uuid), app.wbs_node_client_visible(uuid, uuid, uuid);
--   drop trigger protect_photo_objects on storage.objects; drop function app.protect_photo_objects();
--   drop function app.guard_attachment_link();
--   drop table public.attachment_locations, public.attachment_links, app.project_photo_uploads;
--   drop index public.attachments_project_kind_idx;
--   recriar app.guard_attachment_change() como no C-01 (a policy attachments_select do C-01 não muda);
--   alter table public.attachments drop constraint attachments_kind_variant_check, drop column thumb_key,
--     drop column original_key, drop column width, drop column height, drop column captured_at,
--     drop column description, drop column location_text, drop column is_hidden_work, drop column visible_to_client,
--     drop column thumb_size_bytes, drop column original_size_bytes; recriar attachments_kind_check, attachments_mime_check
--     e attachments_check como no C-01; o valor 'photo' do enum não sai (exige recriar o tipo).
--   update storage.buckets set allowed_mime_types = array['application/pdf'] where id = 'org-files';

alter type public.attachment_kind add value if not exists 'photo';

update storage.buckets set allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/webp']
where id = 'org-files';

-- ---------------------------------------------------------------------------------------------------------------
-- attachments: colunas de foto
-- ---------------------------------------------------------------------------------------------------------------
alter table public.attachments
  drop constraint attachments_kind_check,
  drop constraint attachments_mime_check,
  drop constraint attachments_check,
  add column thumb_key text unique,
  add column original_key text unique,
  add column width integer check (width between 1 and 1920),
  add column height integer check (height between 1 and 1920),
  add column captured_at timestamptz,
  add column description text check (length(description) <= 500),
  add column location_text text check (length(location_text) <= 200),
  add column is_hidden_work boolean not null default false,
  add column visible_to_client boolean not null default false,
  add column thumb_size_bytes bigint check (thumb_size_bytes between 5 and 15728640),
  add column original_size_bytes bigint check (original_size_bytes between 5 and 15728640);

alter table public.attachments add constraint attachments_kind_variant_check check (
  case kind::text
    when 'document' then mime = 'application/pdf' and sha256_stored = sha256_original
      and thumb_key is null and original_key is null and width is null and height is null and not is_hidden_work
      and not visible_to_client and captured_at is null and description is null and location_text is null
      and thumb_size_bytes is null and original_size_bytes is null
    when 'photo' then mime in ('image/jpeg', 'image/webp') and sha256_stored ~ '^[0-9a-f]{64}$'
      and width is not null and height is not null and thumb_size_bytes is not null
      and thumb_key = 'org/' || organization_id || '/project/' || project_id || '/' || id || '/thumb'
      -- Serviço oculto guarda o original (ADR-0004); foto comum não.
      and (original_key is not null) = is_hidden_work
      and (original_key is null or original_key = 'org/' || organization_id || '/project/' || project_id || '/' || id || '/original')
      and (original_key is null) = (original_size_bytes is null)
    else false
  end
);

-- Depois de registrada, a foto só muda a visibilidade ao cliente. Documentos seguem a regra do C-01.
create or replace function app.guard_attachment_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and old.kind::text = 'photo' and old.upload_status = 'complete'
    -- storage_key é gerada: no gatilho BEFORE ela ainda vem nula em NEW.
    and (to_jsonb(old) - array['visible_to_client', 'updated_at', 'storage_key']) is not distinct from
        (to_jsonb(new) - array['visible_to_client', 'updated_at', 'storage_key']) then
    new.updated_at := now();
    return new;
  end if;
  if tg_op <> 'UPDATE' or old.upload_status <> 'pending' or new.upload_status <> 'complete'
    or (to_jsonb(old) - array['upload_status', 'storage_key']) is distinct from
       (to_jsonb(new) - array['upload_status', 'storage_key']) then
    raise exception 'Anexo imutável' using errcode = '42501';
  end if;
  if not exists (select 1 from storage.objects where bucket_id = 'org-files' and name = old.storage_key) then
    raise exception 'Arquivo pendente de envio' using errcode = '23514';
  end if;
  -- Somente o servidor escreve os carimbos da transição.
  new.uploaded_at := now();
  new.updated_at := now();
  return new;
end;
$$;

-- Cliente vinculado lê só fotos marcadas como visíveis (US-17). Equipe lê tudo da obra.
-- A policy attachments_select do C-01 (só equipe interna) não muda: o cliente nunca lê a tabela, onde estão
-- original_key, is_hidden_work e autor. Fotos publicadas chegam a ele só por list_service_photos e photo_object_key,
-- com as colunas que pode ver.
create index attachments_project_kind_idx on public.attachments (organization_id, project_id, kind, created_at desc);

-- ---------------------------------------------------------------------------------------------------------------
-- Vínculo da foto ao item (modelo de domínio: polimórfico, validado por trigger). Neste módulo: serviço da EAP.
-- ---------------------------------------------------------------------------------------------------------------
create table public.attachment_links (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  attachment_id uuid not null,
  target_type text not null check (target_type in ('wbs_node')),
  target_id uuid not null,
  unique (organization_id, attachment_id, target_type, target_id),
  foreign key (organization_id, project_id, attachment_id) references public.attachments(organization_id, project_id, id),
  foreign key (organization_id, project_id) references public.projects(organization_id, id)
);
create index attachment_links_target_idx on public.attachment_links (organization_id, target_type, target_id);

create function app.guard_attachment_link()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.target_type = 'wbs_node' and not exists (
    select 1 from public.wbs_nodes n
    where n.organization_id = new.organization_id and n.project_id = new.project_id and n.id = new.target_id
      and n.kind = 'service'
  ) then
    raise exception 'Serviço da EAP inexistente nesta obra' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke execute on function app.guard_attachment_link() from public, anon, authenticated;
create trigger guard_link before insert on public.attachment_links
  for each row execute function app.guard_attachment_link();

-- Localização da câmera: dado pessoal indireto (onde a pessoa estava). Só admin/engenheiro.
create table public.attachment_locations (
  attachment_id uuid primary key,
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  project_id uuid not null,
  latitude numeric not null check (latitude between -90 and 90),
  longitude numeric not null check (longitude between -180 and 180),
  accuracy_m numeric check (accuracy_m >= 0),
  unique (organization_id, project_id, attachment_id),
  foreign key (organization_id, project_id, attachment_id) references public.attachments(organization_id, project_id, id)
);

do $$
declare t text;
begin
  foreach t in array array['attachment_links', 'attachment_locations'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('alter table public.%I force row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('create trigger immutable before update or delete on public.%I
      for each row execute function app.prevent_change()', t);
    execute format('create trigger immutable_truncate before truncate on public.%I
      for each statement execute function app.prevent_change()', t);
  end loop;
end;
$$;
create trigger audit after insert or update or delete on public.attachment_links
  for each row execute function app.audit();
-- attachment_locations não é auditada: a auditoria copiaria a coordenada para quem lê o log.

create policy attachment_links_select on public.attachment_links for select to authenticated
  using (app.can_read_project_internal(organization_id, project_id));
create policy attachment_locations_select on public.attachment_locations for select to authenticated
  using (app.can_manage_projects(organization_id));

-- ---------------------------------------------------------------------------------------------------------------
-- Reservas de envio (cota e limpeza de objetos órfãos, como no PDF do C-01). O id vem do aparelho.
-- ---------------------------------------------------------------------------------------------------------------
create table app.project_photo_uploads (
  id uuid primary key,
  organization_id uuid not null,
  project_id uuid not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  cleanup_claimed_at timestamptz,
  -- Envio em andamento: um reenvio do mesmo id espera, para não sobrescrever objetos de outro pedido (upsert).
  -- 10 min > tempo máximo de uma Edge Function; a função libera antes ao falhar.
  upload_lease_until timestamptz,
  -- Quem tomou a trava (gerado por pedido na Edge Function): só ele a libera.
  upload_lease_token uuid,
  -- Cota conta tentativas: cada pedido (reserva nova ou retomada) soma uma.
  attempts integer not null default 1,
  last_attempt_at timestamptz not null default now(),
  foreign key (organization_id, project_id) references public.projects(organization_id, id)
);
alter table app.project_photo_uploads enable row level security;
revoke all on app.project_photo_uploads from public, anon, authenticated;
create index project_photo_uploads_actor_idx on app.project_photo_uploads (created_by, last_attempt_at);
create index project_photo_uploads_org_idx on app.project_photo_uploads (organization_id, last_attempt_at);

-- Checagem rápida, com o JWT de quem envia, antes de a função ler os bytes.
-- Volátil: project_open_for_wbs trava a obra (FOR SHARE), o que função "stable" não pode.
create function public.check_project_photo_upload(p_org uuid, p_project uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_update_project_services(p_org, p_project) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  if not app.project_open_for_wbs(p_org, p_project) then
    raise exception 'Obra arquivada ou cancelada não recebe fotos' using errcode = '23514';
  end if;
end;
$$;

-- Devolve 'reserved' (pode enviar os arquivos), 'done' (a foto já foi registrada: reenvio confirmado).
create function public.reserve_project_photo(p_actor uuid, p_org uuid, p_project uuid, p_attachment uuid,
  p_lease uuid default null)
returns text language plpgsql security definer set search_path = '' as $$
declare existing app.project_photo_uploads;
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  -- Permissão antes de olhar o id: só quem pode enviar nesta obra chega às respostas abaixo.
  if not app.can_update_project_services(p_org, p_project)
    or not exists (select 1 from public.organizations o where o.id = p_org and o.suspended_at is null
      and o.archived_at is null) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  if exists (select 1 from public.attachments a where a.id = p_attachment) then
    if exists (select 1 from public.attachments a where a.id = p_attachment and a.organization_id = p_org
        and a.project_id = p_project and a.created_by = p_actor and a.kind::text = 'photo') then
      return 'done';
    end if;
    raise exception 'Identificador de envio inválido: gere um novo envio' using errcode = 'unique_violation';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('project-photo:org:' || p_org, 0));
  perform pg_advisory_xact_lock(hashtextextended('project-photo:actor:' || p_actor, 0));
  perform 1 from public.organizations where id = p_org and suspended_at is null and archived_at is null for share;
  if not found then raise exception 'Obra indisponível para envio' using errcode = '42501'; end if;
  if not app.project_open_for_wbs(p_org, p_project) then
    raise exception 'Obra arquivada ou cancelada não recebe fotos' using errcode = '23514';
  end if;
  -- for update: a limpeza (skip locked) não reclama a linha enquanto esta reserva decide.
  select * into existing from app.project_photo_uploads where id = p_attachment for update;
  if found then
    if existing.organization_id <> p_org or existing.project_id <> p_project or existing.created_by <> p_actor then
      raise exception 'Identificador de envio inválido: gere um novo envio' using errcode = 'unique_violation';
    end if;
    -- Limpeza em andamento (reclamada há menos de 15 min): resposta transitória (503 na função); a foto fica na
    -- fila do aparelho em vez de ser recusada.
    if existing.cleanup_claimed_at > now() - interval '15 minutes' then
      raise exception 'Envio antigo em limpeza. Tente de novo mais tarde.' using errcode = '55P03';
    end if;
    if existing.upload_lease_until > clock_timestamp() then
      raise exception 'Envio desta foto em andamento' using errcode = '55P03';
    end if;
  end if;
  -- Campo: até 300 tentativas/hora por pessoa e 1.500 por empresa (fila offline descarrega em rajada). Retomar a
  -- mesma reserva também conta, para que repetir o mesmo id não escape da cota.
  if (select coalesce(sum(u.attempts), 0) from app.project_photo_uploads u
        where u.created_by = p_actor and u.last_attempt_at > now() - interval '1 hour') >= 300
    or (select coalesce(sum(u.attempts), 0) from app.project_photo_uploads u
        where u.organization_id = p_org and u.last_attempt_at > now() - interval '1 hour') >= 1500 then
    raise exception 'Limite de envios atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  if existing.id is not null then
    -- Reserva antiga (mais de 7 dias, ou reclamada por uma limpeza que não terminou) é reciclada: o envio sobe de
    -- novo nos mesmos caminhos (upsert) e não depende de a limpeza estar agendada. O contador da cota recomeça
    -- quando a última tentativa tem mais de 1 hora (a soma vale por hora).
    update app.project_photo_uploads set upload_lease_until = clock_timestamp() + interval '10 minutes',
      upload_lease_token = p_lease,
      attempts = case when last_attempt_at < now() - interval '1 hour' then 1 else attempts + 1 end,
      last_attempt_at = now(),
      created_at = case when cleanup_claimed_at is not null or created_at < clock_timestamp() - interval '7 days'
        then now() else created_at end,
      cleanup_claimed_at = null
    where id = p_attachment;
    return 'reserved';
  end if;
  insert into app.project_photo_uploads (id, organization_id, project_id, created_by, upload_lease_until, upload_lease_token)
    values (p_attachment, p_org, p_project, p_actor, clock_timestamp() + interval '10 minutes', p_lease);
  return 'reserved';
end;
$$;

create function public.record_project_photo(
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

-- Pedido que falhou depois de reservar libera o reenvio na hora (sem esperar o fim da trava de 10 min).
-- Só o pedido que tomou a trava a libera: um pedido atrasado (trava vencida e tomada por outro) não solta a do outro.
create function public.release_project_photo(p_actor uuid, p_attachment uuid, p_lease uuid)
returns void language sql security definer set search_path = '' as $$
  update app.project_photo_uploads set upload_lease_until = null, upload_lease_token = null
  where id = p_attachment and created_by = p_actor and upload_lease_token = p_lease;
$$;

create function public.expired_project_photo_uploads()
returns table (id uuid, object_prefix text, has_attachment boolean)
language plpgsql security definer set search_path = '' as $$
declare claimed_ids uuid[];
begin
  with candidates as (
    select u.id from app.project_photo_uploads u
    where u.created_at < now() - interval '7 days'
      and (u.cleanup_claimed_at is null or u.cleanup_claimed_at < now() - interval '15 minutes')
      -- Envio em andamento não é limpo (a trava vale até 10 min).
      and (u.upload_lease_until is null or u.upload_lease_until < now())
    order by u.created_at limit 200 for update skip locked
  ), claimed as (
    update app.project_photo_uploads u set cleanup_claimed_at = now()
    from candidates c where c.id = u.id returning u.id
  )
  select array_agg(claimed.id) into claimed_ids from claimed;
  return query
    select u.id, 'org/' || u.organization_id || '/project/' || u.project_id || '/' || u.id,
      exists (select 1 from public.attachments a where a.id = u.id)
    from app.project_photo_uploads u where u.id = any(claimed_ids);
end;
$$;

create function public.clear_expired_project_photo_upload(p_id uuid)
returns void language sql security definer set search_path = '' as $$
  delete from app.project_photo_uploads where id = p_id and cleanup_claimed_at is not null;
$$;

-- Evidência (ADR-0004: sem exclusão definitiva): objeto de foto registrada não é apagado nem trocado, nem pela
-- service role (limpeza, upsert de reenvio). Só arquivos de envio não concluído podem sair.
create function app.protect_photo_objects()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- UPDATE que não troca o conteúdo (ex.: last_accessed_at, owner) passa; mudar nome, bucket, versão ou metadados não.
  if tg_op = 'UPDATE' and new.name is not distinct from old.name and new.bucket_id is not distinct from old.bucket_id
      and new.version is not distinct from old.version and new.metadata is not distinct from old.metadata then
    return new;
  end if;
  if exists (select 1 from public.attachments a
      where a.kind::text = 'photo' and old.name in (a.storage_key, a.thumb_key, a.original_key)) then
    raise exception 'Arquivo de foto registrada é evidência: não pode ser apagado nem substituído' using errcode = '42501';
  end if;
  return case tg_op when 'DELETE' then old else new end;
end;
$$;
revoke execute on function app.protect_photo_objects() from public, anon, authenticated;
create trigger protect_photo_objects before update or delete on storage.objects
  for each row when (old.bucket_id = 'org-files') execute function app.protect_photo_objects();

-- Serviço que o cliente pode ver (mesma regra do snapshot publicado, M03): marcado visível, ativo, fora de grupo
-- inativo, nem cancelado nem "não se aplica". Foto publicada de serviço oculto ao cliente não aparece nem abre.
create function app.wbs_node_client_visible(p_org uuid, p_project uuid, p_node uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.wbs_nodes n
    where n.organization_id = p_org and n.project_id = p_project and n.id = p_node
      and n.visible_to_client and n.active
      and coalesce(n.op_status::text, '') not in ('cancelled', 'not_applicable')
      and app.wbs_chain_active(p_org, p_project, n.path));
$$;
revoke execute on function app.wbs_node_client_visible(uuid, uuid, uuid) from public, anon, authenticated;

-- Chave do objeto que a pessoa pode abrir. Original: só admin/engenheiro. Cliente: só display de foto visível.
create function public.photo_object_key(p_attachment uuid, p_variant text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare a public.attachments;
begin
  select * into a from public.attachments where id = p_attachment and kind::text = 'photo' and upload_status = 'complete';
  if not found then return null; end if;
  if p_variant = 'original' then
    return case when app.can_manage_projects(a.organization_id) then a.original_key end;
  end if;
  if p_variant not in ('display', 'thumb') then return null; end if;
  if app.can_read_project_internal(a.organization_id, a.project_id)
    or (a.visible_to_client and app.can_read_project_client(a.organization_id, a.project_id)
      and exists (select 1 from public.attachment_links l
        where l.organization_id = a.organization_id and l.attachment_id = a.id and l.target_type = 'wbs_node'
          and app.wbs_node_client_visible(a.organization_id, a.project_id, l.target_id))) then
    return case p_variant when 'display' then a.storage_key else a.thumb_key end;
  end if;
  return null;
end;
$$;

create function public.set_photo_visibility(p_attachment uuid, p_visible boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare a public.attachments;
begin
  select * into a from public.attachments where id = p_attachment and kind::text = 'photo';
  if not found or not app.can_manage_projects(a.organization_id) then
    raise exception 'Sem permissão para alterar esta foto' using errcode = 'insufficient_privilege';
  end if;
  -- Trava só depois da permissão: quem não pode alterar não segura a linha.
  perform 1 from public.attachments where id = a.id for update;
  -- Retirar do cliente vale sempre (foto publicada por engano em obra encerrada); publicar exige obra aberta.
  if p_visible and not app.project_open_for_wbs(a.organization_id, a.project_id) then
    raise exception 'Obra arquivada ou cancelada: fotos só para consulta' using errcode = 'check_violation';
  end if;
  update public.attachments set visible_to_client = p_visible where id = a.id and visible_to_client <> p_visible;
end;
$$;

-- Fotos de um serviço, mais recentes primeiro. Equipe interna: todas, com todos os campos. Cliente vinculado: só as
-- publicadas, sem autor, sem "serviço oculto" e sem "tem original" (nulos): nada revela que existe um original.
create function public.list_service_photos(p_node uuid)
returns table (
  id uuid, captured_at timestamptz, uploaded_at timestamptz, author_id uuid, description text, location_text text,
  is_hidden_work boolean, visible_to_client boolean, width integer, height integer, has_original boolean
)
language plpgsql stable security definer set search_path = '' as $$
declare
  n public.wbs_nodes;
  internal boolean;
begin
  select * into n from public.wbs_nodes w where w.id = p_node;
  if not found then return; end if;
  internal := app.can_read_project_internal(n.organization_id, n.project_id);
  if not internal and not (app.can_read_project_client(n.organization_id, n.project_id)
    and app.wbs_node_client_visible(n.organization_id, n.project_id, n.id)) then return; end if;
  return query
  select a.id, a.captured_at, a.uploaded_at,
    case when internal then a.author_id end, a.description, a.location_text,
    case when internal then a.is_hidden_work end, a.visible_to_client, a.width, a.height,
    case when internal then a.original_key is not null end
  from public.attachment_links l
  join public.attachments a on a.organization_id = l.organization_id and a.id = l.attachment_id
  where l.organization_id = n.organization_id and l.target_type = 'wbs_node' and l.target_id = p_node
    and a.kind::text = 'photo' and a.upload_status = 'complete' and (internal or a.visible_to_client)
  order by coalesce(a.captured_at, a.uploaded_at) desc, a.id desc;
end;
$$;

revoke execute on function public.check_project_photo_upload(uuid, uuid), public.photo_object_key(uuid, text),
  public.set_photo_visibility(uuid, boolean), public.list_service_photos(uuid) from public, anon;
grant execute on function public.check_project_photo_upload(uuid, uuid), public.photo_object_key(uuid, text),
  public.set_photo_visibility(uuid, boolean), public.list_service_photos(uuid) to authenticated;
revoke execute on function public.reserve_project_photo(uuid, uuid, uuid, uuid, uuid),
  public.record_project_photo(uuid, uuid, uuid, uuid, uuid, text, bigint, integer, integer, text, text, timestamptz,
    text, text, boolean, boolean, boolean, bigint, bigint, numeric, numeric, numeric),
  public.expired_project_photo_uploads(), public.clear_expired_project_photo_upload(uuid),
  public.release_project_photo(uuid, uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.reserve_project_photo(uuid, uuid, uuid, uuid, uuid),
  public.record_project_photo(uuid, uuid, uuid, uuid, uuid, text, bigint, integer, integer, text, text, timestamptz,
    text, text, boolean, boolean, boolean, bigint, bigint, numeric, numeric, numeric),
  public.expired_project_photo_uploads(), public.clear_expired_project_photo_upload(uuid),
  public.release_project_photo(uuid, uuid, uuid) to service_role;
