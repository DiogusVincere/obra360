-- O app usa só o que as migrações concedem: o local roda sem os privilégios padrão (config.jsonc), como projeto novo.
begin;
select plan(4);

-- Cada acesso que a tela ou uma Edge Function faz direto na tabela (o resto é por função).
create temp table uso (papel text, tabela text, acao text);
insert into uso
select 'authenticated', t, 'SELECT' from unnest(array['attachment_links', 'attachments', 'clients', 'daily_report_addenda',
  'daily_reports', 'data_exports', 'document_versions', 'documents', 'inspection_photos', 'inspection_templates',
  'inspections', 'invitations', 'legal_documents', 'nonconformities', 'nonconformity_photos', 'organization_members',
  'organizations', 'platform_announcements', 'profiles', 'progress_entries', 'progress_snapshots', 'project_clients',
  'project_indicators', 'project_members', 'project_updates', 'projects', 'report_snapshots', 'shared_links',
  'technical_responsibilities', 'wbs_nodes', 'wbs_templates']) t
union all select 'authenticated', t, 'INSERT' from unnest(array['project_clients', 'project_members', 'project_updates',
  'projects', 'technical_responsibilities', 'wbs_nodes']) t
union all select 'authenticated', t, 'UPDATE' from unnest(array['clients', 'documents', 'organization_members', 'organizations', 'profiles',
  'project_clients', 'project_members', 'project_updates', 'projects', 'technical_responsibilities', 'wbs_nodes',
  'wbs_templates']) t
union all select 'service_role', t, 'SELECT' from unnest(array['attachments', 'data_exports', 'document_versions', 'documents']) t
union all select 'anon', 'legal_documents', 'SELECT';

-- has_any_column_privilege: vale tanto a concessão na tabela inteira quanto a por coluna.
select is(
  (select coalesce(string_agg(format('%s %s %s', papel, acao, tabela), ', ' order by 1), '') from uso
   where not has_any_column_privilege(papel, ('public.' || tabela)::regclass, acao)),
  '', 'Nenhum acesso usado pelo app ficou sem privilégio');

-- Colunas lidas direto nas tabelas concedidas por coluna.
select is(
  (select coalesce(string_agg(format('%s %s.%s', papel, tabela, coluna), ', ' order by 1), '')
   from (values
  ('authenticated', 'organization_members', 'id, organization_id, profile_id, role, status, can_validate, can_publish, can_manage_users, created_at'),
  ('authenticated', 'organizations', 'id, name, legal_name, cnpj, archived_at'),
  ('authenticated', 'profiles', 'id, full_name, professional_council, council_number, council_uf'),
  ('service_role', 'attachments', 'id, organization_id, project_id, created_by, storage_key, sha256_original, created_at'),
  ('service_role', 'document_versions', 'id, attachment_id, organization_id, project_id, document_id, notes'),
  ('service_role', 'documents', 'id, organization_id, project_id, title, category, visible_to_client, published_version_id, archived_at'),
  ('service_role', 'data_exports', 'id, parts, started_at')
   ) v(papel, tabela, colunas), unnest(string_to_array(colunas, ', ')) coluna
   where not has_column_privilege(papel, ('public.' || tabela)::regclass, coluna, 'SELECT')),
  '', 'Toda coluna que o app lê está concedida');

select ok(not has_column_privilege('authenticated', 'public.invitations', 'token_hash', 'SELECT'),
  'O hash do convite continua fechado');

