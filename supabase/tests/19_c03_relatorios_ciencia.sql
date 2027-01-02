-- C-03. Matriz de isolamento, reserva do PDF, links e ciência.
begin;
select no_plan();
\ir _fixtures.inc

create function tests.report_id(n integer) returns uuid language sql immutable as $$
  select ('c0300000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
grant usage on schema tests to service_role;
grant execute on function tests.report_id(integer), tests.org(text), tests.uid(text)
  to anon, authenticated, service_role;

insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by)
values (tests.report_id(1), tests.org('A'), 'C03-A1', 'Obra DEMONSTRATIVA A1', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.report_id(2), tests.org('A'), 'C03-A2', 'Obra DEMONSTRATIVA A2', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.report_id(3), tests.org('B'), 'C03-B1', 'Obra DEMONSTRATIVA B1', 'other', 'lump_sum', tests.uid('admin_b'));
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.report_id(4), tests.org('A'), 'Cliente DEMONSTRATIVO', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
values (tests.org('A'), tests.report_id(1), tests.report_id(4), tests.uid('admin_a'));
insert into public.project_members (organization_id, project_id, profile_id, created_by)
values (tests.org('A'), tests.report_id(1), tests.uid('col_a'), tests.uid('admin_a'));
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, created_by, author_id)
values (tests.report_id(5), tests.org('A'), tests.report_id(1), 'progress', 'Atualização DEMONSTRATIVA',
  'Conteúdo DEMONSTRATIVO', now(), tests.uid('admin_a'), tests.uid('admin_a'));

select ok(c.relrowsecurity and c.relforcerowsecurity, c.relname || ' tem FORCE RLS')
from pg_class c where c.oid in ('public.report_snapshots'::regclass, 'public.shared_links'::regclass,
  'public.customer_acknowledgments'::regclass, 'app.report_pdf_leases'::regclass);
select ok(has_function_privilege('service_role', signature, 'EXECUTE')
  and not has_function_privilege('anon', signature, 'EXECUTE')
  and not has_function_privilege('authenticated', signature, 'EXECUTE'), signature || ' só tem grant de serviço')
from (values
  ('public.prepare_report_pdf(uuid,uuid,uuid,uuid,text,date,date,boolean)'),
  ('public.finalize_report_pdf(uuid,uuid,uuid,uuid,uuid,bigint,text)'),
  ('public.release_report_pdf(uuid,uuid,uuid,uuid,uuid,boolean)'),
  ('public.get_report_pdf(uuid,uuid)'), ('public.resolve_report_link(text)')
) as methods(signature);
select ok(not has_table_privilege(role_name, relation, 'INSERT,UPDATE,DELETE,TRUNCATE'),
  role_name || ' não escreve diretamente em ' || relation)
from (values ('anon'), ('authenticated'), ('service_role')) as roles(role_name)
cross join (values ('public.report_snapshots'), ('public.shared_links'), ('public.customer_acknowledgments')) as tables(relation);
select ok(not has_column_privilege('authenticated', 'public.shared_links', 'token_hash', 'SELECT'), 'Hash não é exposto');

create temp table c03_reservations (report integer primary key, payload jsonb);
grant insert, select on c03_reservations to service_role;
create function tests.prepare_report(p_actor text, p_org text, p_project integer, p_report integer, p_publish boolean)
returns jsonb language sql as $$
  select public.prepare_report_pdf(tests.uid(p_actor), tests.org(p_org), tests.report_id(p_project),
    tests.report_id(p_report), 'progress_weekly', (now() at time zone 'America/Sao_Paulo')::date - 6,
    (now() at time zone 'America/Sao_Paulo')::date, p_publish)
$$;
grant execute on function tests.prepare_report(text,text,integer,integer,boolean) to service_role;

