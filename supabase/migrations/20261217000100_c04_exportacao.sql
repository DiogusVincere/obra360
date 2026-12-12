-- C-04 · Exportação completa dos dados da empresa (portabilidade, LGPD, saída do sistema; US-32).
-- Reversão: docs/delegacao/C-04-execucao.md.
--
-- Fluxo: o admin chama request_data_export (authenticated). A Edge Function data-export, com service_role, reserva a
-- exportação (claim), lê as tabelas por página pelas RPCs abaixo — que filtram SEMPRE pela empresa da exportação, nunca
-- por um parâmetro do chamador — e grava as partes do ZIP no bucket privado org-exports. Os ZIPs ficam 24 h; cada link
-- assinado vale só 10 min (a Edge Function gera outro quando precisar) e a geração de links tem cota (por hora).

create type public.data_export_status as enum ('requested', 'running', 'ready', 'expired', 'failed');

-- ---------------------------------------------------------------- ponto único da lista de tabelas
-- Para incluir uma tabela nova: uma linha aqui (na migração do módulo que a cria). O pgTAP 21 falha se uma tabela do
-- schema public ficar fora desta lista sem estar na exclusão explícita do teste.
-- scope: organization_id (coluna da empresa), organization (a própria empresa), member_profile (perfis dos membros).
create table app.data_export_tables (
  table_name text primary key,
  scope text not null check (scope in ('organization_id', 'organization', 'member_profile')),
  excluded_columns text[] not null default '{}',
  -- Lista branca: quando preenchida, só estas colunas saem (as excluídas continuam fora também das cópias na auditoria).
  -- Obrigatória em perfis (pessoa de várias empresas) e na auditoria: coluna nova nunca sai por omissão.
  included_columns text[] not null default '{}',
  position int not null unique,
  check (scope <> 'member_profile' or cardinality(included_columns) > 0)
);
alter table app.data_export_tables enable row level security;
alter table app.data_export_tables force row level security;
revoke all on app.data_export_tables from public, anon, authenticated, service_role;

insert into app.data_export_tables (table_name, scope, excluded_columns, included_columns, position) values
  ('organizations', 'organization', '{}', '{}', 10),
  ('organization_members', 'organization_id', '{}', '{}', 20),
  -- Perfil é da pessoa e vale para várias empresas: sai só o necessário para identificar autores e responsáveis.
  ('profiles', 'member_profile', '{phone}', '{id,full_name,professional_council,council_number,council_uf}', 30),
  ('invitations', 'organization_id', '{token_hash}', '{}', 40),
  -- IP e navegador de cada pessoa não são necessários à portabilidade (minimização).
  ('terms_acceptances', 'organization_id', '{ip,user_agent}', '{}', 50),
  ('clients', 'organization_id', '{}', '{}', 60),
  ('projects', 'organization_id', '{}', '{}', 70),
  ('project_clients', 'organization_id', '{}', '{}', 80),
  ('project_members', 'organization_id', '{}', '{}', 90),
  ('technical_responsibilities', 'organization_id', '{}', '{}', 100),
  ('documents', 'organization_id', '{}', '{}', 110),
  ('document_versions', 'organization_id', '{}', '{}', 120),
  ('attachments', 'organization_id', '{}', '{}', 130),
  ('attachment_links', 'organization_id', '{}', '{}', 140),
  ('attachment_locations', 'organization_id', '{}', '{}', 150),
  ('wbs_templates', 'organization_id', '{}', '{}', 160),
  ('wbs_template_nodes', 'organization_id', '{}', '{}', 170),
  ('wbs_nodes', 'organization_id', '{}', '{}', 180),
  ('progress_entries', 'organization_id', '{}', '{}', 190),
  ('weight_changes', 'organization_id', '{}', '{}', 200),
  ('status_history', 'organization_id', '{}', '{}', 210),
  ('progress_snapshots', 'organization_id', '{}', '{}', 220),
  ('daily_reports', 'organization_id', '{}', '{}', 230),
  ('daily_report_entries', 'organization_id', '{}', '{}', 240),
  ('daily_report_addenda', 'organization_id', '{}', '{}', 250),
  ('inspection_templates', 'organization_id', '{}', '{}', 260),
  ('inspection_template_versions', 'organization_id', '{}', '{}', 270),
  ('inspection_template_items', 'organization_id', '{}', '{}', 280),
  ('inspections', 'organization_id', '{}', '{}', 290),
  ('inspection_answers', 'organization_id', '{}', '{}', 300),
  ('inspection_photos', 'organization_id', '{}', '{}', 310),
  ('nonconformities', 'organization_id', '{}', '{}', 320),
  ('nonconformity_photos', 'organization_id', '{}', '{}', 330),
  ('project_updates', 'organization_id', '{}', '{}', 340),
  ('integrity_ledger', 'organization_id', '{}', '{}', 350),
  ('audit_logs', 'organization_id', '{}', '{id,organization_id,table_name,row_id,action,old_data,new_data,actor_id,at}', 360);

