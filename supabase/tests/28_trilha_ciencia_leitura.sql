begin;
select no_plan();
\ir _fixtures.inc

create function tests.trail_id(n integer) returns uuid language sql immutable as $$
  select ('c1e00000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.trail_id(integer) to authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by)
select tests.trail_id(n), tests.org('A'), 'CIE-' || n, 'Obra DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')
from generate_series(1, 2) n;

insert into public.project_members (organization_id, project_id, profile_id, created_by)
values (tests.org('A'), tests.trail_id(1), tests.uid('col_a'), tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.trail_id(3), tests.org('A'), 'Cliente DEMONSTRATIVO', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
update public.profiles set full_name = 'Pessoa DEMONSTRATIVA' where id = tests.uid('cli_a');
insert into public.project_clients (organization_id, project_id, client_id, can_acknowledge, created_by)
values (tests.org('A'), tests.trail_id(1), tests.trail_id(3), true, tests.uid('admin_a'));

insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, archived_at, created_by, author_id)
select tests.trail_id(n), tests.org('A'), tests.trail_id(p), 'progress', title, 'Conteúdo DEMONSTRATIVO',
  published_at, archived_at, tests.uid('admin_a'), tests.uid('admin_a')
from (values
  (10, 1, 'Publicado DEMONSTRATIVO', now() - interval '2 days', null),
  (11, 1, 'Agendado DEMONSTRATIVO', now() + interval '1 day', null),
  (12, 1, 'Rascunho DEMONSTRATIVO', null, null),
  (13, 1, 'Cancelado antes da publicação DEMONSTRATIVO', now() - interval '1 day', now() - interval '2 days'),
  (14, 2, 'Outra obra DEMONSTRATIVA', now() - interval '1 day', null)
) as updates(n, p, title, published_at, archived_at);

insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end, data,
  content_hash, pdf_sha256, pdf_size_bytes, publish_to_client, generated_at, withdrawn_at, withdrawn_by, created_by)
select tests.trail_id(n), tests.org('A'), tests.trail_id(1), 'progress_weekly', current_date, current_date, '{}',
  repeat('a', 64), repeat('b', 64), 10, published, now() - interval '2 days',
  case when published then now() end, case when published then tests.uid('admin_a') end, tests.uid('admin_a')
from (values (20, true), (21, false)) as reports(n, published);

insert into public.customer_acknowledgments (id, organization_id, project_id, client_id, profile_id,
  project_update_id, content_hash, content_version, acknowledged_at, ip, user_agent, created_by)
values (tests.trail_id(30), tests.org('A'), tests.trail_id(1), tests.trail_id(3), tests.uid('cli_a'),
  tests.trail_id(10), repeat('c', 64), '1', '2026-12-11 02:04:00+00', '192.0.2.1', 'Demonstrativo', tests.uid('cli_a'));
do $$ begin
  perform set_config('tests.acknowledgment_hash',
    app.chain_append(tests.org('A'), 'customer_acknowledgments', tests.trail_id(30), repeat('c', 64)), true);
end $$;
update public.project_updates set archived_at = now() where id = tests.trail_id(10);

select tests.login('admin_a');
select results_eq(
  $$select target_id from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1)) order by target_id$$,
  $$values (tests.trail_id(10)), (tests.trail_id(20))$$,
  'Admin lê aviso arquivado após publicação e relatório retirado, sem rascunho, agendado ou relatório interno'
);
select tests.login('eng_a');
select results_eq(
  $$select signer_id, signer_name, acknowledged_at, content_hash, record_hash
    from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))
    where acknowledgment_id = tests.trail_id(30)$$,
  $$values (tests.uid('cli_a'), 'Pessoa DEMONSTRATIVA'::text, '2026-12-11 02:04:00+00'::timestamptz,
    repeat('c', 64), current_setting('tests.acknowledgment_hash'))$$,
  'Engenheiro lê o nome, horário do servidor e hashes'
);
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))
  where target_id = tests.trail_id(20) and acknowledgment_id is null), 1::bigint, 'Relatório sem ciência continua na lista');
select is((select count(id) from public.customer_acknowledgments), 0::bigint,
  'Engenheiro lê só pela RPC, não pela tabela');
select throws_ok($$update public.customer_acknowledgments set content_hash = repeat('d',64)$$,
  '42501', null, 'Engenheiro não altera registros de ciência');