set local role service_role;
select throws_ok($$select tests.prepare_report('admin_b','A',1,10,true)$$, '42501', null, 'Outra empresa não gera');
select throws_ok($$select tests.prepare_report('admin_a','A',3,10,true)$$, '42501', null, 'Obra fora da empresa não gera');
select throws_ok($$select tests.prepare_report('col_a','A',1,10,true)$$, '42501', null, 'Colaborador não gera');
select throws_ok($$select tests.prepare_report('cli_a','A',1,10,true)$$, '42501', null, 'Cliente não gera');
insert into c03_reservations values (10, tests.prepare_report('eng_a','A',1,10,true)),
  (11, tests.prepare_report('eng_a','A',2,11,true)), (12, tests.prepare_report('eng_a','A',1,12,false));
select is(tests.prepare_report('eng_a','A',1,10,true)->>'leaseToken', null, 'Pedido simultâneo não reserva novamente');
select is(public.release_report_pdf(tests.uid('eng_a'), tests.org('A'), tests.report_id(1), tests.report_id(10),
  tests.report_id(99)), false, 'Token incorreto não libera');
select is(public.release_report_pdf(tests.uid('eng_a'), tests.org('A'), tests.report_id(1), tests.report_id(10),
  (select (payload->>'leaseToken')::uuid from c03_reservations where report=10)), true, 'Token correto libera');
reset role;
select tests.logout();

update public.projects set name = 'Obra renomeada DEMONSTRATIVA' where id = tests.report_id(1);
set local role service_role;
insert into c03_reservations values (20, tests.prepare_report('eng_a','A',1,10,true));
select is((select payload->'source' from c03_reservations where report=20),
  (select payload->'source' from c03_reservations where report=10), 'Retentativa mantém a fonte congelada');
select throws_ok($$select public.finalize_report_pdf(tests.uid('eng_a'), tests.org('A'), tests.report_id(1),
  tests.report_id(10), tests.report_id(99), 10, repeat('b',64))$$, '42501', null, 'Somente titular da reserva finaliza');
select throws_ok($$select public.finalize_report_pdf(tests.uid('eng_a'), tests.org('A'), tests.report_id(1),
  tests.report_id(10), (select (payload->>'leaseToken')::uuid from c03_reservations where report=20),
  10, repeat('b',64))$$, '23514', null, 'Finalização exige objeto no bucket');
reset role;

-- US-29: tipos e limites do período (obra A2, sem publicar: não muda as contagens da obra A1 abaixo).
create function tests.prepare_kind(p_report integer, p_kind text, p_days integer, p_end_offset integer default 0)
returns jsonb language sql as $$
  select public.prepare_report_pdf(tests.uid('eng_a'), tests.org('A'), tests.report_id(2), tests.report_id(p_report),
    p_kind, (now() at time zone 'America/Sao_Paulo')::date + p_end_offset - (p_days - 1),
    (now() at time zone 'America/Sao_Paulo')::date + p_end_offset, false)
$$;
grant execute on function tests.prepare_kind(integer, text, integer, integer) to service_role;
set local role service_role;
select is(tests.prepare_kind(30, 'progress_monthly', 31)->'source'->>'kind', 'progress_monthly', 'Mensal com 31 dias gera');
select throws_ok($$select tests.prepare_kind(31, 'progress_monthly', 32)$$, '23514', 'Período ou tipo de relatório inválido', 'Mensal com 32 dias é recusado');
select is(tests.prepare_kind(32, 'photo', 31)->'source'->>'kind', 'photo', 'Fotográfico com 31 dias gera');
select throws_ok($$select tests.prepare_kind(33, 'photo', 32)$$, '23514', 'Período ou tipo de relatório inválido', 'Fotográfico com 32 dias é recusado');
select lives_ok($$select tests.prepare_kind(34, 'progress_weekly', 7)$$, 'Semanal com 7 dias gera');
select throws_ok($$select tests.prepare_kind(35, 'progress_weekly', 8)$$, '23514', 'Período ou tipo de relatório inválido', 'Semanal com 8 dias é recusado');
select throws_ok($$select tests.prepare_kind(36, 'progress_weekly', 2, 1)$$, '23514', 'Período ou tipo de relatório inválido', 'Período que termina amanhã é recusado');
reset role;
-- Teto de 60 fotos visíveis ao cliente no período: 60 gera, 61 é recusado.
insert into public.attachments (id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by, thumb_key, width, height, thumb_size_bytes, captured_at,
  description, visible_to_client)
