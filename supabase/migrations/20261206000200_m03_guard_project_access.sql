-- Reversão: reaplique a definição de app.project_open_for_wbs da migração 20261206000100.
-- A checagem de acesso vem antes da consulta que bloqueia empresa e obra.
create or replace function app.project_open_for_wbs(p_org uuid, p_project uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
begin
  if not app.can_read_project_internal(p_org, p_project) then
    return false;
  end if;

  return exists (select 1 from public.projects p join public.organizations o on o.id = p.organization_id
    where p.organization_id = p_org and p.id = p_project and o.archived_at is null
      and p.archived_at is null and p.status not in ('archived', 'cancelled') for share);
end;
$$;
