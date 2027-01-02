-- Limites de uso do plano gratuito, gráfico GraphQL e regra de documento legal vigente.
--
-- 1. Teto de espaço de arquivos por empresa (300 MB) e global (900 MB), num lugar só: app.storage_limits().
--    Conta anexos (display, miniatura e original), PDFs de relatório e de RDO gerados e, só na reserva do envio,
--    reservas em andamento (no pior caso de tamanho). O registro do envio confere o tamanho real sob trava
--    (global e da empresa), então envios simultâneos não passam do teto. Leitura, RDO e relatório já pronto nunca passam
--    por aqui. Erro P0507 (mensagem pronta para a pessoa). Para mudar o teto: create or replace app.storage_limits().
-- 2. Relatório em PDF: cota de relatórios novos por hora (20 por pessoa, 60 por empresa, errcode P0429) e
--    no máximo 5 links ativos por relatório (P0429).
-- 3. Quantidade: 20 registros manuais de progresso por obra por hora (P0429); EAP de no máximo 5.000 itens
--    (app.wbs_max_nodes(), errcode 23514) ao duplicar uma parte dela.
-- 4. GraphQL: anon e authenticated perdem o acesso ao schema graphql_public (ninguém o usa).
-- 5. Documento legal vigente: vale a última versão que não é rascunho; se não existir nenhuma, a última de todas.
--    A política de leitura segue a mesma regra: versão publicada é pública, rascunho só aparece se for o vigente.
--
-- Reversão: recriar as funções a partir das migrações anteriores (20261204000100, 20261205000100, 20261209000100,
-- 20261223000100, 20261206000100, 20261202000100); drop function app.storage_limits(), app.storage_used(uuid, boolean),
-- app.assert_storage_room(uuid, bigint, boolean), app.wbs_max_nodes(), app.legal_document_readable(...);
-- alter policy legal_documents_select on public.legal_documents using (true); revoke usage on schema app from anon;
-- grant usage on schema graphql_public to anon, authenticated (e execute em graphql_public.graphql).

-- ---------------------------------------------------------------- 1. espaço de arquivos
-- Único lugar dos tetos (em bytes). Testes podem trocar esta função dentro da transação.
create function app.storage_limits()
returns table (org_bytes bigint, global_bytes bigint)
language sql stable set search_path = '' as $$
  select 314572800::bigint, 943718400::bigint  -- 300 MB por empresa; 900 MB no total (o plano dá 1 GB; a folga é das exportações)
$$;

-- Bytes em uso. p_org nulo = todas as empresas. p_pending soma o pior caso das reservas em andamento.
create function app.storage_used(p_org uuid, p_pending boolean)
returns bigint language sql stable security definer set search_path = '' as $$
  select
    (select coalesce(sum(coalesce(a.size_bytes, 0) + coalesce(a.thumb_size_bytes, 0) + coalesce(a.original_size_bytes, 0)), 0)
       from public.attachments a where p_org is null or a.organization_id = p_org)
    + (select coalesce(sum(r.pdf_size_bytes), 0) from public.report_snapshots r
       where r.pdf_sha256 is not null and (p_org is null or r.organization_id = p_org))
    + (select coalesce(sum(f.size_bytes), 0) from app.daily_report_pdf_files f
       where p_org is null or f.organization_id = p_org)
    + case when p_pending then
        (select count(*) from app.project_pdf_uploads u
          where (p_org is null or u.organization_id = p_org) and u.cleanup_claimed_at is null
            and u.created_at > now() - interval '10 minutes'  -- a função não roda mais que isso
            and not exists (select 1 from public.attachments a where a.id = u.id)) * 15728640::bigint
        + (select count(*) from app.project_photo_uploads u
          where (p_org is null or u.organization_id = p_org) and u.upload_lease_until > now()
            and not exists (select 1 from public.attachments a where a.id = u.id)) * 22544384::bigint
        + (select count(*) from app.report_pdf_leases l join public.report_snapshots r on r.id = l.report_id
          where (p_org is null or r.organization_id = p_org) and l.expires_at > clock_timestamp()
            and r.pdf_sha256 is null) * 15728640::bigint
      else 0 end
