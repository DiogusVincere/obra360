-- Módulo 3 — EAP e progresso: contrato da função SQL (mesmos casos de src/features/wbs/progress.spec.ts),
-- máquina de estados, históricos append-only, snapshots e matriz de isolamento.
begin;
select plan(339);
\ir _fixtures.inc

-- Colaborador da Org A sem vínculo com as obras do módulo.
insert into auth.users (id, email, aud, role, email_confirmed_at)
values ('00000000-0000-7000-8000-0000000000c3', 'col_a3@teste.local', 'authenticated', 'authenticated', now());
insert into public.organization_members (organization_id, profile_id, role, created_by)
values (tests.org('A'), '00000000-0000-7000-8000-0000000000c3', 'collaborator', tests.uid('admin_a')),
       (tests.org('A'), tests.uid('outsider'), 'client', tests.uid('admin_a'));

create function tests.m03_id(p_n int) returns uuid language sql immutable as $$
  select ('30000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
create function tests.m03_node_id(p_project int, p_node int) returns uuid language sql immutable as $$
  select tests.m03_id(p_project * 1000 + p_node);
$$;
grant execute on function tests.m03_id(int), tests.m03_node_id(int, int) to anon, authenticated;

create function tests.m03_project(p_n int, p_org uuid default tests.org('A')) returns void language sql as $$
  insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
  values (tests.m03_id(p_n), p_org, 'M3-' || p_n, 'Obra ' || p_n || ' DEMONSTRATIVO', 'residential_new', 'lump_sum',
    'in_progress', case when p_org = tests.org('A') then tests.uid('admin_a') else tests.uid('admin_b') end);
$$;

-- Cria nó e força o estado desejado (como manutenção), para testar só a função de cálculo.
create function tests.m03_node(
  p_project int, p_node int, p_parent int, p_kind text, p_weight numeric, p_percent numeric default 0,
  p_op text default null, p_active boolean default true, p_method text default 'percent',
  p_planned numeric default null, p_executed numeric default null, p_req boolean default false,
  p_quality text default 'not_applicable'
) returns void language plpgsql as $$
begin
  insert into public.wbs_nodes (id, organization_id, project_id, parent_id, kind, position, name, weight, active,
    measurement_method, planned_qty, requires_inspection, created_by)
  select tests.m03_node_id(p_project, p_node), p.organization_id, p.id,
    case when p_parent is not null then tests.m03_node_id(p_project, p_parent) end,
    p_kind::public.wbs_node_kind, p_node, 'Nó ' || p_node || ' DEMONSTRATIVO', p_weight, p_active,
    case when p_kind = 'service' then p_method::public.measurement_method end,
    case when p_kind = 'service' then p_planned end,
    case when p_kind = 'service' then p_req end,
    p.created_by
  from public.projects p where p.id = tests.m03_id(p_project);
  if p_kind = 'service' then
    update public.wbs_nodes set
      percent = p_percent,
      executed_qty = case when p_method = 'quantity' then p_executed end,
      op_status = coalesce(p_op, case when p_percent >= 100 then 'finished' when p_percent > 0 then 'in_progress'
        else 'not_started' end)::public.service_op_status,
      quality_status = p_quality::public.service_quality_status
    where id = tests.m03_node_id(p_project, p_node);
  end if;
end;
$$;

create function tests.m03_calc(p_project int, p_node int default null) returns record language sql as $$
  select round(c.physical, 6), round(c.validated, 6), c.weights_defaulted
  from app.compute_wbs_progress(tests.m03_id(p_project)) c
  where c.node_id is not distinct from case when p_node is not null then tests.m03_node_id(p_project, p_node) end;
$$;
create function tests.m03_phys(p_project int, p_node int default null) returns numeric language sql as $$
  select f1 from tests.m03_calc(p_project, p_node) as (f1 numeric, f2 numeric, f3 boolean);
$$;
create function tests.m03_val(p_project int, p_node int default null) returns numeric language sql as $$
  select f2 from tests.m03_calc(p_project, p_node) as (f1 numeric, f2 numeric, f3 boolean);
$$;
create function tests.m03_def(p_project int, p_node int default null) returns boolean language sql as $$
  select f3 from tests.m03_calc(p_project, p_node) as (f1 numeric, f2 numeric, f3 boolean);
$$;

create function tests.m03_count(p_table text, p_project uuid) returns int language plpgsql as $$
declare quantity int;
begin
  execute format('select count(*) from public.%I where project_id = $1', p_table) into quantity using p_project;
  return quantity;
exception when insufficient_privilege then return 0;
end;
$$;
create function tests.m03_write(p_sql text) returns int language plpgsql as $$
declare quantity int;
begin
  execute p_sql;
  get diagnostics quantity = row_count;
  return quantity;
exception when insufficient_privilege then return 0;
end;
$$;
grant execute on all functions in schema tests to anon, authenticated;

-- =============================================================================================================
-- 1. Contrato do cálculo (espelho de progress.spec.ts)
-- =============================================================================================================
select tests.m03_project(n) from generate_series(1, 13) n;

-- §16.3 (US-13): pesos 20/25/15/10/10/20 → 44%
select tests.m03_node(1, 1, null, 'service', 20, 100), tests.m03_node(1, 2, null, 'service', 25, 60),
       tests.m03_node(1, 3, null, 'service', 15, 40), tests.m03_node(1, 4, null, 'service', 10, 20),
       tests.m03_node(1, 5, null, 'service', 10, 10), tests.m03_node(1, 6, null, 'service', 20, 0);
select is(tests.m03_phys(1), 44.000000, 'Exemplo §16.3: obra mostra 44%');
select tests.m03_node(2, 1, null, 'service', 4, 100), tests.m03_node(2, 2, null, 'service', 5, 60),
       tests.m03_node(2, 3, null, 'service', 3, 40), tests.m03_node(2, 4, null, 'service', 2, 20),
       tests.m03_node(2, 5, null, 'service', 2, 10), tests.m03_node(2, 6, null, 'service', 4, 0);
select is(tests.m03_phys(2), 44.000000, 'Pesos relativos: mesmo resultado sem somar 100');

-- N/A, cancelado, inativo
select tests.m03_node(3, 1, null, 'service', 50, 100), tests.m03_node(3, 2, null, 'service', 30, 0, 'not_applicable'),
       tests.m03_node(3, 3, null, 'service', 20, 0, 'cancelled');
select is(tests.m03_phys(3), 100.000000, 'N/A e cancelado saem do denominador');
select tests.m03_node(4, 1, null, 'service', 1, 50), tests.m03_node(4, 2, null, 'service', 1, 0, null, false);
select is(tests.m03_phys(4), 50.000000, 'Nó inativo não conta');
select tests.m03_node(5, 1, null, 'service', 1, 0, 'not_applicable');
select is(tests.m03_phys(5), null, 'Todos N/A: físico indefinido (null), sem erro');
select is(tests.m03_val(5), null, 'Todos N/A: validado indefinido (null)');
select tests.m03_node(6, 1, null, 'group', 50), tests.m03_node(6, 2, 1, 'service', 1, 0, 'not_applicable'),
       tests.m03_node(6, 3, null, 'group', 50), tests.m03_node(6, 4, 3, 'service', 1, 80);
select is(tests.m03_phys(6, 1), null, 'Grupo todo N/A fica indefinido');
select is(tests.m03_phys(6), 80.000000, 'Grupo todo N/A sai do denominador do pai');
select is(tests.m03_phys(7), null, 'Obra sem nós: indefinido');

-- Pesos zero
select tests.m03_node(8, 1, null, 'group', 1), tests.m03_node(8, 2, 1, 'service', 0, 100),
       tests.m03_node(8, 3, 1, 'service', 0, 0);
select is(tests.m03_phys(8, 1), 50.000000, 'Todos os irmãos com peso 0: média simples');
select is(tests.m03_def(8, 1), true, 'Média simples sinalizada (weights_defaulted)');
select is(tests.m03_phys(8), 50.000000, 'Obra herda a média do grupo');
select is(tests.m03_def(8), false, 'Obra não sinaliza quando o próprio nível tem peso');
select tests.m03_node(9, 1, null, 'service', 0, 100), tests.m03_node(9, 2, null, 'service', 1, 0);
select is(tests.m03_phys(9), 0.000000, 'Peso zero com irmão de peso positivo não influencia');

-- 3+ níveis
select tests.m03_node(10, 1, null, 'group', 60), tests.m03_node(10, 2, 1, 'group', 1),
       tests.m03_node(10, 3, 2, 'service', 3, 100), tests.m03_node(10, 4, 2, 'service', 1, 0),
       tests.m03_node(10, 5, 1, 'service', 1, 50), tests.m03_node(10, 6, null, 'group', 40),
       tests.m03_node(10, 7, 6, 'service', 1, 25);
select is(tests.m03_phys(10, 2), 75.000000, 'Grupo de 3º nível');
select is(tests.m03_phys(10, 1), 62.500000, 'Grupo intermediário pondera os filhos diretos');
select is(tests.m03_phys(10), 47.500000, 'Obra = 0,6 × 62,5 + 0,4 × 25');
update public.wbs_nodes set weight = 1000 where id = tests.m03_node_id(10, 2);
select is(tests.m03_phys(10, 2), 75.000000, 'Peso do pai não se soma ao dos filhos');

-- Quantidade
select tests.m03_node(11, 1, null, 'service', 1, 0, 'in_progress', true, 'quantity', 200, 50),
       tests.m03_node(11, 2, null, 'service', 1, 0, 'in_progress', true, 'quantity', 10, 12);
select is(tests.m03_phys(11, 1), 25.000000, 'Quantidade: executado/planejado');
select is(tests.m03_phys(11, 2), 100.000000, 'Quantidade limitada a 100%');
select throws_ok($$ select tests.m03_node(11, 3, null, 'service', 1, 0, null, true, 'quantity', 0, 0) $$,
  '23514', null, 'Quantidade planejada zero: erro de validação');
select throws_ok($$ select tests.m03_node(11, 4, null, 'service', 1, 0, null, true, 'quantity', null, 0) $$,
  '23514', null, 'Quantidade planejada ausente: erro de validação');

-- Validado (tudo ou nada) e "concluído" derivado
select tests.m03_node(12, 1, null, 'service', 1, 100, 'finished', true, 'percent', null, null, true, 'approved'),
       tests.m03_node(12, 2, null, 'service', 1, 100, 'finished', true, 'percent', null, null, true, 'awaiting_inspection'),
       tests.m03_node(12, 3, null, 'service', 1, 90),
       tests.m03_node(12, 4, null, 'service', 1, 100);
select is(tests.m03_phys(12), 97.500000, 'Físico usa o percentual informado');
select is(tests.m03_val(12), 50.000000, 'Validado conta 100 só para concluído');
select is(tests.m03_val(12, 1), 100.000000, 'Concluído: finished + inspeção aprovada');
select is(tests.m03_val(12, 2), 0.000000, 'Não concluído: finished aguardando inspeção');
select is(tests.m03_val(12, 3), 0.000000, 'Não concluído: em andamento');
select is(tests.m03_val(12, 4), 100.000000, 'Concluído: finished sem inspeção obrigatória');
select tests.m03_node(13, 1, null, 'group', 1), tests.m03_node(13, 2, 1, 'service', 1, 60);
select is(tests.m03_phys(13, 1), 60.000000, 'Grupo: físico separado');
select is(tests.m03_val(13, 1), 0.000000, 'Grupo: validado separado');

-- Validação da árvore
select throws_ok($$ select tests.m03_node(13, 3, 2, 'service', 1) $$, '23514', null, 'Serviço não pode ter subitens');
select throws_ok($$ select tests.m03_node(13, 4, null, 'service', -1) $$, '23514', null, 'Peso negativo é recusado');
select throws_ok($$ update public.wbs_nodes set percent = 101 where id = tests.m03_node_id(13, 2) $$,
  '23514', null, 'Percentual acima de 100 é recusado');
select throws_ok($$ update public.wbs_nodes set percent = null where id = tests.m03_node_id(13, 2) $$,
  '23514', null, 'Serviço sem percentual é recusado');
select throws_ok($$ update public.wbs_nodes set parent_id = tests.m03_node_id(13, 2) where id = tests.m03_node_id(13, 1) $$,
  '23514', null, 'Mover nó para dentro de si mesmo (ciclo) é recusado');
select throws_ok($$ select tests.m03_node(13, 5, 99, 'service', 1) $$, '23503', null, 'Pai inexistente é recusado');

-- =============================================================================================================
-- 2. Regras de campo e de gestão (RPC)
-- =============================================================================================================
select tests.m03_project(20);
select tests.m03_project(21, tests.org('B'));
insert into public.project_members (organization_id, project_id, profile_id, created_by)
values (tests.org('A'), tests.m03_id(20), tests.uid('col_a'), tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, email, person_type, profile_id, created_by)
values (tests.m03_id(90), tests.org('A'), 'Cliente DEMONSTRATIVO', 'cli_a@teste.local', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
values (tests.org('A'), tests.m03_id(20), tests.m03_id(90), tests.uid('admin_a'));
select tests.m03_node(21, 1, null, 'service', 1, 10);

select tests.login('admin_b');
select is(app.project_open_for_wbs(tests.org('A'), tests.m03_id(20)), false,
  'Admin de outra empresa não consulta se a obra está aberta');
select tests.login('cli_a');
select is(app.project_open_for_wbs(tests.org('A'), tests.m03_id(20)), false,
  'Cliente vinculado não consulta a condição de escrita da EAP');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-7000-8000-0000000000c3', 'role', 'authenticated')::text, true);
select is(app.project_open_for_wbs(tests.org('A'), tests.m03_id(20)), false,
  'Colaborador não atribuído não consulta se a obra está aberta');
select tests.login('col_a');
select is(app.project_open_for_wbs(tests.org('A'), tests.m03_id(20)), true,
  'Colaborador atribuído mantém a checagem da obra aberta');
select tests.login('eng_a');
select is(app.project_open_for_wbs(tests.org('A'), tests.m03_id(20)), true,
  'Engenheiro da empresa mantém a checagem da obra aberta');
select lives_ok($$ insert into public.wbs_nodes (id, organization_id, project_id, kind, name, weight)
  values (tests.m03_node_id(20, 1), tests.org('A'), tests.m03_id(20), 'group', 'Estrutura DEMONSTRATIVO', 2) $$,
  'Engenheiro cria grupo');
select throws_ok($$ insert into public.wbs_nodes (organization_id, project_id, kind, name, measurement_method, planned_qty)
  values (tests.org('A'), tests.m03_id(20), 'service', 'X', 'quantity', 0) $$, '23514', null,
  'Serviço por quantidade exige planejado > 0');
select lives_ok($$ insert into public.wbs_nodes (id, organization_id, project_id, parent_id, kind, name, weight, measurement_method, planned_qty, unit)
  values (tests.m03_node_id(20, 2), tests.org('A'), tests.m03_id(20), tests.m03_node_id(20, 1), 'service', 'Pilares DEMONSTRATIVO', 1, 'percent', null, null),
         (tests.m03_node_id(20, 3), tests.org('A'), tests.m03_id(20), tests.m03_node_id(20, 1), 'service', 'Contrapiso DEMONSTRATIVO', 1, 'quantity', 10, 'm²'),
         (tests.m03_node_id(20, 4), tests.org('A'), tests.m03_id(20), null, 'service', 'Pintura DEMONSTRATIVO', 1, 'percent', null, null),
         (tests.m03_node_id(20, 5), tests.org('A'), tests.m03_id(20), null, 'service', 'Impermeabilização DEMONSTRATIVO', 1, 'percent', null, null),
         (tests.m03_node_id(20, 6), tests.org('A'), tests.m03_id(20), null, 'service', 'Forro DEMONSTRATIVO', 1, 'percent', null, null) $$,
  'Engenheiro cria serviços');
select lives_ok($$ insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection)
  values (tests.m03_node_id(20, 7), tests.org('A'), tests.m03_id(20), 'service', 'Armadura DEMONSTRATIVO', 'percent', true) $$,
  'Engenheiro cria serviço com inspeção obrigatória');
select is((select percent from public.wbs_nodes where id = tests.m03_node_id(20, 2)), 0::numeric, 'Serviço nasce com 0%');
select is((select op_status::text from public.wbs_nodes where id = tests.m03_node_id(20, 2)), 'not_started', 'Serviço nasce não iniciado');
select throws_ok($$ insert into public.wbs_nodes (organization_id, project_id, kind, name, measurement_method, percent)
  values (tests.org('A'), tests.m03_id(20), 'service', 'X', 'percent', 50) $$, '42501', null,
  'Percentual não é gravado na criação');
select throws_ok($$ update public.wbs_nodes set percent = 50 where id = tests.m03_node_id(20, 2) $$, '42501', null,
  'Percentual não é alterado direto (só por RPC)');
select throws_ok($$ update public.wbs_nodes set weight = 5 where id = tests.m03_node_id(20, 2) $$, '42501', null,
  'Peso não é alterado direto (só por RPC com motivo)');
select throws_ok($$ update public.wbs_nodes set op_status = 'finished' where id = tests.m03_node_id(20, 2) $$, '42501', null,
  'Status não é alterado direto');
select throws_ok($$ update public.wbs_nodes set organization_id = tests.org('B') where id = tests.m03_node_id(20, 2) $$, '42501', null,
  'organization_id não é alterável');
select throws_ok($$ insert into public.wbs_nodes (organization_id, project_id, kind, name) values (tests.org('B'), tests.m03_id(21), 'group', 'X') $$,
  '42501', null, 'Engenheiro não cria nó em obra de outra empresa');
select throws_ok($$ insert into public.wbs_nodes (organization_id, project_id, kind, name) values (tests.org('A'), tests.m03_id(21), 'group', 'X') $$,
  '42501', null, 'Nó não aponta para obra de outra empresa');
select is(tests.m03_count('wbs_nodes', tests.m03_id(20)), 7, 'Engenheiro lê a EAP da obra');

-- Colaborador sem permissão de atualizar serviços
select tests.login('col_a');
select is(tests.m03_count('wbs_nodes', tests.m03_id(20)), 7, 'Colaborador vinculado lê a EAP');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 2), 30) $$, '42501', null,
  'Colaborador sem can_update_services não atualiza progresso');
