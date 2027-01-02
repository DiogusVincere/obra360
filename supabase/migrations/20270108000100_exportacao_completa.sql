-- Exportação completa para empresa de qualquer tamanho.
--
-- 1. Parte de dados em vários ZIPs: data_export_page aceita um teto de bytes por página (linhas grandes, como os retratos
--    de progresso), e record_data_export_part grava, na mesma transação da parte, de onde a leitura continua
--    (app.data_export_plans.data_state). Uma invocação que cai retoma sem repetir nem pular linha.
-- 2. Auditoria dos retratos de progresso sem a cópia de `tree`: o retrato é imutável e guarda a árvore; a auditoria
--    continua registrando quem fez, quando e os demais campos. Só vale para linhas novas.
-- 3. Anexo concluído sem objeto no Storage entra no plano como '<variante>_missing' (o manifest lista), e
--    data_exports.missing_files diz à tela quantos arquivos faltaram.
-- 4. Uma exportação pronta por empresa: terminar a nova vence a anterior (quem apaga os ZIPs é a função data-export). O
--    pedido confere o espaço antes de entrar na fila (P0507).
-- 5. PDFs de RDO já emitidos entram nos arquivos (variante 'rdo').
--
-- Antes de voltar a função data-export à versão antiga (com ou sem a reversão abaixo), marcar como falha as exportações em
-- andamento: a versão antiga não conhece as várias partes de dados e poderia concluir uma cópia incompleta.
--   update public.data_exports set status = 'failed', finished_at = now(), lease = null, lease_until = null,
--     error_message = 'Processamento interrompido. Solicite uma nova exportação.' where status in ('requested', 'running');
--
-- Reversão: recriar request_data_export de 20270107000100, data_export_files de 20261231000500, data_export_page de
-- 20261231000200, finish_data_export e record_data_export_part (3 argumentos) de 20261217000100; drop function
-- public.data_export_state(uuid, uuid); alter table app.data_export_plans drop column data_state; alter table
-- public.data_exports drop column missing_files; recriar o gatilho audit de progress_snapshots com app.audit().

-- ---------------------------------------------------------------- 2. auditoria sem a cópia da árvore
drop trigger audit on public.progress_snapshots;
create trigger audit after insert or update on public.progress_snapshots
  for each row execute function app.audit_c01_redacted('tree');

-- ---------------------------------------------------------------- 1. dados em várias partes
alter table app.data_export_plans add column data_state jsonb;

drop function public.data_export_page(uuid, uuid, text, bigint, int, jsonb);
-- Com p_max_bytes, a página para depois da linha que alcança o teto (sempre ao menos uma): quem chama lê até vir página
-- vazia, não até vir página curta. Sem ele, o comportamento é o de antes.
create function public.data_export_page(p_export uuid, p_lease uuid, p_table text, p_offset bigint, p_limit int,
  p_after jsonb default null, p_max_bytes int default null)
returns jsonb language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  v_org uuid := app.data_export_org(p_export, p_lease);
  s record;
  v_cursor refcursor;
  v_row jsonb;
  v_list jsonb[] := '{}';
  v_bytes bigint := 0;
  v_rows jsonb;
  v_after text := '';
  v_key text;
  v_missing boolean;
