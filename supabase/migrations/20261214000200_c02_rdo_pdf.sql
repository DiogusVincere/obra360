-- C-02 · exportação de RDO fechado por período, conforme ADR-0006.
-- Reversão: docs/delegacao/C-02-pdf.md.

-- A identificação impressa é capturada no fechamento. RDO anterior à migração usa o ID da obra.
alter table app.daily_report_closure_proofs add column project_name text, add column project_code text;
create function app.capture_rdo_pdf_project_identity()
returns trigger language plpgsql set search_path = '' as $$
begin
  select p.name, p.code into new.project_name, new.project_code
  from public.daily_reports r join public.projects p on p.organization_id = r.organization_id and p.id = r.project_id
  where r.id = new.daily_report_id;
  -- Sem obra, o PDF cairia em silêncio no ID da obra: o fechamento falha com erro claro.
  if not found then
    raise exception 'RDO ou obra não encontrados ao registrar a identificação do fechamento' using errcode = '23503';
  end if;
  return new;
end;
$$;
revoke execute on function app.capture_rdo_pdf_project_identity() from public, anon, authenticated, service_role;
create trigger capture_project_identity before insert on app.daily_report_closure_proofs
  for each row execute function app.capture_rdo_pdf_project_identity();

-- Atesta o arquivo privado sem inscrevê-lo na galeria genérica de anexos do C-01.
create table app.daily_report_pdf_files (
  id uuid primary key,
  organization_id uuid not null,
  project_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  size_bytes bigint not null check (size_bytes between 5 and 15728640),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  unique (organization_id, project_id, id, sha256),
  foreign key (organization_id, project_id) references public.projects(organization_id, id)
);
alter table app.daily_report_pdf_files enable row level security;
alter table app.daily_report_pdf_files force row level security;
revoke all on app.daily_report_pdf_files from public, anon, authenticated, service_role;
create trigger immutable before update or delete on app.daily_report_pdf_files
  for each row execute function app.prevent_change();
create trigger immutable_truncate before truncate on app.daily_report_pdf_files
  for each statement execute function app.prevent_change();

create table app.daily_report_exports (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null,
  project_id uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  source jsonb not null,
  source_hash text not null check (source_hash ~ '^[0-9a-f]{64}$'),
  pdf_attachment_id uuid,
  pdf_sha256 text check (pdf_sha256 ~ '^[0-9a-f]{64}$'),
  unique (organization_id, project_id, source_hash),
  foreign key (organization_id, project_id) references public.projects(organization_id, id),
  foreign key (organization_id, project_id, pdf_attachment_id, pdf_sha256)
    references app.daily_report_pdf_files(organization_id, project_id, id, sha256),
  check ((pdf_attachment_id is null) = (pdf_sha256 is null)),
  check (pdf_attachment_id is null or pdf_attachment_id = id)
);
alter table app.daily_report_exports enable row level security;
alter table app.daily_report_exports force row level security;
revoke all on app.daily_report_exports from public, anon, authenticated, service_role;

create function app.guard_daily_report_export()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op <> 'UPDATE' or old.pdf_attachment_id is not null or new.pdf_attachment_id is null
    or (to_jsonb(old) - array['pdf_attachment_id', 'pdf_sha256', 'updated_at']) is distinct from
       (to_jsonb(new) - array['pdf_attachment_id', 'pdf_sha256', 'updated_at']) then
    raise exception 'Exportação de RDO imutável' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke execute on function app.guard_daily_report_export() from public, anon, authenticated, service_role;
create trigger guard_export before update or delete on app.daily_report_exports
  for each row execute function app.guard_daily_report_export();
create trigger immutable_truncate before truncate on app.daily_report_exports
  for each statement execute function app.prevent_change();
-- Sustentam a cota de exportações novas por pessoa e por empresa.
create index daily_report_exports_actor_idx on app.daily_report_exports (organization_id, created_by, created_at);
create index daily_report_exports_org_idx on app.daily_report_exports (organization_id, created_at);
create trigger set_updated_at before update on app.daily_report_exports
  for each row execute function app.set_updated_at();

