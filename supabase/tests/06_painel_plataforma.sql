-- Painel da plataforma (ADR-0009): acesso só para administradores da plataforma, sem leitura de dados de negócio,
-- suspensão de empresa, avisos e publicação de documentos legais.
begin;
select plan(41);
\ir _fixtures.inc

insert into auth.users (id, email, aud, role, email_confirmed_at)
values ('00000000-0000-7000-8000-0000000000d0', 'plataforma@teste.local', 'authenticated', 'authenticated', now());
insert into app.platform_admins (profile_id, note) values ('00000000-0000-7000-8000-0000000000d0', 'teste');

create or replace function tests.login_plat() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-7000-8000-0000000000d0', 'role', 'authenticated', 'email', 'plataforma@teste.local',
    'aal', 'aal2')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant execute on function tests.login_plat() to authenticated;
-- O mesmo administrador sem o segundo fator.
create or replace function tests.login_plat_aal1() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', json_build_object(
    'sub', '00000000-0000-7000-8000-0000000000d0', 'role', 'authenticated', 'aal', 'aal1')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
grant execute on function tests.login_plat_aal1() to authenticated;
create temp table anuncio (id uuid);
grant select, insert on anuncio to authenticated;
create temp table conv (invitation_id uuid, token text, expires_at timestamptz);
grant select, insert on conv to anon, authenticated;
create temp table docs as
  select array_agg(id order by kind) filter (where kind in ('terms', 'privacy')) as tp from public.legal_documents;
grant select on docs to authenticated;

-- ---------------------------------------------------------------- anon e empresa ativa
select tests.login_anon();
select throws_ok($$ select public.platform_overview() $$, '42501', null, 'anon não executa platform_*');
select tests.login('admin_a');
select throws_ok(format($$ update public.organizations set suspended_at = now() where id = %L $$, tests.org('A')), '42501', null,
                 'Admin de empresa ativa não mexe na própria suspensão (grant por coluna)');
insert into conv select * from public.create_invitation(tests.org('A'), 'outsider@teste.local', 'collaborator');

-- ---------------------------------------------------------------- quem não é da plataforma não entra
select tests.login('admin_a');
select is(public.platform_is_admin(), false, 'Admin de empresa não é admin da plataforma');
select throws_ok($$ select public.platform_overview() $$, '42501', null, 'Visão geral negada a não-admin');
select throws_ok($$ select * from public.platform_organizations() $$, '42501', null, 'Lista de empresas negada a não-admin');
select throws_ok(format($$ select public.platform_set_suspension(%L, true, 'x') $$, tests.org('B')), '42501', null, 'Suspensão negada a não-admin');
select throws_ok($$ select public.platform_create_announcement('Aviso', 'Texto do aviso') $$, '42501', null, 'Aviso negado a não-admin');
select throws_ok($$ select public.platform_publish_legal_document('terms', '9.0', repeat('x', 30)) $$, '42501', null, 'Publicar termos negado a não-admin');
select throws_ok(format($$ insert into app.platform_admins (profile_id) values (%L) $$, tests.uid('admin_a')), '42501', null,
                 'Ninguém se promove a admin da plataforma');

-- ---------------------------------------------------------------- administrador sem segundo fator (aal1): nada é liberado
select tests.login_plat_aal1();
select is(public.platform_is_admin(), true, 'Em aal1 o app sabe que a pessoa é administradora, para pedir o código');
select throws_ok($$ select public.platform_overview() $$, '42501', null, 'aal1: visão geral negada');
select throws_ok($$ select * from public.platform_organizations() $$, '42501', null, 'aal1: lista de empresas negada');
select throws_ok(format($$ select public.platform_set_suspension(%L, true, 'x') $$, tests.org('B')), '42501', null, 'aal1: suspensão negada');
select throws_ok($$ select public.platform_create_announcement('Aviso', 'Texto do aviso') $$, '42501', null, 'aal1: aviso negado');
select throws_ok($$ select public.platform_publish_legal_document('terms', '9.0', repeat('x', 30)) $$, '42501', null, 'aal1: publicar termos negado');

-- ---------------------------------------------------------------- admin da plataforma: agregados, sem dados de negócio
select tests.login_plat();
select is(public.platform_is_admin(), true, 'Admin da plataforma reconhecido');
select ok((public.platform_overview() ->> 'organizations')::int >= 2, 'Visão geral conta as empresas');
select is((select (engineers, clients, admins)::text from public.platform_organizations() where id = tests.org('A')),
          '(1,1,1)', 'Contagem por papel da empresa A');
