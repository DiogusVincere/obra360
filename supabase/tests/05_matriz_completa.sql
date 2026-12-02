-- Matriz complementar pedida na revisão cruzada G-03 (Gemini): documentos exatos, isolamento de aceites/ledger,
-- escrita direta negada, DELETE negado, guardas de membros, limpeza de flags, US-03 auditada e app.forbid_change_when.
begin;
select plan(33);
\ir _fixtures.inc

create temp table docs as
  select array_agg(id order by kind) filter (where kind in ('terms', 'privacy', 'dpa')) as all3,
         array_agg(id order by kind) filter (where kind in ('terms', 'privacy')) as tp
  from public.legal_documents;
grant select on docs to anon, authenticated;
create temp table orgc (id uuid);
grant select, insert on orgc to authenticated;

-- ---------------------------------------------------------------- documentos exatos (G-03 #4)
select tests.login('outsider');
select throws_ok($$ select public.create_organization('X', (select tp from docs)) $$, '23514', null, 'Faltando documento: rejeitado');
select throws_ok($$ select public.create_organization('X', (select all3 || all3[1] from docs)) $$, '23514', null, 'Documento repetido: rejeitado');
select throws_ok($$ select public.create_organization('X', (select all3 || '00000000-0000-7000-8000-000000000999'::uuid from docs)) $$,
                 '23514', null, 'Documento extra: rejeitado');

select tests.logout();
insert into public.legal_documents (kind, version, content, is_draft, published_at)
values ('terms', '0.2-teste', 'Termos v0.2 (DEMONSTRATIVO)', true, now() + interval '1 second');
create temp table docs2 as
  select array_agg(id) as all3 from (
    select distinct on (kind) id from public.legal_documents
    where kind in ('terms', 'privacy', 'dpa') order by kind, published_at desc, id desc) x;
grant select on docs2 to authenticated;

select tests.login('outsider');
select throws_ok($$ select public.create_organization('X', (select all3 from docs)) $$, '23514', null, 'Versão antiga dos termos: rejeitada');
select lives_ok($$ insert into orgc select public.create_organization('Construtora C (DEMONSTRATIVO)', (select all3 from docs2)) $$,
                'Versões vigentes exatas: aceito');
select is((select count(*)::int from public.terms_acceptances where organization_id = (select id from orgc)), 3,
          'Titular vê os 3 aceites da própria organização');
select ok((select bool_and(legal_document_id in (select unnest(all3) from docs2))
           from public.terms_acceptances where organization_id = (select id from orgc)),
          'Só as versões vigentes foram registradas');
select is((select count(*)::int from public.integrity_ledger where organization_id = (select id from orgc)), 3,
          'Admin da organização vê o ledger dela');

-- ---------------------------------------------------------------- isolamento de aceites e ledger
select tests.login('admin_a');
select is((select count(*)::int from public.terms_acceptances where organization_id = (select id from orgc)), 0,
          'Admin de outra empresa não vê aceites');
select is((select count(*)::int from public.integrity_ledger where organization_id = (select id from orgc)), 0,
          'Admin de outra empresa não vê o ledger');
select tests.login('eng_a');
select is((select count(*)::int from public.terms_acceptances), 0, 'Engenheiro não vê aceites alheios');
select is((select count(*)::int from public.integrity_ledger), 0, 'Não-admin não vê o ledger');

-- ---------------------------------------------------------------- escrita direta negada
select tests.login('outsider');
select throws_ok(format($$ insert into public.terms_acceptances (organization_id, profile_id, legal_document_id, content_hash, chain_hash)
                           values (%L, %L, %L, 'x', 'x') $$, (select id from orgc), tests.uid('outsider'), (select all3[1] from docs2)),
                 '42501', null, 'INSERT direto em terms_acceptances negado');
select throws_ok(format($$ insert into public.integrity_ledger (organization_id, seq, entity, entity_id, content_hash, prev_hash, chain_hash)
                           values (%L, 99, 'x', %L, 'x', 'x', 'x') $$, (select id from orgc), tests.uid('outsider')),
                 '42501', null, 'INSERT direto em integrity_ledger negado');
select throws_ok(format($$ insert into public.audit_logs (organization_id, table_name, action) values (%L, 'x', 'INSERT') $$, (select id from orgc)),
                 '42501', null, 'INSERT direto em audit_logs negado');

-- ---------------------------------------------------------------- DELETE negado (mesmo para admin)
select tests.login('admin_a');
select throws_ok(format($$ delete from public.organizations where id = %L $$, tests.org('A')), '42501', null, 'DELETE em organizations negado');
select throws_ok(format($$ delete from public.organization_members where profile_id = %L $$, tests.uid('cli_a')), '42501', null, 'DELETE em organization_members negado');
select throws_ok(format($$ delete from public.profiles where id = %L $$, tests.uid('admin_a')), '42501', null, 'DELETE em profiles negado');
select throws_ok($$ delete from public.invitations $$, '42501', null, 'DELETE em invitations negado');

-- ---------------------------------------------------------------- guardas: engenheiro gestor
select tests.logout();
update public.organization_members set can_manage_users = true where profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select throws_ok(format($$ update public.organization_members set status = 'suspended' where profile_id = %L $$, tests.uid('admin_a')),
                 '42501', null, 'Engenheiro gestor não altera administrador');
select throws_ok(format($$ update public.organization_members set can_manage_users = true where profile_id = %L $$, tests.uid('col_a')),
                 '42501', null, 'Engenheiro gestor não concede "gerenciar usuários"');
select lives_ok(format($$ update public.organization_members set can_publish = true where profile_id = %L $$, tests.uid('col_a')),
                'Engenheiro gestor ajusta permissões comuns');

-- ---------------------------------------------------------------- guardas: administradores
-- Nota: a trava "último administrador ativo" é defesa em profundidade; com um único admin, só ele poderia
-- rebaixar a si mesmo, e isso já é barrado pela regra de autoalteração.
select tests.login('admin_a');
select throws_ok(format($$ update public.organization_members set role = 'engineer' where profile_id = %L $$, tests.uid('admin_a')),
                 '42501', null, 'Único admin não se rebaixa');
select lives_ok(format($$ update public.organization_members set role = 'admin' where profile_id = %L $$, tests.uid('eng_a')),
                'Admin promove outro administrador');
select lives_ok(format($$ update public.organization_members set role = 'engineer' where profile_id = %L $$, tests.uid('eng_a')),
                'Com dois admins, um rebaixa o outro');

-- ---------------------------------------------------------------- limpeza de flags ao trocar papel (G-03 #2)
select tests.logout();
update public.organization_members set can_validate = true, can_publish = true, can_manage_users = true where profile_id = tests.uid('eng_a');
select tests.login('admin_a');
select lives_ok(format($$ update public.organization_members set role = 'client' where profile_id = %L $$, tests.uid('eng_a')),
                'Engenheiro com permissões pode virar cliente (sem 23514)');
select is((select (can_validate, can_publish, can_manage_users)::text from public.organization_members where profile_id = tests.uid('eng_a')),
          '(f,f,f)', 'Cliente fica sem nenhuma permissão');
select tests.logout();
update public.organization_members set role = 'engineer', can_validate = true, can_publish = true, can_manage_users = true
where profile_id = tests.uid('eng_a');
select tests.login('admin_a');
update public.organization_members set role = 'collaborator' where profile_id = tests.uid('eng_a');
select is((select (can_validate, can_publish, can_manage_users)::text from public.organization_members where profile_id = tests.uid('eng_a')),
          '(f,t,f)', 'Colaborador perde validar e gerenciar; publicar segue conforme permissão');

-- ---------------------------------------------------------------- US-03: habilitar validação é auditado
select tests.logout();
update public.organization_members set role = 'engineer', can_validate = false where profile_id = tests.uid('eng_a');
select tests.login('admin_a');
update public.organization_members set can_validate = true where profile_id = tests.uid('eng_a');
select tests.logout();
select ok(exists (
  select 1 from public.audit_logs l
  where l.table_name = 'organization_members' and l.action = 'UPDATE'
    and l.row_id = (select id::text from public.organization_members where profile_id = tests.uid('eng_a'))
    and l.actor_id = tests.uid('admin_a')
    and (l.old_data ->> 'can_validate')::boolean = false and (l.new_data ->> 'can_validate')::boolean = true
), 'US-03: mudança de "pode validar" auditada com autor');

-- ---------------------------------------------------------------- app.forbid_change_when
create temp table registro (id int primary key, status text);
create trigger final before update or delete on registro for each row execute function app.forbid_change_when('status', 'closed', 'approved');
insert into registro values (1, 'closed'), (2, 'open'), (3, 'approved');
select throws_ok($$ update registro set status = 'open' where id = 1 $$, '42501', null, 'forbid_change_when: UPDATE em estado final negado');
select throws_ok($$ delete from registro where id = 3 $$, '42501', null, 'forbid_change_when: DELETE em estado final negado (2º valor)');
select lives_ok($$ update registro set status = 'closed' where id = 2 $$, 'forbid_change_when: registro aberto pode ser fechado');
select is((select status from registro where id = 2), 'closed', 'forbid_change_when: UPDATE aplicado');

select * from finish();
rollback;