select throws_ok($$ insert into public.wbs_nodes (organization_id, project_id, kind, name) values (tests.org('A'), tests.m03_id(20), 'group', 'X') $$,
  '42501', null, 'Colaborador não cria nó');
select is(tests.m03_write($$ update public.wbs_nodes set name = 'X' where id = tests.m03_node_id(20, 2) $$), 0,
  'Colaborador não renomeia nó');

select tests.logout();
update public.project_members set can_update_services = true
where organization_id = tests.org('A') and project_id = tests.m03_id(20) and profile_id = tests.uid('col_a');

select tests.login('col_a');
select lives_ok($$ select public.update_service_progress(tests.m03_node_id(20, 2), 30) $$, 'Colaborador com permissão atualiza para 30%');
select is((select op_status::text from public.wbs_nodes where id = tests.m03_node_id(20, 2)), 'in_progress',
  'Primeiro progresso inicia o serviço');
select is((select actual_start from public.wbs_nodes where id = tests.m03_node_id(20, 2)), (now() at time zone 'America/Sao_Paulo')::date,
  'Início real registrado na data de hoje');
select is((select count(*)::int from public.status_history where entity_id = tests.m03_node_id(20, 2) and field = 'op_status'
  and from_value = 'not_started' and to_value = 'in_progress' and reason like 'Início automático%'), 1,
  'Início automático entra no histórico de status');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 2), 20) $$, '23514',
  'Para reduzir o progresso, escreva a justificativa.', 'Redução sem justificativa é bloqueada');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 2), 20, null, '   ') $$, '23514',
  null, 'Justificativa em branco não vale');