select tests.report_id(1000 + n), tests.org('A'), tests.report_id(2), 'photo', 'image/jpeg', 1000, repeat('c', 64),
  repeat('d', 64), 'complete', now(), tests.uid('eng_a'), tests.uid('eng_a'),
  'org/' || tests.org('A') || '/project/' || tests.report_id(2) || '/' || tests.report_id(1000 + n) || '/thumb',
  1200, 900, 100, now(), 'Foto DEMONSTRATIVA ' || n, true
from generate_series(1, 60) as n;
set local role service_role;
select is(jsonb_array_length(tests.prepare_kind(37, 'photo', 1)->'source'->'photos'), 60, 'Fotográfico com 60 fotos gera');
reset role;
insert into public.attachments (id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by, thumb_key, width, height, thumb_size_bytes, captured_at,
  description, visible_to_client)
values (tests.report_id(1061), tests.org('A'), tests.report_id(2), 'photo', 'image/jpeg', 1000, repeat('c', 64),
  repeat('d', 64), 'complete', now(), tests.uid('eng_a'), tests.uid('eng_a'),
  'org/' || tests.org('A') || '/project/' || tests.report_id(2) || '/' || tests.report_id(1061) || '/thumb',
  1200, 900, 100, now(), 'Foto DEMONSTRATIVA 61', true);
set local role service_role;
select throws_ok($$select tests.prepare_kind(38, 'photo', 1)$$, '23514', 'Período com mais de 60 fotos. Selecione um intervalo menor.',
  'Fotográfico com 61 fotos é recusado');
reset role;
select tests.logout();
select set_config('request.jwt.claim.sub', '', true);

insert into storage.objects (bucket_id, name, metadata)
select 'org-files', 'org/' || tests.org('A') || '/project/' || tests.report_id(p) || '/reports/' || tests.report_id(r) || '/display',
  '{"size":10,"mimetype":"application/pdf"}'::jsonb from (values (1,10),(2,11),(1,12)) as samples(p,r);
set local role service_role;
select is(public.finalize_report_pdf(tests.uid('eng_a'), tests.org('A'), tests.report_id(p), tests.report_id(r),
  (select (payload->>'leaseToken')::uuid from c03_reservations where report=lease), 10, repeat('b',64)),
  repeat('b',64), 'Finaliza PDF ' || r)
from (values (1,10,20),(2,11,11),(1,12,12)) as samples(p,r,lease);
select ok(public.get_report_pdf(tests.uid('cli_a'), tests.report_id(10)) like '%/display', 'Cliente vinculado abre PDF publicado');
select throws_ok($$select public.get_report_pdf(tests.uid('cli_a'), tests.report_id(11))$$,
  '42501', null, 'Cliente não abre PDF de outra obra');
select throws_ok($$select public.get_report_pdf(tests.uid('cli_a'), tests.report_id(12))$$,
  '42501', null, 'Cliente não abre PDF interno');
reset role;
select tests.logout();
select set_config('request.jwt.claim.sub', '', true);
select throws_ok($$update public.report_snapshots set data='{}' where id=tests.report_id(10)$$,
  '42501', null, 'Snapshot imutável por UPDATE');
select throws_ok($$delete from public.report_snapshots where id=tests.report_id(10)$$,
  '42501', null, 'Snapshot imutável por DELETE');
select set_config('storage.allow_delete_query', 'true', true);
select throws_ok($$delete from storage.objects where name like '%/reports/' || tests.report_id(10) || '/display'$$,
  '42501', 'Arquivo de relatório imutável', 'PDF armazenado imutável');

