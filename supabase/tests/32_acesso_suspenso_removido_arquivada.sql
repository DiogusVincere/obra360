-- Suspensão só sai por administrador; quem volta por convite depois de removido começa sem acesso antigo;
-- empresa arquivada some do portal do cliente.
begin;
select plan(27);
\ir _fixtures.inc

create temp table docs as
  select array_agg(id order by kind) filter (where kind in ('terms', 'privacy')) as tp from public.legal_documents;
create temp table invite (who text primary key, token text);
grant select on docs to authenticated;
grant select, insert on invite to authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
select ('32000000-0000-7000-8000-00000000000' || n)::uuid, tests.org('A'), 'AC-' || n, 'Obra DEMONSTRATIVA ' || n,
  'other', 'administration', 'in_progress', tests.uid('admin_a')
from unnest(array[1, 2]) n;
insert into public.clients (id, organization_id, name, email, person_type, profile_id, created_by) values
  ('32000000-0000-7000-8000-000000000011', tests.org('A'), 'Cliente antigo DEMONSTRATIVO', 'cli_a@teste.local', 'PF', tests.uid('cli_a'), tests.uid('admin_a')),
  ('32000000-0000-7000-8000-000000000012', tests.org('A'), 'Cliente do convite DEMONSTRATIVO', 'cli_a@teste.local', 'PF', null, tests.uid('admin_a')),
  ('32000000-0000-7000-8000-000000000013', tests.org('A'), 'Cliente novo DEMONSTRATIVO', 'outsider@teste.local', 'PF', null, tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
select tests.org('A'), ('32000000-0000-7000-8000-00000000000' || p)::uuid,
  ('32000000-0000-7000-8000-0000000000' || c)::uuid, tests.uid('admin_a')
from (values (1, 11), (2, 12), (2, 13)) v(p, c);
insert into public.project_members (organization_id, project_id, profile_id, created_by)
values (tests.org('A'), '32000000-0000-7000-8000-000000000001', tests.uid('col_a'), tests.uid('admin_a'));

create function tests.ac_status(p_who text, p_status public.member_status) returns int language sql as $$
  with u as (
    update public.organization_members set status = p_status
    where organization_id = tests.org('A') and profile_id = tests.uid(p_who) returning 1
  ) select count(*)::int from u
$$;
create function tests.ac_accept(p_who text) returns uuid language sql as $$
  select public.accept_invitation((select token from invite where who = p_who), (select tp from docs), 'Pessoa Demonstrativa')
$$;
-- A função não tem grant para o app (as políticas e RPCs a usam): o auxiliar roda como dono, com o usuário do login.
create function tests.ac_reads(p_project int) returns boolean language sql security definer as $$
  select app.can_read_project_client(tests.org('A'), ('32000000-0000-7000-8000-00000000000' || p_project)::uuid)
$$;
create function tests.ac_active_projects() returns bigint language sql as $$
  select count(*) from public.project_members
  where organization_id = tests.org('A') and profile_id = tests.uid('col_a') and archived_at is null
$$;
grant execute on function tests.ac_status(text, public.member_status), tests.ac_accept(text), tests.ac_reads(int),
  tests.ac_active_projects() to authenticated;

-- ---------------------------------------------------------------- suspensão
update public.organization_members set can_manage_users = true
where organization_id = tests.org('A') and profile_id = tests.uid('eng_a');
update public.organization_members set status = 'suspended'
where organization_id = tests.org('A') and profile_id = tests.uid('col_a');

select tests.login('eng_a');
select throws_ok($$ select tests.ac_status('col_a', 'active') $$, '42501', null, 'Gestor não reativa suspenso');
select throws_ok($$ select tests.ac_status('col_a', 'revoked') $$, '42501', null, 'Gestor não remove suspenso');
select tests.login('admin_a');
select is(tests.ac_status('col_a', 'active'), 1, 'Administrador reativa suspenso');
select is(tests.ac_active_projects(), 1::bigint, 'Reativação pelo administrador mantém as obras');
select tests.login('eng_a');
select is(tests.ac_status('col_a', 'revoked'), 1, 'Gestor continua removendo membro ativo');
select tests.logout();
update public.organization_members set status = 'suspended'
where organization_id = tests.org('A') and profile_id = tests.uid('col_a');
select tests.login('admin_a');
select is(tests.ac_status('col_a', 'revoked'), 1, 'Administrador remove suspenso');

-- ---------------------------------------------------------------- removido: direto, só o administrador
select tests.login('eng_a');
select throws_ok($$ select tests.ac_status('col_a', 'active') $$, '42501', null, 'Gestor não reativa removido');
select throws_ok($$ select tests.ac_status('col_a', 'suspended') $$, '42501', null, 'Gestor não muda removido para suspenso');
select tests.login('admin_a');
select is(tests.ac_status('col_a', 'active'), 1, 'Administrador reativa removido');
select is(tests.ac_status('col_a', 'revoked'), 1, 'Administrador remove de novo');

-- ---------------------------------------------------------------- volta por convite do engenheiro: colaborador
select tests.logout();
insert into public.clients (id, organization_id, name, email, person_type, profile_id, created_by) values
  ('32000000-0000-7000-8000-000000000014', tests.org('A'), 'Vínculo antigo DEMONSTRATIVO', 'col_a@teste.local', 'PF', tests.uid('col_a'), tests.uid('admin_a'));
select tests.login('eng_a');
insert into invite select 'col_a', token from public.create_invitation(tests.org('A'), 'col_a@teste.local', 'collaborator');
select tests.login('col_a');
select lives_ok($$ select tests.ac_accept('col_a') $$, 'Removido volta pelo convite do engenheiro');
select tests.logout();
select is(tests.ac_active_projects(), 0::bigint, 'Volta sem obra nenhuma');
select is((select profile_id from public.clients where id = '32000000-0000-7000-8000-000000000014'), null::uuid,
  'Volta sem o vínculo de cliente antigo');

-- ---------------------------------------------------------------- pessoa nova
select tests.login('admin_a');
insert into invite select 'admin_b', token from public.create_invitation(tests.org('A'), 'admin_b@teste.local', 'collaborator');
select tests.login('admin_b');
select lives_ok($$ select tests.ac_accept('admin_b') $$, 'Convite de pessoa nova segue igual');

-- ---------------------------------------------------------------- cliente novo pelo convite de cliente
select tests.login('admin_a');
insert into invite select 'outsider', token from public.create_client_invitation(tests.org('A'), '32000000-0000-7000-8000-000000000013');
select tests.login('outsider');
select lives_ok($$ select tests.ac_accept('outsider') $$, 'Cliente novo entra');
select ok(tests.ac_reads(2), 'Cliente novo vê a obra dele');
select ok(not tests.ac_reads(1), 'Cliente novo não vê a outra obra');

-- ---------------------------------------------------------------- cliente removido volta por convite comum
select tests.login('cli_a');
select ok(tests.ac_reads(1), 'Antes da remoção o cliente vê a obra');
select tests.login('admin_a');
select is(tests.ac_status('cli_a', 'revoked'), 1, 'Cliente removido pela tela de equipe');
insert into invite select 'cli_a', token from public.create_invitation(tests.org('A'), 'cli_a@teste.local', 'client');
select tests.login('cli_a');
select lives_ok($$ select tests.ac_accept('cli_a') $$, 'Cliente volta por convite comum');
select ok(not tests.ac_reads(1), 'Volta sem a obra antiga');

-- ---------------------------------------------------------------- volta pelo convite de cliente: o vínculo novo fica
select tests.logout();
update public.clients set profile_id = tests.uid('cli_a') where id = '32000000-0000-7000-8000-000000000011';
update public.organization_members set status = 'revoked'
where organization_id = tests.org('A') and profile_id = tests.uid('cli_a');
delete from invite where who = 'cli_a';
select tests.login('admin_a');
insert into invite select 'cli_a', token from public.create_client_invitation(tests.org('A'), '32000000-0000-7000-8000-000000000012');
select tests.login('cli_a');
select lives_ok($$ select tests.ac_accept('cli_a') $$, 'Cliente volta pelo convite de cliente');
select ok(tests.ac_reads(2), 'Vê a obra do convite novo');
select ok(not tests.ac_reads(1), 'Não vê a obra do cadastro antigo');

-- ---------------------------------------------------------------- empresa arquivada
select tests.logout();
update public.organizations set archived_at = now() where id = tests.org('A');
select tests.login('cli_a');
select ok(not tests.ac_reads(2), 'Empresa arquivada: cliente não lê a obra');
select tests.login('outsider');
select ok(not tests.ac_reads(2), 'Empresa arquivada: vale para todos os clientes');
select tests.logout();
update public.organizations set archived_at = null where id = tests.org('A');
select tests.login('cli_a');
select ok(tests.ac_reads(2), 'Empresa ativa: cliente volta a ler');

select * from finish();
rollback;
