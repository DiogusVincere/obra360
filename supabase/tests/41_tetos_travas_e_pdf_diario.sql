-- Tetos do plano gratuito, segunda rodada (migração 20270108000200): travas dos tetos, espaço por pessoa, EAP em toda
-- inserção, registros de progresso, cota diária de PDF, cotas por hora no limite exato e imutabilidade do ledger.
-- Os tetos reais são trocados dentro da transação por valores pequenos.
begin;
select plan(93);
\ir _fixtures.inc

create function tests.t41(p_n int) returns uuid language sql immutable as $$
  select ('41410000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.t41(int) to anon, authenticated;
create function tests.t41_login(p_name text) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform tests.login(p_name);
end $$;
grant execute on function tests.t41_login(text) to anon, authenticated;
create function tests.t41_today() returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date
$$;
grant execute on function tests.t41_today() to anon, authenticated;
-- Troca o teto de itens da EAP por um número fixo.
create function tests.t41_wbs_max(p_max int) returns void language plpgsql as $$
begin
  execute format('create or replace function app.wbs_max_nodes() returns int language sql stable set search_path = %L as $f$ select %s $f$',
    '', p_max);
end $$;

insert into public.organizations (id, name, created_by) values
  (tests.t41(900), 'Construtora C de admin_a (DEMONSTRATIVO)', tests.uid('admin_a'));
insert into public.organization_members (organization_id, profile_id, role, can_validate, can_publish, can_manage_users, created_by)
values (tests.t41(900), tests.uid('admin_a'), 'admin', true, true, true, tests.uid('admin_a'));
insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.t41(1), tests.org('A'), 'T1', 'Obra T1 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
  (tests.t41(2), tests.org('B'), 'T2', 'Obra T2 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_b')),
  (tests.t41(3), tests.t41(900), 'T3', 'Obra T3 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
  (tests.t41(4), tests.org('A'), 'T4', 'Obra T4 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a'));

create function tests.t41_att(p_n int, p_org uuid, p_project int, p_size bigint) returns void language sql as $$
  insert into public.attachments (id, organization_id, project_id, size_bytes, sha256_original, sha256_stored, upload_status,
    uploaded_at, author_id, created_by)
  values (tests.t41(p_n), p_org, tests.t41(p_project), p_size, repeat('a', 64), repeat('a', 64), 'complete', now(),
    tests.uid('admin_a'), tests.uid('admin_a'));
$$;

-- ---------------------------------------------------------------- travas dos tetos (10 + 2)
-- Pedidos simultâneos não cabem numa transação de teste: confere que cada teto conta sob trava.
create temp table t41_quota_fns (nsp text, fn text);
insert into t41_quota_fns values ('public', 'create_organization'), ('app', 'assert_storage_room'),
  ('public', 'take_progress_snapshot'), ('app', 'assert_pdf_daily_quota'), ('public', 'reserve_project_pdf'),
  ('public', 'reserve_project_photo'), ('public', 'prepare_report_pdf'), ('public', 'prepare_rdo_pdf'),
  ('public', 'request_data_export'), ('public', 'create_invitation');
select ok(pg_get_functiondef(p.oid) like '%pg_advisory_xact_lock%', format('%s conta sob trava', p.oid::regprocedure))
from pg_proc p join pg_namespace n on n.oid = p.pronamespace join t41_quota_fns q on (q.nsp, q.fn) = (n.nspname, p.proname)
order by p.proname;
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
  join t41_quota_fns q on (q.nsp, q.fn) = (n.nspname, p.proname)), 10, 'As 10 funções de teto existem (uma versão cada)');
select ok(exists (select 1 from pg_trigger where tgname = 'wbs_nodes_max_nodes' and tgrelid = 'public.wbs_nodes'::regclass
  and (tgtype & 1) = 0), 'O teto da EAP é um gatilho por comando, não por linha');

-- ---------------------------------------------------------------- empresas por pessoa: 3 e a 4ª (2)
create temp table t41_docs as
  select app.latest_document_ids(array['terms', 'privacy', 'dpa']::public.legal_document_kind[]) as ids;
grant select on t41_docs to authenticated;
select tests.t41_login('outsider');
select lives_ok($q$ do $t$ begin
    for i in 1..3 loop
      perform public.create_organization('Empresa ' || i || ' (DEMONSTRATIVO)', (select ids from t41_docs));
    end loop;
  end $t$ $q$, 'Uma pessoa cria 3 empresas');