select lives_ok($$ select public.update_service_progress(tests.m03_node_id(20, 2), 20, null, 'Medição refeita no local') $$,
  'Redução com justificativa passa');
select is((select count(*)::int from public.progress_entries where wbs_node_id = tests.m03_node_id(20, 2)), 2,
  'Cada atualização gera registro em progress_entries');
select is((select justification from public.progress_entries where wbs_node_id = tests.m03_node_id(20, 2) and percent_after = 20),
  'Medição refeita no local', 'Justificativa da redução fica registrada');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 2), 120) $$, '22023', null,
  'Percentual acima de 100 é recusado');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 1), 50) $$, '23514', null,
  'Grupo não recebe lançamento de percentual');
select is(public.update_service_progress(tests.m03_node_id(20, 4), 40, null, null, 'sync', now(), tests.m03_id(500)),
  public.update_service_progress(tests.m03_node_id(20, 4), 40, null, null, 'sync', now(), tests.m03_id(500)),
  'Reenvio da fila offline devolve a mesma entrada');
select is((select count(*)::int from public.progress_entries where client_entry_id = tests.m03_id(500)), 1,
  'Reenvio não duplica a entrada');
select lives_ok($$ select public.update_service_progress(tests.m03_node_id(20, 3), null, 5) $$, 'Quantidade executada 5 de 10');
select is((select percent from public.wbs_nodes where id = tests.m03_node_id(20, 3)), 50::numeric, 'Percentual derivado da quantidade');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 3), null, 4) $$, '23514', null,
  'Redução de quantidade sem justificativa é bloqueada');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 3), 80) $$, '22023', null,
  'Serviço por quantidade exige quantidade, não percentual');