select ok(not has_any_column_privilege('authenticated', 'public.customer_acknowledgments', 'INSERT,UPDATE')
  and not has_table_privilege('authenticated', 'public.customer_acknowledgments', 'DELETE,TRUNCATE'),
  'A leitura não concede escrita direta ao papel autenticado');

select tests.login('admin_b');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  0::bigint, 'Admin de outra empresa não lê');
select is((select count(*) from public.list_project_acknowledgments(tests.org('B'), tests.trail_id(1))),
  0::bigint, 'Trocar o argumento da empresa não dá acesso à obra');
select tests.login('cli_a');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  0::bigint, 'Cliente vinculado não lê a trilha interna');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(2))),
  0::bigint, 'Cliente não vinculado à obra não lê sua trilha');
select tests.login('col_a');
select is((select count(*) from public.projects where id = tests.trail_id(1)), 1::bigint,
  'Colaborador vinculado continua lendo a obra');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  0::bigint, 'Colaborador vinculado não lê a trilha de ciência');
select is((select count(id) from public.customer_acknowledgments), 0::bigint, 'Colaborador não lê ciências pela tabela');
select is((select count(*) from public.integrity_ledger), 0::bigint, 'Colaborador não lê o encadeamento');
select is((select count(*) from public.audit_logs), 0::bigint, 'Colaborador não lê a ciência pela auditoria');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(2))),
  0::bigint, 'Colaborador não lê outra obra da mesma empresa');
select throws_ok($$delete from public.customer_acknowledgments$$, '42501', null, 'Colaborador não apaga ciência');
select throws_ok($$select ip, user_agent from public.customer_acknowledgments$$,
  '42501', null, 'IP e user-agent seguem restritos');

-- Engenheiro de outra empresa
select tests.logout();
insert into public.organization_members (organization_id, profile_id, role, created_by)
values (tests.org('B'), tests.uid('outsider'), 'engineer', tests.uid('admin_b'));
select tests.login('outsider');
select is((select role::text from public.organization_members where profile_id = tests.uid('outsider')), 'engineer',
  'Controle: o usuário é engenheiro da empresa B');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  0::bigint, 'Engenheiro de outra empresa não lê');
select is((select count(*) from public.list_project_acknowledgments(tests.org('B'), tests.trail_id(1))),
  0::bigint, 'Engenheiro de outra empresa não lê trocando o argumento da empresa');

-- Colaborador sem vínculo ativo com a obra
select tests.logout();
update public.project_members set archived_at = now()
where project_id = tests.trail_id(1) and profile_id = tests.uid('col_a');
select tests.login('col_a');
select is((select count(*) from public.projects where id = tests.trail_id(1)), 0::bigint,
  'Controle: o colaborador não está mais vinculado à obra');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  0::bigint, 'Colaborador não vinculado não lê a trilha');

-- Membro desativado (suspenso ou removido): a tabela de membros não tem arquivamento, só status
select tests.logout();
update public.organization_members set status = 'suspended'
where organization_id = tests.org('A') and profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  0::bigint, 'Engenheiro suspenso não lê');
select tests.logout();
update public.organization_members set status = 'revoked'
where organization_id = tests.org('A') and profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  0::bigint, 'Engenheiro removido não lê');
select tests.logout();
update public.organization_members set status = 'active'
where organization_id = tests.org('A') and profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  2::bigint, 'Controle: engenheiro reativado volta a ler');

-- Empresa suspensa
select tests.logout();
update public.organizations set suspended_at = now() where id = tests.org('A');
select tests.login('admin_a');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  0::bigint, 'Admin de empresa suspensa não lê');
select tests.login('eng_a');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  0::bigint, 'Engenheiro de empresa suspensa não lê');
select tests.logout();
update public.organizations set suspended_at = null where id = tests.org('A');
select tests.login('admin_a');
select is((select count(*) from public.list_project_acknowledgments(tests.org('A'), tests.trail_id(1))),
  2::bigint, 'Controle: com a empresa reativada, o admin volta a ler');

select tests.login_anon();
select throws_ok($$select * from public.list_project_acknowledgments(null, null)$$,
  '42501', null, 'Anônimo não pode executar a RPC');
select tests.logout();
select * from finish();
rollback;
