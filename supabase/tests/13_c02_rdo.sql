-- C-02: rascunho, isolamento, fechamento, trilha e adendo.
begin;
select plan(252);
\ir _fixtures.inc

create function tests.rdo_id(n int) returns uuid language sql immutable as $$
  select ('30000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.rdo_id(int) to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by)
values (tests.rdo_id(1), tests.org('A'), 'RDO-1', 'Obra RDO DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.rdo_id(2), tests.org('A'), 'RDO-2', 'Outra obra DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.rdo_id(4), tests.org('B'), 'RDO-B', 'Obra de outra empresa DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_b'));
insert into public.project_members (organization_id, project_id, profile_id, created_by)
values (tests.org('A'), tests.rdo_id(1), tests.uid('col_a'), tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.rdo_id(3), tests.org('A'), 'Cliente DEMONSTRATIVO', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
values (tests.org('A'), tests.rdo_id(1), tests.rdo_id(3), tests.uid('admin_a'));
insert into auth.users (id, email, aud, role, email_confirmed_at)
values (tests.rdo_id(5), 'cliente-sem-obra-demonstrativo@teste.local', 'authenticated', 'authenticated', now());
insert into public.organization_members (organization_id, profile_id, role, created_by)
values (tests.org('A'), tests.rdo_id(5), 'client', tests.uid('admin_a'));
update public.profiles set full_name = 'Engenharia DEMONSTRATIVA' where id = tests.uid('eng_a');
update public.profiles set full_name = 'Administração DEMONSTRATIVA' where id = tests.uid('admin_a');

create function tests.rdo_workforce(p_quantity numeric) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('id', tests.rdo_id(20),
    'role_name', 'Equipe DEMONSTRATIVA', 'own_or_third', 'own', 'quantity', p_quantity));
$$;
grant execute on function tests.rdo_workforce(numeric) to authenticated;

select tests.login('col_a');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10), date '2026-11-03',
  0, 'sun', 'rain', true, false, tests.rdo_workforce(3),
  p_afternoon_note => 'Chuva DEMONSTRATIVA impediu atividades no turno'), 1, 'Colaborador atribuído grava clima e efetivo');
select is((select row(weather_morning, weather_afternoon, workable_morning, workable_afternoon)::text
  from public.daily_reports where id = tests.rdo_id(10)), '(sun,rain,t,f)', 'Rascunho guarda clima e condição dos dois turnos');
select is((select quantity from public.daily_report_entries where id = tests.rdo_id(20)), 3::numeric, 'Efetivo guarda quantidade');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(2), tests.rdo_id(11),
  date '2026-11-03', 0) $$, '42501', null, 'Colaborador não grava rascunho de outra obra');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(11),
  date '2026-11-03', 0) $$, '23505', null, 'Só um RDO por obra e data');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10),
  date '2026-11-03', 0, p_workforce => tests.rdo_workforce(4)) $$, '40001', null, 'Revisão antiga não sobrescreve rascunho');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10),
  date '2026-11-03', 1, p_workforce => tests.rdo_workforce(-1)) $$, '23514', null, 'Número de pessoas inválido é rejeitado');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10),
  date '2026-11-03', 1, p_workforce => tests.rdo_workforce(3) || tests.rdo_workforce(4)) $$,
  '23514', null, 'Id de efetivo duplicado é rejeitado');
select is((select revision from public.daily_reports where id = tests.rdo_id(10)), 1, 'Falha no efetivo preserva a revisão anterior');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10), date '2026-11-03',
  1, 'cloud', 'rain', true, false, tests.rdo_workforce(4),
  p_afternoon_note => 'Chuva DEMONSTRATIVA interrompeu o serviço à tarde', p_operation => tests.rdo_id(90)), 2,
  'Equipe atualiza rascunho com revisão atual');
select is((select count(*)::int from public.daily_report_entries where daily_report_id = tests.rdo_id(10)), 1,
  'Editar quantidade preserva uma única linha por identificador');
