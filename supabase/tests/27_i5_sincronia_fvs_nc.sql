-- I5 — Sincronia FVS ↔ serviço ↔ NC: pedir reinspeção move a NC de FVS em correção; aprovar a reinspeção a resolve.
begin;
select plan(97);
\ir _fixtures.inc

create function tests.i5_id(p_n int) returns uuid language sql immutable as $$
  select ('27000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
create function tests.i5_st(p_nc uuid) returns text language sql security definer set search_path = '' as $$
  select status::text from public.nonconformities where id = p_nc;
$$;
create function tests.i5_q(p_node uuid) returns text language sql security definer set search_path = '' as $$
  select quality_status::text from public.wbs_nodes where id = p_node;
$$;
create function tests.i5_hist(p_nc uuid, p_to text, p_reason text) returns int language sql security definer
  set search_path = '' as $$
  select count(*)::int from public.status_history
  where entity = 'nonconformity' and entity_id = p_nc and field = 'nc_status' and to_value = p_to and reason = p_reason;
$$;
create function tests.i5_snap(p_ids uuid[]) returns text language sql security definer set search_path = '' as $$
  select coalesce(string_agg(n.id::text || ':' || n.status::text || ':' || (select count(*) from public.status_history h
    where h.entity = 'nonconformity' and h.entity_id = n.id), ',' order by n.id), '')
  from public.nonconformities n where n.id = any(p_ids);
$$;
-- Conclui o serviço, inicia a FVS e a reprova (item 1 não conforme). Devolve a NC aberta.
create function tests.i5_reject(p_node uuid, p_tpl uuid) returns uuid language plpgsql as $$
declare ins uuid; nc uuid;
begin
  perform tests.logout();
  update public.wbs_nodes set op_status = 'finished', quality_status = 'awaiting_inspection', percent = 100 where id = p_node;
  perform tests.login('eng_a');
  ins := public.start_inspection(p_node, p_tpl);
  perform public.save_inspection_answers(ins, (select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('item_id', it.id,
    'answer', case it.position when 1 then 'non_conforming' else 'conforming' end,
    'justification', case it.position when 1 then 'Problema do item 1' end)))
    from public.inspection_template_items it join public.inspections i on i.template_version_id = it.version_id
    where i.id = ins));
  perform public.conclude_inspection(ins, 'rejected', 'Reprovado no teste');
  select id into nc from public.nonconformities where inspection_id = ins;
  perform tests.logout();
  return nc;
end;
$$;
-- Iniciar correção do serviço pelo gestor (eng_a): leva junto as NCs de FVS, inclusive as abertas; depois, ação
-- corretiva opcional. O colaborador só leva NC em análise (ver S8).
create function tests.i5_correct(p_nc uuid, p_node uuid, p_action text) returns void language plpgsql as $$
begin
  perform tests.login('eng_a');
  perform public.change_quality_status(p_node, 'in_correction');
  if p_action is not null then
    perform tests.login('eng_a');
    perform public.update_nonconformity(p_nc, 'Reprovação na FVS', null, 'medium', null, null, null, p_action, false);
  end if;
  perform tests.logout();
end;
$$;
-- Inicia a reinspeção com todas as respostas conformes e devolve a FVS em rascunho (sem concluir).
create function tests.i5_reinspect(p_node uuid, p_tpl uuid) returns uuid language plpgsql as $$
declare ins uuid;
begin
  perform tests.login('eng_a');
  ins := public.start_inspection(p_node, p_tpl);
  perform public.save_inspection_answers(ins, (select jsonb_agg(jsonb_build_object('item_id', it.id, 'answer', 'conforming'))
    from public.inspection_template_items it join public.inspections i on i.template_version_id = it.version_id
    where i.id = ins));
  perform tests.logout();
  return ins;
end;
$$;
grant execute on function tests.i5_id(int), tests.i5_st(uuid), tests.i5_q(uuid), tests.i5_hist(uuid, text, text),
  tests.i5_reject(uuid, uuid), tests.i5_correct(uuid, uuid, text), tests.i5_reinspect(uuid, uuid), tests.i5_snap(uuid[]) to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.i5_id(1), tests.org('A'), 'I5-1', 'Obra I5 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a'));
insert into public.project_members (organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.org('A'), tests.i5_id(1), tests.uid('col_a'), true, tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by)
select tests.i5_id(10 + n), tests.org('A'), tests.i5_id(1), 'service', 'Servico I5-' || n || ' DEMONSTRATIVO', 'percent', true,
  tests.uid('admin_a')