select tests.login_anon();
select throws_ok($$select id from public.report_snapshots$$, '42501', null, 'Anônimo não lista snapshots');
select throws_ok($$select public.portal_list_reports(tests.report_id(1))$$, '42501', null, 'Anônimo não acessa portal');
select tests.login('outsider');
select is((select count(id) from public.report_snapshots), 0::bigint, 'Usuário sem vínculo não lê');
select tests.login('admin_b');
select is((select count(id) from public.report_snapshots), 0::bigint, 'Admin de outra empresa não lê');
select throws_ok($$select public.create_report_link(tests.report_id(10), 1)$$, '42501', null, 'Admin de outra empresa não compartilha');
select tests.login('col_a');
select is((select count(id) from public.report_snapshots where project_id = tests.report_id(1)), 2::bigint, 'Colaborador lê a obra atribuída');
select is((select count(id) from public.report_snapshots where project_id = tests.report_id(2)), 0::bigint, 'Colaborador não lê outra obra');
select throws_ok($$select public.create_report_link(tests.report_id(10), 1)$$, '42501', null, 'Colaborador não compartilha');
select tests.login('cli_a');
select is((select count(id) from public.report_snapshots), 0::bigint, 'Cliente lê só por RPC do portal');
select is((select count(*) from public.portal_list_reports(tests.report_id(1))), 1::bigint, 'Cliente vê só o relatório publicado da obra');
select is((select count(*) from public.portal_list_reports(tests.report_id(2))), 0::bigint, 'Cliente não vê relatório da outra obra');
select throws_ok($$select public.portal_acknowledge(tests.report_id(1), 'report_snapshot', tests.report_id(10),
  repeat('b',64), '1')$$, '42501', null, 'Cliente sem can_acknowledge não registra');
select throws_ok($$select public.create_report_link(tests.report_id(10), 1)$$, '42501', null, 'Cliente não compartilha');
select tests.logout();

update public.project_clients set can_acknowledge=true where project_id=tests.report_id(1);
select tests.login('cli_a');
select set_config('request.headers', '{"x-forwarded-for":"198.51.100.42","user-agent":"DEMONSTRATIVO"}', true);
select throws_ok($$select public.portal_acknowledge(tests.report_id(1), 'report_snapshot', tests.report_id(10),
  repeat('b',64), '2')$$, '40001', null, 'Versão exibida precisa corresponder');
select throws_ok($$select public.portal_acknowledge(tests.report_id(1), 'report_snapshot', tests.report_id(12),
  repeat('b',64), '1')$$, '42501', null, 'Relatório interno não recebe ciência');
select throws_ok($$select public.portal_acknowledge(tests.report_id(2), 'report_snapshot', tests.report_id(11),
  repeat('b',64), '1')$$, '42501', null, 'Cliente de outra obra não registra ciência');
select is(public.portal_acknowledge(tests.report_id(1), 'report_snapshot', tests.report_id(10), repeat('b',64), '1'),
  now(), 'Ciência do PDF carimbada pelo servidor');
select is(public.portal_acknowledge(tests.report_id(1), 'report_snapshot', tests.report_id(10), repeat('b',64), '1'),
  now(), 'Retentativa da ciência devolve o mesmo registro');
select is((select acknowledged_at from public.portal_list_reports(tests.report_id(1))), now(), 'Portal devolve a ciência do próprio cliente');
select is((select public.portal_acknowledge(tests.report_id(1), 'project_update', tests.report_id(5), s.content_hash, s.content_version)
  from public.portal_update_ack_state(tests.report_id(1), tests.report_id(5), 'Atualização DEMONSTRATIVA',
    'Conteúdo DEMONSTRATIVO', 'progress', now()) s), now(), 'Ciência de atualização publicada');
select is((select count(*) from public.portal_update_ack_state(tests.report_id(1), tests.report_id(5),
  'Versão antiga', 'Conteúdo DEMONSTRATIVO', 'progress', now())), 0::bigint, 'Conteúdo diferente não fornece prova');
select is((select count(*) from public.portal_update_ack_state(tests.report_id(2), tests.report_id(5),
  'Atualização DEMONSTRATIVA', 'Conteúdo DEMONSTRATIVO', 'progress', now())), 0::bigint, 'Atualização de outra obra não fornece prova');