$$;

-- Recusa com P0507 se caberem menos bytes. Trava global e da empresa (nesta ordem) até o fim da transação.
create function app.assert_storage_room(p_org uuid, p_incoming bigint, p_pending boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_limit record;
  v_org bigint;
  v_all bigint;
begin
  select * into v_limit from app.storage_limits();
  perform pg_advisory_xact_lock(hashtextextended('storage-quota:global', 0));
  perform pg_advisory_xact_lock(hashtextextended('storage-quota:org:' || p_org, 0));
  v_org := app.storage_used(p_org, p_pending);
  if v_org + p_incoming > v_limit.org_bytes then
    raise exception 'O espaço de arquivos da sua empresa está cheio (% MB de % MB usados no plano gratuito). Fale com o suporte do Obra360 para ampliar o espaço. Suas obras, RDOs e relatórios continuam disponíveis para consulta.',
      round(v_org / 1048576.0), v_limit.org_bytes / 1048576 using errcode = 'P0507';
  end if;
  -- Sem as reservas: envios abandonados de uma empresa não podem travar as outras. O registro confere o tamanho real.
  v_all := app.storage_used(null, false);
  if v_all + p_incoming > v_limit.global_bytes then
    raise exception 'O espaço de arquivos do Obra360 está no limite neste momento, e isso não é problema só da sua empresa. Fale com o suporte do Obra360. Suas obras, RDOs e relatórios continuam disponíveis para consulta.'
      using errcode = 'P0507';
  end if;
end;
$$;

-- ---------------------------------------------------------------- 3. tamanho máximo da EAP
create function app.wbs_max_nodes()
returns int language sql stable set search_path = '' as $$ select 5000 $$;

-- ---------------------------------------------------------------- 4. GraphQL
do $$
begin
  if exists (select 1 from pg_namespace where nspname = 'graphql_public') then
    begin
      revoke usage on schema graphql_public from anon, authenticated;
    exception when others then
      raise warning 'Sem permissão para revogar uso de graphql_public: %', sqlerrm;
    end;
    begin
      revoke execute on function graphql_public.graphql(text, text, jsonb, jsonb) from public, anon, authenticated;
    exception when others then
      raise warning 'Sem permissão para revogar graphql_public.graphql: %', sqlerrm;
    end;
  end if;
end;
$$;

-- ---------------------------------------------------------------- 5. documento legal vigente
create or replace function app.latest_document_ids(p_kinds public.legal_document_kind[])
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind public.legal_document_kind;
  v_id uuid;
  v_ids uuid[] := '{}';
begin
  foreach v_kind in array p_kinds loop
    select d.id into v_id
    from public.legal_documents d
    where d.kind = v_kind
    order by d.is_draft, d.published_at desc, d.id desc
    limit 1;
    if v_id is null then
      raise exception 'Documento legal "%" não publicado', v_kind using errcode = 'no_data_found';
    end if;
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end;
$$;

-- Leitura: versão publicada é pública; rascunho só se for a vigente da sua espécie (ou para a administração da
-- plataforma). A função é do dono porque a política roda como anon, que não lê a tabela por outro caminho.
create function app.legal_document_readable(p_kind public.legal_document_kind, p_id uuid, p_draft boolean)
returns boolean language sql stable security definer set search_path = '' as $$
  select not p_draft
    or coalesce(app.is_platform_admin(), false)
    or p_id = (select d.id from public.legal_documents d where d.kind = p_kind
               order by d.is_draft, d.published_at desc, d.id desc limit 1)
$$;
revoke execute on function app.legal_document_readable(public.legal_document_kind, uuid, boolean) from public;
grant usage on schema app to anon;
grant execute on function app.legal_document_readable(public.legal_document_kind, uuid, boolean) to anon, authenticated;

alter policy legal_documents_select on public.legal_documents
  using (app.legal_document_readable(kind, id, is_draft));

-- ---------------------------------------------------------------- funções recriadas com o teto (corpo igual ao vigente + a conferência)
create or replace function public.reserve_project_pdf(p_actor uuid, p_org uuid, p_project uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare reserved uuid;
begin
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  if not app.can_manage_projects(p_org) or not exists (
    select 1 from public.projects where organization_id = p_org and id = p_project
  ) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('project-pdf:org:' || p_org, 0));
  perform pg_advisory_xact_lock(hashtextextended('project-pdf:actor:' || p_actor, 0));
  -- Serializa a reserva com a suspensão da empresa e o arquivamento.
  perform 1 from public.organizations where id = p_org and suspended_at is null for share;
  if not found then raise exception 'Obra indisponível para envio' using errcode = '42501'; end if;
  perform 1 from public.organizations where id = p_org and archived_at is null;
  if not found then raise exception 'Organização arquivada' using errcode = '23514'; end if;
  perform 1 from public.projects where organization_id = p_org and id = p_project
    and archived_at is null and status <> 'archived' for share;
  if not found then raise exception 'Obra arquivada' using errcode = '23514'; end if;
  if not app.can_manage_projects(p_org) then
    raise exception 'Obra indisponível para envio' using errcode = '42501';
  end if;
  perform app.assert_storage_room(p_org, 1, true);
  if (select count(*) from app.project_pdf_uploads where created_by = p_actor and created_at > now() - interval '1 hour') >= 60
    or (select count(*) from app.project_pdf_uploads where organization_id = p_org and created_at > now() - interval '1 hour') >= 180 then
    raise exception 'Limite de envios atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  insert into app.project_pdf_uploads (organization_id, project_id, created_by)
    values (p_org, p_project, p_actor) returning id into reserved;
  return reserved;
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
  perform app.assert_storage_room(p_org, p_size, false);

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

create or replace function public.reserve_project_photo(p_actor uuid, p_org uuid, p_project uuid, p_attachment uuid,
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
  perform app.assert_storage_room(p_org, 1, true);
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

create or replace function public.prepare_report_pdf(p_actor uuid, p_org uuid, p_project uuid, p_report uuid,
  p_kind text, p_from date, p_to date, p_publish boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.report_snapshots; v_source jsonb; v_token uuid;
begin
  perform app.c03_set_actor(p_actor);
  perform app.c03_assert_manager(p_org, p_project);
  if p_report is null or p_kind is null or p_kind not in ('progress_weekly','progress_monthly','photo')
    or p_from is null or p_to is null or p_publish is null or p_to < p_from
    -- Semanal: até 7 dias; mensal e fotográfico: até 31 (sem CASE no fim da linha: a CLI do Supabase corta ali).
    or p_to - p_from > (case when p_kind = 'progress_weekly' then 6 else 30 end)
    or p_to > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'Período ou tipo de relatório inválido' using errcode = '23514';
  end if;
  if not exists (select 1 from public.report_snapshots where id = p_report) then
    -- Cota de relatórios novos por hora (mesmo padrão do RDO): por pessoa e por empresa.
    perform pg_advisory_xact_lock(hashtextextended('report-pdf:org:' || p_org, 0));
    if (select count(*) from public.report_snapshots s
        where s.created_by = p_actor and s.created_at > now() - interval '1 hour') >= 20
      or (select count(*) from public.report_snapshots s
        where s.organization_id = p_org and s.created_at > now() - interval '1 hour') >= 60 then
      raise exception 'Limite de relatórios por hora atingido. Tente mais tarde.' using errcode = 'P0429';
    end if;
    v_source := app.c03_report_source(p_org, p_project, p_kind, p_from, p_to);
    if jsonb_array_length(v_source->'photos') > 60 then
      raise exception 'Período com mais de 60 fotos. Selecione um intervalo menor.' using errcode = '23514';
    end if;
    insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end,
      data, content_hash, publish_to_client, created_by)
    values (p_report, p_org, p_project, p_kind, p_from, p_to, v_source, app.sha256_jsonb(v_source), p_publish, p_actor)
    on conflict (id) do nothing;
  end if;
  select * into r from public.report_snapshots where id = p_report for update;
  if not found or (r.organization_id, r.project_id, r.kind, r.period_start, r.period_end, r.publish_to_client)
    is distinct from (p_org, p_project, p_kind, p_from, p_to, p_publish) then
    raise exception 'Relatório indisponível' using errcode = '42501';
  end if;
  -- Só gerar PDF novo consome espaço: relatório já pronto e leitura não passam pelo teto.
  if r.pdf_sha256 is null and not exists (select 1 from app.report_pdf_leases
      where report_id = r.id and expires_at > clock_timestamp()) then
    perform app.assert_storage_room(p_org, 1, true);
  end if;
  if r.pdf_sha256 is null then
    insert into app.report_pdf_leases as l (report_id, token, expires_at)
    values (r.id, gen_random_uuid(), clock_timestamp() + interval '2 minutes')
    on conflict (report_id) do update set token = excluded.token, expires_at = excluded.expires_at
    where l.expires_at <= clock_timestamp()
    returning token into v_token;
  end if;
  return jsonb_build_object('id', r.id, 'createdAt', r.created_at, 'leaseToken', v_token,
    'source', case when v_token is not null then r.data end, 'pdfSha256', r.pdf_sha256);
end;
$$;

create or replace function public.create_report_link(p_report uuid, p_days integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.report_snapshots; v_token text; v_id uuid;
begin
  select * into r from public.report_snapshots where id = p_report and pdf_sha256 is not null and publish_to_client
    and withdrawn_at is null for update;
  if not found then raise exception 'Relatório indisponível' using errcode = '42501'; end if;
  perform app.c03_assert_manager(r.organization_id, r.project_id);
  if (select count(*) from public.shared_links l
      where l.report_snapshot_id = r.id and l.revoked_at is null and l.expires_at > now()) >= 5 then
    raise exception 'Este relatório já tem 5 links ativos. Revogue um deles para criar outro.' using errcode = 'P0429';
  end if;
  if p_days is null or p_days not between 1 and 30 then
    raise exception 'Validade deve ser de 1 a 30 dias' using errcode = '23514';
  end if;
  v_token := encode(extensions.gen_random_bytes(32), 'hex');
  insert into public.shared_links (organization_id, project_id, report_snapshot_id, token_hash, expires_at, created_by)
  values (r.organization_id, r.project_id, r.id, encode(extensions.digest(v_token, 'sha256'), 'hex'),
    now() + make_interval(days => p_days), auth.uid()) returning id into v_id;
  return jsonb_build_object('id', v_id, 'token', v_token);
end;
$$;

create or replace function public.take_progress_snapshot(p_project uuid, p_kind public.progress_snapshot_kind default 'manual')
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
  if (select count(*) from public.progress_snapshots s
      where s.organization_id = proj.organization_id and s.project_id = p_project and s.kind <> 'weekly'
        and s.created_at > now() - interval '1 hour') >= 20 then
    raise exception 'Muitos registros de progresso desta obra na última hora. Tente mais tarde.' using errcode = 'P0429';
  end if;
  return app.snapshot_project(p_project, p_kind);
end;
$$;

create or replace function public.duplicate_wbs_subtree(p_node uuid)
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
  if (select count(*) from public.wbs_nodes n
        where n.organization_id = root.organization_id and n.project_id = root.project_id)
      + (select count(*) from public.wbs_nodes n
        where n.organization_id = root.organization_id and n.project_id = root.project_id
          and n.path operator(extensions.<@) root.path) > app.wbs_max_nodes() then
    raise exception 'A EAP desta obra não pode passar de % itens.', app.wbs_max_nodes() using errcode = 'check_violation';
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