select throws_ok($$ select public.close_daily_report(tests.rdo_id(10), 2) $$, '42501', null, 'Colaborador não fecha RDO');
select throws_ok($$ update public.daily_reports set revision = 9 where id = tests.rdo_id(10) $$,
  '42501', null, 'REST não contorna controle de revisão do rascunho');
select tests.login('eng_a');
select is((select quantity from public.daily_report_entries where id = tests.rdo_id(20)), 4::numeric,
  'Atualizar o efetivo preserva o id e grava a nova quantidade');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10),
  date '2026-11-05', 0) $$, '42501', null, 'Id de RDO não pode ser reutilizado em outro dia');
select throws_ok($$ select public.add_daily_report_addendum(tests.rdo_id(10), 'Adendo DEMONSTRATIVO') $$,
  '23514', null, 'Adendo só em RDO fechado');
select throws_ok($$ select public.close_daily_report(tests.rdo_id(10), 1) $$,
  '40001', null, 'Fechamento exige a revisão conferida pelo engenheiro');
select set_config('request.headers', '{"x-real-ip":"198.51.100.12","user-agent":"Navegador DEMONSTRATIVO"}', true);
select lives_ok($$ select public.close_daily_report(tests.rdo_id(10), 2) $$, 'Engenheiro fecha RDO');
select set_config('request.headers', '{}', true);
select is((select status::text from public.daily_reports where id = tests.rdo_id(10)), 'closed', 'RDO foi fechado');
select is((select closed_by from public.daily_reports where id = tests.rdo_id(10)), tests.uid('eng_a'), 'Registra autor do fechamento');
select is((select closed_by_name from public.daily_reports where id = tests.rdo_id(10)), 'Engenharia DEMONSTRATIVA',
  'Fechamento guarda o nome de autoria');
select is(public.close_daily_report(tests.rdo_id(10), 2), (select content_hash from public.daily_reports where id = tests.rdo_id(10)),
  'Retentativa de fechamento retorna o hash já registrado');
select tests.login('col_a');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10), date '2026-11-03',
  1, 'cloud', 'rain', true, false, tests.rdo_workforce(4),
  p_afternoon_note => 'Chuva DEMONSTRATIVA interrompeu o serviço à tarde', p_operation => tests.rdo_id(90)), 2,
  'Reenvio da mesma operação após fechamento confirma a revisão já aplicada');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10), date '2026-11-03',
  1, 'cloud', 'rain', true, false, tests.rdo_workforce(5), p_operation => tests.rdo_id(90)) $$,
  '42501', null, 'Uma operação confirmada não aceita outro conteúdo');
select tests.login('eng_a');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10), date '2026-11-03',
  1, 'cloud', 'rain', true, false, tests.rdo_workforce(4),
  p_afternoon_note => 'Chuva DEMONSTRATIVA interrompeu o serviço à tarde', p_operation => tests.rdo_id(90)) $$,
  '42501', null, 'Outro ator autorizado na obra não reutiliza o recibo');

select throws_ok($$ select ip from app.daily_report_closure_proofs where daily_report_id = tests.rdo_id(10) $$,
  '42501', null, 'Engenheiro não lê o comprovante privado');
select tests.login('admin_a');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(10),
  date '2026-11-03', 2) $$, '42501', null, 'Admin não edita RDO fechado');
select throws_ok($$ select public.add_daily_report_addendum(tests.rdo_id(10), ' ') $$,
  '23514', null, 'Adendo vazio é rejeitado');
select is(public.add_daily_report_addendum(tests.rdo_id(10), 'Correção DEMONSTRATIVA', tests.rdo_id(30)),
  tests.rdo_id(30), 'Admin registra adendo');
select is((select author_name from public.daily_report_addenda where id = tests.rdo_id(30)), 'Administração DEMONSTRATIVA',
  'Adendo guarda o nome de autoria');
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
select is((select count(*)::int from app.daily_report_closure_proofs where daily_report_id = tests.rdo_id(10)), 1,
  'Retentativa mantém um único comprovante de fechamento');