from generate_series(1, 6) n;
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by) values
  (tests.i5_id(19), tests.org('A'), tests.i5_id(1), 'service', 'Servico I5-9 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a')),
  (tests.i5_id(20), tests.org('A'), tests.i5_id(1), 'service', 'Servico I5-10 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a')),
  (tests.i5_id(23), tests.org('A'), tests.i5_id(1), 'service', 'Servico I5-23 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by)
values (tests.i5_id(18), tests.org('A'), tests.i5_id(1), 'service', 'Servico I5-8 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a'));
update public.wbs_nodes set name = 'Alvenaria I5 DEMONSTRATIVO' where id = tests.i5_id(11);

select tests.login('eng_a');
select set_config('tests.i5_tpl', public.create_inspection_template(tests.org('A'), 'Modelo I5 DEMONSTRATIVO')::text, true);
select public.save_inspection_template_draft(current_setting('tests.i5_tpl')::uuid, '[{"text":"Prumo conferido"},{"text":"Juntas preenchidas"}]');
select public.publish_inspection_template(current_setting('tests.i5_tpl')::uuid);
select tests.logout();

-- ---------------------------------------------------------------- S1: caminho feliz (+ NC de cliente no mesmo serviço)
select set_config('tests.i5_nc1', tests.i5_reject(tests.i5_id(11), current_setting('tests.i5_tpl')::uuid)::text, true);
select is(tests.i5_st(current_setting('tests.i5_nc1')::uuid), 'open', 'Reprovação abre a NC de FVS');
select tests.login('eng_a');
select set_config('tests.i5_cli', public.create_nonconformity(tests.i5_id(1), tests.i5_id(11), 'NC do cliente DEMONSTRATIVO',
  null, 'medium', 'client')::text, true);
select tests.i5_correct(current_setting('tests.i5_nc1')::uuid, tests.i5_id(11), null);
select is(tests.i5_st(current_setting('tests.i5_nc1')::uuid), 'correcting', 'Iniciar correção leva a NC de FVS aberta para em correção');
select is(tests.i5_hist(current_setting('tests.i5_nc1')::uuid, 'analysis', 'Análise não registrada: correção iniciada pelo serviço (etapa automática)'), 1,
  'Histórico: aberta passa por análise');
select is(tests.i5_hist(current_setting('tests.i5_nc1')::uuid, 'correcting', 'Correção iniciada pelo serviço'), 1,
  'Histórico: análise para em correção');
select is(tests.i5_st(current_setting('tests.i5_cli')::uuid), 'open', 'Iniciar correção não move NC de origem cliente');
select tests.login('eng_a');
select public.change_nonconformity_status(current_setting('tests.i5_cli')::uuid, 'analysis');
select public.change_nonconformity_status(current_setting('tests.i5_cli')::uuid, 'correcting');
select tests.login('col_a');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(11), 'awaiting_reinspection'), '23514',
  'Preencha a ação corretiva da NC «Reprovação na FVS: Alvenaria I5 DEMONSTRATIVO» antes de pedir reinspeção',
  'Pedir reinspeção sem ação corretiva na NC em correção é recusado');
select is(tests.i5_st(current_setting('tests.i5_nc1')::uuid), 'correcting', 'Recusa: a NC não muda');
select is(tests.i5_q(tests.i5_id(11)), 'in_correction', 'Recusa: o serviço continua em correção');
select is(tests.i5_hist(current_setting('tests.i5_nc1')::uuid, 'awaiting_reinspection', 'Reinspeção pedida pelo serviço'), 0,
  'Recusa: nada no histórico da NC');
select tests.login('cli_a');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(11), 'awaiting_reinspection'), '42501', null,
  'Cliente não pede reinspeção');
select tests.login('eng_a');
select public.update_nonconformity(current_setting('tests.i5_nc1')::uuid, 'Reprovação na FVS', null, 'medium', null, null, null,
  'Juntas refeitas no trecho 2', false);
select tests.login('col_a');
select lives_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(11), 'awaiting_reinspection'),
  'Com ação corretiva, pedir reinspeção funciona');
select is(tests.i5_st(current_setting('tests.i5_nc1')::uuid), 'awaiting_reinspection', 'NC de FVS em correção vai para aguardando reinspeção');
select is(tests.i5_hist(current_setting('tests.i5_nc1')::uuid, 'awaiting_reinspection', 'Reinspeção pedida pelo serviço'), 1,
  'Histórico da NC registra o pedido de reinspeção');
