-- I5 — Sincronia FVS ↔ serviço ↔ NC: pedir reinspeção move a NC de FVS em correção; aprovar a reinspeção a resolve.
begin;
select plan(40);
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
-- NC até a correção (gestor) com ação corretiva opcional; serviço em correção (equipe de campo).
create function tests.i5_correct(p_nc uuid, p_node uuid, p_action text) returns void language plpgsql as $$
begin
  perform tests.login('eng_a');
  perform public.change_nonconformity_status(p_nc, 'analysis');
  perform public.change_nonconformity_status(p_nc, 'correcting');
  if p_action is not null then
    perform public.update_nonconformity(p_nc, 'Reprovação na FVS', null, 'medium', null, null, null, p_action, false);
  end if;
  perform tests.login('col_a');
  perform public.change_quality_status(p_node, 'in_correction');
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
  tests.i5_reject(uuid, uuid), tests.i5_correct(uuid, uuid, text), tests.i5_reinspect(uuid, uuid) to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.i5_id(1), tests.org('A'), 'I5-1', 'Obra I5 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a'));
insert into public.project_members (organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.org('A'), tests.i5_id(1), tests.uid('col_a'), true, tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by)
select tests.i5_id(10 + n), tests.org('A'), tests.i5_id(1), 'service', 'Servico I5-' || n || ' DEMONSTRATIVO', 'percent', true,
  tests.uid('admin_a')
from generate_series(1, 6) n;
update public.wbs_nodes set name = 'Alvenaria I5 DEMONSTRATIVO' where id = tests.i5_id(11);

select tests.login('eng_a');
select set_config('tests.i5_tpl', public.create_inspection_template(tests.org('A'), 'Modelo I5 DEMONSTRATIVO')::text, true);
select public.save_inspection_template_draft(current_setting('tests.i5_tpl')::uuid, '[{"text":"Prumo conferido"},{"text":"Juntas preenchidas"}]');
select public.publish_inspection_template(current_setting('tests.i5_tpl')::uuid);
select tests.logout();

-- ---------------------------------------------------------------- S1: caminho feliz (+ NC de cliente no mesmo serviço)
select set_config('tests.i5_nc1', tests.i5_reject(tests.i5_id(11), current_setting('tests.i5_tpl')::uuid)::text, true);
select is(tests.i5_st(current_setting('tests.i5_nc1')::uuid), 'open', 'Reprovação abre a NC de FVS');
select tests.i5_correct(current_setting('tests.i5_nc1')::uuid, tests.i5_id(11), null);
select tests.login('eng_a');
select set_config('tests.i5_cli', public.create_nonconformity(tests.i5_id(1), tests.i5_id(11), 'NC do cliente DEMONSTRATIVO',
  null, 'medium', 'client')::text, true);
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
select is(tests.i5_hist(current_setting('tests.i5_nc1')::uuid, 'resolved', 'FVS de reinspeção aprovada (tentativa 2)'), 1,
  'Histórico da NC registra a resolução com a tentativa');
select is((select created_by from public.status_history where entity = 'nonconformity'
  and entity_id = current_setting('tests.i5_nc1')::uuid and to_value = 'resolved'), tests.uid('eng_a'),
  'Histórico atribui a resolução a quem aprovou');
select is(tests.i5_st(current_setting('tests.i5_cli')::uuid), 'correcting', 'Aprovar não toca NC de origem cliente');
select is(tests.i5_q(tests.i5_id(11)), 'approved', 'Serviço aprovado');

-- ---------------------------------------------------------------- S2: NC em análise não muda; aprovação segue bloqueada
select set_config('tests.i5_nc2', tests.i5_reject(tests.i5_id(12), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select public.change_nonconformity_status(current_setting('tests.i5_nc2')::uuid, 'analysis');
select tests.login('col_a');
select public.change_quality_status(tests.i5_id(12), 'in_correction');
select lives_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(12), 'awaiting_reinspection'),
  'Pedir reinspeção com NC em análise não falha');
select is(tests.i5_st(current_setting('tests.i5_nc2')::uuid), 'analysis', 'NC em análise não é movida');
select is(tests.i5_hist(current_setting('tests.i5_nc2')::uuid, 'awaiting_reinspection', 'Reinspeção pedida pelo serviço'), 0,
  'NC em análise não ganha histórico');
select set_config('tests.i5_ins2', tests.i5_reinspect(tests.i5_id(12), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.login('eng_a');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.i5_ins2'), 'approved'), '23514', null,
  'Aprovação continua bloqueada com NC em análise');
select is(tests.i5_st(current_setting('tests.i5_nc2')::uuid), 'analysis', 'Aprovação recusada não muda a NC');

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
select is(tests.i5_hist(current_setting('tests.i5_nc4')::uuid, 'resolved', 'FVS de reinspeção aprovada (tentativa 2)'), 0,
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

-- ---------------------------------------------------------------- S6: isolamento entre empresas
select set_config('tests.i5_nc6', tests.i5_reject(tests.i5_id(16), current_setting('tests.i5_tpl')::uuid)::text, true);
select tests.i5_correct(current_setting('tests.i5_nc6')::uuid, tests.i5_id(16), 'Trecho refeito');
select tests.login('admin_b');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.i5_id(16), 'awaiting_reinspection'), '42501', null,
  'Outra empresa não pede reinspeção do serviço');
select is(tests.i5_st(current_setting('tests.i5_nc6')::uuid), 'correcting', 'Outra empresa não move a NC');
select is(tests.i5_q(tests.i5_id(16)), 'in_correction', 'Outra empresa não muda o serviço');
select tests.logout();

select * from finish();
rollback;
