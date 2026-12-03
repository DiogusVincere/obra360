-- C-02: rascunho, isolamento, fechamento, trilha e adendo.
begin;
select no_plan();
\ir _fixtures.inc

create function tests.rdo_id(n int) returns uuid language sql immutable as $$
  select ('30000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.rdo_id(int) to authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by)
values (tests.rdo_id(1), tests.org('A'), 'RDO-1', 'Obra RDO DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.rdo_id(2), tests.org('A'), 'RDO-2', 'Outra obra DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a'));
insert into public.project_members (organization_id, project_id, profile_id, created_by)
values (tests.org('A'), tests.rdo_id(1), tests.uid('col_a'), tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.rdo_id(3), tests.org('A'), 'Cliente DEMONSTRATIVO', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
values (tests.org('A'), tests.rdo_id(1), tests.rdo_id(3), tests.uid('admin_a'));

create function tests.rdo_workforce(p_quantity numeric) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('id', tests.rdo_id(20),
    'role_name', 'Equipe DEMONSTRATIVA', 'own_or_third', 'own', 'quantity', p_quantity));
$$;
grant execute on function tests.rdo_workforce(numeric) to authenticated;

select tests.login('col_a');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10), date '2026-12-03',
  0, 'sun', 'rain', true, false, tests.rdo_workforce(3)), 1, 'Colaborador atribuído grava clima e efetivo');
select is((select row(weather_morning, weather_afternoon, workable_morning, workable_afternoon)::text
  from public.daily_reports where id = tests.rdo_id(10)), '(sun,rain,t,f)', 'Rascunho guarda clima e condição dos dois turnos');
select is((select quantity from public.daily_report_entries where id = tests.rdo_id(20)), 3::numeric, 'Efetivo guarda quantidade');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(2), tests.rdo_id(11),
  date '2026-12-03', 0) $$, '42501', null, 'Colaborador não grava rascunho de outra obra');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(11),
  date '2026-12-03', 0) $$, '23505', null, 'Só um RDO por obra e data');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10),
  date '2026-12-03', 0, p_workforce => tests.rdo_workforce(4)) $$, '40001', null, 'Revisão antiga não sobrescreve rascunho');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10),
  date '2026-12-03', 1, p_workforce => tests.rdo_workforce(-1)) $$, '23514', null, 'Número de pessoas inválido é rejeitado');
select is((select revision from public.daily_reports where id = tests.rdo_id(10)), 1, 'Falha no efetivo preserva a revisão anterior');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10), date '2026-12-03',
  1, 'cloud', 'rain', true, false, tests.rdo_workforce(4)), 2, 'Equipe atualiza rascunho com revisão atual');
select is((select count(*)::int from public.daily_report_entries where daily_report_id = tests.rdo_id(10)), 1,
  'Editar quantidade preserva uma única linha por identificador');
select throws_ok($$ select public.close_daily_report(tests.rdo_id(10), 2) $$, '42501', null, 'Colaborador não fecha RDO');
select throws_ok($$ update public.daily_reports set revision = 9 where id = tests.rdo_id(10) $$,
  '42501', null, 'REST não contorna controle de revisão do rascunho');
select tests.login('eng_a');
select throws_ok($$ select public.add_daily_report_addendum(tests.rdo_id(10), 'Adendo DEMONSTRATIVO') $$,
  '23514', null, 'Adendo só em RDO fechado');
select throws_ok($$ select public.close_daily_report(tests.rdo_id(10), 1) $$,
  '40001', null, 'Fechamento exige a revisão conferida pelo engenheiro');
select lives_ok($$ select public.close_daily_report(tests.rdo_id(10), 2) $$, 'Engenheiro fecha RDO');
select is((select status::text from public.daily_reports where id = tests.rdo_id(10)), 'closed', 'RDO foi fechado');
select is((select closed_by from public.daily_reports where id = tests.rdo_id(10)), tests.uid('eng_a'), 'Registra autor do fechamento');
select is(public.close_daily_report(tests.rdo_id(10), 2), (select content_hash from public.daily_reports where id = tests.rdo_id(10)),
  'Retentativa de fechamento retorna o hash já registrado');

select tests.login('admin_a');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10),
  date '2026-12-03', 2) $$, '42501', null, 'Admin não edita RDO fechado');
select throws_ok($$ select public.add_daily_report_addendum(tests.rdo_id(10), ' ') $$,
  '23514', null, 'Adendo vazio é rejeitado');
select is(public.add_daily_report_addendum(tests.rdo_id(10), 'Correção DEMONSTRATIVA', tests.rdo_id(30)),
  tests.rdo_id(30), 'Admin registra adendo');
select is(public.add_daily_report_addendum(tests.rdo_id(10), 'Correção DEMONSTRATIVA', tests.rdo_id(30)),
  tests.rdo_id(30), 'Retentativa não duplica adendo');
select throws_ok($$ select public.add_daily_report_addendum(tests.rdo_id(10), 'Outro texto DEMONSTRATIVO', tests.rdo_id(30)) $$,
  '42501', null, 'Mesmo id não altera adendo existente');