select is((select created_by from public.status_history where entity = 'nonconformity'
  and entity_id = current_setting('tests.i5_nc1')::uuid and to_value = 'awaiting_reinspection'), tests.uid('col_a'),
  'Histórico atribui a mudança a quem pediu a reinspeção');
select is(tests.i5_st(current_setting('tests.i5_cli')::uuid), 'correcting', 'NC de origem cliente no mesmo serviço não muda');
select is(tests.i5_q(tests.i5_id(11)), 'awaiting_reinspection', 'Serviço aguarda reinspeção');
select set_config('tests.i5_ins1', tests.i5_reinspect(tests.i5_id(11), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('admin_b');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins1'), 'approved'), '42501', null,
  'Outra empresa não conclui a reinspeção');
select is(tests.i5_st(current_setting('tests.i5_nc1')::uuid), 'awaiting_reinspection', 'Outra empresa não mexe na NC');
select tests.login('eng_a');
select matches(public.conclude_inspection(current_setting('tests.i5_ins1')::uuid, 'approved'), '^[0-9a-f]{64}$',
  'Reinspeção aprovada devolve o SHA-256');
select is(tests.i5_st(current_setting('tests.i5_nc1')::uuid), 'resolved', 'Aprovar a reinspeção resolve a NC de FVS');
select is(tests.i5_hist(current_setting('tests.i5_nc1')::uuid, 'resolved', 'FVS de reinspeção aprovada (tentativa 2, inspeção ' || current_setting('tests.i5_ins1') || ')'), 1,
  'Histórico da NC registra a resolução com a tentativa e a inspeção');
select is((select created_by from public.status_history where entity = 'nonconformity'
  and entity_id = current_setting('tests.i5_nc1')::uuid and to_value = 'resolved'), tests.uid('eng_a'),
  'Histórico atribui a resolução a quem aprovou');
select is(tests.i5_st(current_setting('tests.i5_cli')::uuid), 'correcting', 'Aprovar não toca NC de origem cliente');
select is(tests.i5_q(tests.i5_id(11)), 'approved', 'Serviço aprovado');

-- ---------------------------------------------------------------- S2: NC em análise vai para correção; NC reaberta recusa o pedido
select set_config('tests.i5_nc2', tests.i5_reject(tests.i5_id(12), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select public.change_nonconformity_status(current_setting('tests.i5_nc2')::uuid, 'analysis');
select tests.i5_correct(current_setting('tests.i5_nc2')::uuid, tests.i5_id(12), null);
select is(tests.i5_st(current_setting('tests.i5_nc2')::uuid), 'correcting', 'Iniciar correção leva a NC em análise para em correção');
select is(tests.i5_hist(current_setting('tests.i5_nc2')::uuid, 'analysis', 'Análise não registrada: correção iniciada pelo serviço (etapa automática)'), 0,
  'NC que já estava em análise não ganha passo extra');
select is(tests.i5_hist(current_setting('tests.i5_nc2')::uuid, 'correcting', 'Correção iniciada pelo serviço'), 1,
  'Histórico da NC em análise registra a correção iniciada');
-- Dado antigo: NC de FVS de volta a aberta com o serviço em correção. Pedir reinspeção é recusado.
select set_config('request.jwt.claims', json_build_object('sub', tests.uid('admin_a'), 'role', 'authenticated')::text, true);
update public.nonconformities set status = 'open' where id = current_setting('tests.i5_nc2')::uuid;
select tests.login('col_a');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(12), 'awaiting_reinspection'), '23514',
  'A NC «Reprovação na FVS: Servico I5-2 DEMONSTRATIVO» ainda não está em correção; peça ao engenheiro para iniciar a correção antes de pedir reinspeção',
  'Colaborador pedir reinspeção com NC de FVS aberta é recusado e orientado');
select is(tests.i5_st(current_setting('tests.i5_nc2')::uuid), 'open', 'Recusa: a NC não muda');
select is(tests.i5_q(tests.i5_id(12)), 'in_correction', 'Recusa: o serviço continua em correção');

-- ---------------------------------------------------------------- S2b: NC já em reinspeção não muda ao iniciar a correção
select set_config('tests.i5_nc8', tests.i5_reject(tests.i5_id(18), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select public.change_nonconformity_status(current_setting('tests.i5_nc8')::uuid, 'analysis');
select public.change_nonconformity_status(current_setting('tests.i5_nc8')::uuid, 'correcting');
select public.update_nonconformity(current_setting('tests.i5_nc8')::uuid, 'Reprovação na FVS', null, 'medium', null, null, null,
  'Refeito', false);
select public.change_nonconformity_status(current_setting('tests.i5_nc8')::uuid, 'awaiting_reinspection');
select tests.login('col_a');
select lives_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(18), 'in_correction'),
  'Iniciar correção com NC já aguardando reinspeção não falha');
select is(tests.i5_st(current_setting('tests.i5_nc8')::uuid), 'awaiting_reinspection', 'NC aguardando reinspeção não muda');
select is(tests.i5_hist(current_setting('tests.i5_nc8')::uuid, 'correcting', 'Correção iniciada pelo serviço'), 0,
  'NC aguardando reinspeção não ganha histórico da correção');

-- ---------------------------------------------------------------- S3: NC devolvida à correção bloqueia a aprovação
select set_config('tests.i5_nc3', tests.i5_reject(tests.i5_id(13), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.i5_correct(current_setting('tests.i5_nc3')::uuid, tests.i5_id(13), 'Trecho refeito');
select tests.login('col_a');
select public.change_quality_status(tests.i5_id(13), 'awaiting_reinspection');
select tests.login('eng_a');
select lives_ok(format('select public.change_nonconformity_status(%L, %L, %L)', current_setting('tests.i5_nc3'), 'correcting',
  'Ainda há retrabalho'), 'Gestor devolve a NC à correção');
select set_config('tests.i5_ins3', tests.i5_reinspect(tests.i5_id(13), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins3'), 'approved'), '23514', null,
  'Aprovação continua bloqueada com NC em correção');
select is(tests.i5_st(current_setting('tests.i5_nc3')::uuid), 'correcting', 'NC em correção segue em correção');

-- ---------------------------------------------------------------- S4: NC encerrada não muda (nem exige ação corretiva)
select set_config('tests.i5_nc4', tests.i5_reject(tests.i5_id(14), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.i5_correct(current_setting('tests.i5_nc4')::uuid, tests.i5_id(14), null);
select set_config('request.jwt.claims', json_build_object('sub', tests.uid('admin_a'), 'role', 'authenticated')::text, true);
update public.nonconformities set status = 'closed', closed_at = now(), closed_by = tests.uid('admin_a')
where id = current_setting('tests.i5_nc4')::uuid;
select tests.login('col_a');
select lives_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(14), 'awaiting_reinspection'),
  'NC encerrada não impede pedir reinspeção');
select is(tests.i5_st(current_setting('tests.i5_nc4')::uuid), 'closed', 'NC encerrada não muda ao pedir reinspeção');
select set_config('tests.i5_ins4', tests.i5_reinspect(tests.i5_id(14), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select lives_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins4'), 'approved'),
  'Reinspeção aprova com NC encerrada');
select is(tests.i5_st(current_setting('tests.i5_nc4')::uuid), 'closed', 'NC encerrada não muda ao aprovar');
select is(tests.i5_hist(current_setting('tests.i5_nc4')::uuid, 'resolved', 'FVS de reinspeção aprovada (tentativa 2, inspeção ' || current_setting('tests.i5_ins4') || ')'), 0,
  'NC encerrada não ganha histórico de resolução');

-- ---------------------------------------------------------------- S5: NC cancelada não muda
select set_config('tests.i5_nc5', tests.i5_reject(tests.i5_id(15), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select public.change_nonconformity_status(current_setting('tests.i5_nc5')::uuid, 'cancelled', 'Registrada por engano');
select tests.login('col_a');
select public.change_quality_status(tests.i5_id(15), 'in_correction');
select lives_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(15), 'awaiting_reinspection'),
  'NC cancelada não impede pedir reinspeção');
select is(tests.i5_st(current_setting('tests.i5_nc5')::uuid), 'cancelled', 'NC cancelada não muda ao pedir reinspeção');
select set_config('tests.i5_ins5', tests.i5_reinspect(tests.i5_id(15), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select lives_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins5'), 'approved'),
  'Reinspeção aprova com NC cancelada');
select is(tests.i5_st(current_setting('tests.i5_nc5')::uuid), 'cancelled', 'NC cancelada não muda ao aprovar');

-- ---------------------------------------------------------------- S8: colaborador só move NC em análise; NC aberta fica
select set_config('tests.i5_nc9', tests.i5_reject(tests.i5_id(19), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('col_a');
select lives_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(19), 'in_correction'),
  'Colaborador inicia a correção do serviço com NC de FVS aberta');
select is(tests.i5_st(current_setting('tests.i5_nc9')::uuid), 'open',
  'Colaborador não move NC aberta (open -> analysis é do gestor)');
select is(tests.i5_hist(current_setting('tests.i5_nc9')::uuid, 'analysis', 'Análise não registrada: correção iniciada pelo serviço (etapa automática)'), 0,
  'NC aberta não ganha histórico quando o colaborador inicia a correção');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(19), 'awaiting_reinspection'), '23514',
  'A NC «Reprovação na FVS: Servico I5-9 DEMONSTRATIVO» ainda não está em correção; peça ao engenheiro para iniciar a correção antes de pedir reinspeção',
  'Colaborador não pede reinspeção com NC aberta: mensagem manda falar com o engenheiro');
select tests.login('eng_a');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(19), 'awaiting_reinspection'), '23514',
  'A NC «Reprovação na FVS: Servico I5-9 DEMONSTRATIVO» ainda não está em correção; inicie a correção antes de pedir reinspeção',
  'Gestor também não pede reinspeção com NC aberta, com a mensagem de gestor');
select public.change_nonconformity_status(current_setting('tests.i5_nc9')::uuid, 'analysis');
select public.change_nonconformity_status(current_setting('tests.i5_nc9')::uuid, 'correcting');
select public.update_nonconformity(current_setting('tests.i5_nc9')::uuid, 'Reprovação na FVS', null, 'medium', null, null, null, 'Refeito', false);
select tests.login('col_a');
select lives_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(19), 'awaiting_reinspection'),
  'Depois que o gestor leva a NC à correção, o colaborador pede a reinspeção');
