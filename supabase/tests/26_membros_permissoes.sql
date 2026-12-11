-- Membros e convites: permissão "lança progresso" da obra, "pode validar" no convite e nome no aceite.
begin;
select no_plan();
\ir _fixtures.inc

create temp table docs as
  select array_agg(id order by kind) filter (where kind in ('terms', 'privacy')) as tp from public.legal_documents;
grant select on docs to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values ('26000000-0000-7000-8000-000000000001', tests.org('A'), 'MP-A', 'Obra DEMONSTRATIVA MP', 'other', 'administration', 'in_progress', tests.uid('admin_a'));
insert into public.project_members (id, organization_id, project_id, profile_id, created_by)
values ('26000000-0000-7000-8000-000000000002', tests.org('A'), '26000000-0000-7000-8000-000000000001', tests.uid('col_a'), tests.uid('admin_a'));

create function tests.mp_flag(p_value boolean) returns int language sql as $$
  with u as (
    update public.project_members set can_update_services = p_value
    where id = '26000000-0000-7000-8000-000000000002' returning 1
  ) select count(*)::int from u
$$;
grant execute on function tests.mp_flag(boolean) to authenticated;

-- ---------------------------------------------------------------- can_update_services na obra
select tests.login('col_a');
select is(tests.mp_flag(true), 0, 'Colaborador não liga a própria permissão');
select tests.login('cli_a');
select is(tests.mp_flag(true), 0, 'Cliente não altera a permissão');
select tests.login('admin_b');
select is(tests.mp_flag(true), 0, 'Outra empresa não altera a permissão');
select tests.login('eng_a');
select is(tests.mp_flag(true), 1, 'Engenheiro liga a permissão');
select tests.login('admin_a');
select is(tests.mp_flag(false), 1, 'Administrador desliga a permissão');
select is(tests.mp_flag(true), 1, 'Administrador liga a permissão');
select tests.logout();
select ok((select can_update_services from public.project_members where id = '26000000-0000-7000-8000-000000000002'),
  'Permissão ficou ligada');

-- ---------------------------------------------------------------- convite com "pode validar"
select tests.login('admin_a');
create temp table inv_eng as select * from public.create_invitation(tests.org('A'), 'outsider@teste.local', 'engineer', 72, true);
select throws_ok($$ select * from public.create_invitation(tests.org('A'), 'x@teste.local', 'collaborator', 72, true) $$,
  '23514', null, 'Colaborador não recebe "pode validar" no convite');
select throws_ok($$ select * from public.create_invitation(tests.org('A'), 'x@teste.local', 'client', 72, true) $$,
  '23514', null, 'Cliente não recebe "pode validar" no convite');
create temp table inv_y as select * from public.create_invitation(tests.org('A'), 'y@teste.local', 'engineer');
select tests.logout();
-- authenticated não lê invitations; a conferência roda fora da sessão.
select is((select i.can_validate from inv_y join public.invitations i on i.id = inv_y.invitation_id), false,
  'Sem o argumento, o convite não concede validar');
select tests.login('admin_b');
create temp table inv_org_b as select * from public.create_invitation(tests.org('B'), 'outsider@teste.local', 'engineer');
select tests.logout();
grant select on inv_eng, inv_org_b to authenticated;

-- ---------------------------------------------------------------- nome completo no aceite
select tests.login('outsider');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs)) $$,
  '23514', 'Informe o nome completo (2 a 120 caracteres)', 'Perfil sem nome exige nome no aceite');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), 'A') $$,
  '23514', null, 'Nome com 1 caractere é recusado');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), '   ') $$,
  '23514', null, 'Nome em branco é recusado');
select throws_ok(format($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), %L) $$, repeat('x', 121)),
  '23514', null, 'Nome com mais de 120 caracteres é recusado');
select is(public.accept_invitation((select token from inv_eng), (select tp from docs), '  Maria Souza DEMONSTRATIVO  '), tests.org('A'),
  'Convite aceito com nome');
select is((select full_name from public.profiles where id = tests.uid('outsider')), 'Maria Souza DEMONSTRATIVO',
  'Nome gravado sem espaços nas pontas');
select is((select can_validate from public.organization_members
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider')), true, 'Engenheiro convidado entra com "pode validar"');
select is(public.accept_invitation((select token from inv_org_b), (select tp from docs)), tests.org('B'),
  'Perfil com nome aceita convite sem informar nome');
select is((select full_name from public.profiles where id = tests.uid('outsider')), 'Maria Souza DEMONSTRATIVO',
  'Aceite sem nome preserva o nome do perfil');
select tests.logout();

select * from finish();
rollback;