select is((select ip from app.daily_report_closure_proofs where daily_report_id = tests.rdo_id(10)), '198.51.100.12'::inet,
  'Comprovante registra o IP do fechamento');
select is((select user_agent from app.daily_report_closure_proofs where daily_report_id = tests.rdo_id(10)),
  'Navegador DEMONSTRATIVO', 'Comprovante registra o agente do fechamento');
select is((select r.content_hash = app.sha256_jsonb(app.rdo_close_payload(r, r.closed_at, r.closed_by))
  from public.daily_reports r where r.id = tests.rdo_id(10)), true, 'Hash canônico continua válido após adendo');
select is((select r.prev_chain_hash = l.prev_hash and r.content_hash = l.content_hash
  from public.daily_reports r join public.integrity_ledger l
    on l.organization_id = r.organization_id and l.entity = 'daily_reports' and l.entity_id = r.id
  where r.id = tests.rdo_id(10)), true, 'Fechamento registra hash e encadeamento da Fundação');
select is((select r.closed_at = now() and r.closed_at = r.updated_at and r.closed_at = l.at
  from public.daily_reports r join public.integrity_ledger l
    on l.organization_id = r.organization_id and l.entity = 'daily_reports' and l.entity_id = r.id
  where r.id = tests.rdo_id(10)), true, 'Fechamento, atualização e ledger usam o mesmo carimbo');
select is((select a.created_at = now() and a.created_at = a.updated_at and a.created_at = l.at
  from public.daily_report_addenda a join public.integrity_ledger l
    on l.organization_id = a.organization_id and l.entity = 'daily_report_addenda' and l.entity_id = a.id
  where a.id = tests.rdo_id(30)), true, 'Adendo e ledger usam o mesmo carimbo');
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

select throws_ok('truncate public.daily_reports cascade', '42501',
  'Registro imutável: TRUNCATE em public.daily_reports não é permitido', 'Manutenção não trunca RDO');
select throws_ok('truncate public.daily_report_entries', '42501', null, 'Manutenção não trunca efetivo');
select throws_ok('truncate public.daily_report_addenda', '42501', null, 'Manutenção não trunca adendos');
select throws_ok('truncate app.daily_report_closure_proofs', '42501', null, 'Manutenção não trunca comprovantes');

-- Um RDO completo na outra obra permite distinguir isolamento de ausência de dados.
select tests.login('eng_a');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(2), tests.rdo_id(12), date '2026-11-03',
  0, 'sun', 'cloud', true, true, jsonb_set(tests.rdo_workforce(2), '{0,id}', to_jsonb(tests.rdo_id(22)))),
  1, 'Engenheiro grava efetivo na segunda obra');
select lives_ok($$ select public.close_daily_report(tests.rdo_id(12), 1) $$, 'Engenheiro fecha RDO da segunda obra');
select is(public.add_daily_report_addendum(tests.rdo_id(12), 'Adendo da segunda obra DEMONSTRATIVO', tests.rdo_id(32)),
  tests.rdo_id(32), 'A segunda obra tem adendo para a matriz');

-- Completar os dados pode ser feito após salvar um rascunho incompleto.
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(40), date '2026-11-02', 0), 1,
  'Rascunho aceita dados de campo ainda incompletos');
select throws_ok($$ select public.close_daily_report(tests.rdo_id(40), 1) $$,
  '23514', 'Informe o clima nos dois turnos antes de fechar o RDO', 'Fechar exige clima nos dois turnos');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(40), date '2026-11-02',
  1, 'rain', 'sun', false, true, p_no_activity => true, p_morning_note => E' \n\t'), 2,
  'Rascunho pode registrar turno impraticável sem justificativa');
select throws_ok($$ select public.close_daily_report(tests.rdo_id(40), 2) $$,
  '23514', 'Informe o motivo dos turnos impraticáveis antes de fechar o RDO', 'Fechar exige justificativa para turno impraticável');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(40), date '2026-11-02',
  2, 'rain', 'sun', false, true, p_morning_note => 'Chuva DEMONSTRATIVA impediu o trabalho'), 3,
  'Rascunho completo de clima e condição pode ficar sem efetivo');