-- Retrato do que anon e authenticated tinham com os privilégios padrão (tabela inteira e, onde há, por coluna): acesso
-- novo só entra mudando esta lista.
select set_eq(
  $$
    with alvo as (select c.oid, c.relname from pg_class c join pg_namespace n on n.oid = c.relnamespace
                  where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')),
    papel as (select unnest(array['anon', 'authenticated']) as r)
    select format('%s %s %s', r, relname, p) from alvo, papel,
      unnest(array['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'TRUNCATE']) p
      where has_table_privilege(r, oid, p)
    union all
    select format('%s %s %s(%s)', r, relname, p, string_agg(a.attname, ',' order by a.attname::text collate "C"))
      from alvo join pg_attribute a on a.attrelid = alvo.oid and a.attnum > 0 and not a.attisdropped, papel,
        unnest(array['SELECT', 'INSERT', 'UPDATE']) p
      where has_column_privilege(r, alvo.oid, a.attnum, p) and not has_table_privilege(r, alvo.oid, p)
      group by r, relname, p
  $$,
  $$ values
    ('anon legal_documents SELECT'),
    ('authenticated attachment_links SELECT'),
    ('authenticated attachment_locations SELECT'),
    ('authenticated attachments SELECT'),
    ('authenticated audit_logs SELECT'),
    ('authenticated clients INSERT(address,archived_at,email,name,notes,organization_id,person_type,phone)'),
    ('authenticated clients SELECT'),
    ('authenticated clients UPDATE(address,archived_at,email,name,notes,person_type,phone)'),
    ('authenticated customer_acknowledgments SELECT(acknowledged_at,client_id,content_hash,content_version,id,organization_id,profile_id,project_id,project_update_id,report_snapshot_id)'),
    ('authenticated daily_report_addenda SELECT'),
    ('authenticated daily_report_entries SELECT'),
    ('authenticated daily_report_photos SELECT'),
    ('authenticated daily_report_services SELECT'),
    ('authenticated daily_reports SELECT'),
    ('authenticated data_exports SELECT(created_at,created_by,error_message,expires_at,files_removed_at,finished_at,id,last_links_at,last_links_by,missing_files,organization_id,parts,started_at,status,updated_at)'),
    ('authenticated document_versions SELECT'),
    ('authenticated documents INSERT(archived_at,category,organization_id,project_id,title)'),
    ('authenticated documents SELECT'),
    ('authenticated documents UPDATE(archived_at,category,title)'),
    ('authenticated inspection_answers SELECT'),
    ('authenticated inspection_photos SELECT'),
    ('authenticated inspection_template_items SELECT'),
    ('authenticated inspection_template_versions SELECT'),
    ('authenticated inspection_templates SELECT'),
    ('authenticated inspections SELECT'),
    ('authenticated integrity_ledger SELECT'),
    ('authenticated invitations SELECT(client_id,created_at,created_by,email,expires_at,id,organization_id,revoked_at,role,updated_at,used_at,used_by)'),
    ('authenticated legal_documents SELECT'),
    ('authenticated nonconformities SELECT'),
    ('authenticated nonconformity_photos SELECT'),
    ('authenticated organization_members SELECT(can_manage_users,can_publish,can_validate,created_at,id,organization_id,profile_id,role,status)'),
    ('authenticated organization_members UPDATE(can_manage_users,can_publish,can_validate,role,status)'),
    ('authenticated organizations SELECT(archived_at,cnpj,id,legal_name,name)'),
    ('authenticated organizations UPDATE(archived_at,brand_color,cnpj,legal_name,logo_path,name,settings)'),
    ('authenticated platform_announcements SELECT'),
    ('authenticated profiles SELECT(council_number,council_uf,full_name,id,professional_council)'),
    ('authenticated profiles UPDATE(council_number,council_uf,full_name,phone,professional_council)'),
    ('authenticated progress_entries SELECT'),
    ('authenticated progress_snapshots SELECT'),
    ('authenticated project_clients INSERT(archived_at,can_acknowledge,client_id,organization_id,project_id)'),
    ('authenticated project_clients SELECT'),
    ('authenticated project_clients UPDATE(archived_at,can_acknowledge)'),
    ('authenticated project_indicators SELECT'),
    ('authenticated project_members INSERT(archived_at,can_publish,can_update_services,organization_id,profile_id,project_id)'),
    ('authenticated project_members SELECT'),
    ('authenticated project_members UPDATE(archived_at,can_publish,can_update_services)'),
    ('authenticated project_updates INSERT(author_id,body,id,organization_id,project_id,published_at,title,type,wbs_node_id)'),
    ('authenticated project_updates SELECT'),
    ('authenticated project_updates UPDATE(archived_at,body,published_at,title,type,wbs_node_id)'),
    ('authenticated projects INSERT(actual_end,actual_start,address,approved_on,approved_project,archived_at,built_area,client_visibility,cno,code,contract_mode,description,financed,financing_agent,handover_on,name,organization_id,permit_expires_on,permit_number,planned_end,planned_start,property_registration,status,type,warranty_until)'),
    ('authenticated projects SELECT'),
    ('authenticated projects UPDATE(actual_end,actual_start,address,approved_on,approved_project,archived_at,built_area,client_visibility,cno,code,contract_mode,description,financed,financing_agent,handover_on,name,permit_expires_on,permit_number,planned_end,planned_start,property_registration,status,type,warranty_until)'),
    ('authenticated report_snapshots SELECT(created_at,generated_at,id,kind,organization_id,pdf_sha256,period_end,period_start,project_id,publish_to_client,withdrawn_at)'),
    ('authenticated shared_links SELECT(access_count,created_at,expires_at,id,organization_id,project_id,report_snapshot_id,revoked_at)'),
    ('authenticated status_history SELECT'),
    ('authenticated technical_responsibilities INSERT(activities,closed_on,council,document_version_id,id,number,organization_id,parent_id,professional_name,profile_id,project_id,registered_on,status,type,uf)'),
    ('authenticated technical_responsibilities SELECT'),
    ('authenticated technical_responsibilities UPDATE(activities,closed_on,council,document_version_id,number,parent_id,professional_name,profile_id,registered_on,status,type,uf)'),
    ('authenticated terms_acceptances SELECT(accepted_at,chain_hash,content_hash,created_at,created_by,id,legal_document_id,organization_id,profile_id,updated_at)'),
    ('authenticated wbs_nodes INSERT(description,id,is_hidden_work,kind,measurement_method,name,organization_id,parent_id,planned_end,planned_qty,planned_start,position,priority,project_id,requires_inspection,responsible_id,unit,visible_to_client,weight)'),
    ('authenticated wbs_nodes SELECT'),
    ('authenticated wbs_nodes UPDATE(active,actual_end,actual_start,description,is_hidden_work,measurement_method,name,parent_id,planned_end,planned_qty,planned_start,position,priority,requires_inspection,responsible_id,unit,visible_to_client)'),
    ('authenticated wbs_template_nodes SELECT'),
    ('authenticated wbs_templates SELECT'),
    ('authenticated wbs_templates UPDATE(archived_at,description,name,project_type)'),
    ('authenticated weight_changes SELECT')
  $$,
  'anon e authenticated têm exatamente o que tinham');

select * from finish();
rollback;