select tests.login('col_a');
select throws_ok($$ select public.add_daily_report_addendum(tests.rdo_id(10), 'Correção DEMONSTRATIVA') $$,
  '42501', null, 'Colaborador não registra adendo');
select is((select count(*)::int from public.daily_report_addenda where daily_report_id = tests.rdo_id(10)), 1,
  'Colaborador atribuído lê adendo');

select tests.logout();
select is((select r.content_hash = app.sha256_jsonb(app.rdo_close_payload(r, r.closed_at, r.closed_by))
  from public.daily_reports r where r.id = tests.rdo_id(10)), true, 'Hash canônico continua válido após adendo');
select is((select r.prev_chain_hash = l.prev_hash and r.content_hash = l.content_hash
  from public.daily_reports r join public.integrity_ledger l
    on l.organization_id = r.organization_id and l.entity = 'daily_reports' and l.entity_id = r.id
  where r.id = tests.rdo_id(10)), true, 'Fechamento registra hash e encadeamento da Fundação');
select is((select count(*)::int from public.integrity_ledger where organization_id = tests.org('A') and entity = 'daily_report_addenda'),
  1, 'O adendo deixa trilha única');
select throws_ok($$ update public.daily_reports set weather_morning = 'storm' where id = tests.rdo_id(10) $$,
  '42501', null, 'Até manutenção é bloqueada ao editar RDO fechado');
select throws_ok($$ delete from public.daily_reports where id = tests.rdo_id(10) $$,
  '42501', null, 'RDO fechado não pode ser apagado');
select throws_ok($$ update public.daily_report_entries set quantity = 9 where id = tests.rdo_id(20) $$,
  '42501', null, 'Efetivo de RDO fechado não muda');
select throws_ok($$ delete from public.daily_report_entries where id = tests.rdo_id(20) $$,
  '42501', null, 'Efetivo de RDO fechado não pode ser apagado');
select throws_ok($$ insert into public.daily_report_entries (organization_id, project_id, daily_report_id, role_name, own_or_third, quantity, created_by)
  values (tests.org('A'), tests.rdo_id(1), tests.rdo_id(10), 'DEMONSTRATIVO', 'third', 2, tests.uid('admin_a')) $$,
  '42501', null, 'Não se acrescenta efetivo ao RDO fechado');
select throws_ok($$ update public.daily_report_addenda set text = 'Alteração DEMONSTRATIVA' where id = tests.rdo_id(30) $$,
  '42501', null, 'Adendo é imutável');
select throws_ok($$ delete from public.daily_report_addenda where id = tests.rdo_id(30) $$,
  '42501', null, 'Adendo não pode ser apagado');

create function tests.rdo_denied(p_actor text) returns setof text language plpgsql as $$
begin
  return next is((select count(*)::int from public.daily_reports), 0, p_actor || ' não lê RDO');
  return next is((select count(*)::int from public.daily_report_entries), 0, p_actor || ' não lê efetivo');
  return next is((select count(*)::int from public.daily_report_addenda), 0, p_actor || ' não lê adendo');
  return next throws_ok('select public.save_daily_report_draft(tests.org(''A''), tests.rdo_id(1), tests.rdo_id(11), date ''2026-12-04'', 0)',
    '42501', null, p_actor || ' não cria rascunho');
  return next throws_ok('select public.close_daily_report(tests.rdo_id(10), 2)',
    '42501', null, p_actor || ' não fecha');
  return next throws_ok('select public.add_daily_report_addendum(tests.rdo_id(10), ''DEMONSTRATIVO'')',
    '42501', null, p_actor || ' não cria adendo');
end;
$$;
grant execute on function tests.rdo_denied(text) to authenticated;
select tests.login('admin_b');
select tests.rdo_denied('Admin de outra empresa');
select tests.login('cli_a');
select tests.rdo_denied('Cliente vinculado');
select tests.login('outsider');
select tests.rdo_denied('Usuário sem vínculo');
select tests.logout();
select ok(not has_table_privilege('anon', 'public.daily_reports', 'SELECT')
  and not has_table_privilege('anon', 'public.daily_report_entries', 'SELECT')
  and not has_table_privilege('anon', 'public.daily_report_addenda', 'SELECT'),
  'Anônimo não acessa as tabelas de RDO');
select ok(not has_function_privilege('anon', 'public.close_daily_report(uuid,integer)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.add_daily_report_addendum(uuid,text,uuid)', 'EXECUTE')
  and not has_function_privilege('anon',
    'public.save_daily_report_draft(uuid,uuid,uuid,date,integer,public.daily_report_weather,public.daily_report_weather,boolean,boolean,jsonb)', 'EXECUTE'),
  'Anônimo não executa as RPCs de RDO');
select ok(not has_table_privilege('service_role', 'public.daily_reports', 'UPDATE')
  and not has_table_privilege('service_role', 'public.daily_reports', 'INSERT')
  and not has_table_privilege('service_role', 'public.daily_report_addenda', 'INSERT'),
  'Papel de serviço não cria fechamento ou adendo por DML direto');

select * from finish();
rollback;
