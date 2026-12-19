-- Membros e convites: permissão "lança progresso" da obra, "pode validar" no convite e nome no aceite.
begin;
select plan(47);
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
update public.organization_members set can_manage_users = true, can_validate = false
where organization_id = tests.org('A') and profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select throws_ok($$ select * from public.create_invitation(tests.org('A'), 'x@teste.local', 'engineer', 72, true) $$,
  '42501', 'Você não pode conceder validação de serviços', 'Engenheiro sem permissão de validar não pode concedê-la');
select tests.logout();
update public.organization_members set can_validate = true
where organization_id = tests.org('A') and profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select lives_ok($$ select * from public.create_invitation(tests.org('A'), 'x@teste.local', 'engineer', 72, true) $$,
  'Engenheiro com permissão de validar pode concedê-la');
select tests.logout();

update public.organizations set suspended_at = now() where id = tests.org('A');
select tests.login('admin_a');
select throws_ok($$ select * from public.create_invitation(tests.org('A'), 'x@teste.local', 'engineer') $$,
  '42501', 'Sem permissão para convidar', 'Organização suspensa não cria convite');
select tests.logout();
update public.organizations set suspended_at = null where id = tests.org('A');

update public.organization_members set can_validate = false
where organization_id = tests.org('A') and profile_id = tests.uid('admin_a');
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
select throws_ok($$ select * from public.create_invitation(tests.org('A'), 'x@teste.local', 'engineer') $$,
  '42501', 'Sem permissão para convidar', 'Administrador da organização B não convida na A');
create temp table inv_org_b as select * from public.create_invitation(tests.org('B'), 'outsider@teste.local', 'engineer');
select tests.logout();
grant select on inv_eng, inv_org_b to authenticated;

-- ---------------------------------------------------------------- nome completo no aceite
select tests.login('col_a');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs)) $$,
  '42501', 'Este convite foi enviado para outro e-mail', 'Outro e-mail não aceita o convite');
select tests.logout();

select tests.login('outsider');
select throws_ok($$ select public.accept_invitation('token-invalido', (select tp from docs)) $$,
  '23514', 'Convite inválido, expirado ou já utilizado', 'Token inválido é rejeitado antes de validar o nome');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs)) $$,
  '23514', 'Informe o nome completo (2 a 120 caracteres)', 'Perfil sem nome exige nome no aceite');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), 'A') $$,
  '23514', null, 'Nome com 1 caractere é recusado');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), '   ') $$,
  '23514', null, 'Nome em branco é recusado');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), U&'\0009\00A0') $$,
  '23514', 'Informe o nome completo (2 a 120 caracteres)', 'Nome só com tabulação e NBSP é recusado');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), '--') $$,
  '23514', 'Informe o nome completo (2 a 120 caracteres)', 'Nome sem letras é recusado no servidor');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), '12 34') $$,
  '23514', 'Informe o nome completo (2 a 120 caracteres)', 'Nome só com números é recusado no servidor');
select throws_ok(format($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), %L) $$, repeat('x', 121)),
  '23514', null, 'Nome com mais de 120 caracteres é recusado');
select is(public.accept_invitation((select token from inv_eng), (select tp from docs),
  U&'\00A0\2003Ma\0001ria  \0009Souza\202FDEMONSTRATIVO\00A0'), tests.org('A'),
  'Convite aceito com nome');
select is((select full_name from public.profiles where id = tests.uid('outsider')), 'Maria Souza DEMONSTRATIVO',
  'Nome gravado sem caracteres de controle, com espaços normalizados');