select is(tests.i5_st(current_setting('tests.i5_nc9')::uuid), 'awaiting_reinspection', 'NC vai para aguardando reinspeção');
select tests.logout();
select set_config('tests.i5_nc10', tests.i5_reject(tests.i5_id(20), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select public.change_nonconformity_status(current_setting('tests.i5_nc10')::uuid, 'analysis');
select tests.login('col_a');
select public.change_quality_status(tests.i5_id(20), 'in_correction');
select is(tests.i5_st(current_setting('tests.i5_nc10')::uuid), 'correcting',
  'Colaborador leva a NC em análise para correção (permitido pela regra de campo da NC)');
select is(tests.i5_hist(current_setting('tests.i5_nc10')::uuid, 'correcting', 'Correção iniciada pelo serviço'), 1,
  'Histórico da NC em análise registra a correção iniciada');
select tests.logout();

-- ---------------------------------------------------------------- S6: isolamento entre empresas
select set_config('tests.i5_nc6', tests.i5_reject(tests.i5_id(16), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.i5_correct(current_setting('tests.i5_nc6')::uuid, tests.i5_id(16), 'Trecho refeito');
select tests.login('admin_b');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(16), 'awaiting_reinspection'), '42501', null,
  'Outra empresa não pede reinspeção do serviço');
select is(tests.i5_st(current_setting('tests.i5_nc6')::uuid), 'correcting', 'Outra empresa não move a NC');
select is(tests.i5_q(tests.i5_id(16)), 'in_correction', 'Outra empresa não muda o serviço');
select tests.logout();

-- ---------------------------------------------------------------- S7: papéis negativos e isolamento (outra obra e outra empresa)
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by)
values (tests.i5_id(17), tests.org('A'), tests.i5_id(1), 'service', 'Servico I5-7 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a'));
insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.i5_id(2), tests.org('A'), 'I5-2', 'Obra I5 sem vínculo DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
  (tests.i5_id(3), tests.org('B'), 'I5-3', 'Obra I5 B DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_b'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by) values
  (tests.i5_id(21), tests.org('A'), tests.i5_id(2), 'service', 'Servico I5-21 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a')),
  (tests.i5_id(22), tests.org('A'), tests.i5_id(2), 'service', 'Servico I5-22 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a')),
  (tests.i5_id(31), tests.org('B'), tests.i5_id(3), 'service', 'Servico I5-31 DEMONSTRATIVO', 'percent', true, tests.uid('admin_b'));