-- Máquina de estados
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 2), 'finished') $$,
  'Colaborador com permissão conclui serviço em andamento');
select is((select percent from public.wbs_nodes where id = tests.m03_node_id(20, 2)), 100::numeric, 'Concluir ajusta para 100%');
select is((select justification from public.progress_entries where wbs_node_id = tests.m03_node_id(20, 2) and percent_after = 100),
  'Ajuste automático ao concluir o serviço', 'Ajuste automático registrado em progress_entries');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(20, 2), 'in_progress', 'Retrabalho') $$, '42501', null,
  'Colaborador não reabre serviço concluído');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(20, 5), 'finished') $$, '23514', null,
  'Transição inválida: não iniciado → concluído');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(20, 5), 'not_applicable', 'X') $$, '42501', null,
  'Colaborador não marca N/A');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 7), 'in_progress') $$, 'Inicia serviço com inspeção');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 7), 'finished') $$, 'Conclui serviço com inspeção');
select is((select quality_status::text from public.wbs_nodes where id = tests.m03_node_id(20, 7)), 'awaiting_inspection',
  'Concluir com inspeção obrigatória envia para inspeção');
select is((select round(validated, 6) from public.get_project_progress(tests.org('A'), tests.m03_id(20))
  where node_id = tests.m03_node_id(20, 7)), 0.000000, 'Aguardando inspeção não conta como validado');
select is((select round(validated, 6) from public.get_project_progress(tests.org('A'), tests.m03_id(20))
  where node_id = tests.m03_node_id(20, 2)), 100.000000, 'Concluído sem inspeção conta como validado');

select tests.login('eng_a');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(20, 2), 'in_progress') $$, '23514', null,
  'Reabrir exige justificativa');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 2), 'in_progress', 'Fissura encontrada; refazer') $$,
  'Engenheiro reabre com justificativa');
select is((select actual_end from public.wbs_nodes where id = tests.m03_node_id(20, 2)), null::date, 'Reabrir limpa o término real');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(20, 5), 'not_applicable') $$, '23514', null,
  'N/A exige justificativa');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 5), 'not_applicable', 'Fora do escopo contratado') $$,
  'Engenheiro marca N/A com justificativa');
select is((select reason from public.status_history where entity_id = tests.m03_node_id(20, 5) and to_value = 'not_applicable'),
  'Fora do escopo contratado', 'Mudança para N/A fica no histórico com o motivo');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 5), 10) $$, '23514', null,
  'Serviço N/A não recebe progresso');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(20, 5), 'in_progress') $$, '23514', null,
  'N/A não volta direto para andamento');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(20, 5), 'not_started') $$, '23514', null,
  'Desfazer N/A exige justificativa');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 5), 'not_started', 'Cliente incluiu o serviço de volta') $$,
  'Engenheiro desfaz N/A com justificativa');
select is((select reason from public.status_history where entity_id = tests.m03_node_id(20, 5)
  and from_value = 'not_applicable' and to_value = 'not_started'), 'Cliente incluiu o serviço de volta',
  'Desfazer N/A fica no histórico');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 5), 'not_applicable', 'Fora do escopo contratado') $$,
  'Volta a marcar N/A');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 6), 'suspended', 'Aguardando material') $$,
  'Engenheiro suspende com justificativa');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 6), 'in_progress') $$, 'Engenheiro retoma suspenso');

-- Pesos
select throws_ok($$ select public.set_wbs_weight(tests.m03_node_id(20, 4), 3, '') $$, '23514', null, 'Mudança de peso exige motivo');
select throws_ok($$ select public.set_wbs_weight(tests.m03_node_id(20, 4), -1, 'X') $$, '23514', null, 'Peso negativo é recusado');
select lives_ok($$ select public.set_wbs_weight(tests.m03_node_id(20, 4), 3, 'Revisão do orçamento') $$, 'Engenheiro muda peso com motivo');
select is((select weight_before || '→' || weight_after || ' ' || reason from public.weight_changes where wbs_node_id = tests.m03_node_id(20, 4)),
  '1→3 Revisão do orçamento', 'weight_changes registra antes, depois e motivo');

-- Converter, mover e duplicar
select throws_ok($$ select public.convert_wbs_service_to_group(tests.m03_node_id(20, 4)) $$, '23514', null,
  'Serviço com execução não vira grupo');
select throws_ok($$ insert into public.wbs_nodes (organization_id, project_id, parent_id, kind, name, measurement_method)
  values (tests.org('A'), tests.m03_id(20), tests.m03_node_id(20, 4), 'service', 'X', 'percent') $$, '23514', null,
  'Não se cria filho em serviço');
select lives_ok($$ insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method)
  values (tests.m03_node_id(20, 8), tests.org('A'), tests.m03_id(20), 'service', 'Esquadrias DEMONSTRATIVO', 'percent') $$,
  'Cria serviço sem execução');
select lives_ok($$ select public.convert_wbs_service_to_group(tests.m03_node_id(20, 8)) $$, 'Serviço sem execução vira grupo');
select lives_ok($$ insert into public.wbs_nodes (id, organization_id, project_id, parent_id, kind, name, measurement_method)
  values (tests.m03_node_id(20, 9), tests.org('A'), tests.m03_id(20), tests.m03_node_id(20, 8), 'service', 'Janelas DEMONSTRATIVO', 'percent') $$,
  'Grupo convertido recebe subitem');
select lives_ok($$ update public.wbs_nodes set parent_id = tests.m03_node_id(20, 1) where id = tests.m03_node_id(20, 8) $$,
  'Move grupo com filhos para dentro de outro grupo');
select ok((select c.path operator(extensions.<@) p.path from public.wbs_nodes c, public.wbs_nodes p
  where c.id = tests.m03_node_id(20, 9) and p.id = tests.m03_node_id(20, 1)), 'Descendentes acompanham o novo caminho');
select throws_ok($$ update public.wbs_nodes set parent_id = tests.m03_node_id(20, 8) where id = tests.m03_node_id(20, 1) $$,
  '23514', null, 'Mover grupo para dentro do próprio descendente é recusado');
select isnt(public.duplicate_wbs_subtree(tests.m03_node_id(20, 1)), null, 'Duplica a subárvore');
select is((select count(*)::int from public.wbs_nodes where project_id = tests.m03_id(20) and name like 'Estrutura DEMONSTRATIVO (cópia)'), 1,
  'Raiz duplicada recebe "(cópia)"');
select is((select count(*)::int from public.wbs_nodes c join public.wbs_nodes r on r.name = 'Estrutura DEMONSTRATIVO (cópia)'
  and r.project_id = tests.m03_id(20) where c.path operator(extensions.<@) r.path), 5, 'Cópia leva todos os descendentes');
