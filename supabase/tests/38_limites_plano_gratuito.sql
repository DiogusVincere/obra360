-- Limites do plano gratuito: teto de espaço por empresa e global, cota e links de relatório, quantidade de registros
-- de progresso e de itens da EAP, GraphQL fechado e regra do documento legal vigente.
-- Os tetos reais (300 MB / 1 GB) são trocados dentro da transação por valores pequenos (app.storage_limits()).
begin;
select plan(38);
\ir _fixtures.inc

create function tests.lim(p_n int) returns uuid language sql immutable as $$
  select ('11110000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.lim(int) to anon, authenticated;

-- As funções de servidor fixam request.jwt.claim.sub na transação; limpa antes de entrar como usuário.
create function tests.lim_login(p_name text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform tests.login(p_name);
end $$;
grant execute on function tests.lim_login(text) to anon, authenticated;

create or replace function app.storage_limits()
returns table (org_bytes bigint, global_bytes bigint)
language sql stable set search_path = '' as $$ select 1000000::bigint, 1500000::bigint $$;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.lim(1), tests.org('A'), 'L1', 'Obra L1 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
  (tests.lim(2), tests.org('B'), 'L2', 'Obra L2 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_b'));

create function tests.lim_att(p_n int, p_org text, p_project int, p_size bigint, p_user text) returns void language sql as $$
  insert into public.attachments (id, organization_id, project_id, size_bytes, sha256_original, sha256_stored, upload_status,
    uploaded_at, author_id, created_by)
  values (tests.lim(p_n), tests.org(p_org), tests.lim(p_project), p_size, repeat('a', 64), repeat('a', 64), 'complete', now(),
    tests.uid(p_user), tests.uid(p_user));
$$;
create function tests.lim_obj(p_org text, p_project int, p_id uuid, p_size int) returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata)
  values ('org-files', 'org/' || tests.org(p_org) || '/project/' || tests.lim(p_project) || '/' || p_id || '/display',
    jsonb_build_object('size', p_size));
$$;

-- ---------------------------------------------------------------- empresa A: PDF até o teto
select lives_ok($$ select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.lim(1)) $$,
  'Empresa vazia reserva envio de PDF');
delete from app.project_pdf_uploads;
select tests.lim_att(101, 'A', 1, 950000, 'admin_a');

select lives_ok($$ create temp table lim_r1 as
  select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.lim(1)) as id $$,
  'Empresa com 950 mil bytes ainda reserva envio');
select tests.lim_obj('A', 1, (select id from lim_r1), 40000);
select lives_ok($$ select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.lim(1),
    (select id from lim_r1), 40000, repeat('a', 64), null, 'Documento limite', 'legal', false, null) $$,
  'Registro que cabe no teto da empresa continua passando');

select lives_ok($$ create temp table lim_r2 as
  select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.lim(1)) as id $$,
  'Reserva ainda é aceita com 990 mil bytes usados');
select tests.lim_obj('A', 1, (select id from lim_r2), 20000);
select throws_ok($$ select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.lim(1),
    (select id from lim_r2), 20000, repeat('b', 64), null, 'Documento estoura', 'legal', false, null) $$,
  'P0507', null, 'Registro que passaria do teto da empresa é recusado com P0507');
select throws_like($$ select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.lim(1),
    (select id from lim_r2), 20000, repeat('b', 64), null, 'Documento estoura', 'legal', false, null) $$,
  '%sua empresa está cheio%', 'A mensagem diz que o espaço da empresa encheu e pede o suporte');
delete from app.project_pdf_uploads where id = (select id from lim_r2);

select tests.lim_att(102, 'A', 1, 10000, 'admin_a');
select throws_ok($$ select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.lim(1)) $$,
  'P0507', null, 'Empresa no teto não reserva novo envio');

-- ---------------------------------------------------------------- reserva em andamento conta
select lives_ok($$ select public.reserve_project_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2)) $$,
  'Empresa B vazia reserva o primeiro envio');
select throws_ok($$ select public.reserve_project_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2)) $$,
  'P0507', null, 'A reserva em andamento, no pior caso, já ocupa o espaço: a segunda é recusada');
delete from app.project_pdf_uploads where organization_id = tests.org('B');

-- ---------------------------------------------------------------- teto global
select tests.lim_att(103, 'B', 2, 400000, 'admin_b');
select lives_ok($$ create temp table lim_b1 as
  select public.reserve_project_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2)) as id $$,
  'Empresa B reserva com o total geral abaixo de 1,5 milhão');
select tests.lim_obj('B', 2, (select id from lim_b1), 90000);
select lives_ok($$ select public.record_project_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2),
    (select id from lim_b1), 90000, repeat('a', 64), null, 'Documento B', 'legal', false, null) $$,
  'Registro que cabe nos dois tetos continua passando');