-- Outra obra da empresa A: uma NC de FVS em correção (com ação corretiva) e outra aguardando reinspeção.
select set_config('tests.i5_ncx', tests.i5_reject(tests.i5_id(21), current_setting('tests.i5_tpl')::uuid)::text, true);
select set_config('tests.i5_ncy', tests.i5_reject(tests.i5_id(22), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select public.change_nonconformity_status(current_setting('tests.i5_ncx')::uuid, 'analysis');
select public.change_nonconformity_status(current_setting('tests.i5_ncx')::uuid, 'correcting');
select public.update_nonconformity(current_setting('tests.i5_ncx')::uuid, 'Reprovação na FVS', null, 'medium', null, null, null, 'Refeito', false);
select public.change_nonconformity_status(current_setting('tests.i5_ncy')::uuid, 'analysis');
select public.change_nonconformity_status(current_setting('tests.i5_ncy')::uuid, 'correcting');
select public.update_nonconformity(current_setting('tests.i5_ncy')::uuid, 'Reprovação na FVS', null, 'medium', null, null, null, 'Refeito', false);
select public.change_nonconformity_status(current_setting('tests.i5_ncy')::uuid, 'awaiting_reinspection');
select tests.logout();
-- Empresa B (criada como postgres): NC em correção num serviço da B.
select set_config('tests.i5_ncb', app.uuid_v7()::text, true);
insert into public.nonconformities (id, organization_id, project_id, wbs_node_id, origin, title, status, corrective_action, created_by)
values (current_setting('tests.i5_ncb')::uuid, tests.org('B'), tests.i5_id(3), tests.i5_id(31), 'other', 'NC da B DEMONSTRATIVO',
  'correcting', 'Refeito', tests.uid('admin_b'));
select set_config('tests.i5_snap', tests.i5_snap(array[current_setting('tests.i5_ncx')::uuid, current_setting('tests.i5_ncy')::uuid,
  current_setting('tests.i5_ncb')::uuid]), true);
select ok(current_setting('tests.i5_snap') like '%:correcting:%' and current_setting('tests.i5_snap') like '%:awaiting_reinspection:%',
  'Fixture: NCs de outra obra e de outra empresa em correção e aguardando reinspeção');

select set_config('tests.i5_nc7', tests.i5_reject(tests.i5_id(17), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.i5_correct(current_setting('tests.i5_nc7')::uuid, tests.i5_id(17), 'Trecho refeito');
-- Colaborador sem permissão de atualizar serviços e colaborador não vinculado à obra.
update public.project_members set can_update_services = false where profile_id = tests.uid('col_a') and project_id = tests.i5_id(1);
select tests.login('col_a');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(17), 'awaiting_reinspection'), '42501', null,
  'Colaborador sem permissão de atualizar serviços não pede reinspeção');
select tests.logout();
update public.project_members set can_update_services = true where profile_id = tests.uid('col_a') and project_id = tests.i5_id(1);
select tests.login('col_a');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(21), 'awaiting_reinspection'), '42501', null,
  'Colaborador não vinculado à obra não pede reinspeção');