select throws_ok($$ select public.create_organization('Empresa 4 (DEMONSTRATIVO)', (select ids from t41_docs)) $$,
  '23514', null, 'A 4ª empresa da mesma pessoa é recusada');
select tests.logout();

-- ---------------------------------------------------------------- ledger e auditoria imutáveis (5)
select ok((select count(*) from public.integrity_ledger) > 0 and (select count(*) from public.audit_logs) > 0,
  'Há linhas no ledger e na auditoria (os testes abaixo não passam por tabela vazia)');
select throws_ok($$ update public.audit_logs set actor_id = actor_id $$, '42501', null,
  'UPDATE na auditoria é recusado (até para o dono do banco)');
select throws_ok($$ update public.integrity_ledger set content_hash = content_hash $$, '42501', null,
  'UPDATE no ledger é recusado');
select throws_ok($$ delete from public.integrity_ledger $$, '42501', null, 'DELETE no ledger é recusado');
select throws_ok($$ truncate public.integrity_ledger $$, '42501', null, 'TRUNCATE no ledger é recusado');
select throws_ok($$ delete from public.audit_logs $$, '42501', null, 'DELETE na auditoria é recusado');
select throws_ok($$ truncate public.audit_logs $$, '42501', null, 'TRUNCATE na auditoria é recusado');
select ok((select count(*) from public.legal_documents) > 0 and (select count(*) from public.terms_acceptances) > 0,
  'Há termos publicados e aceites (os testes abaixo não passam por tabela vazia)');
select throws_ok($$ update public.legal_documents set content = content $$, '42501', null, 'UPDATE em termo publicado é recusado');
select throws_ok($$ delete from public.legal_documents $$, '42501', null, 'DELETE de termo é recusado');
select throws_ok($$ truncate public.legal_documents cascade $$, '42501', null, 'TRUNCATE de termos é recusado');
select throws_ok($$ update public.terms_acceptances set accepted_at = accepted_at $$, '42501', null, 'UPDATE em aceite é recusado');
select throws_ok($$ delete from public.terms_acceptances $$, '42501', null, 'DELETE de aceite é recusado');
select throws_ok($$ truncate public.terms_acceptances $$, '42501', null, 'TRUNCATE de aceites é recusado');

-- ---------------------------------------------------------------- espaço: teto da empresa no limite exato (2)
create or replace function app.storage_limits()
returns table (org_bytes bigint, global_bytes bigint)
language sql stable set search_path = '' as $$ select 1000000::bigint, 100000000::bigint $$;
create or replace function app.storage_owner_limit() returns bigint language sql stable set search_path = '' as $$
  select 100000000::bigint $$;
select tests.t41_att(101, tests.org('A'), 1, 600000);
select lives_ok($$ select app.assert_storage_room(tests.org('A'), 400000, false) $$,
  'Empresa que chega exatamente ao teto passa');
select throws_ok($$ select app.assert_storage_room(tests.org('A'), 400001, false) $$, 'P0507', null,
  'Um byte acima do teto da empresa é recusado');

-- ---------------------------------------------------------------- espaço: soma das empresas da mesma pessoa (4)
create or replace function app.storage_owner_limit() returns bigint language sql stable set search_path = '' as $$
  select 1000000::bigint $$;
select tests.t41_att(102, tests.t41(900), 3, 390000);
select lives_ok($$ select app.assert_storage_room(tests.t41(900), 10000, false) $$,
  'A soma das empresas de admin_a chega exatamente ao teto por pessoa e passa');
select throws_ok($$ select app.assert_storage_room(tests.t41(900), 10001, false) $$, 'P0507', null,
  'Um byte acima da soma das empresas da mesma pessoa é recusado, mesmo com a empresa C quase vazia');
select throws_like($$ select app.assert_storage_room(tests.t41(900), 10001, false) $$, '%criadas pela mesma pessoa%',
  'A mensagem diz que o teto é da soma das empresas da mesma pessoa');
select lives_ok($$ select app.assert_storage_room(tests.org('B'), 900000, false) $$,
  'Empresa de outra pessoa não entra na soma');
