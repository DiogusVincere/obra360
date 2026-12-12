-- US-21 · Linha do tempo interna (auditoria) por obra.
--
-- Decisão conservadora [HIPÓTESE, validar com Renan]:
--   Somente admin e engenheiro com acesso interno à obra leem a auditoria da obra
--   (app.can_manage_projects + app.can_read_project_internal). Colaborador e cliente recebem 42501.
-- Schema real [FATO] (20261201000200_m01_identidade.sql):
--   public.audit_logs usa `id bigint` (identity) e `at timestamptz` (não `uuid`/`created_at`).
--   Por isso o cursor de paginação usa `(p_before timestamptz, p_before_id bigint)`; os dois vêm juntos.
-- Escopo [FATO]: entram os eventos da própria obra de tabelas cujo registro auditado traz `project_id` e as
--   respostas de FVS (`inspection_answers`, que só têm `inspection_id`), ligadas à obra pela inspeção da mesma
--   empresa. Todas as demais tabelas filhas auditadas por obra têm `project_id`. Modelos de FVS e de EAP são da
--   empresa e ficam fora. A justificativa da resposta já é removida na auditoria e não está na lista de permissão.
-- Risco residual [HIPÓTESE]: `name`/`title` são texto curto digitado pelo usuário (ex.: título de aviso)
--   e saem cortados em 160; podem conter nome de pessoa. Revisar com o advogado (ADR-0011).
-- Registro movido entre obras aparece nas duas (casa `project_id` antigo ou novo).
-- Índice criado sem `concurrently` (bloqueia escrita em audit_logs durante a criação); em banco grande,
--   criar à mão com `concurrently` antes de aplicar.
--
-- Reversão:
--   drop function if exists public.list_project_audit(uuid, uuid, timestamptz, bigint, int);
--   drop function if exists app.audit_changed_fields(jsonb, jsonb);
--   drop function if exists app.audit_safe_data(jsonb);
--   drop index if exists public.audit_logs_org_project_at_id_idx;
--   (sem dependências: só leitura sobre audit_logs)

-- Índice para paginar a auditoria da empresa por (at, id); o filtro por obra roda sobre ele.
create index if not exists audit_logs_org_project_at_id_idx
  on public.audit_logs (organization_id, at desc, id desc)
  where table_name in ('projects', 'inspection_answers') or new_data ? 'project_id' or old_data ? 'project_id';