create table app.daily_report_pdf_leases (
  export_id uuid primary key references app.daily_report_exports(id),
  expires_at timestamptz not null,
  -- Identifica o pedido dono da reserva: a liberação de um pedido atrasado não apaga a reserva de quem a retomou.
  lease_token uuid not null
);
alter table app.daily_report_pdf_leases enable row level security;
alter table app.daily_report_pdf_leases force row level security;
revoke all on app.daily_report_pdf_leases from public, anon, authenticated, service_role;

-- Uma linha por preparação concluída: limita o custo de montar a fonte e de renderizar, inclusive quando uma fonte
-- já exportada é reaberta ou quando a reserva é liberada e pedida de novo.
create table app.daily_report_pdf_attempts (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null references auth.users(id),
  rendered boolean not null
);
alter table app.daily_report_pdf_attempts enable row level security;
alter table app.daily_report_pdf_attempts force row level security;
revoke all on app.daily_report_pdf_attempts from public, anon, authenticated, service_role;
create index daily_report_pdf_attempts_actor_idx on app.daily_report_pdf_attempts (organization_id, created_by, created_at);
create index daily_report_pdf_attempts_org_idx on app.daily_report_pdf_attempts (organization_id, created_at);

-- Protege o objeto desde o primeiro upload, inclusive quando a confirmação da RPC se perde.
-- O trigger de fotos 4b continua verificando os arquivos de fotos.
create function app.protect_rdo_pdf_objects()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  export_id text := split_part(old.name, '/', 6);
begin
  if tg_op = 'UPDATE' and new.name is not distinct from old.name and new.bucket_id is not distinct from old.bucket_id
      and new.version is not distinct from old.version and new.metadata is not distinct from old.metadata then
    return new;
  end if;
  if export_id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    if exists (select 1 from app.daily_report_exports e where e.id = export_id::uuid
        and old.name = 'org/' || e.organization_id || '/project/' || e.project_id || '/rdo/' || e.id || '/display') then
      -- Upload inválido para a finalização (tamanho fora de 5..15728640 ou tipo diferente de PDF) e ainda sem vínculo
      -- pode ser removido pela função de servidor: sem isso, a fonte ficaria presa a um objeto que nunca finaliza.
      -- Depois da finalização o objeto volta a ser imutável.
      if tg_op = 'DELETE' and current_setting('role', true) = 'service_role'
        and exists (select 1 from app.daily_report_exports e where e.id = export_id::uuid and e.pdf_sha256 is null)
        and not (case when old.metadata->>'size' ~ '^[0-9]{1,10}$'
          then (old.metadata->>'size')::bigint between 5 and 15728640 and old.metadata->>'mimetype' = 'application/pdf'
          else false end) then
        return old;
      end if;
      raise exception 'PDF de RDO registrado é evidência: não pode ser apagado nem substituído' using errcode = '42501';
    end if;
  end if;
  return case tg_op when 'DELETE' then old else new end;
end;
$$;
revoke execute on function app.protect_rdo_pdf_objects() from public, anon, authenticated, service_role;
create trigger protect_rdo_pdf_objects before update or delete on storage.objects
  for each row when (old.bucket_id = 'org-files' and split_part(old.name, '/', 5) = 'rdo')
  execute function app.protect_rdo_pdf_objects();

-- Teto em bytes da fonte congelada (RDOs, efetivo e adendos). Função própria para o pgTAP poder exercitá-lo.
create function app.rdo_pdf_max_source_bytes()
returns integer language sql immutable set search_path = '' as $$ select 2097152 $$;
revoke execute on function app.rdo_pdf_max_source_bytes() from public, anon, authenticated, service_role;

-- Cota de preparações (última hora): por pessoa dentro da empresa e por empresa.
create function app.rdo_pdf_prepare_quota_exceeded(p_org uuid, p_actor uuid)
returns boolean language sql stable set search_path = '' as $$
  select (select count(*) from app.daily_report_pdf_attempts
          where organization_id = p_org and created_by = p_actor and created_at > now() - interval '1 hour') >= 120
      or (select count(*) from app.daily_report_pdf_attempts
          where organization_id = p_org and created_at > now() - interval '1 hour') >= 600