select is(tests.i5_st(current_setting('tests.i5_nc7')::uuid), 'correcting', 'Recusas de papel deixam a NC intacta');
select is(tests.i5_snap(array[current_setting('tests.i5_ncx')::uuid, current_setting('tests.i5_ncy')::uuid,
  current_setting('tests.i5_ncb')::uuid]), current_setting('tests.i5_snap'), 'Recusas de papel não tocam NC de outra obra nem empresa');
select lives_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(17), 'awaiting_reinspection'),
  'Colaborador vinculado pede reinspeção do serviço 7');
select is(tests.i5_st(current_setting('tests.i5_nc7')::uuid), 'awaiting_reinspection', 'NC do serviço 7 vai para aguardando reinspeção');
select is(tests.i5_snap(array[current_setting('tests.i5_ncx')::uuid, current_setting('tests.i5_ncy')::uuid,
  current_setting('tests.i5_ncb')::uuid]), current_setting('tests.i5_snap'),
  'Pedir reinspeção não muda status nem histórico de NC de outra obra e de outra empresa');
select set_config('tests.i5_ins7', tests.i5_reinspect(tests.i5_id(17), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('col_a');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins7'), 'approved'), '42501', null,
  'Colaborador não conclui a FVS');
select tests.logout();
update public.organization_members set can_validate = false where profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins7'), 'approved'), '42501', null,
  'Engenheiro sem can_validate não conclui a FVS');
select is(tests.i5_st(current_setting('tests.i5_nc7')::uuid), 'awaiting_reinspection', 'Conclusões recusadas deixam a NC intacta');
select tests.logout();
update public.organization_members set can_validate = true where profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select matches(public.conclude_inspection(current_setting('tests.i5_ins7')::uuid, 'approved'), '^[0-9a-f]{64}$',
  'Engenheiro habilitado aprova a reinspeção do serviço 7');