-- Extrai apenas campos escalares não sensíveis (lista de permissão estrita).
-- Nunca expõe ip, user_agent, token_hash, e-mail, telefone, cpf, cnpj, coordenadas GPS, chaves de storage ou blobs JSON.
create or replace function app.audit_safe_data(p_data jsonb)
returns jsonb
language sql
immutable
set search_path = ''
as $$
  select case
    when p_data is null or jsonb_typeof(p_data) <> 'object' then null
    else coalesce(
      (
        select jsonb_object_agg(
          e.key,
          case
            when jsonb_typeof(e.value) = 'string' and length(e.value #>> '{}') > 160
              then to_jsonb(left(e.value #>> '{}', 159) || '…')
            else e.value
          end
        )
        from jsonb_each(p_data) as e(key, value)
        where e.key = any (array[
          'name', 'code', 'title', 'kind', 'type', 'category',
          'report_date', 'attempt', 'version', 'entity', 'field', 'role_name',
          'status', 'op_status', 'quality_status', 'from_value', 'to_value',
          'percent', 'percent_before', 'percent_after',
          'executed_qty', 'executed_qty_before', 'executed_qty_after', 'planned_qty', 'unit',
          'weight', 'weight_before', 'weight_after',
          'physical_percent', 'validated_percent',
          'severity', 'origin', 'due_on',
          'active', 'archived_at', 'visible_to_client', 'published', 'published_at',
          'requires_inspection', 'is_hidden_work', 'measurement_method',
          'contract_mode', 'financed', 'approved_project', 'permit_expires_on',
          'planned_start', 'planned_end', 'actual_start', 'actual_end',
          'handover_on', 'warranty_until', 'built_area',
          'can_acknowledge', 'can_update_services', 'can_publish',
          'council', 'uf', 'registered_on', 'closed_on',
          'upload_status', 'target_type',
          'weather_morning', 'weather_afternoon', 'workable_morning', 'workable_afternoon',
          'no_activity', 'closed_at', 'revision',
          'own_or_third', 'quantity', 'source', 'result_at', 'answer'
        ]::text[])
          and jsonb_typeof(e.value) in ('string', 'number', 'boolean', 'null')
      ),
      '{}'::jsonb
    )
  end;
$$;

-- Calcula quais chaves já saneadas mudaram entre old_values e new_values.
create or replace function app.audit_changed_fields(p_old jsonb, p_new jsonb)
returns text[]
language sql
immutable
set search_path = ''
as $$
  select coalesce(
    array(
      select k
      from (
        select jsonb_object_keys(coalesce(p_old, '{}'::jsonb)) as k
        union
        select jsonb_object_keys(coalesce(p_new, '{}'::jsonb)) as k
      ) keys
      where nullif(coalesce(p_old, '{}'::jsonb) -> k, 'null'::jsonb)
        is distinct from nullif(coalesce(p_new, '{}'::jsonb) -> k, 'null'::jsonb)
      order by k
    ),
    '{}'::text[]
  );
$$;

revoke execute on function app.audit_safe_data(jsonb), app.audit_changed_fields(jsonb, jsonb)
  from public, anon, authenticated;

-- Lista paginada da auditoria interna de uma obra.
create or replace function public.list_project_audit(
  p_org uuid,
  p_project uuid,
  p_before timestamptz default null,
  p_before_id bigint default null,
  p_limit int default 50
)
returns table (
  id bigint,
  at timestamptz,
  table_name text,
  row_id text,
  action text,
  actor_name text,
  changed_fields text[],
  old_values jsonb,
  new_values jsonb
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_limit int := least(greatest(coalesce(p_limit, 50), 1), 100);
begin
  if p_org is null
    or p_project is null
    or not app.can_manage_projects(p_org)
    or not app.can_read_project_internal(p_org, p_project)
  then
    raise exception 'Sem permissão para consultar o histórico interno desta obra'
      using errcode = '42501';
  end if;

  if (p_before is null) <> (p_before_id is null) then
    raise exception 'Cursor incompleto: informe p_before e p_before_id juntos'
      using errcode = '22023';
  end if;

  if not exists (
    select 1
    from public.organizations o
    where o.id = p_org
      and o.suspended_at is null
  ) then
    raise exception 'Organização indisponível'
      using errcode = '42501';
  end if;

  if not exists (
    select 1
    from public.projects p
    where p.organization_id = p_org
      and p.id = p_project
  ) then
    raise exception 'Obra indisponível'
      using errcode = '42501';
  end if;

  return query
  select
    a.id,
    a.at,
    a.table_name,
    a.row_id,
    a.action,
    case
      when a.actor_id is null then 'Sistema'
      when m.profile_id is null then 'Usuário externo ou removido'
      else coalesce(nullif(trim(pr.full_name), ''), 'Usuário da equipe')
    end as actor_name,
    case
      when a.action = 'UPDATE' then app.audit_changed_fields(s.old_safe, s.new_safe)
      else '{}'::text[]
    end as changed_fields,
    s.old_safe as old_values,
    s.new_safe as new_values
  from public.audit_logs a
  left join public.profiles pr on pr.id = a.actor_id
  left join lateral (
    select om.profile_id
    from public.organization_members om
    where om.organization_id = p_org
      and om.profile_id = a.actor_id
    limit 1
  ) m on true
  cross join lateral (
    select
      app.audit_safe_data(a.old_data) as old_safe,
      app.audit_safe_data(a.new_data) as new_safe
  ) s
  where a.organization_id = p_org
    and a.organization_id is not null
    -- Só tabelas de negócio da obra: convites, aceites de termos, vínculos da empresa e links
    -- compartilhados ficam fora mesmo que tragam project_id.
    and a.table_name = any (array[
      'projects', 'wbs_nodes', 'daily_reports', 'daily_report_entries', 'daily_report_addenda',
      'documents', 'document_versions', 'attachments', 'inspections', 'inspection_answers',
      'inspection_photos', 'nonconformities', 'nonconformity_photos', 'progress_snapshots',
      'project_updates', 'project_members', 'project_clients', 'technical_responsibilities'
    ])
    and (
      (a.table_name = 'projects' and a.row_id = p_project::text)
      or a.new_data ->> 'project_id' = p_project::text
      or a.old_data ->> 'project_id' = p_project::text
      -- Resposta de FVS: a inspeção (da mesma empresa) é desta obra.
      or (a.table_name = 'inspection_answers' and exists (
        select 1 from public.inspections i
        where i.organization_id = p_org and i.project_id = p_project
          and i.id in ((a.new_data ->> 'inspection_id')::uuid, (a.old_data ->> 'inspection_id')::uuid)))
    )
    -- Sem OR: o cursor continua usável pelo índice (at desc, id desc) também em plano genérico.
    and (a.at, a.id) < (coalesce(p_before, 'infinity'::timestamptz), coalesce(p_before_id, 9223372036854775807))
  order by a.at desc, a.id desc
  limit v_limit;
end;
$$;

revoke execute on function public.list_project_audit(uuid, uuid, timestamptz, bigint, int)
  from public, anon, authenticated;
grant execute on function public.list_project_audit(uuid, uuid, timestamptz, bigint, int)
  to authenticated;