create or replace function app.storage_limits()
returns table (org_bytes bigint, global_bytes bigint)
language sql stable set search_path = '' as $$ select 1000000000000::bigint, 1000000000000::bigint $$;
create or replace function app.storage_owner_limit() returns bigint language sql stable set search_path = '' as $$
  select 1000000000000::bigint $$;

-- ---------------------------------------------------------------- EAP: teto em toda inserção (4)
select tests.t41_wbs_max(100);
select lives_ok(format($$ insert into public.wbs_nodes (id, organization_id, project_id, parent_id, kind, position, name,
    weight, measurement_method, requires_inspection, created_by)
  select gen_random_uuid(), %L, %L, null, 'group', i, 'Grupo ' || i || ' DEMONSTRATIVO', 1, null, null, %L
  from generate_series(1, 100) i $$, tests.org('A'), tests.t41(4), tests.uid('admin_a')),
  'Inserção direta de 100 itens de uma vez, que chega exatamente ao teto, passa');
select throws_ok(format($$ insert into public.wbs_nodes (id, organization_id, project_id, parent_id, kind, position, name,
    weight, measurement_method, requires_inspection, created_by)
  values (gen_random_uuid(), %L, %L, null, 'group', 101, 'Grupo 101 DEMONSTRATIVO', 1, null, null, %L) $$,
  tests.org('A'), tests.t41(4), tests.uid('admin_a')), '23514', null, 'Inserção direta além do teto é recusada');
-- Modelo próprio do teste (a empresa do fixture não tem modelo): 3 grupos.
insert into public.wbs_templates (id, organization_id, name, created_by)
values (tests.t41(800), tests.org('A'), 'Modelo 41 DEMONSTRATIVO', tests.uid('admin_a'));
insert into public.wbs_template_nodes (organization_id, template_id, kind, position, name, created_by)
select tests.org('A'), tests.t41(800), 'group', g, 'Etapa ' || g || ' DEMONSTRATIVO', tests.uid('admin_a')
from generate_series(1, 3) g;
create temp table t41_tpl as
  select t.id, (select count(*)::int from public.wbs_template_nodes n where n.template_id = t.id) as nodes
  from public.wbs_templates t where t.id = tests.t41(800);
grant select on t41_tpl to authenticated;
select tests.t41_wbs_max((select nodes from t41_tpl));
select tests.t41_login('admin_a');
select lives_ok($$ select public.apply_wbs_template(tests.t41(1), (select id from t41_tpl)) $$,
  'Modelo que chega exatamente ao teto entra na obra vazia');
select throws_ok($$ select public.apply_wbs_template(tests.t41(1), (select id from t41_tpl)) $$, '23514', null,
  'Modelo aplicado além do teto é recusado');
select tests.logout();
select tests.t41_wbs_max(5000);

-- ---------------------------------------------------------------- progresso: 20º aceito, 21º recusado (2)
insert into public.progress_snapshots (organization_id, project_id, kind, tree, created_by)
select tests.org('A'), tests.t41(4), 'manual', '[]', tests.uid('admin_a') from generate_series(1, 19);
select tests.t41_login('admin_a');
select lives_ok($$ select public.take_progress_snapshot(tests.t41(4)) $$, 'O 20º registro de progresso na hora passa');
select throws_ok($$ select public.take_progress_snapshot(tests.t41(4)) $$, 'P0429', null, 'O 21º é recusado');
select tests.logout();

-- ---------------------------------------------------------------- PDF do acervo da obra: 60 por pessoa e 180 por empresa (4)
-- Reservas com mais de 10 min não ocupam espaço pendente, mas ainda contam na hora.
insert into app.project_pdf_uploads (organization_id, project_id, created_by, created_at)
select tests.org('A'), tests.t41(1), tests.uid('eng_a'), now() - interval '11 minutes' from generate_series(1, 59);
select lives_ok($$ select public.reserve_project_pdf(tests.uid('eng_a'), tests.org('A'), tests.t41(1)) $$,
  'O 60º envio de PDF da pessoa na hora passa');
select throws_ok($$ select public.reserve_project_pdf(tests.uid('eng_a'), tests.org('A'), tests.t41(1)) $$, 'P0429', null,
  'O 61º envio de PDF da pessoa na hora é recusado');
delete from app.project_pdf_uploads;
insert into app.project_pdf_uploads (organization_id, project_id, created_by, created_at)
select tests.org('A'), tests.t41(1), tests.uid('col_a'), now() - interval '11 minutes' from generate_series(1, 179);
select lives_ok($$ select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.t41(1)) $$,
  'O 180º envio de PDF da empresa na hora passa');
