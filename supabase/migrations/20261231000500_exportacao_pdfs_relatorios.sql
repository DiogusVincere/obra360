-- Exportação completa: os PDFs dos relatórios emitidos entram nos arquivos, e a lista de arquivos é fixada uma vez.
--
-- 1. PDFs dos relatórios: antes a lista só lia `attachments`; o ZIP saía "Pronta para baixar" com os registros e hashes
--    dos relatórios, mas sem os PDFs (org/<empresa>/project/<obra>/reports/<id>/display). O corte do relatório é o registro
--    dele na cadeia de integridade (finalize_report_pdf grava generated_at = created_at, não a hora da finalização).
-- 2. Plano fixo: a lista era recalculada a cada continuação. Uma gravação que começou antes do início (now() é o começo da
--    transação) e confirmou depois da primeira leitura entrava na lista seguinte e deslocava as partes (omissão ou
--    repetição). Agora a primeira chamada grava o plano em app.data_export_plan_items, sob o bloqueio da reserva (a linha
--    da exportação), e toda continuação, de qualquer reserva, lê o mesmo plano.
-- 3. Paginação: a API corta o resultado em max_rows (1000). A função devolve páginas pela chave (attachment_id, variant)
--    e o total do plano em cada linha, para a função data-export conferir que leu tudo.
-- O plano também diz quais registros têm o arquivo na exportação: linha 'record' (sem objeto) para cada anexo concluído
-- até o início, e 'report' ou 'report_missing' (finalizado, mas sem o PDF no Storage) para cada relatório. A parte de
-- dados mantém só o que está no plano, então registro e arquivo saem juntos.
-- Reversão: drop function public.data_export_files(uuid, uuid, uuid, text, int); drop table app.data_export_plan_items,
-- app.data_export_plans; recriar public.data_export_files(uuid, uuid) como em 20261217000100_c04_exportacao.sql;
-- revoke select (started_at) on public.data_exports from service_role.

create table app.data_export_plans (
  export_id uuid primary key references public.data_exports(id) on delete cascade,
  total int not null,
  created_at timestamptz not null default now()
);
create table app.data_export_plan_items (
  export_id uuid not null references app.data_export_plans(export_id) on delete cascade,
  attachment_id uuid not null,
  variant text not null,
  project_id uuid not null,
  object_key text,
  size_bytes bigint,
  mime text,
  primary key (export_id, attachment_id, variant)
);
-- Só as funções de servidor (security definer) leem e gravam; nenhum papel de aplicação acessa direto.
alter table app.data_export_plans enable row level security;
alter table app.data_export_plan_items enable row level security;
revoke all on app.data_export_plans, app.data_export_plan_items from public, anon, authenticated, service_role;

-- Limpeza junto com a exportação: terminada (pronta, falha ou vencida), o plano não serve mais.
create function app.data_export_drop_plan()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from app.data_export_plans where export_id = new.id;
  return new;
end;
$$;
revoke execute on function app.data_export_drop_plan() from public, anon, authenticated, service_role;
create trigger drop_plan after update of status on public.data_exports
  for each row when (new.status in ('ready', 'failed', 'expired') and old.status is distinct from new.status)
  execute function app.data_export_drop_plan();

drop function public.data_export_files(uuid, uuid);
create function public.data_export_files(p_export uuid, p_lease uuid, p_after_id uuid default null,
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
    select p_export, a.id, v.variant, a.project_id, o.name,
      coalesce(case when o.metadata ->> 'size' ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end, v.size_bytes),
      coalesce(o.metadata ->> 'mimetype', a.mime)
    from public.attachments a
    cross join lateral (values ('display', a.storage_key, a.size_bytes), ('thumb', a.thumb_key, a.thumb_size_bytes),
      ('original', a.original_key, a.original_size_bytes)) as v(variant, object_key, size_bytes)
    join storage.objects o on o.bucket_id = 'org-files' and o.name = v.object_key
    where a.organization_id = v_org and a.upload_status = 'complete' and a.uploaded_at <= v_started
      and v.object_key = 'org/' || v_org || '/project/' || a.project_id || '/' || a.id || '/' || v.variant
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
        and l.entity_id = r.id and l.at <= v_started);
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
revoke execute on function public.data_export_files(uuid, uuid, uuid, text, int) from public, anon, authenticated;
grant execute on function public.data_export_files(uuid, uuid, uuid, text, int) to service_role;

-- A função data-export lê o início do processamento para conferir que há corte.
grant select (started_at) on public.data_exports to service_role;