select is((select count(*)::int from public.wbs_nodes c join public.wbs_nodes r on r.name = 'Estrutura DEMONSTRATIVO (cópia)'
  and r.project_id = tests.m03_id(20) where c.path operator(extensions.<@) r.path and c.kind = 'service'
  and (c.percent <> 0 or c.op_status <> 'not_started')), 0, 'Serviços copiados começam sem execução');
select throws_ok($$ update public.wbs_nodes set measurement_method = 'milestones' where id = tests.m03_node_id(20, 4) $$,
  '23514', null, 'Método de medição não muda depois de execução registrada');

-- Snapshots e leitura do cliente
update public.wbs_nodes set visible_to_client = true where id in (tests.m03_node_id(20, 1), tests.m03_node_id(20, 4));
select throws_ok($$ select public.take_progress_snapshot(tests.m03_id(20), 'weekly') $$, '23514', null,
  'Snapshot semanal só pelo sistema');
select lives_ok($$ select public.take_progress_snapshot(tests.m03_id(20)) $$, 'Engenheiro registra snapshot manual');
select is((select round(physical_percent, 6) from public.progress_snapshots where project_id = tests.m03_id(20)),
  (select round(physical, 6) from public.get_project_progress(tests.org('A'), tests.m03_id(20)) where node_id is null),
  'Snapshot reflete exatamente o cálculo na hora');

select tests.login('cli_a');
select is(public.get_published_progress(tests.org('A'), tests.m03_id(20)), null::jsonb, 'Sem snapshot publicado, cliente não vê progresso');
select is(tests.m03_count('wbs_nodes', tests.m03_id(20)), 0, 'Cliente não lê a EAP interna');
select is(tests.m03_count('progress_entries', tests.m03_id(20)), 0, 'Cliente nunca lê progress_entries');
select is(tests.m03_count('progress_snapshots', tests.m03_id(20)), 0, 'Cliente não lê snapshots na tabela');
select is(tests.m03_count('status_history', tests.m03_id(20)), 0, 'Cliente não lê o histórico de status');
select throws_ok($$ select * from public.get_project_progress(tests.org('A'), tests.m03_id(20)) $$, '42501', null,
  'Cliente não vê o cálculo ao vivo');

select tests.login('col_a');
select throws_ok($$ select public.publish_progress_snapshot(id) from public.progress_snapshots where project_id = tests.m03_id(20) $$,
  '42501', null, 'Colaborador sem can_publish não publica');
select throws_ok($$ select public.take_progress_snapshot(tests.m03_id(20)) $$, '42501', null, 'Colaborador não registra snapshot');

select tests.login('eng_a');
select lives_ok($$ select public.publish_progress_snapshot(id) from public.progress_snapshots where project_id = tests.m03_id(20) $$,
  'Engenheiro publica o snapshot');
select set_config('tests.m03_phys', (select physical_percent::text from public.progress_snapshots where project_id = tests.m03_id(20)), true);

select tests.login('cli_a');
select is((public.get_published_progress(tests.org('A'), tests.m03_id(20)) ->> 'physical')::numeric,
  current_setting('tests.m03_phys')::numeric, 'Cliente vê o progresso publicado');
select is(jsonb_array_length(public.get_published_progress(tests.org('A'), tests.m03_id(20)) -> 'nodes'), 2,
  'Cliente vê só os nós marcados como visíveis');
select is((select count(*)::int from jsonb_array_elements(public.get_published_progress(tests.org('A'), tests.m03_id(20)) -> 'nodes') e
  where e ? 'weight' or e ? 'op_status' or e ? 'visible_to_client'), 0, 'Projeção do cliente sem peso nem status interno');
select tests.login('eng_a');
update public.wbs_nodes set visible_to_client = false where id = tests.m03_node_id(20, 4);
select tests.login('cli_a');
select is(jsonb_array_length(public.get_published_progress(tests.org('A'), tests.m03_id(20)) -> 'nodes'), 1,
  'Desmarcar a visibilidade retira o nó do cliente na hora');
select tests.login('outsider');
select throws_ok($$ select public.get_published_progress(tests.org('A'), tests.m03_id(20)) $$, '42501', null,
  'Cliente de outra obra não vê o progresso');

select tests.logout();
select throws_ok($$ update public.progress_snapshots set physical_percent = 1 where project_id = tests.m03_id(20) $$,
  '42501', null, 'Snapshot imutável mesmo para manutenção');
select throws_ok($$ update public.progress_snapshots set published = false, published_at = null, published_by = null
  where project_id = tests.m03_id(20) $$, '42501', null, 'Snapshot publicado não volta a rascunho');
select throws_ok($$ delete from public.progress_snapshots where project_id = tests.m03_id(20) $$, '42501', null,
  'Snapshot não pode ser apagado');
select throws_ok($$ update public.progress_entries set percent_after = 99 where project_id = tests.m03_id(20) $$, '42501', null,
  'progress_entries é append-only (UPDATE)');
select throws_ok($$ delete from public.progress_entries where project_id = tests.m03_id(20) $$, '42501', null,
  'progress_entries é append-only (DELETE)');
select throws_ok($$ delete from public.weight_changes where project_id = tests.m03_id(20) $$, '42501', null,
  'weight_changes é append-only');
select throws_ok($$ update public.status_history set reason = 'X' where project_id = tests.m03_id(20) $$, '42501', null,
  'status_history é append-only');
select ok(app.take_weekly_progress_snapshots() >= 1, 'Rotina semanal gera snapshot das obras em andamento');
select is((select count(*)::int from public.progress_snapshots where project_id = tests.m03_id(20) and kind = 'weekly'
  and created_by is null), 1, 'Snapshot semanal registrado pelo sistema');
select is(app.take_weekly_progress_snapshots(), 0, 'Rotina semanal não repete na mesma semana');
select ok(exists (select 1 from public.audit_logs where table_name = 'wbs_nodes' and row_id = tests.m03_node_id(20, 2)::text),
  'Escrita na EAP gera auditoria');

-- Achados da revisão: valores não finitos, histórico de planejado/inspeção, reabertura, origem e idempotência
select tests.login('eng_a');
select throws_ok($$ select public.set_wbs_weight(tests.m03_node_id(20, 6), 'NaN', 'X') $$, '23514', null, 'Peso NaN é recusado');
select throws_ok($$ select public.set_wbs_weight(tests.m03_node_id(20, 6), 'Infinity', 'X') $$, '23514', null, 'Peso infinito é recusado');
select throws_ok($$ insert into public.wbs_nodes (organization_id, project_id, kind, name, weight) values (tests.org('A'), tests.m03_id(20), 'group', 'X', 'NaN') $$,
  '23514', null, 'Nó com peso NaN é recusado');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 3), null, 'NaN') $$, '22023', null,
  'Quantidade NaN é recusada');
select throws_ok($$ update public.wbs_nodes set planned_qty = 5 where id = tests.m03_node_id(20, 3) $$, '23514', null,
  'Planejado não muda direto depois de execução');
