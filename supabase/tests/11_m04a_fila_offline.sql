-- Módulo 4a — fila offline: reenvio idempotente da mudança de status (ADR-0003).
begin;
select plan(34);
\ir _fixtures.inc

create function tests.m04_id(p_n int) returns uuid language sql immutable as $$
  select ('40000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.m04_id(int) to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values (tests.m04_id(1), tests.org('A'), 'M4-1', 'Obra M4 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress',
  tests.uid('admin_a'));
insert into public.project_members (organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.org('A'), tests.m04_id(1), tests.uid('col_a'), true, tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by)
values (tests.m04_id(11), tests.org('A'), tests.m04_id(1), 'service', 'Alvenaria DEMONSTRATIVO', 'percent', false, tests.uid('admin_a')),
       (tests.m04_id(12), tests.org('A'), tests.m04_id(1), 'service', 'Reboco DEMONSTRATIVO', 'percent', false, tests.uid('admin_a')),
       (tests.m04_id(13), tests.org('A'), tests.m04_id(1), 'service', 'Armadura DEMONSTRATIVO', 'percent', true, tests.uid('admin_a')),
       (tests.m04_id(14), tests.org('A'), tests.m04_id(1), 'service', 'Pintura DEMONSTRATIVO', 'percent', false, tests.uid('admin_a'));
insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values (tests.m04_id(2), tests.org('B'), 'M4-2', 'Obra M4 B DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress',
  tests.uid('admin_b'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, created_by)
values (tests.m04_id(21), tests.org('B'), tests.m04_id(2), 'service', 'Alvenaria B DEMONSTRATIVO', 'percent', tests.uid('admin_b'));

select is((select count(*)::int from pg_proc p join pg_namespace s on s.oid = p.pronamespace
  where s.nspname = 'public' and p.proname = 'change_service_status'), 1, 'Só existe a versão com identificador de envio');
select is(has_function_privilege('anon', 'public.change_service_status(uuid, public.service_op_status, text, uuid)', 'execute'),
  false, 'Visitante não executa a mudança de status');

-- Colaborador da obra inicia o serviço pela fila (op 101).
select tests.login('col_a');
select lives_ok($$ select public.change_service_status(tests.m04_id(11), 'in_progress', null, tests.m04_id(101)) $$,
  'Envio da fila aplica a mudança');
select lives_ok($$ select public.change_service_status(tests.m04_id(11), 'in_progress', null, tests.m04_id(101)) $$,
  'Reenvio do mesmo envio não dá erro');
select is((select count(*)::int from public.status_history where entity_id = tests.m04_id(11) and field = 'op_status'), 1,
  'Reenvio não duplica o histórico');
select is((select client_op_id from public.status_history where entity_id = tests.m04_id(11) and field = 'op_status'),
  tests.m04_id(101), 'Histórico guarda o identificador do envio');
select is((select op_status::text from public.wbs_nodes where id = tests.m04_id(11)), 'in_progress', 'Status aplicado uma vez');
select throws_ok($$ select public.change_service_status(tests.m04_id(12), 'in_progress', null, tests.m04_id(101)) $$,
  '23505', null, 'Mesmo identificador em outro serviço é recusado');
select is((select op_status::text from public.wbs_nodes where id = tests.m04_id(12)), 'not_started',
  'Serviço do envio recusado fica como estava');

-- Sem identificador continua funcionando (tela online).
select lives_ok($$ select public.change_service_status(tests.m04_id(12), 'in_progress') $$, 'Mudança sem identificador funciona');
select is((select client_op_id from public.status_history where entity_id = tests.m04_id(12) and field = 'op_status'),
  null::uuid, 'Mudança sem identificador grava nulo');

-- Concluir serviço com inspeção gera duas linhas com o mesmo envio (status e qualidade).
select lives_ok($$ select public.change_service_status(tests.m04_id(13), 'in_progress', null, tests.m04_id(102)) $$,
  'Inicia serviço com inspeção');
select lives_ok($$ select public.change_service_status(tests.m04_id(13), 'finished', null, tests.m04_id(103)) $$,
  'Conclui serviço com inspeção');
select is((select count(*)::int from public.status_history where client_op_id = tests.m04_id(103)), 2,
  'Um envio registra status e qualidade');
select lives_ok($$ select public.change_service_status(tests.m04_id(13), 'finished', null, tests.m04_id(103)) $$,
  'Reenvio da conclusão não dá erro');
select is((select count(*)::int from public.status_history where client_op_id = tests.m04_id(103)), 2,
  'Reenvio da conclusão não gera linhas a mais');
select throws_ok($$ select public.change_service_status(tests.m04_id(11), 'finished', null, tests.m04_id(101)) $$,
  '23505', 'Identificador de envio inválido: gere um novo envio',
  'Mesmo identificador com outro destino não passa por reenvio');
select is((select op_status::text from public.wbs_nodes where id = tests.m04_id(11)), 'in_progress',
  'Destino diferente com identificador repetido não altera o serviço');

-- Início automático pelo progresso (outra RPC) não herda identificador de envio.
select lives_ok($$ select public.update_service_progress(tests.m04_id(14), 10) $$, 'Progresso inicia o serviço');
select is((select client_op_id from public.status_history where entity_id = tests.m04_id(14) and field = 'op_status'),
  null::uuid, 'Início automático grava identificador nulo');

-- Outro usuário reaproveitando o identificador não é tratado como reenvio.
select tests.login('eng_a');
select throws_ok($$ select public.change_service_status(tests.m04_id(11), 'finished', null, tests.m04_id(101)) $$,
  '23505', null, 'Identificador de outro usuário é recusado');

-- Cliente não altera nem sonda identificadores.
select tests.login('cli_a');
select throws_ok($$ select public.change_service_status(tests.m04_id(11), 'finished', null, tests.m04_id(101)) $$,
  '42501', null, 'Cliente não muda status nem descobre identificador existente');

-- Outra empresa não altera nem com identificador novo.
select tests.login('admin_b');
select throws_ok($$ select public.change_service_status(tests.m04_id(11), 'finished', null, tests.m04_id(104)) $$,
  '42501', null, 'Outra empresa não muda status');
select throws_ok($$ select public.change_service_status(tests.m04_id(11), 'finished', null, tests.m04_id(101)) $$,
  '42501', null, 'Outra empresa não descobre identificador existente');
select lives_ok($$ select public.change_service_status(tests.m04_id(21), 'in_progress', null, tests.m04_id(101)) $$,
  'Mesmo identificador em outra empresa não colide');

-- Progresso: identificador usado em outra obra não é revelado antes das checagens do serviço.
select tests.logout();
insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values (tests.m04_id(3), tests.org('A'), 'M4-3', 'Obra M4 restrita DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress',
  tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, created_by)
values (tests.m04_id(31), tests.org('A'), tests.m04_id(3), 'service', 'Forro DEMONSTRATIVO', 'percent', tests.uid('admin_a'));
select tests.login('eng_a');
select public.update_service_progress(p_node => tests.m04_id(31), p_percent => 20, p_client_entry_id => tests.m04_id(201));
select tests.login('col_a');
select throws_ok($$ select public.update_service_progress(p_node => tests.m04_id(13), p_percent => 50,
  p_client_entry_id => tests.m04_id(201)) $$, '23514', null, 'Progresso: regra do serviço vem antes do identificador');
select throws_ok($$ select public.update_service_progress(p_node => tests.m04_id(14), p_percent => 20,
  p_client_entry_id => tests.m04_id(201)) $$, '23505', 'Identificador de envio inválido: gere um novo envio',
  'Progresso: identificador de outra obra recusado com mensagem genérica');
select is((select percent from public.wbs_nodes where id = tests.m04_id(14)), 10::numeric,
  'Progresso recusado não altera o serviço');
select lives_ok($$ select public.update_service_progress(p_node => tests.m04_id(14), p_percent => 30,
  p_client_entry_id => tests.m04_id(202)) $$, 'Progresso pela fila aplica');
select is(public.update_service_progress(p_node => tests.m04_id(14), p_percent => 30, p_client_entry_id => tests.m04_id(202)),
  (select id from public.progress_entries where client_entry_id = tests.m04_id(202)), 'Reenvio do progresso devolve a mesma entrada');
select tests.login('cli_a');
select throws_ok($$ select public.update_service_progress(p_node => tests.m04_id(14), p_percent => 40,
  p_client_entry_id => tests.m04_id(201)) $$, '42501', null, 'Cliente não lança progresso nem sonda identificador');

-- Obra cancelada depois do envio: o reenvio continua confirmado, envio novo é recusado.
select tests.logout();
update public.projects set status = 'cancelled' where id = tests.m04_id(1);
select tests.login('col_a');
select lives_ok($$ select public.change_service_status(tests.m04_id(11), 'in_progress', null, tests.m04_id(101)) $$,
  'Reenvio após cancelar a obra é confirmado sem erro');
select throws_ok($$ select public.change_service_status(tests.m04_id(12), 'finished', null, tests.m04_id(105)) $$,
  '23514', null, 'Envio novo em obra cancelada é recusado');

-- O identificador não é alterável depois de gravado.
select tests.login('admin_a');
select throws_ok($$ update public.status_history set client_op_id = null where entity_id = tests.m04_id(11) $$,
  '42501', null, 'Histórico continua imutável');
select tests.logout();

select * from finish();
rollback;