select lives_ok($$ create temp table lim_b2 as
  select public.reserve_project_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2)) as id $$,
  'Segunda reserva da empresa B ainda cabe no total geral');
select tests.lim_obj('B', 2, (select id from lim_b2), 20000);
select throws_ok($$ select public.record_project_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2),
    (select id from lim_b2), 20000, repeat('b', 64), null, 'Documento B2', 'legal', false, null) $$,
  'P0507', null, 'Empresa abaixo do seu teto é recusada quando o total geral passaria do teto global');
select throws_like($$ select public.record_project_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2),
    (select id from lim_b2), 20000, repeat('b', 64), null, 'Documento B2', 'legal', false, null) $$,
  '%do Obra360 está no limite%', 'A mensagem do teto global não culpa a empresa');
delete from app.project_pdf_uploads where id = (select id from lim_b2);

-- ---------------------------------------------------------------- leitura e RDO nunca passam pelo teto
select tests.lim_login('admin_a');
select ok((select count(*) from public.projects where organization_id = tests.org('A')) >= 1,
  'Empresa no teto continua lendo suas obras');
select lives_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.lim(1), tests.lim(60),
    (current_date - 3), 0) $$, 'Empresa no teto continua gravando o RDO');
select tests.logout();

-- ---------------------------------------------------------------- foto
select throws_ok($$ select public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.lim(1), tests.lim(70)) $$,
  'P0507', null, 'Empresa no teto não reserva envio de foto');
select lives_ok($$ select public.reserve_project_photo(tests.uid('admin_b'), tests.org('B'), tests.lim(2), tests.lim(71)) $$,
  'Empresa abaixo do teto reserva envio de foto');
delete from app.project_photo_uploads;

-- ---------------------------------------------------------------- relatório em PDF: teto de espaço
select tests.lim_att(104, 'B', 2, 600000, 'admin_b');
select throws_ok($$ select public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2), tests.lim(80),
    'photo', (now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date, false) $$,
  'P0507', null, 'Empresa sem espaço não gera relatório novo');
insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end, data, content_hash,
  pdf_sha256, pdf_size_bytes, publish_to_client, generated_at, created_by)
values (tests.lim(81), tests.org('B'), tests.lim(2), 'photo', (now() at time zone 'America/Sao_Paulo')::date,
  (now() at time zone 'America/Sao_Paulo')::date, '{}', repeat('a', 64), repeat('b', 64), 1000, false, now(), tests.uid('col_a'));
select lives_ok($$ select public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2), tests.lim(81),
    'photo', (now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date, false) $$,
  'Relatório já pronto continua abrindo mesmo sem espaço');

-- ---------------------------------------------------------------- relatório em PDF: cota por hora
create or replace function app.storage_limits()
returns table (org_bytes bigint, global_bytes bigint)
language sql stable set search_path = '' as $$ select 1000000000000::bigint, 1000000000000::bigint $$;

select lives_ok($q$ do $t$
  declare d date := (now() at time zone 'America/Sao_Paulo')::date;
  begin
    for i in 1..20 loop
      perform public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2), gen_random_uuid(), 'photo', d, d, false);
    end loop;
  end $t$ $q$, 'Uma pessoa gera 20 relatórios novos em uma hora');
select throws_ok($$ select public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.lim(2), gen_random_uuid(),
    'photo', (now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date, false) $$,
  'P0429', null, 'O relatório 21 da mesma pessoa na hora é recusado');

insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end, data, content_hash,
  publish_to_client, created_by)
select gen_random_uuid(), tests.org('A'), tests.lim(1), 'photo', current_date, current_date, '{}', repeat('a', 64), false,
  tests.uid('col_a')
from generate_series(1, 60);
select throws_ok($$ select public.prepare_report_pdf(tests.uid('admin_a'), tests.org('A'), tests.lim(1), gen_random_uuid(),
    'photo', (now() at time zone 'America/Sao_Paulo')::date, (now() at time zone 'America/Sao_Paulo')::date, false) $$,
  'P0429', null, 'A empresa que já criou 60 relatórios na hora é recusada, mesmo para quem não gerou nenhum');

-- ---------------------------------------------------------------- relatório em PDF: links ativos
insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end, data, content_hash,
  pdf_sha256, pdf_size_bytes, publish_to_client, generated_at, created_by)
values (tests.lim(82), tests.org('A'), tests.lim(1), 'photo', current_date, current_date, '{}', repeat('a', 64),
  repeat('c', 64), 1000, true, now(), tests.uid('col_a'));
select tests.lim_login('admin_a');
select lives_ok($q$ do $t$ begin
    for i in 1..5 loop perform public.create_report_link(tests.lim(82), 7); end loop;
  end $t$ $q$, 'O relatório aceita 5 links ativos');