select is((select can_validate from public.organization_members
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider')), true, 'Engenheiro convidado entra com "pode validar"');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs)) $$,
  '23514', 'Convite inválido, expirado ou já utilizado', 'Token já utilizado não pode ser aceito novamente');
select is(public.accept_invitation((select token from inv_org_b), (select tp from docs), 'A'), tests.org('B'),
  'Perfil com nome aceita convite em outra empresa mesmo com nome fornecido inválido');
select is((select full_name from public.profiles where id = tests.uid('outsider')), 'Maria Souza DEMONSTRATIVO',
  'Aceite em outra empresa preserva o nome do perfil');
select tests.logout();

update public.organization_members set status = 'suspended'
where organization_id = tests.org('A') and profile_id = tests.uid('outsider');
select tests.login('admin_a');
create temp table inv_suspended as
  select * from public.create_invitation(tests.org('A'), 'outsider@teste.local', 'engineer');
select tests.logout();
grant select on inv_suspended to authenticated;
select tests.login('outsider');
select throws_ok($$ select public.accept_invitation((select token from inv_suspended), (select tp from docs)) $$,
  '42501', 'Seu acesso a esta organização está suspenso. Fale com o administrador.',
  'Membro suspenso não aceita novo convite');
select tests.logout();
select is((select status::text from public.organization_members
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider')), 'suspended',
  'Vínculo continua suspenso após a tentativa');
select is((select i.used_at from inv_suspended join public.invitations i on i.id = inv_suspended.invitation_id),
  null::timestamptz, 'Tentativa do membro suspenso não consome o convite');

-- ---------------------------------------------------------------- reativação de suspenso (só administrador)
select tests.login('eng_a');
select throws_ok($$ update public.organization_members set status = 'active'
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider') $$,
  '42501', 'Somente administradores reativam um membro suspenso ou removido', 'Engenheiro gestor não reativa membro suspenso');
select tests.login('admin_a');
select lives_ok($$ update public.organization_members set status = 'active'
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider') $$,
  'Administrador reativa membro suspenso');
select tests.logout();
select is((select status::text from public.organization_members
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider')), 'active', 'Membro ficou ativo');

-- ---------------------------------------------------------------- UPDATE direto de can_validate
update public.organization_members set can_validate = false
where organization_id = tests.org('A') and profile_id in (tests.uid('outsider'), tests.uid('eng_a'));
select tests.login('eng_a');
select throws_ok($$ update public.organization_members set can_validate = true
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider') $$,
  '42501', 'Você não pode conceder validação de serviços', 'Engenheiro gestor sem can_validate não liga can_validate de outro');
select tests.logout();
update public.organization_members set can_validate = true
where organization_id = tests.org('A') and profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select lives_ok($$ update public.organization_members set can_validate = true
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider') $$,
  'Engenheiro gestor com can_validate liga can_validate de outro engenheiro');
select tests.login('admin_a');
select throws_ok($$ update public.organization_members set can_validate = true
  where organization_id = tests.org('A') and profile_id = tests.uid('col_a') $$,
  '23514', 'Só administrador ou engenheiro pode validar serviços', 'Colaborador nunca tem can_validate');
select throws_ok($$ update public.organization_members set can_validate = true
  where organization_id = tests.org('A') and profile_id = tests.uid('cli_a') $$,
  '23514', 'Só administrador ou engenheiro pode validar serviços', 'Cliente nunca tem can_validate');
select tests.logout();
update public.organization_members set can_validate = false
where organization_id = tests.org('A') and profile_id = tests.uid('outsider');
select tests.login('admin_a');
select lives_ok($$ update public.organization_members set can_validate = true
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider') $$,
  'Administrador liga can_validate de engenheiro');
select tests.logout();
select is((select can_validate from public.organization_members
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider')), true, 'can_validate do engenheiro ficou ligado');

-- ---------------------------------------------------------------- aceite revalida o emissor do convite com "pode validar"
delete from public.organization_members where organization_id = tests.org('A') and profile_id = tests.uid('outsider');
select tests.login('eng_a');
create temp table inv_rev as select * from public.create_invitation(tests.org('A'), 'outsider@teste.local', 'engineer', 72, true);
select tests.logout();
grant select on inv_rev to authenticated;
update public.organization_members set can_validate = false
where organization_id = tests.org('A') and profile_id = tests.uid('eng_a');
select tests.login('outsider');
select throws_ok($$ select public.accept_invitation((select token from inv_rev), (select tp from docs)) $$,
  '42501', 'Este convite não pode mais conceder validação de serviços. Peça um novo convite.',
  'Emissor que perdeu can_validate não concede a flag no aceite');
select tests.logout();
select is((select count(*)::int from public.organization_members
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider')), 0, 'Aceite recusado não cria vínculo');

-- ---------------------------------------------------------------- dois convites: o segundo não sobrescreve vínculo ativo
select tests.login('admin_a');
create temp table inv_one as select * from public.create_invitation(tests.org('A'), 'outsider@teste.local', 'engineer', 72, true);
select tests.logout();
grant select on inv_one to authenticated;
insert into public.invitations (organization_id, email, role, token_hash, expires_at, created_by)
values (tests.org('A'), 'outsider@teste.local', 'collaborator', app.token_hash('token-segundo-convite'),
  now() + interval '1 day', tests.uid('admin_a'));
select tests.login('outsider');
select lives_ok($$ select public.accept_invitation((select token from inv_one), (select tp from docs)) $$,
  'Primeiro convite (engenheiro com validar) é aceito pelo administrador emissor');
select throws_ok($$ select public.accept_invitation('token-segundo-convite', (select tp from docs)) $$,
  '23505', 'Você já participa desta organização', 'Segundo convite não sobrescreve vínculo ativo');
select tests.logout();
select is((select role::text from public.organization_members
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider')), 'engineer', 'Papel do vínculo ativo preservado');
select is((select can_validate from public.organization_members
  where organization_id = tests.org('A') and profile_id = tests.uid('outsider')), true, 'Flag do vínculo ativo preservada');

select * from finish();
rollback;