select throws_ok($$ select public.close_daily_report(tests.rdo_id(40), 3) $$,
  '23514', 'Informe o efetivo do dia ou marque que não houve atividade', 'Fechar exige efetivo positivo ou ausência de atividade');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(40), date '2026-11-02',
  3, 'rain', 'sun', false, true, p_no_activity => true,
  p_morning_note => 'Chuva DEMONSTRATIVA impediu o trabalho'), 4, 'Marca explicitamente ausência de atividade');
select lives_ok($$ select public.close_daily_report(tests.rdo_id(40), 4) $$, 'Engenheiro fecha dia sem atividade declarada');

select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(50),
  (now() at time zone 'America/Sao_Paulo')::date + 1, 0) $$, '23514', null, 'RDO futuro é rejeitado');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(50),
  date '2026-11-01', 0, p_workforce => (select jsonb_agg(jsonb_build_object('id', tests.rdo_id(100+n),
    'role_name', 'Efetivo DEMONSTRATIVO', 'own_or_third', 'own', 'quantity', 1)) from generate_series(1, 201) n)) $$,
  '23514', null, 'RDO rejeita mais de 200 linhas de efetivo');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.rdo_id(1), tests.rdo_id(50),
  date '2026-11-01', 0, p_morning_note => 'CPF DEMONSTRATIVO 000.000.000-00') $$,
  '23514', null, 'Observação rejeita número formatado como CPF');
select throws_ok($$ select public.add_daily_report_addendum(tests.rdo_id(10), 'CPF DEMONSTRATIVO 000.000.000-00') $$,
  '23514', null, 'Adendo rejeita número formatado como CPF');
select tests.logout();

create function tests.rdo_select_matrix(p_actor text, p_project uuid, p_expected integer, p_expected_reports integer default null)
returns setof text language plpgsql as $$
begin
  return next is((select count(*)::int from public.daily_reports where project_id = p_project), coalesce(p_expected_reports, p_expected), p_actor || ' lê RDO');
  return next is((select count(*)::int from public.daily_report_entries where project_id = p_project), p_expected, p_actor || ' lê efetivo');
  return next is((select count(*)::int from public.daily_report_addenda where project_id = p_project), p_expected, p_actor || ' lê adendo');
end;
$$;

