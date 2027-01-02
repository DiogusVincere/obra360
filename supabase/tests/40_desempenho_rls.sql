-- Desempenho das políticas de RLS: auth.uid() dentro de (select ...) nas doze políticas, sem mudar quem acessa o quê.
begin;
select plan(7);
\ir _fixtures.inc

select is(
  (select coalesce(string_agg(p.tablename || '.' || p.policyname, ', ' order by p.tablename, p.policyname), '')
   from pg_policies p
   where p.schemaname = 'public'
     and (p.tablename, p.policyname) in (
       ('profiles', 'profiles_select'), ('profiles', 'profiles_update'), ('terms_acceptances', 'terms_select'),
       ('organization_members', 'members_select'), ('clients', 'clients_insert'), ('documents', 'documents_insert'),
       ('project_clients', 'project_clients_insert'), ('project_members', 'project_members_insert'),
       ('projects', 'projects_insert'), ('technical_responsibilities', 'technical_responsibilities_insert'),
       ('project_updates', 'project_updates_insert'), ('wbs_nodes', 'wbs_nodes_insert'))
     and regexp_count(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''), 'auth\.uid\(\)')
       <> regexp_count(coalesce(p.qual, '') || ' ' || coalesce(p.with_check, ''), 'SELECT auth\.uid\(\) AS uid')),
  '', 'Nenhuma das doze políticas chama auth.uid() fora de (select ...)');

select tests.login('admin_a');
select lives_ok($$ insert into public.clients (organization_id, name, person_type)
  values (tests.org('A'), 'Cliente DEMONSTRATIVO', 'PF') $$, 'Gestor continua criando cliente da própria empresa');
select tests.login('col_a');
select throws_ok($$ insert into public.clients (organization_id, name, person_type)
  values (tests.org('A'), 'Cliente X DEMONSTRATIVO', 'PF') $$, '42501', null, 'Colaborador continua sem criar cliente');
with u as (update public.profiles set full_name = 'Outro nome' where id = tests.uid('admin_a') returning 1)
  select is((select count(*)::int from u), 0, 'Ninguém edita o perfil de outra pessoa');
with u as (update public.profiles set full_name = 'Meu nome' where id = tests.uid('col_a') returning 1)
  select is((select count(*)::int from u), 1, 'Cada pessoa continua editando o próprio perfil');
select tests.login('cli_a');
select is((select count(*)::int from public.organization_members), 1,
  'Cliente só enxerga o próprio vínculo na lista de membros');
select tests.logout();

select * from finish();
rollback;