select throws_ok($$ select public.reserve_project_pdf(tests.uid('eng_a'), tests.org('A'), tests.t41(1)) $$, 'P0429', null,
  'O 181º envio de PDF da empresa na hora é recusado, mesmo para quem não enviou nenhum');
delete from app.project_pdf_uploads;

-- ---------------------------------------------------------------- fotos: 1.500 tentativas por empresa na hora (3)
insert into app.project_photo_uploads (id, organization_id, project_id, created_by, attempts, last_attempt_at)
values (tests.t41(200), tests.org('A'), tests.t41(1), tests.uid('col_a'), 1499, now());
select lives_ok($$ select public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.t41(1), tests.t41(201)) $$,
  'A tentativa 1.500 da empresa na hora passa');
select throws_ok($$ select public.reserve_project_photo(tests.uid('eng_a'), tests.org('A'), tests.t41(1), tests.t41(202)) $$,
  'P0429', null, 'A tentativa 1.501 da empresa na hora é recusada, mesmo para quem não enviou nenhuma');
select lives_ok($$ select public.reserve_project_photo(tests.uid('admin_b'), tests.org('B'), tests.t41(2), tests.t41(203)) $$,
  'Outra empresa continua enviando');
delete from app.project_photo_uploads;

-- ---------------------------------------------------------------- relatórios: 60º da empresa aceito, 61º recusado (2)
insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end, data, content_hash,
  publish_to_client, created_by)
select gen_random_uuid(), tests.org('A'), tests.t41(1), 'photo', current_date, current_date, '{}', repeat('a', 64), false,
  tests.uid('col_a')