create function tests.rdo_direct_dml(p_actor text, p_project uuid, p_report uuid)
returns setof text language plpgsql as $$
declare action record;
begin
  for action in select * from (values
    ('RDO', format('insert into public.daily_reports (organization_id, project_id, report_date)
      values (tests.org(''A''), %L, date ''2026-11-01'')', p_project),
      format('update public.daily_reports set revision = revision + 1 where id = %L', p_report),
      format('delete from public.daily_reports where id = %L', p_report)),
    ('efetivo', format('insert into public.daily_report_entries (organization_id, project_id, daily_report_id, role_name, own_or_third, quantity)
      values (tests.org(''A''), %L, %L, ''Função DEMONSTRATIVA'', ''third'', 1)', p_project, p_report),
      format('update public.daily_report_entries set quantity = 8 where daily_report_id = %L', p_report),
      format('delete from public.daily_report_entries where daily_report_id = %L', p_report)),
    ('adendo', format('insert into public.daily_report_addenda (organization_id, project_id, daily_report_id, text, content_hash)
      values (tests.org(''A''), %L, %L, ''Adendo DEMONSTRATIVO'', repeat(''a'', 64))', p_project, p_report),
      format('update public.daily_report_addenda set text = ''DEMONSTRATIVO'' where daily_report_id = %L', p_report),
      format('delete from public.daily_report_addenda where daily_report_id = %L', p_report))
  ) as checks(entity, insert_sql, update_sql, delete_sql) loop
    return next throws_ok(action.insert_sql, '42501', null, p_actor || ' não insere diretamente em ' || action.entity);
    return next throws_ok(action.update_sql, '42501', null, p_actor || ' não atualiza diretamente em ' || action.entity);
    return next throws_ok(action.delete_sql, '42501', null, p_actor || ' não exclui diretamente em ' || action.entity);
  end loop;
end;
$$;

create function tests.rdo_rpc_denied(p_actor text, p_project uuid, p_report uuid, p_revision integer)
returns setof text language plpgsql as $$
begin
  return next throws_ok(format('select public.save_daily_report_draft(tests.org(''A''), %L, tests.rdo_id(11), date ''2026-11-01'', 0)', p_project),
    '42501', null, p_actor || ' não cria rascunho');
  return next throws_ok(format('select public.close_daily_report(%L, %s)', p_report, p_revision),
    '42501', null, p_actor || ' não fecha');
  return next throws_ok(format('select public.add_daily_report_addendum(%L, ''DEMONSTRATIVO'')', p_report),
    '42501', null, p_actor || ' não cria adendo');
end;
$$;
grant execute on function tests.rdo_select_matrix(text, uuid, integer, integer) to authenticated;
grant execute on function tests.rdo_direct_dml(text, uuid, uuid), tests.rdo_rpc_denied(text, uuid, uuid, integer) to anon, authenticated;
select tests.login('eng_a');
select tests.rdo_select_matrix('Engenheiro da segunda obra', tests.rdo_id(2), 1);
select tests.rdo_direct_dml('Engenheiro da segunda obra', tests.rdo_id(2), tests.rdo_id(12));
select tests.login('admin_a');
select tests.rdo_direct_dml('Admin da segunda obra', tests.rdo_id(2), tests.rdo_id(12));

select tests.login('col_a');
select tests.rdo_select_matrix('Colaborador não atribuído à segunda obra', tests.rdo_id(2), 0);
select tests.rdo_direct_dml('Colaborador não atribuído à segunda obra', tests.rdo_id(2), tests.rdo_id(12));
select tests.rdo_rpc_denied('Colaborador não atribuído à segunda obra', tests.rdo_id(2), tests.rdo_id(12), 1);
select tests.login('admin_b');
select tests.rdo_select_matrix('Admin de outra empresa', tests.rdo_id(2), 0);
select tests.rdo_direct_dml('Admin de outra empresa', tests.rdo_id(2), tests.rdo_id(12));
select tests.rdo_rpc_denied('Admin de outra empresa', tests.rdo_id(2), tests.rdo_id(12), 1);
select throws_ok($$ select public.save_daily_report_draft(tests.org('B'), tests.rdo_id(4), tests.rdo_id(10), date '2026-11-03', 0) $$,
  '42501', null, 'Reusar id de RDO de outra empresa não vaza a restrição interna');
select tests.login('cli_a');
select tests.rdo_select_matrix('Cliente vinculado', tests.rdo_id(1), 0);
select tests.rdo_direct_dml('Cliente vinculado', tests.rdo_id(1), tests.rdo_id(10));
select tests.rdo_rpc_denied('Cliente vinculado', tests.rdo_id(1), tests.rdo_id(10), 2);
select set_config('request.jwt.claims', jsonb_build_object('sub', tests.rdo_id(5), 'role', 'authenticated')::text, true);
select tests.rdo_select_matrix('Cliente sem obra vinculada', tests.rdo_id(1), 0);
select tests.rdo_direct_dml('Cliente sem obra vinculada', tests.rdo_id(1), tests.rdo_id(10));
select tests.rdo_rpc_denied('Cliente sem obra vinculada', tests.rdo_id(1), tests.rdo_id(10), 2);
select tests.login('outsider');
select tests.rdo_select_matrix('Usuário sem vínculo', tests.rdo_id(1), 0);
select tests.rdo_direct_dml('Usuário sem vínculo', tests.rdo_id(1), tests.rdo_id(10));
select tests.rdo_rpc_denied('Usuário sem vínculo', tests.rdo_id(1), tests.rdo_id(10), 2);

select tests.login('col_a');
-- A obra tem dois RDOs (10 e 40); o dia sem atividade (40) não tem efetivo nem adendo.
select tests.rdo_select_matrix('Colaborador com vínculo ativo', tests.rdo_id(1), 1, p_expected_reports => 2);
select tests.logout();
update public.project_members set archived_at = now()
where organization_id = tests.org('A') and project_id = tests.rdo_id(1) and profile_id = tests.uid('col_a');
select tests.login('col_a');
select tests.rdo_select_matrix('Colaborador com vínculo arquivado', tests.rdo_id(1), 0);
select tests.rdo_rpc_denied('Colaborador com vínculo arquivado', tests.rdo_id(1), tests.rdo_id(10), 2);

select tests.logout();
update public.projects set archived_at = now() where id = tests.rdo_id(1);
select tests.login('eng_a');
select tests.rdo_rpc_denied('Obra arquivada', tests.rdo_id(1), tests.rdo_id(10), 2);
select tests.logout();
update public.projects set archived_at = null, status = 'cancelled' where id = tests.rdo_id(1);
select tests.login('eng_a');
select tests.rdo_rpc_denied('Obra cancelada', tests.rdo_id(1), tests.rdo_id(10), 2);
select tests.logout();
update public.projects set status = 'planning' where id = tests.rdo_id(1);
update public.organizations set archived_at = now() where id = tests.org('A');
select tests.login('eng_a');
select tests.rdo_rpc_denied('Empresa arquivada', tests.rdo_id(1), tests.rdo_id(10), 2);
select tests.logout();
update public.organizations set archived_at = null, suspended_at = now() where id = tests.org('A');
select tests.login('eng_a');
select tests.rdo_select_matrix('Engenheiro de empresa suspensa', tests.rdo_id(2), 0);
select tests.rdo_rpc_denied('Empresa suspensa', tests.rdo_id(1), tests.rdo_id(10), 2);
select tests.logout();
update public.organizations set suspended_at = null where id = tests.org('A');

select tests.login_anon();
select tests.rdo_direct_dml('Anônimo', tests.rdo_id(1), tests.rdo_id(10));
select tests.rdo_rpc_denied('Anônimo', tests.rdo_id(1), tests.rdo_id(10), 2);
select throws_ok('select id from public.daily_reports', '42501', null, 'Anônimo não lê RDO');
select throws_ok('select id from public.daily_report_entries', '42501', null, 'Anônimo não lê efetivo');
select throws_ok('select id from public.daily_report_addenda', '42501', null, 'Anônimo não lê adendo');
select tests.logout();

select ok(not has_table_privilege(role_name, relation, operation), role_name || ' não tem ' || operation || ' em ' || relation)
from (values ('anon'), ('authenticated'), ('service_role')) roles(role_name)
cross join (values ('public.daily_reports'), ('public.daily_report_entries'), ('public.daily_report_addenda')) relations(relation)
cross join (values ('SELECT'), ('INSERT'), ('UPDATE'), ('DELETE'), ('TRUNCATE')) operations(operation)
where role_name <> 'authenticated' or operation <> 'SELECT';
select ok(c.relrowsecurity and c.relforcerowsecurity, c.relname || ' exige FORCE RLS')
from pg_class c
where c.oid in ('public.daily_reports'::regclass, 'public.daily_report_entries'::regclass, 'public.daily_report_addenda'::regclass);
select ok(p.prosecdef and owner_role.rolbypassrls and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  and not has_function_privilege('anon', p.oid, 'EXECUTE') and not has_function_privilege('service_role', p.oid, 'EXECUTE'),
  p.proname || ' usa definidor com BYPASSRLS e execução só da equipe autenticada')
from pg_proc p join pg_roles owner_role on owner_role.oid = p.proowner
where p.oid in (
  'public.save_daily_report_draft(uuid,uuid,uuid,date,integer,public.daily_report_weather,public.daily_report_weather,boolean,boolean,jsonb,boolean,text,text,uuid,jsonb,text,text,text,text,text,jsonb,jsonb)'::regprocedure,
  'public.close_daily_report(uuid,integer)'::regprocedure,
  'public.add_daily_report_addendum(uuid,text,uuid)'::regprocedure
);

select * from finish();
rollback;