-- ---------------------------------------------------------------- exportações
create table public.data_exports (
  id uuid primary key default app.uuid_v7(),
  organization_id uuid not null references public.organizations(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid not null default auth.uid() references auth.users(id),
  status public.data_export_status not null default 'requested',
  started_at timestamptz,
  finished_at timestamptz,
  expires_at timestamptz,
  files_removed_at timestamptz,
  -- Partes gravadas: [{ "n", "path", "bytes", "sha256", "files" }]. A parte 1 traz as tabelas e o manifest.json.
  parts jsonb not null default '[]' check (jsonb_typeof(parts) = 'array'),
  error_message text check (char_length(error_message) <= 300),
  lease uuid,
  lease_until timestamptz,
  -- Trilha de quem gerou os links de download (LGPD): cada geração é auditada.
  last_links_by uuid references auth.users(id),
  last_links_at timestamptz,
  -- Cota de geração de links: janela de 1 hora por exportação (contador só do servidor).
  links_window_start timestamptz,
  links_in_window int not null default 0,
  -- Limpeza dos ZIPs: reserva da linha para não apagar a mesma exportação em duas chamadas ao mesmo tempo.
  cleanup_claimed_at timestamptz,
  check ((status in ('ready', 'expired')) = (expires_at is not null))
);
create index data_exports_org_idx on public.data_exports (organization_id, created_at desc);
alter table public.data_exports enable row level security;
alter table public.data_exports force row level security;
revoke all on public.data_exports from public, anon, authenticated;
-- O servidor só lê a tabela; toda escrita passa pelas RPCs (definer), que conferem estado e reserva.
revoke insert, update, delete, truncate on public.data_exports from service_role;
-- A reserva (lease) fica só com o servidor.
grant select (id, organization_id, created_at, updated_at, created_by, status, started_at, finished_at, expires_at,
  files_removed_at, parts, error_message, last_links_by, last_links_at) on public.data_exports to authenticated;
create policy data_exports_select on public.data_exports for select to authenticated
  using (app.has_role(organization_id, array['admin']::public.member_role[]));

-- Auditoria sem a reserva do servidor (lease), porque o admin lê e exporta audit_logs.
create trigger audit_insert after insert on public.data_exports
  for each row execute function app.audit_c01_redacted('lease', 'lease_until', 'links_window_start', 'links_in_window',
    'cleanup_claimed_at');
-- Renovação da reserva a cada página não polui a auditoria: só a troca de estado e a eliminação dos ZIPs (inclusive de
-- exportação com falha) são registradas aqui. A geração de links é gravada por record_data_export_links, com o autor explícito.
create trigger audit_status after update on public.data_exports
  for each row when (old.status is distinct from new.status or old.files_removed_at is distinct from new.files_removed_at)
  execute function app.audit_c01_redacted('lease', 'lease_until', 'links_window_start', 'links_in_window',
    'cleanup_claimed_at');
create trigger forbid_org_change before update on public.data_exports
  for each row execute function app.forbid_org_change();
create trigger set_updated_at before update on public.data_exports
  for each row execute function app.set_updated_at();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('org-exports', 'org-exports', false, 104857600, array['application/zip'])
on conflict (id) do update
  set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ---------------------------------------------------------------- pedido (admin)
create function public.request_data_export(p_org uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  -- Falha fechada: sem empresa, sem usuário ou com papel indeterminado (NULL), nega.
  if p_org is null or auth.uid() is null
      or coalesce(app.has_role(p_org, array['admin']::public.member_role[]), false) is not true then
    raise exception 'Só o administrador da empresa pode exportar os dados' using errcode = '42501';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('data-export:' || p_org, 0));
  -- Processamento abandonado (reserva vencida há 10 min ou pedido que nunca começou) libera a vaga.
  update public.data_exports e set status = 'failed', finished_at = now(), lease = null, lease_until = null,
    error_message = 'Processamento interrompido. Solicite uma nova exportação.'
  where e.id in (select x.id from public.data_exports x
    where x.organization_id = p_org and ((x.status = 'running' and x.lease_until < now() - interval '10 minutes')
      or (x.status = 'requested' and x.created_at < now() - interval '10 minutes'))
    order by x.id for update skip locked);
  if exists (select 1 from public.data_exports where organization_id = p_org and status in ('requested', 'running')) then
    raise exception 'Já há uma exportação em andamento para esta empresa. Aguarde a conclusão.' using errcode = 'P0429';
  end if;
  if (select count(*) from public.data_exports
      where organization_id = p_org and created_at > now() - interval '24 hours') >= 3 then
    raise exception 'Limite de 3 exportações em 24 horas atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  insert into public.data_exports (organization_id, created_by) values (p_org, auth.uid()) returning id into v_id;
  return v_id;
end;
$$;

-- ---------------------------------------------------------------- processamento (somente service_role)
-- Reserva válida = exportação em andamento com este lease ainda no prazo; renova o prazo e devolve a empresa.
create function app.data_export_org(p_export uuid, p_lease uuid)
returns uuid language plpgsql set search_path = '' as $$
declare v_org uuid;
begin
  update public.data_exports set lease_until = now() + interval '5 minutes'
  where id = p_export and status = 'running' and lease = p_lease and lease_until > now()
  returning organization_id into v_org;
  if v_org is null then
    raise exception 'Exportação sem reserva válida' using errcode = '55P03';
  end if;
  return v_org;
end;
$$;

-- Filtro pela empresa, colunas excluídas e ordem estável (chave primária) de uma tabela da lista.
create function app.data_export_source(p_table text, out filter text, out excluded text[], out included text[],
  out order_by text)
language plpgsql stable set search_path = '' as $$
declare v_scope text;
begin
  select t.scope, t.excluded_columns, t.included_columns into v_scope, excluded, included
  from app.data_export_tables t where t.table_name = p_table;
  if v_scope is null then
    raise exception 'Tabela fora da exportação' using errcode = '22023';
  end if;
  filter := case v_scope
    when 'organization_id' then 't.organization_id = $1'
    when 'organization' then 't.id = $1'
    when 'member_profile' then 't.id in (select m.profile_id from public.organization_members m where m.organization_id = $1)'
  end;
  select string_agg(format('t.%I', a.attname), ', ' order by k.ord) into order_by
  from pg_catalog.pg_index i
  cross join unnest(i.indkey) with ordinality as k(attnum, ord)
  join pg_catalog.pg_attribute a on a.attrelid = i.indrelid and a.attnum = k.attnum
  where i.indrelid = format('public.%I', p_table)::regclass and i.indisprimary;
  if order_by is null then
    raise exception 'Tabela sem chave primária não pode ser paginada' using errcode = '22023';
  end if;
end;
$$;

create function public.claim_data_export(p_export uuid, p_lease uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  -- Reserva sem identificador deixaria a exportação travada (lease nula nunca confere).
  if p_export is null or p_lease is null then
    raise exception 'Exportação e reserva são obrigatórias' using errcode = '22023';
  end if;
  update public.data_exports set status = 'running', lease = p_lease, lease_until = now() + interval '5 minutes',
    started_at = coalesce(started_at, now())
  where id = p_export and (status = 'requested' or (status = 'running' and lease_until <= now()))
  returning organization_id into v_org;
  return v_org;
end;
$$;

-- Devolve a reserva para a próxima invocação continuar (processamento em etapas).
create function public.release_data_export(p_export uuid, p_lease uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.data_export_org(p_export, p_lease);
  -- Sem lease: a invocação que devolveu a vez não consegue mais gravar nem marcar falha na exportação.
  update public.data_exports set lease = null, lease_until = now() where id = p_export;
end;
$$;

-- Renova a reserva durante uma parte longa (download de muitos arquivos).
create function public.renew_data_export(p_export uuid, p_lease uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app.data_export_org(p_export, p_lease);
end;
$$;

create function public.data_export_tables()
returns setof text language sql stable security definer set search_path = '' as $$
  select table_name from app.data_export_tables order by position;
$$;

-- Datas saem em ISO 8601 UTC: o fuso da função é UTC.
-- Remove as chaves secretas em qualquer nível do JSON (objetos dentro de objetos e listas).
create function app.data_export_strip(p_json jsonb, p_keys text[])
returns jsonb language plpgsql immutable set search_path = '' as $$
begin
  return case jsonb_typeof(p_json)
    when 'object' then coalesce((select jsonb_object_agg(e.key, app.data_export_strip(e.value, p_keys))
      from jsonb_each(p_json) e where not (e.key = any (p_keys))), '{}')
    when 'array' then coalesce((select jsonb_agg(app.data_export_strip(e.value, p_keys) order by e.ord)
      from jsonb_array_elements(p_json) with ordinality e(value, ord)), '[]')
    else p_json end;
end;
$$;

-- E-mail de convite sem vínculo (pendente, expirado ou revogado: used_by nulo) é dado de quem ainda não é da empresa:
-- sai um marcador no lugar. Vale para a tabela e para as cópias na auditoria.
create function app.data_export_mask_invite(p_json jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when jsonb_typeof(p_json) = 'object' and p_json ? 'email'
      and coalesce(jsonb_typeof(p_json -> 'used_by'), 'null') = 'null'
    then jsonb_set(p_json, '{email}', '"[omitido: convite sem vínculo]"') else p_json end;
$$;

create function public.data_export_page(p_export uuid, p_lease uuid, p_table text, p_offset bigint, p_limit int)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_org uuid := app.data_export_org(p_export, p_lease);
  s record;
  v_rows jsonb;
begin
  if p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 2000 then
    raise exception 'Página inválida' using errcode = '22023';
  end if;
  select * into s from app.data_export_source(p_table);
  -- Lista branca quando existe (perfis e auditoria); senão, todas as colunas menos as excluídas.
  execute format(
    'select coalesce(jsonb_agg(case when cardinality($5) > 0 then (select coalesce(jsonb_object_agg(c.key, c.value), ''{}'') '
    || 'from jsonb_each(to_jsonb(t)) c where c.key = any ($5) and not (c.key = any ($2))) else to_jsonb(t) - $2 end '
    || 'order by %1$s), ''[]'') from '
    || '(select * from public.%2$I t where %3$s order by %1$s offset $3 limit $4) t',
    s.order_by, p_table, s.filter)
  into v_rows using v_org, s.excluded, p_offset, p_limit, s.included;
  if p_table = 'invitations' then
    select coalesce(jsonb_agg(app.data_export_mask_invite(x.e) order by x.n), '[]') into v_rows
    from jsonb_array_elements(v_rows) with ordinality as x(e, n);
  end if;
  -- A auditoria guarda cópias das linhas: as colunas excluídas de qualquer tabela também saem de old_data/new_data.
  if p_table = 'audit_logs' then
    -- Colunas excluídas de qualquer tabela + segredos técnicos fixos, em qualquer nível das cópias.
    select coalesce(jsonb_agg(e || jsonb_build_object(
      'old_data', case when e ->> 'table_name' = 'invitations'
        then app.data_export_mask_invite(app.data_export_strip(e -> 'old_data', k.secret))
        else app.data_export_strip(e -> 'old_data', k.secret) end,
      'new_data', case when e ->> 'table_name' = 'invitations'
        then app.data_export_mask_invite(app.data_export_strip(e -> 'new_data', k.secret))
        else app.data_export_strip(e -> 'new_data', k.secret) end)
      order by x.n), '[]')
    into v_rows
    from jsonb_array_elements(v_rows) with ordinality as x(e, n),
      lateral (select array(select unnest(excluded_columns) from app.data_export_tables
        union select unnest(array['lease', 'lease_until', 'cleanup_claimed_at', 'links_window_start', 'links_in_window',
          'token_hash', 'ip', 'user_agent', 'phone'])) as secret) k;
  end if;
  return v_rows;
end;
$$;

create function public.data_export_count(p_export uuid, p_lease uuid, p_table text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.data_export_org(p_export, p_lease);
  s record;
  v_count bigint;
begin
  select * into s from app.data_export_source(p_table);
  execute format('select count(*) from public.%I t where %s', p_table, s.filter) into v_count using v_org;
  return v_count;
end;
$$;

-- Arquivos guardados da empresa (variantes display, thumb e original) que existem no bucket, em ordem estável.
-- Corte no início do processamento (started_at): foto sincronizada depois (id v7 antigo, gerado offline) não desloca
-- as partes entre continuações. Chave exigida no formato canônico, não só pelo prefixo.
create function public.data_export_files(p_export uuid, p_lease uuid)
returns table (attachment_id uuid, project_id uuid, variant text, object_key text, size_bytes bigint, mime text)
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.data_export_org(p_export, p_lease);
begin
  return query
  select a.id, a.project_id, v.variant, v.object_key,
    coalesce(case when o.metadata ->> 'size' ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end, v.size_bytes),
    coalesce(o.metadata ->> 'mimetype', a.mime)
  from public.attachments a
  join public.data_exports e on e.id = p_export
  cross join lateral (values ('display', a.storage_key, a.size_bytes), ('thumb', a.thumb_key, a.thumb_size_bytes),
    ('original', a.original_key, a.original_size_bytes)) as v(variant, object_key, size_bytes)
  join storage.objects o on o.bucket_id = 'org-files' and o.name = v.object_key
  where a.organization_id = v_org and a.upload_status = 'complete' and a.uploaded_at <= e.started_at
    and v.object_key = 'org/' || v_org || '/project/' || a.project_id || '/' || a.id || '/' || v.variant
  order by a.id, v.variant;
end;
$$;

create function public.record_data_export_part(p_export uuid, p_lease uuid, p_part jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.data_export_org(p_export, p_lease);
begin
  if coalesce(jsonb_typeof(p_part -> 'n'), '') <> 'number' or coalesce(jsonb_typeof(p_part -> 'bytes'), '') <> 'number'
      or coalesce(jsonb_typeof(p_part -> 'files'), '') <> 'number'
      or (p_part ->> 'n')::numeric < 1 or (p_part ->> 'bytes')::numeric < 0 or (p_part ->> 'files')::numeric < 0
      or coalesce(p_part ->> 'sha256', '') !~ '^[0-9a-f]{64}$'
      or coalesce(p_part ->> 'path', '') !~ ('^' || v_org || '/' || p_export || '/parte-[0-9]{2,}-' || p_lease || '\.zip$')
      or exists (select 1 from public.data_exports e, jsonb_array_elements(e.parts) p
        where e.id = p_export and p -> 'n' = p_part -> 'n') then
    raise exception 'Parte da exportação inválida' using errcode = '22023';
  end if;
  update public.data_exports
  set parts = parts || jsonb_build_array(jsonb_build_object('n', p_part -> 'n', 'path', p_part -> 'path',
    'bytes', p_part -> 'bytes', 'sha256', p_part -> 'sha256', 'files', p_part -> 'files'))
  where id = p_export;
end;
$$;

create function public.finish_data_export(p_export uuid, p_lease uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare v_expires timestamptz;
begin
  perform app.data_export_org(p_export, p_lease);
  update public.data_exports set status = 'ready', finished_at = now(), expires_at = now() + interval '24 hours',
    lease = null, lease_until = null
  where id = p_export and jsonb_array_length(parts) > 0
  returning expires_at into v_expires;
  if v_expires is null then
    raise exception 'Exportação sem partes gravadas' using errcode = '23514';
  end if;
  return v_expires;
end;
$$;

create function public.fail_data_export(p_export uuid, p_lease uuid, p_message text)
returns void language sql security definer set search_path = '' as $$
  update public.data_exports set status = 'failed', finished_at = now(), lease = null, lease_until = null,
    error_message = left(coalesce(nullif(p_message, ''), 'Falha ao gerar a exportação'), 300)
  where id = p_export and status = 'running' and lease = p_lease;
$$;

-- Registra quem gerou os links (a Edge Function chama antes de assinar). O autor é explícito: nada de mexer no JWT da
-- transação. Cota: 10 gerações por hora por exportação (P0429); cada geração grava uma linha de auditoria com o autor.
create function public.record_data_export_links(p_export uuid, p_actor uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  v_old public.data_exports;
  v_new public.data_exports;
  v_secret text[] := array['lease', 'lease_until', 'links_window_start', 'links_in_window', 'cleanup_claimed_at'];
begin
  if p_export is null or p_actor is null then
    raise exception 'Exportação e autor são obrigatórios' using errcode = '22023';
  end if;
  select * into v_old from public.data_exports e where e.id = p_export for update;
  -- Só o admin ativo da empresa gera links, e só de exportação pronta, no prazo e com os arquivos ainda guardados.
  if v_old.id is null or v_old.status <> 'ready' or v_old.expires_at <= now() or v_old.files_removed_at is not null
      or not exists (select 1 from public.organization_members m
        join public.organizations o on o.id = m.organization_id
        where m.organization_id = v_old.organization_id and m.profile_id = p_actor and m.status = 'active'
          and m.role = 'admin' and o.suspended_at is null) then
    raise exception 'Exportação vencida ou indisponível' using errcode = '42501';
  end if;
  if v_old.links_window_start is not null and v_old.links_window_start > now() - interval '1 hour'
      and v_old.links_in_window >= 10 then
    raise exception 'Limite de 10 gerações de link por hora atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  update public.data_exports e set last_links_by = p_actor, last_links_at = clock_timestamp(),
    links_window_start = case when e.links_window_start is null or e.links_window_start <= now() - interval '1 hour'
      then now() else e.links_window_start end,
    links_in_window = case when e.links_window_start is null or e.links_window_start <= now() - interval '1 hour'
      then 1 else e.links_in_window + 1 end
  where e.id = p_export returning * into v_new;
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data, actor_id)
  values (v_new.organization_id, 'data_exports', v_new.id::text, 'UPDATE', to_jsonb(v_old) - v_secret,
    to_jsonb(v_new) - v_secret, p_actor);
  return v_new.expires_at;
end;
$$;

-- Limpeza sem pg_cron: só a ação cleanup (service key, rotina agendada externa; nunca a geração de links) chama a Edge Function, que apaga os arquivos das exportações vencidas
-- ou com falha e marca a linha. O registro (e a auditoria) fica; só os ZIPs saem.
create function public.data_exports_to_clean(p_limit int default 20)
returns table (id uuid, organization_id uuid) language plpgsql security definer set search_path = '' as $$
begin
  -- Processamento abandonado de qualquer empresa vira falha (e entra na limpeza), sem depender de novo pedido.
  update public.data_exports e set status = 'failed', finished_at = now(), lease = null, lease_until = null,
    error_message = 'Processamento interrompido. Solicite uma nova exportação.'
  where e.id in (select x.id from public.data_exports x
    where (x.status = 'running' and x.lease_until < now() - interval '10 minutes')
      or (x.status = 'requested' and x.created_at < now() - interval '10 minutes')
    order by x.id for update skip locked);
  return query
  with picked as (
    select e.id from public.data_exports e
    where e.files_removed_at is null
      and ((e.status = 'ready' and e.expires_at <= now()) or e.status in ('failed', 'expired'))
      and (e.cleanup_claimed_at is null or e.cleanup_claimed_at < now() - interval '10 minutes')
    order by e.cleanup_claimed_at nulls first, e.created_at
    limit least(greatest(coalesce(p_limit, 20), 1), 100)
    for update skip locked
  )
  update public.data_exports e set cleanup_claimed_at = now() from picked
  where e.id = picked.id
  returning e.id, e.organization_id;
end;
$$;

-- Só marca como limpa se não sobrou objeto no bucket (remoção parcial ou upload tardio de invocação antiga).
-- A eliminação fica na auditoria (trigger audit_status), também nas exportações com falha.
create function public.mark_data_export_cleaned(p_export uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  select e.organization_id into v_org from public.data_exports e where e.id = p_export;
  if v_org is not null and exists (select 1 from storage.objects o
      where o.bucket_id = 'org-exports' and starts_with(o.name, v_org || '/' || p_export || '/')) then
    raise exception 'Ainda há arquivos desta exportação no armazenamento' using errcode = '55000';
  end if;
  update public.data_exports
  set files_removed_at = now(), status = case when status = 'ready' then 'expired' else status end
  where id = p_export and files_removed_at is null and cleanup_claimed_at is not null
    and ((status = 'ready' and expires_at <= now()) or status in ('failed', 'expired'));
end;
$$;

revoke execute on function app.data_export_org(uuid, uuid), app.data_export_source(text), app.data_export_strip(jsonb, text[]),
  app.data_export_mask_invite(jsonb)
  from public, anon, authenticated, service_role;
revoke execute on function public.request_data_export(uuid), public.claim_data_export(uuid, uuid),
  public.release_data_export(uuid, uuid), public.data_export_tables(),
  public.data_export_page(uuid, uuid, text, bigint, int), public.data_export_count(uuid, uuid, text),
  public.data_export_files(uuid, uuid), public.record_data_export_part(uuid, uuid, jsonb),
  public.finish_data_export(uuid, uuid), public.fail_data_export(uuid, uuid, text),
  public.data_exports_to_clean(int), public.mark_data_export_cleaned(uuid),
  public.record_data_export_links(uuid, uuid), public.renew_data_export(uuid, uuid)
  from public, anon, authenticated;
grant execute on function public.request_data_export(uuid) to authenticated;
grant execute on function public.claim_data_export(uuid, uuid), public.release_data_export(uuid, uuid),
  public.data_export_tables(), public.data_export_page(uuid, uuid, text, bigint, int),
  public.data_export_count(uuid, uuid, text), public.data_export_files(uuid, uuid),
  public.record_data_export_part(uuid, uuid, jsonb), public.finish_data_export(uuid, uuid),
  public.fail_data_export(uuid, uuid, text), public.data_exports_to_clean(int), public.mark_data_export_cleaned(uuid),
  public.record_data_export_links(uuid, uuid), public.renew_data_export(uuid, uuid)
  to service_role;