select throws_ok($$ update public.wbs_nodes set requires_inspection = true where id = tests.m03_node_id(20, 4) $$, '23514', null,
  'Exigência de inspeção não muda direto depois de execução');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(20, 3), 'finished') $$, '23514', null,
  'Concluir por quantidade exige a quantidade final');
select throws_ok($$ select public.set_planned_quantity(tests.m03_node_id(20, 3), 5, '') $$, '23514', null,
  'Mudar o planejado exige motivo');
select lives_ok($$ select public.set_planned_quantity(tests.m03_node_id(20, 3), 5, 'Escopo reduzido pelo cliente') $$,
  'Engenheiro ajusta o planejado com motivo');
select is((select percent from public.wbs_nodes where id = tests.m03_node_id(20, 3)), 100::numeric, 'Percentual recalculado com o novo planejado');
select is((select count(*)::int from public.progress_entries where wbs_node_id = tests.m03_node_id(20, 3)
  and justification like 'Planejado de 10 para 5:%'), 1, 'Mudança do planejado entra no histórico de progresso');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 3), 'finished') $$, 'Conclui com a quantidade final lançada');
select is((select executed_qty from public.wbs_nodes where id = tests.m03_node_id(20, 3)), 5::numeric, 'Concluir não inventa quantidade executada');
select lives_ok($$ select public.set_requires_inspection(tests.m03_node_id(20, 3), true, 'Serviço passou a exigir FVS') $$,
  'Liga inspeção com motivo');
select is((select quality_status::text from public.wbs_nodes where id = tests.m03_node_id(20, 3)), 'awaiting_inspection',
  'Serviço concluído passa a aguardar inspeção');
select tests.logout();
update public.wbs_nodes set quality_status = 'approved' where id = tests.m03_node_id(20, 7);
select tests.login('eng_a');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 7), 'in_progress', 'Retrabalho na armadura') $$,
  'Reabre serviço aprovado');
select is((select quality_status::text from public.wbs_nodes where id = tests.m03_node_id(20, 7)), 'not_applicable',
  'Reabrir invalida a aprovação anterior');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(20, 7), 'finished') $$, 'Conclui de novo');
select is((select quality_status::text from public.wbs_nodes where id = tests.m03_node_id(20, 7)), 'awaiting_inspection',
  'Nova conclusão volta a aguardar inspeção');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 6), 50, null, null, 'field', now(), tests.m03_id(500)) $$,
  '23505', null, 'Identificador de envio de outro registro não é reaproveitado');
select tests.logout();
update public.project_members set can_update_services = true, archived_at = null
where organization_id = tests.org('A') and project_id = tests.m03_id(20) and profile_id = tests.uid('col_a');
select tests.login('col_a');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 6), 60, null, null, 'admin') $$, '42501', null,
  'Colaborador não grava origem "admin"');
select tests.logout();

-- =============================================================================================================
-- 3. Isolamento
-- =============================================================================================================
select tests.login('admin_b');
select is(tests.m03_count('wbs_nodes', tests.m03_id(20)), 0, 'Outra empresa não lê a EAP');
select is(tests.m03_count('progress_entries', tests.m03_id(20)), 0, 'Outra empresa não lê progress_entries');
select is(tests.m03_count('progress_snapshots', tests.m03_id(20)), 0, 'Outra empresa não lê snapshots');
select is(tests.m03_write($$ update public.wbs_nodes set name = 'X' where project_id = tests.m03_id(20) $$), 0,
  'Outra empresa não altera a EAP');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 4), 90) $$, '42501', null,
  'Outra empresa não atualiza progresso');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(20, 4), 'suspended', 'X') $$, '42501', null,
  'Outra empresa não muda status');
select throws_ok($$ select public.set_wbs_weight(tests.m03_node_id(20, 4), 9, 'X') $$, '42501', null, 'Outra empresa não muda peso');
select throws_ok($$ select public.duplicate_wbs_subtree(tests.m03_node_id(20, 1)) $$, '42501', null, 'Outra empresa não duplica');
select throws_ok($$ select * from public.get_project_progress(tests.org('A'), tests.m03_id(20)) $$, '42501', null,
  'Outra empresa não vê o cálculo');
select throws_ok($$ select * from public.get_project_progress(tests.org('B'), tests.m03_id(20)) $$, '42501', null,
  'Trocar o organization_id do parâmetro não abre a obra');
select throws_ok($$ select public.get_published_progress(tests.org('A'), tests.m03_id(20)) $$, '42501', null,
  'Outra empresa não vê o progresso publicado');

select tests.login('col_a');
select is(tests.m03_count('wbs_nodes', tests.m03_id(21)), 0, 'Colaborador não lê obra de outra empresa');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-7000-8000-0000000000c3', 'role', 'authenticated')::text, true);
select is(tests.m03_count('wbs_nodes', tests.m03_id(20)), 0, 'Colaborador não vinculado não lê a EAP');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 4), 90) $$, '42501', null,
  'Colaborador não vinculado não atualiza progresso');

select tests.login_anon();
select is(tests.m03_count('wbs_nodes', tests.m03_id(20)), 0, 'Anônimo não lê a EAP');
select ok(not has_function_privilege('anon', 'public.update_service_progress(uuid, numeric, numeric, text, public.progress_source, timestamptz, uuid)', 'EXECUTE'),
  'Anônimo não executa update_service_progress');

-- Vínculo arquivado, empresa suspensa e obra arquivada
select tests.logout();
select ok(not has_function_privilege('authenticated', 'app.compute_wbs_progress(uuid)', 'EXECUTE'),
  'Cálculo interno só por RPC com checagem');
select ok(not has_function_privilege('authenticated', 'app.take_weekly_progress_snapshots()', 'EXECUTE'),
  'Rotina semanal não é chamável pelo app');
update public.project_members set archived_at = now()
where organization_id = tests.org('A') and project_id = tests.m03_id(20) and profile_id = tests.uid('col_a');
select tests.login('col_a');
select is(tests.m03_count('wbs_nodes', tests.m03_id(20)), 0, 'Vínculo arquivado retira a leitura');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 4), 90) $$, '42501', null,
  'Vínculo arquivado retira a atualização');

select tests.logout();
-- Obra 22 tem EAP e nenhuma foto semanal: só a suspensão explica ficar de fora da rotina.
select tests.m03_project(22);
select tests.m03_node(22, 1, null, 'service', 1);
update public.organizations set suspended_at = now() where id = tests.org('A');
select tests.login('eng_a');
select is(tests.m03_count('wbs_nodes', tests.m03_id(20)), 0, 'Empresa suspensa: engenheiro não lê a EAP');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 4), 90) $$, '42501', null,
  'Empresa suspensa: engenheiro não atualiza');
select tests.login('cli_a');
select throws_ok($$ select public.get_published_progress(tests.org('A'), tests.m03_id(20)) $$, '42501', null,
  'Empresa suspensa: cliente não vê o progresso');
select tests.logout();
select ok(not exists (select 1 from app.take_weekly_progress_snapshots() t where t > 0), 'Rotina semanal ignora empresa suspensa');
select is((select count(*)::int from public.progress_snapshots where project_id = tests.m03_id(22)), 0,
  'Obra elegível de empresa suspensa fica sem foto semanal');