select throws_ok($$select public.portal_acknowledge(tests.report_id(2), 'project_update', tests.report_id(5),
  repeat('b',64), '1')$$, '42501', null, 'Cliente não registra ciência de atualização de outra obra');
select is((select count(id) from public.customer_acknowledgments), 0::bigint, 'Cliente não enumera registros pela tabela');
select tests.logout();

select is((select count(*) from public.customer_acknowledgments), 2::bigint, 'Ciência idempotente por conteúdo');
select is((select user_agent from public.customer_acknowledgments where report_snapshot_id=tests.report_id(10)),
  'DEMONSTRATIVO', 'Grava user-agent da requisição');
select is((select ip from public.customer_acknowledgments where report_snapshot_id=tests.report_id(10)),
  inet '198.51.100.42', 'Grava IP da requisição');
select throws_ok($$update public.customer_acknowledgments set content_version='3'$$,
  '42501', null, 'Ciência imutável por UPDATE');
select throws_ok($$delete from public.customer_acknowledgments$$, '42501', null, 'Ciência imutável por DELETE');
select tests.login('admin_b');
select is((select count(id) from public.customer_acknowledgments), 0::bigint, 'Outra empresa não vê ciências');
select is((select count(*) from public.portal_update_ack_state(tests.report_id(1), tests.report_id(5),
  'Atualização DEMONSTRATIVA', 'Conteúdo DEMONSTRATIVO', 'progress', now())), 0::bigint, 'Outra empresa não obtém prova da atualização');
select throws_ok($$select public.portal_acknowledge(tests.report_id(1), 'project_update', tests.report_id(5),
  repeat('b',64), '1')$$, '42501', null, 'Outra empresa não registra ciência de atualização');
select tests.login('admin_a');
select is((select count(id) from public.customer_acknowledgments), 2::bigint, 'Admin lê a trilha da empresa');

create temp table c03_links (fixture integer primary key, result jsonb);
grant select on c03_links to service_role;
insert into c03_links select n, public.create_report_link(tests.report_id(10), 7) from generate_series(1,3) n;
select throws_ok($$select public.create_report_link(tests.report_id(12), 7)$$, '42501', null, 'Relatório interno não emite links');
select is(public.revoke_report_link((select (result->>'id')::uuid from c03_links where fixture=2)), true, 'Admin revoga');
select tests.logout();
select throws_ok($$update public.shared_links set expires_at = now() + interval '90 days'
  where id = (select (result->>'id')::uuid from c03_links where fixture=1)$$, '42501', null, 'Validade do link não muda');
select throws_ok($$update public.shared_links set revoked_at = null
  where id = (select (result->>'id')::uuid from c03_links where fixture=2)$$, '42501', null, 'Link revogado não volta');
select throws_ok($$delete from public.shared_links where id = (select (result->>'id')::uuid from c03_links where fixture=1)$$,
  '42501', null, 'Link não é apagado');
set local session_replication_role = replica;
update public.shared_links set expires_at = now() - interval '1 second'
where id = (select (result->>'id')::uuid from c03_links where fixture=3);
set local session_replication_role = origin;
select ok((select bool_and(l.token_hash = encode(extensions.digest(f.result->>'token', 'sha256'), 'hex')
  and length(f.result->>'token') = 64) from public.shared_links l join c03_links f on l.id = (f.result->>'id')::uuid),
  'Vínculo guarda somente o SHA-256 de token de 256 bits');

set local role service_role;
select is(public.resolve_report_link(repeat('0',64)), null, 'Token desconhecido é negado');
select is(public.resolve_report_link('inválido'), null, 'Token malformado é negado');
select is(public.resolve_report_link((select result->>'token' from c03_links where fixture=2)), null, 'Link revogado é negado');
select is(public.resolve_report_link((select result->>'token' from c03_links where fixture=3)), null, 'Link expirado é negado');
select ok(public.resolve_report_link((select result->>'token' from c03_links where fixture=1)) ? 'key', 'Link válido apresenta o PDF');
reset role;
select is((select access_count from public.shared_links where id=(select (result->>'id')::uuid from c03_links where fixture=1)),
  1::bigint, 'Contador incrementa no acesso válido');
