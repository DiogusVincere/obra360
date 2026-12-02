-- Fixtures padrão de isolamento (plano de testes, etapa 6 §2). Incluído com \ir em cada arquivo de teste.
-- Tudo roda dentro da transação do arquivo e é desfeito no rollback final.
--
-- Org A: admin_a (admin), eng_a (engineer), col_a (collaborator), cli_a (client)
-- Org B: admin_b (admin)
-- outsider: autenticado sem organização

create schema if not exists tests;
grant usage on schema tests to anon, authenticated;

create or replace function tests.uid(p_name text) returns uuid language sql immutable as $$
  select (case p_name
    when 'admin_a'  then '00000000-0000-7000-8000-00000000000a'
    when 'eng_a'    then '00000000-0000-7000-8000-00000000000b'
    when 'col_a'    then '00000000-0000-7000-8000-00000000000c'
    when 'cli_a'    then '00000000-0000-7000-8000-00000000000d'
    when 'admin_b'  then '00000000-0000-7000-8000-0000000000b1'
    when 'outsider' then '00000000-0000-7000-8000-0000000000ff'
  end)::uuid
$$;

create or replace function tests.org(p_name text) returns uuid language sql immutable as $$
  select (case p_name
    when 'A' then '00000000-0000-7000-8000-0000000000a0'
    when 'B' then '00000000-0000-7000-8000-0000000000b0'
  end)::uuid
$$;

-- Executa como usuário autenticado (RLS ativa)
create or replace function tests.login(p_name text) returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', json_build_object(
    'sub', tests.uid(p_name), 'role', 'authenticated', 'email', p_name || '@teste.local')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;

create or replace function tests.login_anon() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  perform set_config('role', 'anon', true);
end $$;

create or replace function tests.logout() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', '', true);
  perform set_config('role', 'postgres', true);
end $$;

grant execute on all functions in schema tests to anon, authenticated;

insert into auth.users (id, email, aud, role, email_confirmed_at)
select tests.uid(n), n || '@teste.local', 'authenticated', 'authenticated', now()
from unnest(array['admin_a', 'eng_a', 'col_a', 'cli_a', 'admin_b', 'outsider']) as n;

insert into public.organizations (id, name, created_by) values
  (tests.org('A'), 'Construtora A (DEMONSTRATIVO)', tests.uid('admin_a')),
  (tests.org('B'), 'Construtora B (DEMONSTRATIVO)', tests.uid('admin_b'));

insert into public.organization_members (organization_id, profile_id, role, can_validate, can_publish, can_manage_users, created_by) values
  (tests.org('A'), tests.uid('admin_a'), 'admin',        true,  true,  true,  tests.uid('admin_a')),
  (tests.org('A'), tests.uid('eng_a'),   'engineer',     true,  true,  false, tests.uid('admin_a')),
  (tests.org('A'), tests.uid('col_a'),   'collaborator', false, false, false, tests.uid('admin_a')),
  (tests.org('A'), tests.uid('cli_a'),   'client',       false, false, false, tests.uid('admin_a')),
  (tests.org('B'), tests.uid('admin_b'), 'admin',        true,  true,  true,  tests.uid('admin_b'));