select is(tests.i5_st(current_setting('tests.i5_nc7')::uuid), 'resolved', 'NC do serviço 7 resolvida');
select is(tests.i5_snap(array[current_setting('tests.i5_ncx')::uuid, current_setting('tests.i5_ncy')::uuid,
  current_setting('tests.i5_ncb')::uuid]), current_setting('tests.i5_snap'),
  'Aprovar não muda status nem histórico de NC de outra obra e de outra empresa');
select tests.logout();

-- ---------------------------------------------------------------- S9: NULLs e sessão sem identidade (fail-closed)
-- Serviço 12 está em correção com a NC reaberta; FVS ins3 (serviço 13) segue em rascunho.
select tests.login('col_a');
select throws_ok(format('select public.change_quality_status(%L, NULL::public.service_quality_status)', tests.i5_id(12)), '23514', null,
  'Status de destino nulo é recusado');
select is(tests.i5_st(current_setting('tests.i5_nc2')::uuid), 'open', 'Destino nulo não mexe na NC');
select tests.login('eng_a');
select throws_ok(format('select public.conclude_inspection(%L, NULL::public.inspection_status)', current_setting('tests.i5_ins3')),
  '22023', null, 'Resultado nulo não conclui a FVS');
select is((select status::text from public.inspections where id = current_setting('tests.i5_ins3')::uuid), 'draft',
  'Resultado nulo deixa a FVS em rascunho');
select is(tests.i5_q(tests.i5_id(13)), 'awaiting_reinspection', 'Resultado nulo não reprova nem aprova o serviço');
select tests.logout();
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins3'), 'approved'), '42501', null,
  'Sem identidade (auth.uid nulo) não conclui a FVS');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(12), 'awaiting_reinspection'), '42501', null,
  'Sem identidade (auth.uid nulo) não muda o status do serviço');

-- ---------------------------------------------------------------- S10: NC de FVS aguardando reinspeção sem ação corretiva bloqueia a aprovação
select set_config('tests.i5_nc11', tests.i5_reject(tests.i5_id(23), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.i5_correct(current_setting('tests.i5_nc11')::uuid, tests.i5_id(23), null);
-- Dado antigo: NC aguardando reinspeção sem ação corretiva.
select set_config('request.jwt.claims', json_build_object('sub', tests.uid('admin_a'), 'role', 'authenticated')::text, true);
update public.nonconformities set status = 'awaiting_reinspection' where id = current_setting('tests.i5_nc11')::uuid;
update public.wbs_nodes set quality_status = 'awaiting_reinspection' where id = tests.i5_id(23);
select set_config('tests.i5_ins11', tests.i5_reinspect(tests.i5_id(23), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins11'), 'approved'), '23514',
  'A NC «Reprovação na FVS: Servico I5-23 DEMONSTRATIVO» aguarda reinspeção sem ação corretiva. Preencha a ação corretiva antes de aprovar.',
  'NC de FVS sem ação corretiva não é ignorada: bloqueia a aprovação');
select is(tests.i5_st(current_setting('tests.i5_nc11')::uuid), 'awaiting_reinspection', 'Bloqueio deixa a NC como está');
select is((select status::text from public.inspections where id = current_setting('tests.i5_ins11')::uuid), 'draft',
  'Bloqueio deixa a FVS em rascunho');
select public.update_nonconformity(current_setting('tests.i5_nc11')::uuid, 'Reprovação na FVS', null, 'medium', null, null, null, 'Refeito', false);
select lives_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins11'), 'approved'),
  'Com a ação corretiva preenchida, a aprovação passa');
select is(tests.i5_st(current_setting('tests.i5_nc11')::uuid), 'resolved', 'NC é resolvida na aprovação');
select tests.logout();

-- ---------------------------------------------------------------- S11: rascunho de reinspeção anterior ao retrabalho não resolve a NC
select tests.logout();
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by) values
  (tests.i5_id(24), tests.org('A'), tests.i5_id(1), 'service', 'Servico I5-24 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a')),
  (tests.i5_id(25), tests.org('A'), tests.i5_id(1), 'service', 'Servico I5-25 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a'));