select is((select sum(access_count)::bigint from public.shared_links where revoked_at is not null or expires_at <= now()),
  0::bigint, 'Acessos negados não contam');
update public.shared_links set window_count=30, window_started_at=clock_timestamp()
where id=(select (result->>'id')::uuid from c03_links where fixture=1);
set local role service_role;
select is(public.resolve_report_link((select result->>'token' from c03_links where fixture=1))->>'rateLimited',
  'true', 'Link limitado após 30 acessos na janela');
reset role;
select is((select sum(access_count)::bigint from public.shared_links), 1::bigint, 'Limite não incrementa o contador');
select tests.login('admin_b');
select is((select count(id) from public.shared_links), 0::bigint, 'Links isolados entre empresas');
select tests.login('cli_a');
select is((select count(id) from public.shared_links), 0::bigint, 'Cliente não enumera links');
select tests.logout();

-- Outra empresa e ator trocado não finalizam nem abrem
set local role service_role;
select throws_ok($$select public.get_report_pdf(tests.uid('admin_b'), tests.report_id(10))$$, '42501', null,
  'Admin de outra empresa não abre o PDF');
select throws_ok($$select public.get_report_pdf(tests.uid('col_a'), tests.report_id(11))$$, '42501', null,
  'Colaborador não abre PDF de obra não atribuída');
select throws_ok($$select public.get_report_pdf(tests.uid('outsider'), tests.report_id(10))$$, '42501', null,
  'Usuário sem vínculo não abre o PDF');
select throws_ok($$select public.finalize_report_pdf(tests.uid('admin_b'), tests.org('A'), tests.report_id(1),
  tests.report_id(10), tests.report_id(99), 10, repeat('b',64))$$, '42501', null, 'Outra empresa não finaliza');
reset role;
select tests.login('admin_b');
select throws_ok($$select public.revoke_report_link((select (result->>'id')::uuid from c03_links where fixture=1))$$,
  '42501', null, 'Outra empresa não revoga link');
select throws_ok($$select public.withdraw_report(tests.report_id(10))$$, '42501', null, 'Outra empresa não retira relatório');
select tests.login('col_a');
select throws_ok($$select public.withdraw_report(tests.report_id(10))$$, '42501', null, 'Colaborador não retira relatório');
select tests.logout();

-- Cliente da mesma empresa sem vínculo com a obra
insert into public.organization_members (organization_id, profile_id, role, can_validate, can_publish, can_manage_users, created_by)
values (tests.org('A'), tests.uid('outsider'), 'client', false, false, false, tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.report_id(6), tests.org('A'), 'Outro cliente DEMONSTRATIVO', 'PF', tests.uid('outsider'), tests.uid('admin_a'));
select tests.login('outsider');
select is((select count(*) from public.portal_list_reports(tests.report_id(1))), 0::bigint,
  'Cliente sem vínculo não lista relatórios');
select throws_ok($$select public.portal_acknowledge(tests.report_id(1), 'report_snapshot', tests.report_id(10),
  repeat('b',64), '1')$$, '42501', null, 'Cliente sem vínculo não registra ciência');
select tests.logout();

-- Cliente revogado (US-05): a sessão do cliente segue válida, mas relatório, ciência e PDF deixam de abrir na hora.
insert into auth.users (id, email, aud, role, email_confirmed_at)
values ('c0300000-0000-7000-8000-0000000000f1', 'cli_rev@teste.local', 'authenticated', 'authenticated', now());
insert into public.organization_members (organization_id, profile_id, role, created_by)
values (tests.org('A'), 'c0300000-0000-7000-8000-0000000000f1', 'client', tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.report_id(7), tests.org('A'), 'Cliente revogado DEMONSTRATIVO', 'PF', 'c0300000-0000-7000-8000-0000000000f1', tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, can_acknowledge, created_by)
values (tests.org('A'), tests.report_id(1), tests.report_id(7), true, tests.uid('admin_a'));
select set_config('request.jwt.claims', '{"sub":"c0300000-0000-7000-8000-0000000000f1","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.portal_list_reports(tests.report_id(1))), 1::bigint,
  'Antes da revogação: o cliente vê o relatório publicado');