begin
  if p_offset is null or p_offset < 0 or p_limit is null or p_limit not between 1 and 2000 or p_max_bytes < 1 then
    raise exception 'Página inválida' using errcode = '22023';
  end if;
  select * into s from app.data_export_source(p_table);
  if p_after is not null then
    -- Mesma lista de colunas da ordenação, lida do registro-cursor (r.coluna em vez de t.coluna).
    v_key := regexp_replace(s.order_by, '(^|, )t\.', '\1r.', 'g');
    execute format('select %s from jsonb_populate_record(null::public.%I, $1) r',
      replace(v_key, ', ', ' is null or ') || ' is null', p_table) into v_missing using p_after;
    -- Cursor sem a chave faria a comparação dar nulo e a exportação terminaria sem o resto da tabela: recusa.
    if v_missing then
      raise exception 'Cursor sem a chave da tabela' using errcode = '22023';
    end if;
    v_after := format(' and (%s) > (select %s from jsonb_populate_record(null::public.%I, $6) r)', s.order_by, v_key, p_table);
  end if;
  -- Lista branca quando existe (perfis e auditoria); senão, todas as colunas menos as excluídas.
  -- Uma linha por vez: o banco não monta as linhas grandes que ficariam fora da página.
  open v_cursor no scroll for execute format(
    'select case when cardinality($5) > 0 then (select coalesce(jsonb_object_agg(c.key, c.value), ''{}'') '
    || 'from jsonb_each(to_jsonb(t)) c where c.key = any ($5) and not (c.key = any ($2))) else to_jsonb(t) - $2 end from '
    || '(select * from public.%2$I t where %3$s%4$s order by %1$s offset $3 limit $4) t order by %1$s',
    s.order_by, p_table, s.filter, v_after)
  using v_org, s.excluded, p_offset, p_limit, s.included, p_after;
  loop
    fetch v_cursor into v_row;
    exit when not found;
    v_list := array_append(v_list, v_row);
    if p_max_bytes is not null then
      v_bytes := v_bytes + octet_length(v_row::text);
      exit when v_bytes >= p_max_bytes;
    end if;
  end loop;
  close v_cursor;
  v_rows := to_jsonb(v_list);
  if p_table = 'invitations' then
    select coalesce(jsonb_agg(app.data_export_mask_invite(x.e) order by x.n), '[]') into v_rows
    from jsonb_array_elements(v_rows) with ordinality as x(e, n);
  end if;
  -- A auditoria guarda cópias das linhas: as colunas excluídas de qualquer tabela também saem de old_data/new_data.
  if p_table = 'audit_logs' then
    -- Colunas excluídas de qualquer tabela + segredos técnicos fixos, em qualquer nível das cópias. A varredura é cara em
    -- cópia grande: só roda quando o texto tem alguma das chaves.
    select coalesce(jsonb_agg(x.e || jsonb_build_object(
      'old_data', case when x.e ->> 'table_name' = 'invitations' then app.data_export_mask_invite(d.old_data) else d.old_data end,
      'new_data', case when x.e ->> 'table_name' = 'invitations' then app.data_export_mask_invite(d.new_data) else d.new_data end)
      order by x.n), '[]')
    into v_rows
    from jsonb_array_elements(v_rows) with ordinality as x(e, n)
    cross join (select array(select unnest(excluded_columns) from app.data_export_tables
      union select unnest(array['lease', 'lease_until', 'cleanup_claimed_at', 'links_window_start', 'links_in_window',
        'token_hash', 'ip', 'user_agent', 'phone'])) as secret) k
    cross join lateral (select '"(' || array_to_string(k.secret, '|') || ')":' as pattern) p
    cross join lateral (select
      case when (x.e -> 'old_data')::text ~ p.pattern then app.data_export_strip(x.e -> 'old_data', k.secret)
        else x.e -> 'old_data' end as old_data,
      case when (x.e -> 'new_data')::text ~ p.pattern then app.data_export_strip(x.e -> 'new_data', k.secret)
        else x.e -> 'new_data' end as new_data) d;
  end if;
  return v_rows;
end;
$$;
revoke execute on function public.data_export_page(uuid, uuid, text, bigint, int, jsonb, int) from public, anon, authenticated;
grant execute on function public.data_export_page(uuid, uuid, text, bigint, int, jsonb, int) to service_role;

