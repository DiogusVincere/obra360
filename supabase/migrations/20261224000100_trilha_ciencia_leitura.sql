-- Depende de 20261222000100_c03_relatorios_ciencia.sql (C-03).
-- Reversão: drop function public.list_project_acknowledgments(uuid, uuid, integer, integer);
--            drop index public.integrity_ledger_acknowledgment_idx;

create index integrity_ledger_acknowledgment_idx
  on public.integrity_ledger (organization_id, entity_id, seq desc)
  where entity = 'customer_acknowledgments';

create function public.list_project_acknowledgments(
  p_org uuid, p_project uuid, p_limit integer default 50, p_offset integer default 0
)
returns table (
  target_id uuid, target_type text, title text, published_at timestamptz,
  acknowledgment_id uuid, signer_id uuid, signer_name text, acknowledged_at timestamptz,
  content_hash text, record_hash text
)
language sql stable security definer set search_path = '' as $$
  with allowed_project as materialized (
    select id, organization_id
    from public.projects
    where id = p_project and organization_id = p_org
      and app.can_read_project_internal(p_org, p_project)
  ), targets as (
    select u.organization_id, u.project_id, u.id, 'project_update'::text as type,
      u.title, u.published_at
    from allowed_project p
    join public.project_updates u on (u.organization_id, u.project_id) = (p.organization_id, p.id)
    where u.published_at <= now() and (u.archived_at is null or u.archived_at >= u.published_at)
    union all
    select r.organization_id, r.project_id, r.id, 'report_snapshot'::text,
      case r.kind
        when 'progress_weekly' then 'Relatório semanal'
        when 'progress_monthly' then 'Relatório mensal'
        else 'Relatório fotográfico'
      end || ' (' || to_char(r.period_start, 'DD/MM/YYYY') || ' a ' || to_char(r.period_end, 'DD/MM/YYYY') || ')', r.generated_at
    from allowed_project p
    join public.report_snapshots r on (r.organization_id, r.project_id) = (p.organization_id, p.id)
    where r.publish_to_client and r.pdf_sha256 is not null
  )
  select t.id, t.type, t.title, t.published_at, a.id, a.profile_id,
    nullif(btrim(s.full_name), ''),
    a.acknowledged_at, a.content_hash, ledger.chain_hash
  from targets t
  left join public.customer_acknowledgments a
    on (a.organization_id, a.project_id) = (t.organization_id, t.project_id)
    and ((t.type = 'project_update' and a.project_update_id = t.id)
      or (t.type = 'report_snapshot' and a.report_snapshot_id = t.id))
  left join public.profiles s on s.id = a.profile_id
  left join lateral (
    select l.chain_hash
    from public.integrity_ledger l
    where l.organization_id = a.organization_id
      and l.entity = 'customer_acknowledgments' and l.entity_id = a.id
    order by l.seq desc limit 1
  ) ledger on true
  order by t.published_at desc, t.type, t.id, a.acknowledged_at desc, a.id
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0)
$$;

revoke execute on function public.list_project_acknowledgments(uuid, uuid, integer, integer)
  from public, anon, authenticated, service_role;
grant execute on function public.list_project_acknowledgments(uuid, uuid, integer, integer)
  to authenticated;