from generate_series(1, 59);
select lives_ok($$ select public.prepare_report_pdf(tests.uid('admin_a'), tests.org('A'), tests.t41(1), tests.t41(300),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, 'O 60º relatório novo da empresa na hora passa');
select throws_ok($$ select public.prepare_report_pdf(tests.uid('eng_a'), tests.org('A'), tests.t41(1), tests.t41(301),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, 'P0429', null, 'O 61º é recusado');
-- Snapshot é imutável por gatilho; a limpeza do teste desliga os gatilhos só neste comando (as 59 linhas não têm vínculo).
set local session_replication_role = replica;
delete from public.report_snapshots where organization_id = tests.org('A') and created_by = tests.uid('col_a');
set local session_replication_role = origin;

-- ---------------------------------------------------------------- PDF: cota diária por empresa e global (11)
delete from app.pdf_render_attempts;
create or replace function app.pdf_daily_limits() returns table (org_per_day int, global_per_day int)
language sql stable set search_path = '' as $$ select 3, 5 $$;
select lives_ok($$ select public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.t41(2), tests.t41(310),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, 'Empresa B: 1ª tentativa de gerar PDF');
select is((select count(*)::int from app.pdf_render_attempts where organization_id = tests.org('B') and kind = 'report'), 1,
  'A tentativa de gerar o relatório foi contada');
-- Falha na geração: a concessão vence e a pessoa tenta o mesmo relatório de novo.
update app.report_pdf_leases set expires_at = clock_timestamp() - interval '1 second' where report_id = tests.t41(310);
select lives_ok($$ select public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.t41(2), tests.t41(310),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, 'Repetir o mesmo relatório depois de uma falha é aceito');
select is((select count(*)::int from app.pdf_render_attempts where organization_id = tests.org('B')), 2,
  'Repetir o mesmo relatório depois de uma falha também gasta a cota');
select lives_ok($$ select public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.t41(2), tests.t41(310),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, 'Reabrir enquanto a geração está em andamento é aceito');
select is((select count(*)::int from app.pdf_render_attempts where organization_id = tests.org('B')), 2,
  'Sem nova concessão, nada foi contado');
insert into app.pdf_render_attempts (organization_id, kind, created_by) values (tests.org('B'), 'rdo', tests.uid('admin_b'));
select throws_like($$ select public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.t41(2), tests.t41(311),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, '%limite de 3 PDFs por dia%21h%',
  'Relatório e RDO somados chegam à cota diária da empresa: a 4ª é recusada e diz quando tentar de novo');
select throws_ok($$ select public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.t41(2), tests.t41(311),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, 'P0429', null, 'A recusa da cota diária é P0429');
insert into app.pdf_render_attempts (organization_id, kind, created_by) values (tests.org('A'), 'rdo', tests.uid('admin_a'));
select lives_ok($$ select public.prepare_report_pdf(tests.uid('admin_a'), tests.org('A'), tests.t41(1), tests.t41(320),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, 'Empresa A ainda gera: 5ª tentativa do dia no total');
select throws_like($$ select public.prepare_report_pdf(tests.uid('admin_a'), tests.org('A'), tests.t41(1), tests.t41(321),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, '%não é problema só da sua empresa%21h%',
  'A 6ª tentativa do dia no total é recusada pelo teto global, com a hora da renovação');
update app.pdf_render_attempts set created_at = date_trunc('day', now() at time zone 'UTC') at time zone 'UTC' - interval '1 second';
select lives_ok($$ select public.prepare_report_pdf(tests.uid('admin_a'), tests.org('A'), tests.t41(1), tests.t41(321),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, 'Tentativas do dia UTC anterior não contam');
insert into app.pdf_render_attempts (organization_id, kind, created_by)
values (tests.org('A'), 'rdo', tests.uid('admin_a')), (tests.org('A'), 'rdo', tests.uid('admin_a'));
select throws_like($$ select public.prepare_report_pdf(tests.uid('admin_a'), tests.t41(900), tests.t41(3), tests.t41(330),
    'photo', tests.t41_today(), tests.t41_today(), false) $$, '%criadas pela mesma pessoa chegaram juntas ao limite de 3%',
  'Empresas do mesmo dono somam a cota diária: a empresa C, sem PDF no dia, é recusada porque A já gastou a cota');

-- ---------------------------------------------------------------- nome da obra (1)
select throws_ok(format($$ insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
  values (%L, %L, 'T9', repeat('n', 201), 'residential_new', 'lump_sum', 'in_progress', %L) $$,
  tests.t41(9), tests.org('A'), tests.uid('admin_a')), '23514', null, 'Nome de obra com mais de 200 caracteres é recusado');

-- ---------------------------------------------------------------- espaço do PDF de RDO e da exportação (4)
select ok(pg_get_functiondef('public.prepare_rdo_pdf'::regproc) like '%assert_storage_room%',
  'Gerar PDF de RDO confere o espaço');
select ok(pg_get_functiondef('public.finalize_rdo_pdf'::regproc) like '%assert_storage_room(p_org, p_size, false)%',
  'Finalizar PDF de RDO confere o espaço com o tamanho real');
select ok(pg_get_functiondef('app.storage_used'::regproc) like '%daily_report_pdf_leases%',
  'Reserva de PDF de RDO em andamento entra no espaço');
-- Exportação pronta ocupando espaço: não entra no teto da empresa; no total geral conta uma vez.
select set_config('tests.used', app.storage_used(tests.t41(900), false)::text, true);
insert into storage.objects (bucket_id, name, metadata)
values ('org-exports', tests.t41(900) || '/' || tests.t41(700) || '/parte-1.zip', '{"size":"7000"}');
select is(app.storage_used(tests.t41(900), false) - current_setting('tests.used')::bigint, 0::bigint,
  'ZIP da exportação não entra no espaço da empresa: exportar não bloqueia as fotos');
do $do$ begin
  execute format('create or replace function app.storage_limits() returns table (org_bytes bigint, global_bytes bigint) '
    || 'language sql stable set search_path = %L as $f$ select 1000000000000::bigint, %s::bigint $f$',
    '', app.storage_used(null, false) + 7000 + 100);
end $do$;
select lives_ok($$ select app.assert_storage_room(tests.t41(900), 100, false) $$,
  'Com a exportação pronta, a foto da empresa passa quando o total geral (ZIP contado uma vez) chega ao teto');
select throws_ok($$ select app.assert_storage_room(tests.t41(900), 101, false) $$, 'P0507', null,
  'Um byte acima do total geral, com o ZIP contado, é recusado');
create or replace function app.storage_limits()
returns table (org_bytes bigint, global_bytes bigint)
language sql stable set search_path = '' as $$ select 1000000000000::bigint, 1000000000000::bigint $$;

-- ---------------------------------------------------------------- RDO salvo sem mudança não regrava (3)
select tests.t41_login('eng_a');
select is(public.save_daily_report_draft(tests.org('A'), tests.t41(4), tests.t41(500), date '2026-11-03', 0,
  p_workforce => jsonb_build_array(jsonb_build_object('id', tests.t41(501), 'role_name', 'Pedreiro DEMONSTRATIVO',
    'own_or_third', 'own', 'quantity', 2))), 1, 'Primeiro salvamento do RDO');
select public.save_daily_report_draft(tests.org('A'), tests.t41(4), tests.t41(500), date '2026-11-03', 1,
  p_workforce => jsonb_build_array(jsonb_build_object('id', tests.t41(501), 'role_name', 'Pedreiro DEMONSTRATIVO',
    'own_or_third', 'own', 'quantity', 2)));
select tests.logout();
select is((select count(*)::int from public.audit_logs where table_name = 'daily_report_entries' and row_id = tests.t41(501)::text),
  1, 'Salvar de novo sem mudança não regrava nem audita a linha do efetivo');
select tests.t41_login('eng_a');
select public.save_daily_report_draft(tests.org('A'), tests.t41(4), tests.t41(500), date '2026-11-03', 2,
  p_workforce => jsonb_build_array(jsonb_build_object('id', tests.t41(501), 'role_name', 'Pedreiro DEMONSTRATIVO',
    'own_or_third', 'own', 'quantity', 3)));
select tests.logout();
select is((select count(*)::int from public.audit_logs where table_name = 'daily_report_entries' and row_id = tests.t41(501)::text),
  2, 'Com mudança, a linha é gravada e auditada');

-- ---------------------------------------------------------------- gravações auditadas por hora (5)
select ok(exists (select 1 from pg_trigger where tgrelid = 'public.audit_logs'::regclass
  and tgname = 'audit_logs_write_limit' and (tgtype & 1) = 0), 'Teto de gravações é um gatilho por comando em audit_logs');
create or replace function app.audit_write_limits() returns table (actor_per_hour integer, org_per_hour integer)
language sql immutable set search_path = '' as $$ select 3, 1000 $$;
select set_config('request.jwt.claims', json_build_object('sub', tests.t41(950), 'role', 'authenticated')::text, true);
select lives_ok($$ insert into public.audit_logs (organization_id, table_name, row_id, action, actor_id)
  select tests.t41(900), 't41', g::text, 'INSERT', tests.t41(950) from generate_series(1, 3) g $$,
  'Pessoa no limite exato de gravações na hora passa');
select throws_ok($$ insert into public.audit_logs (organization_id, table_name, row_id, action, actor_id)
  values (tests.t41(900), 't41', '4', 'INSERT', tests.t41(950)) $$, 'PT429', null,
  'Uma gravação acima do teto por pessoa é recusada com PT429 (HTTP 429: a fila espera e tenta de novo)');
select set_config('request.jwt.claims', json_build_object('sub', tests.t41(950))::text, true);
select lives_ok($$ insert into public.audit_logs (organization_id, table_name, row_id, action, actor_id)
  values (tests.t41(900), 't41', '5', 'INSERT', tests.t41(950)) $$,
  'Função de servidor (token sem papel authenticated) não entra no teto');
create or replace function app.audit_write_limits() returns table (actor_per_hour integer, org_per_hour integer)
language sql immutable set search_path = '' as $$ select 1000, 3 $$;
select set_config('request.jwt.claims', json_build_object('sub', tests.t41(951), 'role', 'authenticated')::text, true);
select throws_ok($$ insert into public.audit_logs (organization_id, table_name, row_id, action, actor_id)
  values (tests.t41(900), 't41', '6', 'INSERT', tests.t41(951)) $$, 'PT429', null,
  'Empresa acima do teto na hora é recusada, mesmo para outra pessoa');
select lives_ok($$ insert into public.audit_logs (organization_id, table_name, row_id, action, actor_id)
  values (null, 't41', '7', 'INSERT', tests.t41(951)) $$, 'Registro sem empresa conta só na pessoa');
select is((select array_agg(c.actor_key::text || ':' || c.org_key::text order by c.actor_key) from app.write_counters c
  where c.hour = date_trunc('hour', now()) and c.actor_key in (tests.t41(950), tests.t41(951))),
  array[tests.t41(950)::text || ':' || tests.t41(900)::text, tests.t41(951)::text || ':00000000-0000-0000-0000-000000000000'],
  'Cada pessoa tem a própria linha de contador por empresa; empresa ausente vira o uuid nulo');
select set_config('request.jwt.claims', '', true);
create or replace function app.audit_write_limits() returns table (actor_per_hour integer, org_per_hour integer)
language sql immutable set search_path = '' as $$ select 20000, 60000 $$;

-- ---------------------------------------------------------------- EAP: teto depois da trava (2)
select ok(pg_get_functiondef('public.duplicate_wbs_subtree'::regproc) ~ 'pg_advisory_xact_lock\(hashtext\(root\.project_id::text\)\).*can_manage_projects.*if \(select count',
  'Duplicar relê o item e o papel e confere o teto da EAP depois da trava da obra');
select ok(pg_get_functiondef('public.apply_wbs_template'::regproc) like '%wbs_max_nodes()%wbs_max_checked%',
  'Aplicar modelo confere o teto uma vez, depois da trava');

-- ---------------------------------------------------------------- tamanho de texto do cliente (2)
select throws_ok(format($$ insert into public.clients (organization_id, name, person_type, created_by)
  values (%L, repeat('c', 201), 'PF', %L) $$, tests.org('A'), tests.uid('admin_a')), '23514', null,
  'Nome de cliente com mais de 200 caracteres é recusado');
select throws_ok(format($$ insert into public.clients (organization_id, name, person_type, notes, created_by)
  values (%L, 'Cliente DEMONSTRATIVO', 'PF', repeat('n', 2001), %L) $$, tests.org('A'), tests.uid('admin_a')), '23514', null,
  'Observação de cliente com mais de 2.000 caracteres é recusada');

-- ---------------------------------------------------------------- reservas abertas por pessoa (4)
select lives_ok($$ select public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.t41(1), tests.t41(g))
  from generate_series(601, 603) g $$, 'Três fotos em envio ao mesmo tempo passam');
select throws_ok($$ select public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.t41(1), tests.t41(604)) $$,
  'P0429', null, 'A quarta foto em envio ao mesmo tempo espera (429 na função: fica na fila)');
select lives_ok($$ select public.reserve_project_pdf(tests.uid('eng_a'), tests.org('A'), tests.t41(1)) from generate_series(1, 3) $$,
  'Três PDFs da obra em envio ao mesmo tempo passam');
select throws_ok($$ select public.reserve_project_pdf(tests.uid('eng_a'), tests.org('A'), tests.t41(1)) $$, 'P0429', null,
  'O quarto PDF em envio ao mesmo tempo espera');

-- ---------------------------------------------------------------- devolução da tentativa de PDF (7)
delete from app.pdf_render_attempts;
create or replace function app.pdf_daily_limits() returns table (org_per_day int, global_per_day int)
language sql stable set search_path = '' as $$ select 15, 40 $$;
create temp table t41_lease (n int primary key, token uuid);
create function tests.t41_prepare(p_n int) returns void language sql as $$
  insert into t41_lease select p_n, (public.prepare_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.t41(2), tests.t41(p_n),
    'photo', tests.t41_today(), tests.t41_today(), false) ->> 'leaseToken')::uuid;
$$;
create function tests.t41_release(p_n int, p_unused boolean) returns boolean language sql as $$
  select public.release_report_pdf(tests.uid('admin_b'), tests.org('B'), tests.t41(2), tests.t41(p_n),
    (select token from t41_lease where n = p_n), p_unused);
$$;
select tests.t41_prepare(340);
select ok(tests.t41_release(340, true), 'Navegador não usado: a reserva é solta');
select is((select count(*)::int from app.pdf_render_attempts), 0, 'E a tentativa volta para a cota');
select is(tests.t41_release(340, true), false, 'A mesma reserva não devolve duas vezes');
select tests.t41_prepare(341);
select ok(tests.t41_release(341, false), 'Navegador usado: a reserva é solta sem devolver');
select is((select count(*)::int from app.pdf_render_attempts), 1, 'A tentativa que usou o navegador continua contada');
select tests.t41_prepare(342);
select ok(tests.t41_release(342, true), 'Outra reserva devolve a própria tentativa');
select is((select count(*)::int from app.pdf_render_attempts where lease = (select token from t41_lease where n = 341)), 1,
  'A devolução não apaga a tentativa de outra reserva');

select * from finish();
rollback;
