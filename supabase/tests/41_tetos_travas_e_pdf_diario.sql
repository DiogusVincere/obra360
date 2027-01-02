-- Tetos do plano gratuito, segunda rodada (migração 20270108000200): travas dos tetos, espaço por pessoa, EAP em toda
-- inserção, registros de progresso, cota diária de PDF, cotas por hora no limite exato e imutabilidade do ledger.
-- Os tetos reais são trocados dentro da transação por valores pequenos.
begin;
select plan(52);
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
create temp table t41_tpl as
  select t.id, (select count(*)::int from public.wbs_template_nodes n where n.template_id = t.id) as nodes
  from public.wbs_templates t where t.organization_id = tests.org('A') and t.name = 'Padrão da empresa';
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
delete from public.report_snapshots where organization_id = tests.org('A') and created_by = tests.uid('col_a');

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

-- ---------------------------------------------------------------- nome da obra (1)
select throws_ok(format($$ insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
  values (%L, %L, 'T9', repeat('n', 201), 'residential_new', 'lump_sum', 'in_progress', %L) $$,
  tests.t41(9), tests.org('A'), tests.uid('admin_a')), '23514', null, 'Nome de obra com mais de 200 caracteres é recusado');

select * from finish();
rollback;