select is((select count(*) from public.portal_list_project_updates(tests.report_id(1))), 1::bigint,
  'Antes da revogação: o cliente vê a atualização publicada');
reset role;
set local role service_role;
select ok(public.get_report_pdf('c0300000-0000-7000-8000-0000000000f1', tests.report_id(10)) like '%/display',
  'Antes da revogação: o cliente abre o PDF publicado');
reset role;
-- get_report_pdf grava o ator também em request.jwt.claim.sub (c03_set_actor), que auth.uid() lê antes dos claims: sem limpar,
-- o login seguinte do admin_a ainda seria visto como o cliente e revoke_client_access recusaria.
select tests.logout();
select set_config('request.jwt.claim.sub', '', true);
select tests.login('admin_a');
select lives_ok($$ select public.revoke_client_access(tests.org('A'), tests.report_id(7)) $$, 'Admin revoga o acesso do cliente');
select tests.logout();
select set_config('request.jwt.claims', '{"sub":"c0300000-0000-7000-8000-0000000000f1","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*) from public.portal_list_reports(tests.report_id(1))), 0::bigint,
  'Depois da revogação: o cliente não vê relatórios');
select is((select count(*) from public.portal_list_project_updates(tests.report_id(1))), 0::bigint,
  'Depois da revogação: o cliente não vê atualizações');
select throws_ok($$select public.portal_acknowledge(tests.report_id(1), 'report_snapshot', tests.report_id(10),
  repeat('b',64), '1')$$, '42501', null, 'Depois da revogação: o cliente não registra ciência de relatório');
reset role;
set local role service_role;
select throws_ok($$select public.get_report_pdf('c0300000-0000-7000-8000-0000000000f1', tests.report_id(10))$$, '42501', null,
  'Depois da revogação: o cliente não abre o PDF');
reset role;
select tests.logout();
select set_config('request.jwt.claim.sub', '', true);

-- Retirada do portal: cliente e links deixam de ver; equipe interna mantém o registro
select tests.login('admin_a');
select is(public.withdraw_report(tests.report_id(10)), true, 'Admin retira relatório do portal');
select is(public.withdraw_report(tests.report_id(10)), true, 'Retirar de novo não muda nada');
select throws_ok($$select public.create_report_link(tests.report_id(10), 7)$$, '42501', null,
  'Relatório retirado não emite link');
select tests.login('cli_a');
select is((select count(*) from public.portal_list_reports(tests.report_id(1))), 0::bigint,
  'Relatório retirado sai do portal');
select tests.logout();
set local role service_role;
select throws_ok($$select public.get_report_pdf(tests.uid('cli_a'), tests.report_id(10))$$, '42501', null,
  'Cliente não abre relatório retirado');
select ok(public.get_report_pdf(tests.uid('admin_a'), tests.report_id(10)) like '%/display',
  'Equipe interna ainda abre o relatório retirado');
select is(public.resolve_report_link((select result->>'token' from c03_links where fixture=1)), null,
  'Link de relatório retirado é negado');
reset role;
select throws_ok($$update public.report_snapshots set withdrawn_at = null, withdrawn_by = null
  where id = tests.report_id(10)$$, '42501', null, 'Retirada não é desfeita');

-- Obra arquivada: equipe interna mantém acesso (retenção); cliente não registra ciência
update public.projects set archived_at = now() where id = tests.report_id(2);
set local role service_role;
select ok(public.get_report_pdf(tests.uid('admin_a'), tests.report_id(11)) like '%/display',
  'Obra arquivada: equipe interna abre o PDF');
reset role;
select tests.logout();
select * from finish();
rollback;
