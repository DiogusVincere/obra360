-- Regressão dos achados da revisão de segurança do módulo 1 (B1, B2, I2, I5, I6, I7, flags, TRUNCATE).
begin;
select plan(14);
\ir _fixtures.inc

create temp table docs as
  select array_agg(id order by kind) filter (where kind in ('terms', 'privacy', 'dpa')) as all3,
         array_agg(id order by kind) filter (where kind in ('terms', 'privacy')) as tp
  from public.legal_documents;
grant select on docs to anon, authenticated;

-- ---------------------------------------------------------------- B1: identidade verificada
insert into auth.users (id, email, aud, role) values
  ('00000000-0000-7000-8000-0000000000e1', 'naoconfirmado@teste.local', 'authenticated', 'authenticated');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-7000-8000-0000000000e1', 'role', 'authenticated', 'email', 'naoconfirmado@teste.local')::text, true);
select set_config('role', 'authenticated', true);
select throws_ok($$ select public.create_organization('X', (select all3 from docs)) $$, '42501', null, 'E-mail não confirmado não cria organização');

select tests.login('admin_a');
create temp table inv_out as select * from public.create_invitation(tests.org('A'), 'outsider@teste.local', 'collaborator');
select tests.logout();
grant select on inv_out to authenticated;
-- JWT do outsider sem claim email: o vínculo vem de auth.users, não do token
select set_config('request.jwt.claims', json_build_object('sub', tests.uid('outsider'), 'role', 'authenticated')::text, true);
select set_config('role', 'authenticated', true);
select lives_ok($$ select public.accept_invitation((select token from inv_out), (select tp from docs), 'Nome DEMONSTRATIVO') $$, 'Sem claim email, o e-mail confirmado de auth.users é usado');
select tests.logout();
select set_config('request.jwt.claims', json_build_object('sub', tests.uid('outsider'), 'role', 'authenticated', 'is_anonymous', true)::text, true);
select set_config('role', 'authenticated', true);
select throws_ok($$ select public.create_organization('Anon', (select all3 from docs)) $$, '42501', null, 'Sessão anônima não cria organização');

-- ---------------------------------------------------------------- B2: quem convidou perdeu a permissão
select tests.logout();
update public.organization_members set can_manage_users = true where profile_id = tests.uid('eng_a');
select tests.login('eng_a');
create temp table inv_eng as select * from public.create_invitation(tests.org('A'), 'admin_b@teste.local', 'engineer');
select tests.logout();
grant select on inv_eng to authenticated;
update public.organization_members set can_manage_users = false where profile_id = tests.uid('eng_a');
select tests.login('admin_b');
select throws_ok($$ select public.accept_invitation((select token from inv_eng), (select tp from docs), 'Nome DEMONSTRATIVO') $$, '23514', null, 'Convite cujo criador perdeu a permissão é inválido');

-- ---------------------------------------------------------------- I6: suspenso não volta por convite
select tests.logout();
update public.organization_members set status = 'suspended' where profile_id = tests.uid('col_a');
select tests.login('admin_a');
create temp table inv_susp as select * from public.create_invitation(tests.org('A'), 'col_a@teste.local', 'collaborator');
select tests.logout();
grant select on inv_susp to authenticated;
select tests.login('col_a');
select throws_ok($$ select public.accept_invitation((select token from inv_susp), (select tp from docs), 'Nome DEMONSTRATIVO') $$, '42501', null, 'Membro suspenso não se reativa por convite');

-- ---------------------------------------------------------------- I5: GUC antigo não abre bypass
select tests.logout();
update public.organization_members set status = 'active' where profile_id = tests.uid('col_a');
select tests.login('admin_a');
select set_config('app.trusted_member_change', 'on', true);
select throws_ok(format($$ update public.organization_members set role = 'engineer' where profile_id = %L $$, tests.uid('admin_a')),
                 '42501', null, 'set_config não desliga a trava de autoalteração');
select throws_ok($$ insert into app.trusted_transactions (txid, reason) values (txid_current(), 'x') $$, '42501', null, 'Ninguém marca transação como confiável');

-- ---------------------------------------------------------------- I2: colunas de controle não editáveis
select throws_ok(format($$ update public.organizations set created_by = %L where id = %L $$, tests.uid('outsider'), tests.org('A')),
                 '42501', null, 'Admin não altera created_by da organização');
select throws_ok(format($$ update public.organization_members set created_by = %L where profile_id = %L $$, tests.uid('outsider'), tests.uid('eng_a')),
                 '42501', null, 'Gestor não forja created_by de membro');
select lives_ok(format($$ update public.organizations set name = 'Construtora A2 (DEMONSTRATIVO)' where id = %L $$, tests.org('A')),
                'Admin ainda altera colunas permitidas');

-- ---------------------------------------------------------------- flags resetadas ao rebaixar
select tests.logout();
update public.organization_members set can_manage_users = true where profile_id = tests.uid('eng_a');
select tests.login('admin_a');
update public.organization_members set role = 'collaborator' where profile_id = tests.uid('eng_a');
select tests.logout();
select is((select can_manage_users from public.organization_members where profile_id = tests.uid('eng_a')), false,
          'Rebaixar para colaborador remove gerenciar usuários');

-- ---------------------------------------------------------------- I7: ledger sem entradas órfãs
select is((select count(*)::int from public.integrity_ledger l
           where not exists (select 1 from public.terms_acceptances t where t.id = l.entity_id)), 0,
          'Toda entrada do ledger corresponde a um aceite gravado');

-- ---------------------------------------------------------------- TRUNCATE
select throws_ok($$ truncate public.audit_logs $$, '42501', null, 'TRUNCATE de auditoria bloqueado');
select throws_ok($$ truncate public.terms_acceptances cascade $$, '42501', null, 'TRUNCATE de aceites bloqueado');

select * from finish();
rollback;