update public.organizations set suspended_at = null where id = tests.org('A');
select ok(app.take_weekly_progress_snapshots() >= 1, 'Empresa reativada volta à rotina semanal');
select is((select count(*)::int from public.progress_snapshots where project_id = tests.m03_id(22) and kind = 'weekly'), 1,
  'Obra da empresa reativada recebe a foto semanal');

update public.projects set archived_at = now() where id = tests.m03_id(20);
select tests.login('eng_a');
select throws_ok($$ insert into public.wbs_nodes (organization_id, project_id, kind, name) values (tests.org('A'), tests.m03_id(20), 'group', 'X') $$,
  '42501', null, 'Obra arquivada não recebe nó novo');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(20, 4), 90) $$, '23514', null,
  'Obra arquivada não recebe progresso');
select throws_ok($$ select public.set_wbs_weight(tests.m03_node_id(20, 6), 7, 'X') $$, '23514', null,
  'Obra arquivada não muda peso');
select throws_ok($$ select public.take_progress_snapshot(tests.m03_id(20)) $$, '23514', null,
  'Obra arquivada não recebe snapshot');
select throws_ok($$ select public.convert_wbs_service_to_group(tests.m03_node_id(20, 6)) $$, '23514', null,
  'Obra arquivada não converte serviço');

-- Achados do Sourcery no PR #2
select tests.logout();
select tests.m03_project(23);
select tests.m03_node(23, 1, null, 'group', 1);
select tests.m03_node(23, 2, 1, 'service', 1);
select tests.m03_node(23, 3, 1, 'service', 1);
select tests.m03_node(23, 5, null, 'service', 1, 100, null, true, 'quantity', 10, 10);
update public.wbs_nodes set visible_to_client = true where project_id = tests.m03_id(23);
select tests.login('eng_a');
select lives_ok($$ select public.duplicate_wbs_subtree(tests.m03_node_id(23, 2)) $$, 'Duplica serviço com irmão logo depois');
select ok((select position from public.wbs_nodes where project_id = tests.m03_id(23) and name = 'Nó 2 DEMONSTRATIVO (cópia)')
  < (select position from public.wbs_nodes where id = tests.m03_node_id(23, 3)), 'Cópia aparece logo após o original');
select lives_ok($$ select public.set_requires_inspection(tests.m03_node_id(23, 2), true, 'Passa a exigir FVS') $$,
  'Liga inspeção em serviço não iniciado');
select is((select count(*)::int from public.status_history where entity_id = tests.m03_node_id(23, 2)
  and field = 'requires_inspection' and to_value = 'true' and reason = 'Passa a exigir FVS'), 1,
  'Mudança da exigência de inspeção fica no histórico com o motivo');
select throws_ok($$ select public.set_planned_quantity(tests.m03_node_id(23, 5), 20, 'Aditivo') $$, '23514', null,
  'Concluído não aceita planejado acima do executado sem reabrir');
select lives_ok($$ select public.set_planned_quantity(tests.m03_node_id(23, 5), 8, 'Escopo reduzido') $$,
  'Concluído aceita reduzir o planejado');
select lives_ok($$ select public.change_service_status(tests.m03_node_id(23, 3), 'cancelled', 'Fora do escopo') $$,
  'Cancela serviço visível');
select lives_ok($$ select public.publish_progress_snapshot(public.take_progress_snapshot(tests.m03_id(23))) $$,
  'Registra e publica a fotografia');
select ok(not exists (select 1 from jsonb_array_elements(public.get_published_progress(tests.org('A'), tests.m03_id(23)) -> 'nodes') e
  where (e ->> 'id')::uuid = tests.m03_node_id(23, 3)), 'Serviço cancelado não aparece ao cliente');
select lives_ok($$ update public.wbs_nodes set parent_id = null where id = tests.m03_node_id(23, 2) $$,
  'Move serviço depois da publicação');
select is((select (e ->> 'parent_id')::uuid from jsonb_array_elements(public.get_published_progress(tests.org('A'), tests.m03_id(23)) -> 'nodes') e
  where (e ->> 'id')::uuid = tests.m03_node_id(23, 2)), tests.m03_node_id(23, 1),
  'Cliente vê a hierarquia da fotografia, não a atual');
select tests.logout();

-- =============================================================================================================
-- 4. Achados da revisão cruzada G-03
-- =============================================================================================================
-- Obra 24: grupo 1 (serviço 2 por quantidade dentro), serviço 3 na raiz, serviços 4 e 5 por quantidade.
select tests.m03_project(24);
select tests.m03_node(24, 1, null, 'group', 1);
select tests.m03_node(24, 2, 1, 'service', 1, 0, null, true, 'quantity', 10, 0);
select tests.m03_node(24, 3, null, 'service', 1);
select tests.m03_node(24, 4, null, 'service', 1, 0, null, true, 'quantity', 10, 0);
select tests.m03_node(24, 5, null, 'service', 1, 0, null, true, 'quantity', 10, 0);
update public.wbs_nodes set visible_to_client = true where project_id = tests.m03_id(24);
select tests.login('eng_a');

-- Bloqueante 1: planejado só em serviço ativo, fora de cancelado/N/A, e a justificativa cabe no histórico.
select lives_ok($$ select public.change_service_status(tests.m03_node_id(24, 4), 'cancelled', 'Fora do escopo') $$,
  'Cancela serviço por quantidade');
select throws_ok($$ select public.set_planned_quantity(tests.m03_node_id(24, 4), 20, 'Aditivo') $$, '23514', null,
  'Serviço cancelado não muda o planejado');
select lives_ok($$ select public.set_planned_quantity(tests.m03_node_id(24, 5), 20, repeat('m', 1000)) $$,
  'Motivo de 1000 caracteres no planejado é aceito');
select is((select max(length(justification)) from public.progress_entries where wbs_node_id = tests.m03_node_id(24, 5)), 1000,
  'Justificativa do planejado é limitada a 1000 caracteres');

-- Bloqueante 2: exigência de inspeção não muda em serviço cancelado/N/A.
select throws_ok($$ select public.set_requires_inspection(tests.m03_node_id(24, 4), true, 'Exigência do contratante') $$,
  '23514', null, 'Serviço cancelado não muda a exigência de inspeção');

-- Bloqueante 3: grupo inativo tira a subárvore da escrita e do cliente.
select lives_ok($$ select public.publish_progress_snapshot(public.take_progress_snapshot(tests.m03_id(24))) $$,
  'Publica fotografia com o grupo ativo');
select ok(exists (select 1 from jsonb_array_elements(public.get_published_progress(tests.org('A'), tests.m03_id(24)) -> 'nodes') e
  where (e ->> 'id')::uuid = tests.m03_node_id(24, 2)), 'Serviço do grupo ativo aparece na fotografia');
update public.wbs_nodes set active = false where id = tests.m03_node_id(24, 1);
select ok(not exists (select 1 from jsonb_array_elements(public.get_published_progress(tests.org('A'), tests.m03_id(24)) -> 'nodes') e
  where (e ->> 'id')::uuid in (tests.m03_node_id(24, 1), tests.m03_node_id(24, 2))),
  'Inativar o grupo tira o grupo e os filhos do cliente na hora');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(24, 2), null, 5) $$, '23514', null,
  'Serviço de grupo inativo não recebe progresso');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(24, 2), 'in_progress') $$, '23514', null,
  'Serviço de grupo inativo não muda de status');
