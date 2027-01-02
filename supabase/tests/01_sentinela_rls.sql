-- Sentinela: falha o CI se qualquer tabela/função nova violar as regras globais de segurança (AGENTS.md §6).
begin;
select plan(15);

select is(
  (select coalesce(string_agg(tablename, ', '), '') from pg_tables
   where schemaname = 'public' and not rowsecurity),
  '',
  'Toda tabela em public tem RLS habilitada'
);

select is(
  (select coalesce(string_agg(c.relname, ', '), '') from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
     and not exists (select 1 from pg_policy p where p.polrelid = c.oid)),
  '',
  'Toda tabela em public tem ao menos uma política (nenhuma depende só de "negar tudo" sem intenção)'
);

select is(
  (select coalesce(string_agg(c.table_name, ', '), '') from information_schema.columns c
   join information_schema.tables t on t.table_schema = c.table_schema and t.table_name = c.table_name
   where c.table_schema = 'public' and c.column_name = 'organization_id'
     and t.table_type = 'BASE TABLE'
     and not exists (
       select 1 from pg_index i
       join pg_class t on t.oid = i.indrelid
       join pg_namespace n on n.oid = t.relnamespace
       join pg_attribute a on a.attrelid = t.oid and a.attnum = i.indkey[0]
       where n.nspname = 'public' and t.relname = c.table_name and a.attname = 'organization_id')),
  '',
  'Toda tabela com organization_id tem índice iniciando por organization_id'
);

select is(
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ', '), '') from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'app') and p.prosecdef
     and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) cfg where cfg like 'search_path=%')),
  '',
  'Toda função SECURITY DEFINER fixa search_path'
);

select is(
  (select coalesce(string_agg(p.proname, ', '), '') from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'public' and has_function_privilege('anon', p.oid, 'execute')
     and p.proname not in ('get_invitation')),
  '',
  'anon só executa funções públicas da lista permitida'
);

select is(
  (select coalesce(string_agg(c.relname, ', '), '') from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
     and has_table_privilege('anon', c.oid, 'select')
     and c.relname not in ('legal_documents')),
  '',
  'anon não tem SELECT em tabelas de negócio'
);

-- G-03 #7: anon nunca escreve em tabela pública (nem legal_documents)
select is(
  (select coalesce(string_agg(c.relname, ', '), '') from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p')
     and (has_table_privilege('anon', c.oid, 'insert') or has_table_privilege('anon', c.oid, 'update')
          or has_table_privilege('anon', c.oid, 'delete') or has_table_privilege('anon', c.oid, 'truncate')
          or exists (select 1 from pg_attribute a where a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
                     and (has_column_privilege('anon', c.oid, a.attnum, 'insert')
                          or has_column_privilege('anon', c.oid, a.attnum, 'update'))))),
  '',
  'anon não tem INSERT/UPDATE/DELETE/TRUNCATE em tabelas públicas'
);

select is(
  (select coalesce(string_agg(n.nspname || '.' || p.proname, ', '), '') from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname in ('public', 'app')
     and (has_function_privilege('public', p.oid, 'execute') or has_function_privilege('anon', p.oid, 'execute'))
     and not (n.nspname = 'public' and p.proname in ('get_invitation'))
     -- Política de leitura de legal_documents (anon lê termos antes do cadastro); só responde se a linha é legível.
     and not (n.nspname = 'app' and p.proname = 'legal_document_readable')),
  '',
  'Nenhuma função de public/app executável por PUBLIC ou anon fora da lista permitida'
);

select is(
  (select coalesce(string_agg(p.proname, ', '), '') from pg_proc p
   join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'app' and has_function_privilege('authenticated', p.oid, 'execute')
     and p.proname not in ('uuid_v7', 'sha256_jsonb', 'request_ip', 'request_user_agent',
                           'is_member', 'has_role', 'is_staff', 'can_manage_users', 'is_platform_admin',
                           'default_client_visibility', 'can_manage_projects', 'can_read_project_internal',
                           'can_read_client_internal', 'can_update_project_services', 'project_open_for_wbs',
                           'legal_document_readable')),
  '',
  'authenticated só executa os helpers de app da lista permitida'
);

select is(
  (select coalesce(string_agg(c.relname, ', '), '')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relname in ('clients', 'projects', 'project_clients', 'project_members',
     'attachments', 'documents', 'document_versions', 'technical_responsibilities') and not c.relforcerowsecurity),
  '',
  'Tabelas do C-01 usam FORCE ROW LEVEL SECURITY'
);

select is(
  (select coalesce(string_agg(c.oid::regclass::text, ', '), '')
   from pg_class c
   where c.oid in (
     'public.daily_reports'::regclass, 'public.daily_report_entries'::regclass, 'public.daily_report_addenda'::regclass,
     'app.daily_report_closure_proofs'::regclass, 'app.daily_report_draft_operations'::regclass
   ) and (not c.relrowsecurity or not c.relforcerowsecurity)),
  '',
  'Tabelas públicas e internas do C-02 usam FORCE ROW LEVEL SECURITY'
);

select is(
  (select coalesce(string_agg(c.relname, ', '), '')
   from pg_class c join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind = 'v'
     and not coalesce('security_invoker=true' = any(c.reloptions), false)),
  '',
  'Toda view em public usa security_invoker'
);

select is(
  (select coalesce(string_agg(policyname, ', '), '') from pg_policies
   where schemaname = 'storage' and tablename = 'objects'
     and (concat_ws(' ', qual, with_check) like '%org-files%'
       or concat_ws(' ', qual, with_check) not like '%bucket_id%')),
  '',
  'Storage não tem políticas diretas para org-files ou políticas sem escopo de bucket'
);

-- restore_c01_project atualiza projects (FORCE RLS) como dono da função: o dono precisa de BYPASSRLS.
select ok(
  (select r.rolbypassrls from pg_proc f join pg_roles r on r.oid = f.proowner
   where f.oid = 'public.restore_c01_project(uuid, uuid)'::regprocedure),
  'Dono de restore_c01_project tem BYPASSRLS'
);

select is(
  (select coalesce(string_agg(f.proname, ', '), '')
   from pg_proc f join pg_roles r on r.oid = f.proowner
   where f.oid in (
     'public.save_daily_report_draft(uuid,uuid,uuid,date,integer,public.daily_report_weather,public.daily_report_weather,boolean,boolean,jsonb,boolean,text,text,uuid,jsonb,text,text,text,text,text,jsonb,jsonb)'::regprocedure,
     'public.close_daily_report(uuid,integer)'::regprocedure,
     'public.add_daily_report_addendum(uuid,text,uuid)'::regprocedure
   ) and (not f.prosecdef or not r.rolbypassrls)),
  '',
  'RPCs do C-02 usam SECURITY DEFINER com BYPASSRLS'
);

select * from finish();
rollback;