-- De onde a leitura das tabelas continua: nulo enquanto nenhuma parte de dados foi gravada.
create function public.data_export_state(p_export uuid, p_lease uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform app.data_export_org(p_export, p_lease);
  return (select p.data_state from app.data_export_plans p where p.export_id = p_export);
end;
$$;
revoke execute on function public.data_export_state(uuid, uuid) from public, anon, authenticated;
grant execute on function public.data_export_state(uuid, uuid) to service_role;

drop function public.record_data_export_part(uuid, uuid, jsonb);
create function public.record_data_export_part(p_export uuid, p_lease uuid, p_part jsonb, p_state jsonb default null)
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
  -- Parte de dados: a posição da leitura vale junto com a parte, ou nenhuma das duas.
  if p_state is not null then
    update app.data_export_plans set data_state = p_state where export_id = p_export;
    if not found then
      raise exception 'Exportação sem plano de arquivos' using errcode = '22023';
    end if;
  end if;
end;
$$;
revoke execute on function public.record_data_export_part(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.record_data_export_part(uuid, uuid, jsonb, jsonb) to service_role;

-- ---------------------------------------------------------------- 3 e 5. plano com arquivos ausentes e PDFs de RDO
create or replace function public.data_export_files(p_export uuid, p_lease uuid, p_after_id uuid default null,
  p_after_variant text default null, p_limit int default 1000)
returns table (attachment_id uuid, project_id uuid, variant text, object_key text, size_bytes bigint, mime text, total int)
language plpgsql security definer set search_path = '' as $$
-- A reserva (app.data_export_org) atualiza a linha da exportação: duas chamadas não montam o plano ao mesmo tempo.
declare
  v_org uuid := app.data_export_org(p_export, p_lease);
  v_started timestamptz;
begin
  if p_limit is null or p_limit not between 1 and 1000 then
    raise exception 'Página inválida' using errcode = '22023';
  end if;
  select e.started_at into v_started from public.data_exports e where e.id = p_export;
  -- Sem o início do processamento não há corte: parar em vez de exportar tudo.
  if v_started is null then
    raise exception 'Exportação sem início de processamento' using errcode = '22023';
  end if;
  if not exists (select 1 from app.data_export_plans p where p.export_id = p_export) then
    insert into app.data_export_plans (export_id, total) values (p_export, 0);
    insert into app.data_export_plan_items (export_id, attachment_id, variant, project_id, object_key, size_bytes, mime)
    -- Chave fora do formato canônico não é lida (a junção não casa) e conta como arquivo ausente.
    select p_export, a.id, v.variant || case when o.name is null then '_missing' else '' end, a.project_id, o.name,
      coalesce(case when o.metadata ->> 'size' ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end, v.size_bytes),
      coalesce(o.metadata ->> 'mimetype', a.mime)
    from public.attachments a
    cross join lateral (values ('display', a.storage_key, a.size_bytes), ('thumb', a.thumb_key, a.thumb_size_bytes),
      ('original', a.original_key, a.original_size_bytes)) as v(variant, object_key, size_bytes)
    left join storage.objects o on o.bucket_id = 'org-files' and o.name = v.object_key
      and v.object_key = 'org/' || v_org || '/project/' || a.project_id || '/' || a.id || '/' || v.variant
    where a.organization_id = v_org and a.upload_status = 'complete' and a.uploaded_at <= v_started
      and v.object_key is not null
    union all
    -- Anexo no corte, com ou sem arquivo no Storage: o registro fica nos dados.
    select p_export, a.id, 'record', a.project_id, null, null, null
    from public.attachments a
    where a.organization_id = v_org and a.upload_status = 'complete' and a.uploaded_at <= v_started
    union all
    select p_export, r.id, case when o.name is null then 'report_missing' else 'report' end, r.project_id, o.name,
      coalesce(case when o.metadata ->> 'size' ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end, r.pdf_size_bytes),
      'application/pdf'
    from public.report_snapshots r
    left join storage.objects o on o.bucket_id = 'org-files' and o.name = app.c03_report_key(r.organization_id, r.project_id, r.id)
    where r.organization_id = v_org and r.pdf_sha256 is not null
      -- shortcut: sem índice por (entity, entity_id) para relatórios, lê a cadeia da empresa uma vez por exportação;
      -- criar índice parcial se ficar lento em empresa com muitos registros na cadeia.
      and exists (select 1 from public.integrity_ledger l where l.organization_id = v_org and l.entity = 'report_snapshots'
        and l.entity_id = r.id and l.at <= v_started)
    union all
    select p_export, f.id, case when o.name is null then 'rdo_missing' else 'rdo' end, f.project_id, o.name, f.size_bytes,
      'application/pdf'
    from app.daily_report_pdf_files f
    left join storage.objects o on o.bucket_id = 'org-files'
      and o.name = 'org/' || v_org || '/project/' || f.project_id || '/rdo/' || f.id || '/display'
    where f.organization_id = v_org and f.created_at <= v_started;
    update app.data_export_plans p set total = (select count(*) from app.data_export_plan_items i where i.export_id = p_export)
    where p.export_id = p_export;
  end if;
  return query
  select i.attachment_id, i.project_id, i.variant, i.object_key, i.size_bytes, i.mime, p.total
  from app.data_export_plan_items i join app.data_export_plans p on p.export_id = i.export_id
  where i.export_id = p_export
    and (p_after_id is null or (i.attachment_id, i.variant) > (p_after_id, p_after_variant))
  order by i.attachment_id, i.variant
  limit p_limit;
end;
$$;

-- ---------------------------------------------------------------- 3 e 4. conclusão
alter table public.data_exports add column missing_files int not null default 0 check (missing_files >= 0);
grant select (missing_files) on public.data_exports to authenticated;

create or replace function public.finish_data_export(p_export uuid, p_lease uuid)
returns timestamptz language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid := app.data_export_org(p_export, p_lease);
  v_missing int;
  v_expires timestamptz;
begin
  -- Antes de trocar o estado: o plano é apagado junto com a troca (gatilho drop_plan).
  select count(*) into v_missing from app.data_export_plan_items i
  where i.export_id = p_export and right(i.variant, 8) = '_missing';
  update public.data_exports set status = 'ready', finished_at = now(), expires_at = now() + interval '24 hours',
    lease = null, lease_until = null, missing_files = v_missing
  where id = p_export and jsonb_array_length(parts) > 0
  returning expires_at into v_expires;
  if v_expires is null then
    raise exception 'Exportação sem partes gravadas' using errcode = '23514';
  end if;
  -- Só agora a anterior sai: se a nova falhasse, a empresa continuaria com a cópia que já tinha.
  update public.data_exports set status = 'expired', expires_at = least(expires_at, now())
  where organization_id = v_org and id <> p_export and status = 'ready';
  return v_expires;
end;
$$;

-- ---------------------------------------------------------------- 4. pedido com conferência de espaço
create or replace function public.request_data_export(p_org uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  -- Folga do plano acima do teto de arquivos (1 GB - 900 MB), reservada às exportações. Conferir na data.
  c_slack constant bigint := 130023424;
  -- Estimativa das tabelas em JSON e CSV; os arquivos são somados pelo tamanho real.
  c_data constant bigint := 20971520;
  v_needed bigint;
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
      where organization_id = p_org and created_at > now() - interval '24 hours' and status <> 'failed') >= 3 then
    raise exception 'Limite de 3 exportações em 24 horas atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  if (select count(*) from public.data_exports
      where organization_id = p_org and created_at > now() - interval '24 hours' and status = 'failed') >= 5 then
    raise exception 'Houve 5 falhas de exportação nas últimas 24 horas. Fale com o suporte antes de tentar de novo.'
      using errcode = 'P0429';
  end if;
  -- Espaço: arquivos guardados + ZIPs ainda no bucket + o que as exportações em andamento (e esta) vão gravar. O ZIP não
  -- comprime, então cada exportação ocupa o mesmo que os arquivos da empresa. As partes já gravadas das que estão em
  -- andamento contam duas vezes: sobra, nunca falta. O teto da empresa não entra: ela pode exportar mesmo no limite dela.
  perform pg_advisory_xact_lock(hashtextextended('data-export:space', 0));
  select app.storage_used(null, false) + app.storage_used(p_org, false) + c_data
    + (select coalesce(sum(case when o.metadata ->> 'size' ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end), 0)
       from storage.objects o where o.bucket_id = 'org-exports')
    + (select coalesce(sum(app.storage_used(e.organization_id, false) + c_data), 0)
       from public.data_exports e where e.status in ('requested', 'running'))
  into v_needed;
  if v_needed > (select l.global_bytes from app.storage_limits() l) + c_slack then
    raise exception 'Não há espaço para preparar a exportação agora. Se já houver uma exportação pronta, baixe-a. Tente de novo mais tarde ou fale com o suporte.'
      using errcode = 'P0507';
  end if;
  insert into public.data_exports (organization_id, created_by) values (p_org, auth.uid()) returning id into v_id;
  return v_id;
end;
$$;
