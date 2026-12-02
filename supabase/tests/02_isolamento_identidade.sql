-- Matriz de isolamento (etapa 6 §2) para as tabelas do módulo 1.
begin;
select plan(27);
\ir _fixtures.inc

-- Dados auxiliares criados como admin de cada org
select tests.login('admin_a');
select ok((select count(*) from public.create_invitation(tests.org('A'), 'novo@teste.local', 'engineer')) = 1, 'admin A cria convite');
select tests.login('admin_b');
select ok((select count(*) from public.create_invitation(tests.org('B'), 'outro@teste.local', 'engineer')) = 1, 'admin B cria convite');

-- ---------------------------------------------------------------- organizations
select tests.login('admin_b');
select is((select count(*)::int from public.organizations where id = tests.org('A')), 0, 'Org B não lê organização A');
update public.organizations set name = 'invadida' where id = tests.org('A');
select tests.logout();
select is((select name from public.organizations where id = tests.org('A')), 'Construtora A (DEMONSTRATIVO)', 'Org B não altera organização A');

select tests.login('outsider');
select is((select count(*)::int from public.organizations), 0, 'Usuário sem organização não lê nenhuma');
select tests.login('cli_a');
select is((select count(*)::int from public.organizations), 1, 'Cliente lê apenas a própria organização');
select tests.login('eng_a');
update public.organizations set name = 'renomeada' where id = tests.org('A');
select tests.logout();
select is((select name from public.organizations where id = tests.org('A')), 'Construtora A (DEMONSTRATIVO)', 'Engenheiro não altera dados da organização');
select tests.login('eng_a');
select throws_ok($$ insert into public.organizations (name) values ('direta') $$, '42501', null, 'INSERT direto em organizations negado');

-- ---------------------------------------------------------------- organization_members
select tests.login('admin_b');
select is((select count(*)::int from public.organization_members where organization_id = tests.org('A')), 0, 'Org B não lê membros de A');
select tests.login('cli_a');
select is((select count(*)::int from public.organization_members), 1, 'Cliente vê só o próprio vínculo');
select tests.login('col_a');
select is((select count(*)::int from public.organization_members), 4, 'Colaborador vê a equipe da própria org');
select throws_ok(
  format($$ insert into public.organization_members (organization_id, profile_id, role) values (%L, %L, 'admin') $$, tests.org('A'), tests.uid('outsider')),
  '42501', null, 'INSERT direto em membros negado');
update public.organization_members set role = 'admin' where profile_id = tests.uid('col_a');
select tests.logout();
select is((select role::text from public.organization_members where profile_id = tests.uid('col_a')), 'collaborator', 'Colaborador não se promove');
select tests.login('admin_b');
update public.organization_members set status = 'revoked' where organization_id = tests.org('A');
select tests.logout();
select is((select count(*)::int from public.organization_members where organization_id = tests.org('A') and status = 'active'), 4, 'Org B não revoga membros de A');
select tests.login('admin_a');
select throws_ok(
  format($$ update public.organization_members set organization_id = %L where profile_id = %L $$, tests.org('B'), tests.uid('eng_a')),
  null, null, 'Não é possível mover membro para outra organização');

-- ---------------------------------------------------------------- profiles
select tests.login('admin_b');
select is((select count(*)::int from public.profiles where id in (tests.uid('admin_a'), tests.uid('eng_a'))), 0, 'Org B não lê perfis de A');
select tests.login('cli_a');
select is((select count(*)::int from public.profiles), 1, 'Cliente lê só o próprio perfil');
update public.profiles set full_name = 'hack' where id = tests.uid('eng_a');
select tests.logout();
select is((select full_name from public.profiles where id = tests.uid('eng_a')), '', 'Ninguém altera perfil alheio');

-- ---------------------------------------------------------------- invitations
select tests.login('admin_b');
select is((select count(*)::int from public.invitations where organization_id = tests.org('A')), 0, 'Org B não lê convites de A');
select tests.login('eng_a');
select is((select count(*)::int from public.invitations), 0, 'Engenheiro sem permissão de usuários não lê convites');
select tests.login('cli_a');
select is((select count(*)::int from public.invitations), 0, 'Cliente não lê convites');
select tests.login('admin_a');
select is((select count(*)::int from public.invitations), 1, 'Admin A lê apenas convites de A');
select throws_ok($$ select token_hash from public.invitations limit 0 $$ , null, null, 'token_hash nem é selecionável') ;

-- ---------------------------------------------------------------- audit_logs / ledger / termos
select tests.login('admin_b');
select is((select count(*)::int from public.audit_logs where organization_id = tests.org('A')), 0, 'Org B não lê auditoria de A');
select tests.login('eng_a');
select is((select count(*)::int from public.audit_logs), 0, 'Engenheiro não lê auditoria');
select throws_ok($$ insert into public.audit_logs (table_name, action) values ('x', 'INSERT') $$, '42501', null, 'Ninguém grava auditoria diretamente');

-- ---------------------------------------------------------------- anon
select tests.login_anon();
select is((select count(*)::int from public.legal_documents), 3, 'Anônimo lê documentos legais vigentes');

select * from finish();
rollback;