select set_config('tests.i5_nc12', tests.i5_reject(tests.i5_id(24), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.i5_correct(current_setting('tests.i5_nc12')::uuid, tests.i5_id(24), 'Trecho refeito');
select tests.login('col_a');
select public.change_quality_status(tests.i5_id(24), 'awaiting_reinspection');
select tests.logout();
select set_config('tests.i5_insA', tests.i5_reinspect(tests.i5_id(24), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select public.change_nonconformity_status(current_setting('tests.i5_nc12')::uuid, 'correcting', 'Ainda há retrabalho');
select is((select status::text from public.inspections where id = current_setting('tests.i5_insA')::uuid), 'discarded',
  'NC volta à correção: o rascunho de reinspeção anterior é descartado');
select tests.logout();
select set_config('tests.i5_insB', tests.i5_reinspect(tests.i5_id(24), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select lives_ok(format('select public.change_nonconformity_status(%L, %L)', current_setting('tests.i5_nc12'), 'awaiting_reinspection'),
  'NC pede reinspeção de novo');
select is((select status::text from public.inspections where id = current_setting('tests.i5_insB')::uuid), 'discarded',
  'Rascunho iniciado durante o retrabalho também é descartado ao pedir a reinspeção');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_insA'), 'approved'), '23514',
  'FVS já concluída', 'Rascunho velho (antes da volta à correção) não aprova');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_insB'), 'approved'), '23514',
  'FVS já concluída', 'Rascunho do retrabalho (antes do novo pedido) não aprova');
select is(tests.i5_st(current_setting('tests.i5_nc12')::uuid), 'awaiting_reinspection', 'Aprovação recusada deixa a NC aguardando reinspeção');
select tests.logout();
select set_config('tests.i5_insC', tests.i5_reinspect(tests.i5_id(24), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select lives_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_insC'), 'approved'),
  'Nova tentativa, iniciada depois da última reinspeção pedida, aprova');
select is(tests.i5_st(current_setting('tests.i5_nc12')::uuid), 'resolved', 'A nova tentativa resolve a NC');
select tests.logout();

-- ---------------------------------------------------------------- S12: resolução manual grava a reinspeção aprovada na trilha
select set_config('tests.i5_nc13', tests.i5_reject(tests.i5_id(25), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.i5_correct(current_setting('tests.i5_nc13')::uuid, tests.i5_id(25), 'Refeito');
select set_config('request.jwt.claims', json_build_object('sub', tests.uid('admin_a'), 'role', 'authenticated')::text, true);
update public.nonconformities set status = 'closed', closed_at = now(), closed_by = tests.uid('admin_a')
where id = current_setting('tests.i5_nc13')::uuid;
select tests.login('col_a');
select public.change_quality_status(tests.i5_id(25), 'awaiting_reinspection');
select tests.logout();
select set_config('tests.i5_insD', tests.i5_reinspect(tests.i5_id(25), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select public.conclude_inspection(current_setting('tests.i5_insD')::uuid, 'approved');
select tests.logout();
-- Dado antigo: NC de FVS voltou a aguardar reinspeção depois da reinspeção aprovada.
update public.nonconformities set status = 'awaiting_reinspection', closed_at = null, closed_by = null
where id = current_setting('tests.i5_nc13')::uuid;
select tests.login('eng_a');
select lives_ok(format('select public.change_nonconformity_status(%L, %L, %L)', current_setting('tests.i5_nc13'), 'resolved', 'Conferido em campo'),
  'Gestor resolve a NC de FVS com a reinspeção aprovada');
select is((select count(*)::int from public.status_history where entity = 'nonconformity'
  and entity_id = current_setting('tests.i5_nc13')::uuid and to_value = 'resolved'
  and reason like 'Conferido em campo%inspeção ' || current_setting('tests.i5_insD') || ')'), 1,
  'Trilha da resolução manual traz o motivo e o id da reinspeção aprovada');
select tests.logout();

-- ---------------------------------------------------------------- S13: anon e PUBLIC não executam as RPCs
select tests.login_anon();
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_insC'), 'approved'), '42501', null,
  'anon não executa conclude_inspection');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(12), 'awaiting_reinspection'), '42501', null,
  'anon não executa change_quality_status');
select tests.logout();
select ok(not has_function_privilege('anon', 'public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity)'::regprocedure, 'EXECUTE')
  and not has_function_privilege('anon', 'public.change_quality_status(uuid, public.service_quality_status, text)'::regprocedure, 'EXECUTE'),
  'anon sem EXECUTE nas duas RPCs (catálogo)');
select is((select count(*)::int from pg_proc p where p.oid in (
    'public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity)'::regprocedure,
    'public.change_quality_status(uuid, public.service_quality_status, text)'::regprocedure)
  and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))), 0,
  'PUBLIC sem EXECUTE nas duas RPCs (catálogo)');

select * from finish();
rollback;