select throws_ok($$ select public.set_planned_quantity(tests.m03_node_id(24, 2), 20, 'Aditivo') $$, '23514', null,
  'Serviço de grupo inativo não muda o planejado');
select throws_ok($$ select public.set_requires_inspection(tests.m03_node_id(24, 2), true, 'Exigência') $$, '23514', null,
  'Serviço de grupo inativo não muda a exigência de inspeção');
select lives_ok($$ select public.publish_progress_snapshot(public.take_progress_snapshot(tests.m03_id(24))) $$,
  'Publica fotografia com o grupo inativo');
update public.wbs_nodes set active = true where id = tests.m03_node_id(24, 1);
select ok(not exists (select 1 from jsonb_array_elements(public.get_published_progress(tests.org('A'), tests.m03_id(24)) -> 'nodes') e
  where (e ->> 'id')::uuid = tests.m03_node_id(24, 2)), 'Filho de grupo inativo na fotografia não aparece, mesmo com o grupo reativado');
select lives_ok($$ select public.update_service_progress(tests.m03_node_id(24, 2), null, 5) $$,
  'Reativar o grupo devolve a escrita ao serviço');
select lives_ok($$ select public.set_wbs_weight(tests.m03_node_id(24, 1), 2, 'Revisão do orçamento') $$,
  'Registra mudança de peso para a matriz de isolamento');

-- Importante 1: empresa arquivada fecha a EAP, como o C-01b faz no C-01.
select tests.logout();
-- Fotografia ainda não publicada, para testar a publicação com a empresa arquivada.
insert into public.progress_snapshots (organization_id, project_id, kind, physical_percent, validated_percent, weights_defaulted, tree, created_by)
values (tests.org('A'), tests.m03_id(24), 'manual', 0, 0, false, '[]', tests.uid('eng_a'));
select set_config('tests.m03_snap24', (select id::text from public.progress_snapshots
  where project_id = tests.m03_id(24) and not published order by taken_at desc limit 1), true);
update public.organizations set archived_at = now() where id = tests.org('A');
select tests.login('eng_a');
select throws_ok($$ insert into public.wbs_nodes (organization_id, project_id, kind, name) values (tests.org('A'), tests.m03_id(24), 'group', 'X') $$,
  '42501', null, 'Empresa arquivada: EAP não recebe nó novo');
select throws_ok($$ update public.wbs_nodes set name = 'X' where id = tests.m03_node_id(24, 3) $$,
  '42501', null, 'Empresa arquivada: EAP não é editada via REST');
select throws_ok($$ select public.update_service_progress(tests.m03_node_id(24, 3), 10) $$, '42501', null,
  'Empresa arquivada: serviço não recebe progresso (42501 desde 20261209000200)');
select throws_ok($$ select public.change_service_status(tests.m03_node_id(24, 3), 'in_progress') $$, '42501', null,
  'Empresa arquivada: serviço não muda de status');
select throws_ok($$ select public.set_wbs_weight(tests.m03_node_id(24, 3), 5, 'X') $$, '23514', null,
  'Empresa arquivada: peso não muda');
select throws_ok($$ select public.take_progress_snapshot(tests.m03_id(24)) $$, '23514', null,
  'Empresa arquivada: obra não recebe fotografia');
select throws_ok($$ select public.publish_progress_snapshot(current_setting('tests.m03_snap24')::uuid) $$, '23514', null,
  'Empresa arquivada: fotografia não é publicada');
select tests.logout();
update public.organizations set archived_at = null where id = tests.org('A');

-- Bloqueante 4: matriz de RLS das 5 tabelas novas (SELECT/INSERT/UPDATE/DELETE) para quem não deve acessar a obra.
create function tests.m03_rls_matrix(p_actor text) returns setof text language plpgsql as $$
declare
  t text;
  proj uuid := tests.m03_id(24);
begin
  foreach t in array array['wbs_nodes', 'progress_entries', 'weight_changes', 'status_history', 'progress_snapshots'] loop
    return next is(tests.m03_count(t, proj), 0, p_actor || ' não lê ' || t);
    return next is(tests.m03_write(case when t = 'wbs_nodes'
        then format('insert into public.wbs_nodes (organization_id, project_id, kind, name) values (%L, %L, ''group'', ''X'')', tests.org('A'), proj)
        else format('insert into public.%I (organization_id, project_id) values (%L, %L)', t, tests.org('A'), proj) end),
      0, p_actor || ' não insere em ' || t);
    return next is(tests.m03_write(format('update public.%I set %I = %I where project_id = %L', t,
        case when t = 'wbs_nodes' then 'name' else 'project_id' end, case when t = 'wbs_nodes' then 'name' else 'project_id' end, proj)),
      0, p_actor || ' não altera ' || t);
    return next is(tests.m03_write(format('delete from public.%I where project_id = %L', t, proj)), 0, p_actor || ' não apaga ' || t);
  end loop;
end;
$$;
grant execute on function tests.m03_rls_matrix(text) to anon, authenticated;

select is((select count(*)::int from (values ('wbs_nodes'), ('progress_entries'), ('weight_changes'), ('status_history'), ('progress_snapshots')) v(t)
  where tests.m03_count(v.t, tests.m03_id(24)) > 0), 5, 'Obra 24 tem linhas nas 5 tabelas (a matriz testa dados reais)');
select tests.login('admin_b');
select tests.m03_rls_matrix('Outra empresa');
select set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-7000-8000-0000000000c3', 'role', 'authenticated')::text, true);
select tests.m03_rls_matrix('Colaborador não vinculado');
select tests.login('cli_a');
select tests.m03_rls_matrix('Cliente de outra obra da empresa');
select tests.login('outsider');
select tests.m03_rls_matrix('Cliente sem vínculo');
select tests.login_anon();
select tests.m03_rls_matrix('Anônimo');

-- Bloqueante 4: RPCs que ainda não tinham negação para outra empresa.
select tests.login('admin_b');
select throws_ok($$ select public.take_progress_snapshot(tests.m03_id(24)) $$, '42501', null,
  'Outra empresa não registra fotografia');
select throws_ok($$ select public.publish_progress_snapshot(current_setting('tests.m03_snap24')::uuid) $$, '42501', null,
  'Outra empresa não publica fotografia');
select throws_ok($$ select public.convert_wbs_service_to_group(tests.m03_node_id(24, 3)) $$, '42501', null,
  'Outra empresa não converte serviço em grupo');
select throws_ok($$ select public.set_planned_quantity(tests.m03_node_id(24, 5), 30, 'X') $$, '42501', null,
  'Outra empresa não muda o planejado');
select throws_ok($$ select public.set_requires_inspection(tests.m03_node_id(24, 3), true, 'X') $$, '42501', null,
  'Outra empresa não muda a exigência de inspeção');
select tests.logout();

select * from finish();
rollback;