select throws_ok($$ select public.create_report_link(tests.lim(82), 7) $$, 'P0429', null,
  'O sexto link ativo é recusado');
select lives_ok($$ select public.revoke_report_link((select id from public.shared_links
    where report_snapshot_id = tests.lim(82) order by created_at limit 1)) $$, 'Link revogado');
select lives_ok($$ select public.create_report_link(tests.lim(82), 7) $$, 'Com um link a menos, outro pode ser criado');
select tests.logout();

-- ---------------------------------------------------------------- registros de progresso por hora
insert into public.progress_snapshots (organization_id, project_id, kind, tree, created_by)
select tests.org('A'), tests.lim(1), 'manual', '[]', tests.uid('admin_a') from generate_series(1, 20);
select tests.lim_login('admin_a');
select throws_ok($$ select public.take_progress_snapshot(tests.lim(1)) $$, 'P0429', null,
  'A obra com 20 registros manuais na última hora recusa o 21º');
select tests.lim_login('admin_b');
select lives_ok($$ select public.take_progress_snapshot(tests.lim(2)) $$, 'Outra obra continua registrando normalmente');
select tests.logout();

-- ---------------------------------------------------------------- tamanho da EAP
create or replace function app.wbs_max_nodes() returns int language sql stable set search_path = '' as $$ select 4 $$;
insert into public.wbs_nodes (id, organization_id, project_id, parent_id, kind, position, name, weight, measurement_method,
  requires_inspection, created_by) values
  (tests.lim(91), tests.org('A'), tests.lim(1), null, 'group', 1, 'Grupo DEMONSTRATIVO', 1, null, null, tests.uid('admin_a')),
  (tests.lim(92), tests.org('A'), tests.lim(1), tests.lim(91), 'service', 1, 'Serviço DEMONSTRATIVO', 1, 'percent', false,
    tests.uid('admin_a'));
select tests.lim_login('admin_a');
select lives_ok($$ select public.duplicate_wbs_subtree(tests.lim(91)) $$, 'Duplicar que chega exatamente ao limite passa');
select throws_ok($$ select public.duplicate_wbs_subtree(tests.lim(91)) $$, '23514', null,
  'Duplicar que passaria do limite de itens é recusado');
select tests.logout();

-- ---------------------------------------------------------------- GraphQL
select ok(case when exists (select 1 from pg_namespace where nspname = 'graphql_public')
    then not has_schema_privilege('anon', 'graphql_public', 'USAGE')
      and not has_schema_privilege('authenticated', 'graphql_public', 'USAGE')
    else true end, 'anon e authenticated não usam o schema graphql_public');
select ok(to_regprocedure('graphql_public.graphql(text,text,jsonb,jsonb)') is null
    or not (has_function_privilege('anon', to_regprocedure('graphql_public.graphql(text,text,jsonb,jsonb)'), 'EXECUTE')
      or has_function_privilege('authenticated', to_regprocedure('graphql_public.graphql(text,text,jsonb,jsonb)'), 'EXECUTE')),
  'anon e authenticated não executam graphql_public.graphql');

-- ---------------------------------------------------------------- documento legal vigente
select tests.login_anon();
select is((select count(*)::int from public.legal_documents), 3,
  'Só há rascunhos: anônimo lê o último de cada espécie');
select tests.logout();

insert into public.legal_documents (kind, version, content, is_draft, published_at) values
  ('terms', '8-limite', 'Termos 8 publicados (DEMONSTRATIVO), texto de teste', false, now() - interval '1 day'),
  ('terms', '9-limite', 'Termos 9 em rascunho (DEMONSTRATIVO), texto de teste', true, now());
select is((app.latest_document_ids(array['terms']::public.legal_document_kind[]))[1],
  (select id from public.legal_documents where version = '8-limite'),
  'Vale a última versão não rascunho, mesmo com um rascunho mais novo');
select tests.login_anon();
select is((select count(*)::int from public.legal_documents), 3,
  'Anônimo lê a versão publicada e os rascunhos vigentes das outras espécies');
select is((select count(*)::int from public.legal_documents where version = '9-limite'), 0,
  'Rascunho que não é o vigente não é lido por anônimo');
select tests.logout();

create temp table lim_docs as
  select app.latest_document_ids(array['terms', 'privacy', 'dpa']::public.legal_document_kind[]) as ids;
grant select on lim_docs to authenticated;
select tests.lim_login('outsider');
select lives_ok($$ select public.create_organization('Empresa Limite (DEMONSTRATIVO)', (select ids from lim_docs)) $$,
  'Criar empresa continua funcionando com a versão publicada e rascunhos vigentes');
select tests.logout();

select * from finish();
rollback;
