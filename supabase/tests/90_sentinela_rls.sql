begin;
select plan(4);

select is(
  (select coalesce(string_agg(format('%I.%I', n.nspname, c.relname), ', ' order by c.relname), '')
   from pg_class c
   join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public' and c.relkind in ('r', 'p') and not c.relrowsecurity),
  '',
  'Toda tabela em public tem RLS habilitada'
);

-- Única concessão vigente: SELECT em public.legal_documents (migração m01_identidade).
-- As ACLs incluem privilégios por coluna e permitem verificar também a opção de concessão.
with public_tables as (
  select c.oid, c.relname, c.relowner, c.relacl
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'f')
), table_and_column_grants as (
  select t.relname, null::name as column_name, acl.grantee, acl.privilege_type, acl.is_grantable
  from public_tables t
  cross join lateral aclexplode(coalesce(t.relacl, acldefault('r', t.relowner))) acl
  union all
  select t.relname, a.attname, acl.grantee, acl.privilege_type, acl.is_grantable
  from public_tables t
  join pg_attribute a on a.attrelid = t.oid and a.attnum > 0 and not a.attisdropped
  cross join lateral aclexplode(a.attacl) acl
), unexpected_grants as (
  select distinct concat(
    format('public.%I', relname),
    case when column_name is not null then format('.%I', column_name) end,
    ' ', privilege_type,
    case when is_grantable then ' WITH GRANT OPTION' end
  ) as description
  from table_and_column_grants
  where case when grantee = 0 then true else pg_has_role('anon', grantee, 'USAGE') end
    and not (relname = 'legal_documents' and column_name is null
             and privilege_type = 'SELECT' and not is_grantable)
)
select is(
  (select coalesce(string_agg(description, ', ' order by description), '') from unexpected_grants),
  '',
  'anon só tem SELECT em public.legal_documents entre os privilégios de tabelas em public'
);

select is(
  (select coalesce(string_agg(signature, ', ' order by signature), '')
   from (
     select format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) as signature
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app') and p.prokind in ('f', 'w') and p.prosecdef
       and not exists (select 1 from unnest(p.proconfig) cfg where cfg like 'search_path=%')
   ) violations),
  '',
  'Toda função SECURITY DEFINER em public e app configura search_path'
);

select is(
  (select coalesce(string_agg(signature, ', ' order by signature), '')
   from (
     select format('%I.%I(%s)', n.nspname, p.proname, pg_get_function_identity_arguments(p.oid)) as signature
     from pg_proc p
     join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and p.prokind in ('f', 'w') and p.prosecdef
       and exists (
         select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) acl
         where acl.grantee = 0 and acl.privilege_type = 'EXECUTE'
       )
   ) violations),
  '',
  'Nenhuma função SECURITY DEFINER em public concede EXECUTE a PUBLIC'
);

select * from finish();
rollback;