$$;
revoke execute on function app.rdo_pdf_prepare_quota_exceeded(uuid, uuid) from public, anon, authenticated, service_role;

create function public.prepare_rdo_pdf(p_actor uuid, p_org uuid, p_project uuid, p_from date, p_to date)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  snapshot jsonb;
  source_digest text;
  export app.daily_report_exports;
  can_render boolean := false;
  lease uuid;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform app.assert_rdo_project(p_org, p_project, true);
  if p_from is null or p_to is null or not isfinite(p_from) or not isfinite(p_to) or p_to < p_from
    or p_to - p_from > 30 then
    raise exception 'Selecione um período de até 31 dias' using errcode = '23514';
  end if;
  -- Cotas por hora, por pessoa DENTRO da empresa (quem atua em duas empresas não é bloqueado numa pela outra) e por
  -- empresa: 120 preparações por pessoa e 600 por empresa, 30 renderizações por pessoa e 120 por empresa, 20
  -- exportações novas por pessoa e 60 por empresa. Leitura sem lock antes de montar a fonte (barata e aproximada);
  -- a contagem definitiva é refeita sob os locks, depois da montagem, junto com o registro da tentativa.
  if app.rdo_pdf_prepare_quota_exceeded(p_org, p_actor) then
    raise exception 'Limite de exportações atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  -- Pré-checagem barata: evita montar a fonte quando os adendos do período já passam do teto.
  if (select count(*) > 200 or coalesce(sum(length(a.text)), 0) > 100000
      from public.daily_report_addenda a join public.daily_reports r
        on r.organization_id = a.organization_id and r.project_id = a.project_id and r.id = a.daily_report_id
      where r.organization_id = p_org and r.project_id = p_project and r.status = 'closed'
        and r.report_date between p_from and p_to) then
    raise exception 'O período tem adendos demais para um único PDF (até 200 adendos e 100 mil caracteres). Selecione um período menor.'
      using errcode = '23514';
  end if;

  -- Uma consulta (um único retrato do banco) congela os RDOs fechados, seus adendos e a identificação da obra. A
  -- identificação vem da prova do RDO de data mais recente no período que tenha nome e código capturados (desempate por
  -- id); período todo legado, ou RDO sem prova, cai no ID da obra.
  with ident as (
    select identity.project_name, identity.project_code
    from public.daily_reports latest left join app.daily_report_closure_proofs identity on identity.daily_report_id = latest.id
    where latest.organization_id = p_org and latest.project_id = p_project and latest.status = 'closed'
      and latest.report_date between p_from and p_to
    order by identity.project_name is null, latest.report_date desc, latest.id desc limit 1)
  select jsonb_build_object('version', 1,
    'project_name', coalesce((select project_name from ident), 'Obra identificada pelo código abaixo'),
    'project_code', coalesce((select project_code from ident), p_project::text), 'from', p_from, 'to', p_to, 'reports', (
      select jsonb_agg(app.rdo_close_payload(r, r.closed_at, r.closed_by) || jsonb_build_object(
        'content_hash', r.content_hash, 'addenda', coalesce((
          select jsonb_agg(jsonb_build_object('text', a.text, 'author_name', a.author_name, 'author_id', a.created_by,
            'created_at', to_char(a.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'),
            'content_hash', a.content_hash) order by a.created_at, a.id)
          from public.daily_report_addenda a where a.organization_id = p_org and a.project_id = p_project
            and a.daily_report_id = r.id
        ), '[]'::jsonb)) order by r.report_date, r.id)
      from public.daily_reports r where r.organization_id = p_org and r.project_id = p_project
        and r.status = 'closed' and r.report_date between p_from and p_to
    )) into snapshot;
  if snapshot->'reports' = 'null'::jsonb then
    raise exception 'Nenhum RDO fechado nesse período' using errcode = '23514';
  end if;
  -- O teto vale sobre a fonte congelada: um adendo gravado depois da pré-checagem não o fura.
  if (select count(*) > 200 or coalesce(sum(length(a->>'text')), 0) > 100000
      from jsonb_array_elements(snapshot->'reports') r, jsonb_array_elements(r->'addenda') a) then
    raise exception 'O período tem adendos demais para um único PDF (até 200 adendos e 100 mil caracteres). Selecione um período menor.'
      using errcode = '23514';
  end if;
  if octet_length(snapshot::text) > app.rdo_pdf_max_source_bytes() then
    raise exception 'O período tem conteúdo demais para um único PDF. Selecione um período menor.' using errcode = '23514';
  end if;

  source_digest := app.sha256_jsonb(snapshot);
  -- Lock só agora: a montagem pesada da fonte não segura a empresa inteira. O lock da empresa já serializa todas as
  -- contagens, inclusive as da pessoa (um lock por pessoa seria redundante). Empresas diferentes nunca se encadeiam.
  -- Recusa por cota de geração ou de exportação nova desfaz a transação e não grava tentativa: só preparações
  -- concluídas consomem a cota de preparação. O custo de uma recusa repetida fica limitado pelo teto de 2 MiB da
  -- fonte, pela autenticação da função e pelo corpo de até 1 KiB.
  perform pg_advisory_xact_lock(hashtextextended('rdo-pdf:org:' || p_org, 0));
  if app.rdo_pdf_prepare_quota_exceeded(p_org, p_actor) then
    raise exception 'Limite de exportações atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  -- Cada fonte nova vira um PDF imutável guardado por anos. Reabrir uma fonte já exportada não conta aqui.
  if not exists (select 1 from app.daily_report_exports
      where organization_id = p_org and project_id = p_project and source_hash = source_digest)
    and ((select count(*) from app.daily_report_exports where organization_id = p_org and created_by = p_actor
          and created_at > now() - interval '1 hour') >= 20
      or (select count(*) from app.daily_report_exports where organization_id = p_org and created_at > now() - interval '1 hour') >= 60) then
    raise exception 'Limite de exportações atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  insert into app.daily_report_exports (organization_id, project_id, created_by, source, source_hash)
  values (p_org, p_project, p_actor, snapshot, source_digest) on conflict (organization_id, project_id, source_hash) do nothing;
  select * into strict export from app.daily_report_exports
  where organization_id = p_org and project_id = p_project and source_hash = source_digest for update;
  if export.pdf_sha256 is null then
    insert into app.daily_report_pdf_leases (export_id, expires_at, lease_token)
    values (export.id, clock_timestamp() + interval '2 minutes', pg_catalog.gen_random_uuid())
    on conflict (export_id) do update set expires_at = excluded.expires_at, lease_token = excluded.lease_token
    where daily_report_pdf_leases.expires_at <= clock_timestamp()
    returning lease_token into lease;
    can_render := found;
  end if;
  if can_render and ((select count(*) from app.daily_report_pdf_attempts
        where organization_id = p_org and created_by = p_actor and rendered and created_at > now() - interval '1 hour') >= 30
      or (select count(*) from app.daily_report_pdf_attempts
        where organization_id = p_org and rendered and created_at > now() - interval '1 hour') >= 120) then
    raise exception 'Limite de gerações de PDF atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  -- Limpeza só no caminho de sucesso (recusas fazem rollback e não gastariam escrita à toa). As cotas olham a última
  -- hora; linhas com mais de 2 h não servem mais. Até 500 por chamada, pelo índice (organization_id, created_at).
  delete from app.daily_report_pdf_attempts where id in (
    select id from app.daily_report_pdf_attempts
    where organization_id = p_org and created_at < now() - interval '2 hours' limit 500);
  insert into app.daily_report_pdf_attempts (organization_id, created_by, rendered) values (p_org, p_actor, can_render);
  perform app.assert_rdo_project(p_org, p_project, true);
  return jsonb_build_object('id', export.id, 'createdAt', export.created_at, 'source',
    case when can_render then export.source end, 'canRender', can_render, 'leaseToken', lease,
    'pdfSha256', export.pdf_sha256);
end;
$$;

create function public.finalize_rdo_pdf(p_actor uuid, p_org uuid, p_project uuid, p_export uuid, p_size bigint, p_sha256 text, p_lease uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  export app.daily_report_exports;
  object_path text := 'org/' || p_org || '/project/' || p_project || '/rdo/' || p_export || '/display';
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform app.assert_rdo_project(p_org, p_project, true);
  select * into export from app.daily_report_exports
  where organization_id = p_org and project_id = p_project and id = p_export for update;
  if not found then raise exception 'Exportação indisponível' using errcode = '42501'; end if;
  perform app.assert_rdo_project(p_org, p_project, true);
  if export.pdf_sha256 is not null then
    if (export.pdf_sha256 is distinct from p_sha256) then
      raise exception 'O PDF armazenado diverge da exportação registrada' using errcode = '23514';
    end if;
    return export.pdf_sha256;
  end if;
  -- Só o pedido dono da reserva vigente sela o hash: reserva vencida ou retomada por outro pedido não finaliza.
  if p_lease is null or not exists (select 1 from app.daily_report_pdf_leases
      where export_id = p_export and lease_token = p_lease and expires_at > clock_timestamp()) then
    raise exception 'Reserva de geração do PDF vencida ou de outro pedido' using errcode = '23514';
  end if;
  if p_size is null or p_size not between 5 and 15728640 or p_sha256 is null or p_sha256 !~ '^[0-9a-f]{64}$'
    or not exists (select 1 from storage.objects where bucket_id = 'org-files' and name = object_path
      and metadata->>'size' = p_size::text and metadata->>'mimetype' = 'application/pdf') then
    raise exception 'PDF indisponível no armazenamento' using errcode = '23514';
  end if;
  insert into app.daily_report_pdf_files (id, organization_id, project_id, size_bytes, sha256, created_by)
  values (p_export, p_org, p_project, p_size, p_sha256, p_actor);
  update app.daily_report_exports set pdf_attachment_id = p_export, pdf_sha256 = p_sha256 where id = p_export;
  delete from app.daily_report_pdf_leases where export_id = p_export;
  perform app.chain_append(p_org, 'daily_report_exports', p_export, p_sha256);
  return p_sha256;
end;
$$;

-- Libera a reserva quando a geração falha antes do vínculo, para a retentativa não esperar os dois minutos.
-- Só apaga a reserva do token recebido no prepare. Token vencido, de outro pedido ou exportação
-- já finalizada: a chamada não altera nada e retorna false.
create function public.release_rdo_pdf(p_actor uuid, p_org uuid, p_project uuid, p_export uuid, p_lease uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  export app.daily_report_exports;
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_actor)::text, true);
  perform set_config('request.jwt.claim.sub', p_actor::text, true);
  perform app.assert_rdo_project(p_org, p_project, true);
  select * into export from app.daily_report_exports
  where organization_id = p_org and project_id = p_project and id = p_export for update;
  if not found then raise exception 'Exportação indisponível' using errcode = '42501'; end if;
  perform app.assert_rdo_project(p_org, p_project, true);
  if export.pdf_sha256 is not null then
    return false;
  end if;
  delete from app.daily_report_pdf_leases where export_id = p_export and lease_token = p_lease;
  return found;
end;
$$;

revoke execute on function public.prepare_rdo_pdf(uuid, uuid, uuid, date, date),
  public.finalize_rdo_pdf(uuid, uuid, uuid, uuid, bigint, text, uuid),
  public.release_rdo_pdf(uuid, uuid, uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function public.prepare_rdo_pdf(uuid, uuid, uuid, date, date),
  public.finalize_rdo_pdf(uuid, uuid, uuid, uuid, bigint, text, uuid),
  public.release_rdo_pdf(uuid, uuid, uuid, uuid, uuid) to service_role;
