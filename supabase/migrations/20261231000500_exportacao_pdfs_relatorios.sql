-- Exportação completa: os PDFs dos relatórios emitidos (report_snapshots com PDF finalizado) entram nos arquivos.
-- Antes, a consulta só lia `attachments`; o ZIP saía "Pronta para baixar" com os registros e hashes dos relatórios, mas
-- sem os PDFs, que ficam em org/<empresa>/project/<obra>/reports/<id>/display.
-- Corte pelo instante em que o relatório foi finalizado, que é o registro dele na cadeia de integridade (finalize_report_pdf
-- grava generated_at = created_at do relatório, não a hora da finalização; a cadeia é só de inclusão). Só entra relatório
-- finalizado até o início do processamento, então as partes não se deslocam entre continuações. A função data-export usa
-- esta lista para tirar da parte de dados os relatórios finalizados depois (registro e PDF entram na próxima exportação).
-- Reversão: recriar a função como em 20261217000100_c04_exportacao.sql (sem o union dos relatórios).
create or replace function public.data_export_files(p_export uuid, p_lease uuid)
returns table (attachment_id uuid, project_id uuid, variant text, object_key text, size_bytes bigint, mime text)
language plpgsql security definer set search_path = '' as $$
declare v_org uuid := app.data_export_org(p_export, p_lease);
begin
  -- Sem o início do processamento não há corte: parar em vez de exportar tudo, com arquivos fora da lista.
  if (select started_at from public.data_exports where id = p_export) is null then
    raise exception 'Exportação sem início de processamento' using errcode = '22023';
  end if;
  return query
  select f.attachment_id, f.project_id, f.variant, f.object_key, f.size_bytes, f.mime from (
    select a.id as attachment_id, a.project_id, v.variant, v.object_key,
      coalesce(case when o.metadata ->> 'size' ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end, v.size_bytes) as size_bytes,
      coalesce(o.metadata ->> 'mimetype', a.mime) as mime
    from public.attachments a
    join public.data_exports e on e.id = p_export
    cross join lateral (values ('display', a.storage_key, a.size_bytes), ('thumb', a.thumb_key, a.thumb_size_bytes),
      ('original', a.original_key, a.original_size_bytes)) as v(variant, object_key, size_bytes)
    join storage.objects o on o.bucket_id = 'org-files' and o.name = v.object_key
    where a.organization_id = v_org and a.upload_status = 'complete' and a.uploaded_at <= e.started_at
      and v.object_key = 'org/' || v_org || '/project/' || a.project_id || '/' || a.id || '/' || v.variant
    union all
    -- Finalizado até o início, mas sem o PDF no Storage: volta como 'report_missing' (sem objeto), para a função manter o
    -- registro nos dados e dizer no manifest que o PDF falta, em vez de tratá-lo como finalizado depois do início.
    select r.id, r.project_id, case when o.name is null then 'report_missing' else 'report' end, o.name,
      coalesce(case when o.metadata ->> 'size' ~ '^[0-9]{1,12}$' then (o.metadata ->> 'size')::bigint end, r.pdf_size_bytes),
      'application/pdf'
    from public.report_snapshots r
    join public.data_exports e on e.id = p_export
    left join storage.objects o on o.bucket_id = 'org-files' and o.name = app.c03_report_key(r.organization_id, r.project_id, r.id)
    where r.organization_id = v_org and r.pdf_sha256 is not null
      -- shortcut: sem índice por (entity, entity_id) para relatórios, lê a cadeia da empresa; criar índice parcial se a
      -- exportação ficar lenta em empresa com muitos registros na cadeia.
      and exists (select 1 from public.integrity_ledger l where l.organization_id = v_org and l.entity = 'report_snapshots'
        and l.entity_id = r.id and l.at <= e.started_at)
  ) f
  order by f.attachment_id, f.variant;
end;
$$;

-- A função data-export lê o início do processamento para cortar, na parte de dados, os anexos concluídos depois dele
-- (mesmo corte dos arquivos). Reversão: revoke select (started_at) on public.data_exports from service_role.
grant select (started_at) on public.data_exports to service_role;