select is((select array_to_string(p.proargnames, ',') from pg_proc p where p.proname = 'platform_organizations'),
          'id,name,created_at,suspended_at,suspended_reason,admins,engineers,collaborators,clients,members_suspended,invitations_open,last_sign_in_at,last_activity_at',
          'platform_organizations devolve só as colunas agregadas previstas');
select is((select count(*)::int from public.invitations) + (select count(*)::int from public.audit_logs)
          + (select count(*)::int from public.terms_acceptances) + (select count(*)::int from public.integrity_ledger), 0,
          'Admin da plataforma não lê convites, auditoria, aceites nem ledger');
select is((select count(*)::int from public.organization_members), 0, 'Admin da plataforma não lê membros');
select is((select count(*)::int from public.profiles where id <> '00000000-0000-7000-8000-0000000000d0'), 0, 'Admin da plataforma não lê perfis alheios');
select is((select count(*)::int from public.organizations), 0, 'Admin da plataforma não lê empresas pela tabela');

-- ---------------------------------------------------------------- suspensão
select throws_ok(format($$ select public.platform_set_suspension(%L, true, '  ') $$, tests.org('A')), '23514', null, 'Suspender exige motivo');
select lives_ok(format($$ select public.platform_set_suspension(%L, true, 'Teste de suspensão (DEMONSTRATIVO)') $$, tests.org('A')),
                'Admin da plataforma suspende empresa');
select tests.login('admin_a');
select is((select count(*)::int from public.organizations where id = tests.org('A')), 0, 'Empresa suspensa some para os membros');
select ok(not app.has_role(tests.org('A'), array['admin']::public.member_role[]), 'Admin da empresa suspensa perde o papel');
select throws_ok(format($$ update public.organizations set suspended_at = null where id = %L $$, tests.org('A')), '42501', null,
                 'Empresa não remove a própria suspensão');
select throws_ok($$ select public.create_invitation(tests.org('A'), 'novo@teste.local', 'collaborator') $$, '42501', null,
                 'Empresa suspensa não convida');
select tests.login('cli_a');
select is((select count(*)::int from public.organizations), 0, 'Cliente da empresa suspensa perde o acesso');
select tests.login('outsider');
select throws_ok($$ select public.accept_invitation((select token from conv), (select tp from docs), 'Nome DEMONSTRATIVO') $$, '23514', null,
                 'Convite emitido antes da suspensão não pode ser aceito');
select tests.login_anon();
select is((select (organization_name is null and status = 'unavailable') from public.get_invitation((select token from conv))), true,
          'Link de convite de empresa suspensa não revela o nome');
select tests.login('admin_b');
select is((select count(*)::int from public.organizations where id = tests.org('B')), 1, 'Outra empresa segue normal');
select tests.logout();
select ok(exists (
  select 1 from public.audit_logs l
  where l.table_name = 'organizations' and l.organization_id = tests.org('A') and l.action = 'UPDATE'
    and l.actor_id = '00000000-0000-7000-8000-0000000000d0' and l.new_data ->> 'suspended_at' is not null
), 'Suspensão auditada com autor, visível na auditoria da empresa');
select tests.login_plat();
select lives_ok(format($$ select public.platform_set_suspension(%L, false) $$, tests.org('A')), 'Admin da plataforma reativa empresa');
select tests.login('admin_a');
select is((select count(*)::int from public.organizations where id = tests.org('A')), 1, 'Empresa reativada volta a aparecer');

-- ---------------------------------------------------------------- avisos
select tests.login_plat();
insert into anuncio select public.platform_create_announcement('Manutenção programada', 'Sistema fora do ar por 10 minutos (DEMONSTRATIVO).', 'warning');
select tests.login('eng_a');
select is((select count(*)::int from public.platform_announcements), 1, 'Aviso ativo aparece para usuários');
select throws_ok($$ insert into public.platform_announcements (title, body) values ('x x x', 'y y y') $$, '42501', null, 'Usuário não publica aviso');
select tests.login_plat();
select public.platform_archive_announcement((select id from anuncio));
select tests.login('eng_a');
select is((select count(*)::int from public.platform_announcements), 0, 'Aviso arquivado some');

-- ---------------------------------------------------------------- documentos legais
select tests.login_plat();
select lives_ok($$ select public.platform_publish_legal_document('terms', '9.9-teste', 'Termos de uso versão de teste (DEMONSTRATIVO).') $$,
                'Admin da plataforma publica nova versão');
select throws_ok($$ select public.platform_publish_legal_document('terms', '9.9-teste', 'Termos de uso versão de teste (DEMONSTRATIVO).') $$,
                 '23505', null, 'Versão repetida é recusada');

select * from finish();
rollback;
