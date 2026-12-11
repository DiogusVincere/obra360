-- Módulo 7a — FVS e não conformidades: RLS, máquina de estados, imutabilidade e versões.
begin;
select plan(105);
\ir _fixtures.inc

create function tests.m7_id(p_n int) returns uuid language sql immutable as $$
  select ('70000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.m7_id(int) to anon, authenticated;
create function tests.m7_try(p_sql text) returns text language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return 'ok:' || n;
exception when others then return sqlstate;
end;
$$;
grant execute on function tests.m7_try(text) to anon, authenticated;

-- Obra 1 (A) com serviço que exige inspeção; obra 2 (A) sem vínculo do colaborador; obra 3 (B).
insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.m7_id(1), tests.org('A'), 'M7-1', 'Obra M7 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
  (tests.m7_id(2), tests.org('A'), 'M7-2', 'Obra M7 sem vínculo DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
  (tests.m7_id(3), tests.org('B'), 'M7-3', 'Obra M7 B DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_b'));
insert into public.project_members (organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.org('A'), tests.m7_id(1), tests.uid('col_a'), true, tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by) values
  (tests.m7_id(11), tests.org('A'), tests.m7_id(1), 'service', 'Alvenaria DEMONSTRATIVO', 'percent', true, tests.uid('admin_a')),
  (tests.m7_id(12), tests.org('A'), tests.m7_id(1), 'service', 'Reboco DEMONSTRATIVO', 'percent', false, tests.uid('admin_a')),
  (tests.m7_id(21), tests.org('A'), tests.m7_id(2), 'service', 'Forro DEMONSTRATIVO', 'percent', true, tests.uid('admin_a'));

-- ---------------------------------------------------------------- Modelos e versões
select tests.login('col_a');
select throws_ok($$ select public.create_inspection_template(tests.org('A'), 'Do colaborador') $$, '42501', null,
  'Colaborador não cria modelo de FVS');
select tests.login('eng_a');
select set_config('tests.m7_tpl', public.create_inspection_template(tests.org('A'), 'Alvenaria DEMONSTRATIVO', 'Vedação')::text, true);
select lives_ok($$ select public.save_inspection_template_draft(current_setting('tests.m7_tpl')::uuid,
  '[{"text":"Prumo conferido"},{"text":"Juntas preenchidas"},{"text":"Vergas e contravergas","required":false}]') $$,
  'Engenheiro salva o rascunho do modelo');
select throws_ok($$ select public.save_inspection_template_draft(current_setting('tests.m7_tpl')::uuid, '[]') $$,
  '23514', null, 'Modelo sem itens é recusado');
select throws_ok($$ select public.save_inspection_template_draft(current_setting('tests.m7_tpl')::uuid, '[{"text":" "}]') $$,
  '23514', null, 'Item sem texto é recusado');
select is(public.publish_inspection_template(current_setting('tests.m7_tpl')::uuid), 1, 'Publica a versão 1');
select throws_ok($$ select public.publish_inspection_template(current_setting('tests.m7_tpl')::uuid) $$, '23514', null,
  'Sem rascunho não há o que publicar');
select pass('Foto obrigatória por item: coberta em 15_m07b_fvs_fotos');
select tests.login('admin_b');
select throws_ok($$ select public.publish_inspection_template(current_setting('tests.m7_tpl')::uuid) $$, '42501', null,
  'Outra empresa não publica modelo');
select throws_ok($$ select public.archive_inspection_template(current_setting('tests.m7_tpl')::uuid) $$, '42501', null,
  'Outra empresa não arquiva modelo');
select tests.login('eng_a');
select set_config('tests.m7_v1', (select id::text from public.inspection_template_versions
  where template_id = current_setting('tests.m7_tpl')::uuid and version = 1), true);
select tests.logout();
select throws_ok($$ update public.inspection_template_items set text = 'X' where version_id = current_setting('tests.m7_v1')::uuid $$,
  '42501', null, 'Item de versão publicada é imutável (mesmo para o dono das tabelas)');
select throws_ok($$ delete from public.inspection_template_versions where id = current_setting('tests.m7_v1')::uuid $$,
  '42501', null, 'Versão publicada não é apagada');
select throws_ok($$ truncate public.nonconformities cascade $$, '42501', null, 'NC não é truncada');

-- ---------------------------------------------------------------- Inspeção
select tests.login('eng_a');
select throws_ok(format('select public.start_inspection(%L, %L)', tests.m7_id(11), current_setting('tests.m7_tpl')),
  '23514', null, 'Serviço não concluído não está aguardando inspeção');
select tests.login('col_a');
select public.change_service_status(tests.m7_id(11), 'in_progress');
select public.change_service_status(tests.m7_id(11), 'finished');
select is((select quality_status::text from public.wbs_nodes where id = tests.m7_id(11)), 'awaiting_inspection',
  'Concluir serviço com inspeção o coloca aguardando inspeção');
select throws_ok(format('select public.start_inspection(%L, %L)', tests.m7_id(11), current_setting('tests.m7_tpl')),
  '42501', null, 'Colaborador sem can_validate não inspeciona');
select tests.login('cli_a');
select throws_ok(format('select public.start_inspection(%L, %L)', tests.m7_id(11), current_setting('tests.m7_tpl')),
  '42501', null, 'Cliente não inspeciona');
select tests.login('admin_b');
select throws_ok(format('select public.start_inspection(%L, %L)', tests.m7_id(11), current_setting('tests.m7_tpl')),
  '42501', null, 'Outra empresa não inspeciona');
select throws_ok(format('select public.start_inspection(%L, %L)', tests.m7_id(31), current_setting('tests.m7_tpl')),
  '42501', null, 'Nó inexistente dá a mesma recusa');

select tests.logout();
update public.organization_members set can_validate = false where profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select throws_ok(format('select public.start_inspection(%L, %L)', tests.m7_id(11), current_setting('tests.m7_tpl')),
  '42501', null, 'Engenheiro sem can_validate não inspeciona');
select tests.logout();
update public.organization_members set can_validate = true where profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select set_config('tests.m7_ins1', public.start_inspection(tests.m7_id(11), current_setting('tests.m7_tpl')::uuid)::text, true);
select is(public.start_inspection(tests.m7_id(11), current_setting('tests.m7_tpl')::uuid),
  current_setting('tests.m7_ins1')::uuid, 'Iniciar de novo devolve a FVS em andamento');
select is((select attempt from public.inspections where id = current_setting('tests.m7_ins1')::uuid), 1, 'Primeira tentativa');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.m7_ins1'), 'approved'),
  '23514', null, 'Não conclui sem responder os itens obrigatórios');
select lives_ok(format($f$select public.save_inspection_answers(%L, (select jsonb_agg(jsonb_build_object('item_id', id,
  'answer', case position when 2 then 'not_applicable' else 'conforming' end)) from public.inspection_template_items
  where version_id = %L and required))$f$, current_setting('tests.m7_ins1'), current_setting('tests.m7_v1')),
  'Grava respostas');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.m7_ins1'), 'approved'),
  '23514', null, 'N/A sem justificativa bloqueia a conclusão');
select throws_ok(format($f$select public.save_inspection_answers(%L, jsonb_build_array(jsonb_build_object('item_id', %L,
  'answer', 'conforming')))$f$, current_setting('tests.m7_ins1'), tests.m7_id(99)),
  '23514', null, 'Resposta para item de outro modelo é recusada');
select lives_ok(format($f$select public.save_inspection_answers(%L, (select jsonb_agg(jsonb_build_object('item_id', id,
  'answer', 'non_conforming')) from public.inspection_template_items where version_id = %L and position = 2))$f$,
  current_setting('tests.m7_ins1'), current_setting('tests.m7_v1')), 'Corrige a resposta enquanto é rascunho');
select throws_ok(format('select public.conclude_inspection(%L, %L, %L)', current_setting('tests.m7_ins1'), 'rejected', 'x'),
  '23514', null, 'Item não conforme exige descrição do problema');
select public.save_inspection_answers(current_setting('tests.m7_ins1')::uuid, (select jsonb_agg(jsonb_build_object('item_id', id,
  'answer', 'non_conforming', 'justification', 'Juntas abertas no trecho 2')) from public.inspection_template_items
  where version_id = current_setting('tests.m7_v1')::uuid and position = 2));
select public.save_inspection_answers(current_setting('tests.m7_ins1')::uuid, (select jsonb_agg(jsonb_build_object('item_id', id,
  'answer', 'conforming', 'justification', 'Texto que sobrou de outra resposta')) from public.inspection_template_items
  where version_id = current_setting('tests.m7_v1')::uuid and position = 1));
select is((select a.justification from public.inspection_answers a join public.inspection_template_items it on it.id = a.item_id
  where a.inspection_id = current_setting('tests.m7_ins1')::uuid and it.position = 1), null,
  'Item conforme não guarda justificativa');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.m7_ins1'), 'approved'),
  '23514', null, 'Não aprova com item não conforme');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.m7_ins1'), 'rejected'),
  '23514', null, 'Reprovação exige motivo');
select tests.login('admin_a');
select throws_ok(format('select public.conclude_inspection(%L, %L, %L)', current_setting('tests.m7_ins1'), 'rejected', 'x'),
  '42501', null, 'Só quem iniciou a FVS a conclui');
select tests.login('eng_a');
select matches(public.conclude_inspection(current_setting('tests.m7_ins1')::uuid, 'rejected', 'Juntas falhando no trecho 2'),
  '^[0-9a-f]{64}$', 'Reprovação devolve o SHA-256');
select is((select quality_status::text from public.wbs_nodes where id = tests.m7_id(11)), 'rejected', 'Serviço reprovado');
select is((select count(*)::int from public.nonconformities where inspection_id = current_setting('tests.m7_ins1')::uuid
  and origin = 'fvs' and status = 'open' and description like '%Juntas abertas no trecho 2%'), 1,
  'Reprovação abre NC vinculada com os itens não conformes');
select set_config('tests.m7_nc_fvs', (select id::text from public.nonconformities
  where inspection_id = current_setting('tests.m7_ins1')::uuid), true);
select tests.logout();
select is((select count(*)::int from public.integrity_ledger where entity = 'inspection'
  and entity_id = current_setting('tests.m7_ins1')::uuid), 1, 'FVS concluída entra no encadeamento');
select ok((select (content_hash, chain_hash) = (select l.content_hash, l.chain_hash from public.integrity_ledger l
  where l.entity_id = i.id) from public.inspections i where i.id = current_setting('tests.m7_ins1')::uuid),
  'Hash e encadeamento da FVS conferem com o ledger');
select ok((select content_hash = app.sha256_jsonb(payload) from public.inspections
  where id = current_setting('tests.m7_ins1')::uuid), 'Hash recalculado do conteúdo congelado confere');
update public.wbs_nodes set name = 'Alvenaria renomeada DEMONSTRATIVO' where id = tests.m7_id(11);
select ok((select content_hash = app.sha256_jsonb(payload) and payload ->> 'service_name' = 'Alvenaria DEMONSTRATIVO'
  from public.inspections where id = current_setting('tests.m7_ins1')::uuid),
  'Renomear o serviço não muda o conteúdo nem o hash da FVS concluída');
select tests.login('eng_a');
select is(public.conclude_inspection(current_setting('tests.m7_ins1')::uuid, 'rejected', 'de novo'),
  (select content_hash from public.inspections where id = current_setting('tests.m7_ins1')::uuid),
  'Repetir a mesma conclusão devolve o mesmo hash');
select throws_ok(format('select public.save_inspection_answers(%L, %L)', current_setting('tests.m7_ins1'), '[]'),
  '23514', null, 'FVS concluída não recebe respostas');
select tests.logout();
select throws_ok(format('update public.inspections set notes = %L where id = %L', 'x', current_setting('tests.m7_ins1')),
  '42501', null, 'FVS concluída é imutável');
select throws_ok(format('delete from public.inspection_answers where inspection_id = %L', current_setting('tests.m7_ins1')),
  '42501', null, 'Respostas de FVS concluída são imutáveis');
select throws_ok($$ truncate public.inspection_answers $$, '42501', null, 'Respostas de FVS não são truncadas');

-- Correção e reinspeção (attempt + 1, a anterior intacta).
select tests.login('eng_a');
select throws_ok(format('select public.start_inspection(%L, %L)', tests.m7_id(11), current_setting('tests.m7_tpl')),
  '23514', null, 'Reprovado ainda não aguarda reinspeção');
select tests.login('col_a');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.m7_id(11), 'approved'),
  '23514', null, 'Aprovar só pela FVS');
select lives_ok(format('select public.change_quality_status(%L, %L)', tests.m7_id(11), 'in_correction'),
  'Equipe passa o serviço para correção');
-- A NC aberta só vai à correção pelo gestor (open -> analysis é do gestor; o colaborador só leva NC em análise).
select tests.login('eng_a');
select public.change_nonconformity_status(current_setting('tests.m7_nc_fvs')::uuid, 'analysis');
select public.change_nonconformity_status(current_setting('tests.m7_nc_fvs')::uuid, 'correcting');
select tests.login('col_a');
select throws_ok(format('select public.change_quality_status(%L, %L)', tests.m7_id(11), 'awaiting_reinspection'),
  '23514', null, 'Pedir reinspeção exige ação corretiva na NC que entrou em correção (I5)');
select tests.login('eng_a');
select public.update_nonconformity(current_setting('tests.m7_nc_fvs')::uuid, 'Reprovação na FVS', null, 'medium', null,
  null, null, 'Juntas refeitas (primeira)', false);
select tests.login('col_a');
select public.change_quality_status(tests.m7_id(11), 'awaiting_reinspection');
-- Nova versão do modelo depois da primeira FVS.
select tests.login('eng_a');
select public.save_inspection_template_draft(current_setting('tests.m7_tpl')::uuid, '[{"text":"Prumo conferido"},{"text":"Juntas refeitas"}]');
select throws_ok($$ select public.save_inspection_template_draft(current_setting('tests.m7_tpl')::uuid,
  '[{"text":"Edição velha"}]', '-infinity') $$, '23514', null, 'Salvar sobre rascunho alterado por outra pessoa é recusado');
select lives_ok($$ select public.save_inspection_template_draft(current_setting('tests.m7_tpl')::uuid,
  '[{"text":"Prumo conferido"},{"text":"Juntas refeitas"}]', (select updated_at from public.inspection_template_versions
  where template_id = current_setting('tests.m7_tpl')::uuid and published_at is null)) $$,
  'Salvar sobre o rascunho atual funciona');
select is(public.publish_inspection_template(current_setting('tests.m7_tpl')::uuid), 2, 'Editar o modelo publica a versão 2');
select throws_ok($$ select public.save_inspection_template_draft(current_setting('tests.m7_tpl')::uuid,
  '[{"text":"Edição de rascunho já publicado"}]', '2000-01-01') $$, '23514', null,
  'Salvar rascunho que outra pessoa já publicou é recusado');
select set_config('tests.m7_ins2', public.start_inspection(tests.m7_id(11), current_setting('tests.m7_tpl')::uuid)::text, true);
select is((select array[attempt::text, (previous_inspection_id = current_setting('tests.m7_ins1')::uuid)::text,
  (select version::text from public.inspection_template_versions v where v.id = template_version_id)]
  from public.inspections where id = current_setting('tests.m7_ins2')::uuid), array['2', 'true', '2'],
  'Reinspeção é a tentativa 2, aponta a anterior e usa a versão 2');
select is((select version from public.inspection_template_versions v join public.inspections i on i.template_version_id = v.id
  where i.id = current_setting('tests.m7_ins1')::uuid), 1, 'A FVS antiga continua na versão 1');
select public.save_inspection_answers(current_setting('tests.m7_ins2')::uuid, (select jsonb_agg(jsonb_build_object('item_id', it.id,
  'answer', 'conforming')) from public.inspection_template_items it join public.inspections i on i.template_version_id = it.version_id
  where i.id = current_setting('tests.m7_ins2')::uuid));
-- I5: com a ação corretiva, o pedido de reinspeção do serviço já levou a NC a aguardar reinspeção; o bloqueio de
-- aprovar com NC aberta é coberto no pgTAP 27.
select tests.login('col_a');
select is((select status::text from public.nonconformities where id = current_setting('tests.m7_nc_fvs')::uuid),
  'awaiting_reinspection', 'Iniciar correção e pedir reinspeção do serviço levam a NC de FVS até a reinspeção (I5)');
select ok(exists (select 1 from public.status_history where entity_id = current_setting('tests.m7_nc_fvs')::uuid
  and field = 'nc_status' and to_value = 'awaiting_reinspection' and reason = 'Reinspeção pedida pelo serviço'),
  'O pedido de reinspeção fica no histórico da NC (I5)');
select throws_ok(format('select public.change_nonconformity_status(%L, %L)', current_setting('tests.m7_nc_fvs'),
  'awaiting_reinspection'), '42501', null, 'Equipe de campo não repete o pedido na NC');
select throws_ok(format('select public.change_nonconformity_status(%L, %L)', current_setting('tests.m7_nc_fvs'), 'resolved'),
  '42501', null, 'Equipe de campo não resolve NC');
select tests.login('eng_a');
select public.update_nonconformity(current_setting('tests.m7_nc_fvs')::uuid, 'Reprovação na FVS', null, 'medium', null,
  null, null, 'Juntas refeitas', false);
select throws_ok(format('select public.change_nonconformity_status(%L, %L)', current_setting('tests.m7_nc_fvs'), 'resolved'),
  '23514', null, 'NC de FVS só resolve depois da reinspeção aprovada');
select matches(public.conclude_inspection(current_setting('tests.m7_ins2')::uuid, 'approved'), '^[0-9a-f]{64}$', 'Reinspeção aprovada');
select throws_ok(format('select public.change_nonconformity_status(%L, %L, %L)', current_setting('tests.m7_nc_fvs'), 'correcting',
  'Voltou'), '23514', null, 'NC de FVS não volta à correção depois da reinspeção aprovada');
select is((select status::text from public.nonconformities where id = current_setting('tests.m7_nc_fvs')::uuid), 'resolved',
  'NC de FVS é resolvida pela aprovação da reinspeção (I5)');
select is((select quality_status::text from public.wbs_nodes where id = tests.m7_id(11)), 'approved', 'Serviço aprovado');
select is((select count(*)::int from public.status_history where entity_id = tests.m7_id(11) and field = 'quality_status'), 5,
  'Histórico guarda cada mudança de qualidade');

-- FVS em andamento de outra pessoa: só descartando (com motivo e trilha).
select tests.logout();
update public.wbs_nodes set op_status = 'finished', quality_status = 'awaiting_inspection', percent = 100 where id = tests.m7_id(21);
select tests.login('eng_a');
select set_config('tests.m7_ins3', public.start_inspection(tests.m7_id(21), current_setting('tests.m7_tpl')::uuid)::text, true);
select tests.login('admin_a');
select throws_ok(format('select public.start_inspection(%L, %L)', tests.m7_id(21), current_setting('tests.m7_tpl')),
  '23514', null, 'FVS em andamento de outra pessoa bloqueia nova');
select throws_ok(format('select public.discard_inspection(%L, %L)', current_setting('tests.m7_ins3'), ' '),
  '23514', null, 'Descarte exige motivo');
select lives_ok(format('select public.discard_inspection(%L, %L)', current_setting('tests.m7_ins3'), 'Inspetor afastado'),
  'Gestor descarta FVS parada');
select is(public.start_inspection(tests.m7_id(21), current_setting('tests.m7_tpl')::uuid) <> current_setting('tests.m7_ins3')::uuid
  and (select status::text from public.inspections where id = current_setting('tests.m7_ins3')::uuid) = 'discarded', true,
  'Depois do descarte, nova FVS começa e a descartada fica registrada');
select set_config('tests.m7_ins4', (select id::text from public.inspections where wbs_node_id = tests.m7_id(21)
  and status = 'draft'), true);
-- Serviço reaberto e concluído de novo depois do início da FVS (horário posterior simulado no histórico).
select tests.logout();
insert into public.status_history (organization_id, project_id, entity, entity_id, field, from_value, to_value, reason, created_by,
  created_at)
values (tests.org('A'), tests.m7_id(2), 'wbs_node', tests.m7_id(21), 'op_status', 'finished', 'in_progress', 'Retrabalho',
  tests.uid('admin_a'), now() + interval '1 minute');
select tests.login('admin_a');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.m7_ins4'), 'approved'),
  '23514', null, 'FVS iniciada antes da reabertura do serviço não conclui');
select isnt(public.start_inspection(tests.m7_id(21), current_setting('tests.m7_tpl')::uuid),
  current_setting('tests.m7_ins4')::uuid, 'Depois da reabertura, iniciar cria uma FVS nova');
select is((select status::text || ':' || reason || ':' || (content_hash is not null)::text from public.inspections
  where id = current_setting('tests.m7_ins4')::uuid), 'discarded:Serviço reaberto depois do início desta FVS:true',
  'A FVS velha fica descartada com motivo e hash');
select tests.login('eng_a');

-- ---------------------------------------------------------------- NC
select set_config('tests.m7_nc', public.create_nonconformity(tests.m7_id(1), tests.m7_id(12), 'Fissura no reboco',
  null, 'high')::text, true);
select throws_ok(format('select public.create_nonconformity(%L, %L, %L, null, %L, %L)', tests.m7_id(1), tests.m7_id(21), 'X',
  'low', 'other'), '23503', null, 'Item da EAP de outra obra é recusado');
select throws_ok(format('select public.create_nonconformity(%L, null, %L, null, %L, %L)', tests.m7_id(1), 'X', 'low', 'fvs'),
  '23514', null, 'NC de FVS só nasce da reprovação');
select throws_ok(format('select public.create_nonconformity(%L, null, %L, null, %L, %L, %L)', tests.m7_id(1), 'X', 'low',
  'other', tests.uid('cli_a')), '23514', null, 'Responsável precisa ser da equipe');
select throws_ok(format('select public.create_nonconformity(%L, null, %L, null, %L, %L, %L)', tests.m7_id(2), 'X', 'low',
  'other', tests.uid('col_a')), '23514', null, 'Colaborador sem vínculo com a obra não é responsável');
select set_config('tests.m7_nc_x', public.create_nonconformity(tests.m7_id(1), null, 'Registrada por engano')::text, true);
select is(public.create_nonconformity(p_project => tests.m7_id(2), p_node => null, p_title => 'Reenvio', p_id => tests.m7_id(500)),
  public.create_nonconformity(p_project => tests.m7_id(2), p_node => null, p_title => 'Reenvio', p_id => tests.m7_id(500)),
  'Reenvio da mesma NC devolve a mesma');
select is((select count(*)::int from public.nonconformities where id = tests.m7_id(500)), 1, 'Reenvio não duplica NC');
select tests.login('admin_a');
select throws_ok(format('select public.create_nonconformity(p_project => %L, p_node => null, p_title => %L, p_id => %L)',
  tests.m7_id(2), 'Outra', tests.m7_id(500)), '23505', null, 'Identificador de NC de outra pessoa é recusado');
select tests.login('eng_a');
select throws_ok(format('select public.change_nonconformity_status(%L, %L)', current_setting('tests.m7_nc_x'), 'cancelled'),
  '23514', null, 'Cancelar NC exige motivo');
select lives_ok(format('select public.change_nonconformity_status(%L, %L, %L)', current_setting('tests.m7_nc_x'), 'cancelled',
  'Duplicada'), 'NC registrada por engano é cancelada');
select throws_ok(format('select public.change_nonconformity_status(%L, %L)', current_setting('tests.m7_nc'), 'closed'),
  '23514', null, 'NC não pula etapas');
select public.change_nonconformity_status(current_setting('tests.m7_nc')::uuid, 'analysis');
select public.change_nonconformity_status(current_setting('tests.m7_nc')::uuid, 'correcting');
select public.change_nonconformity_status(current_setting('tests.m7_nc')::uuid, 'awaiting_reinspection');
select throws_ok(format('select public.change_nonconformity_status(%L, %L)', current_setting('tests.m7_nc'), 'resolved'),
  '23514', null, 'Resolver exige ação corretiva');
select public.update_nonconformity(current_setting('tests.m7_nc')::uuid, 'Fissura no reboco', null, 'high', null, null,
  'Cura insuficiente', 'Trecho refeito', false);
select public.change_nonconformity_status(current_setting('tests.m7_nc')::uuid, 'resolved');
select throws_ok(format('select public.change_nonconformity_status(%L, %L)', current_setting('tests.m7_nc'), 'closed'),
  '23514', null, 'Fechar NC exige motivo');
select lives_ok(format('select public.change_nonconformity_status(%L, %L, %L)', current_setting('tests.m7_nc'), 'closed',
  'Verificado em campo'), 'Engenheiro fecha a NC');
select ok((select closed_at is not null and closed_by = tests.uid('eng_a') from public.nonconformities
  where id = current_setting('tests.m7_nc')::uuid), 'Fechamento guarda quem e quando');
select is((select count(*)::int from public.status_history where entity = 'nonconformity'
  and entity_id = current_setting('tests.m7_nc')::uuid), 5, 'Histórico da NC');
select throws_ok(format($f$select public.update_nonconformity(%L, 'X', null, 'low', null, null, null, null, false)$f$,
  current_setting('tests.m7_nc')), '23514', null, 'NC fechada não é alterada');
select tests.logout();
select throws_ok(format('update public.nonconformities set title = %L where id = %L', 'X', current_setting('tests.m7_nc')),
  '42501', null, 'NC fechada é imutável');
select throws_ok(format('delete from public.nonconformities where id = %L', current_setting('tests.m7_nc')),
  '42501', null, 'NC não é apagada');

-- ---------------------------------------------------------------- Matriz de leitura e escrita direta
select tests.login('col_a');
select is((select count(*)::int from public.nonconformities), 3, 'Colaborador lê as NC da obra vinculada');
select is((select count(*)::int from public.inspections where project_id = tests.m7_id(2)), 0,
  'Colaborador não lê FVS de obra sem vínculo');
select throws_ok(format('select public.create_nonconformity(%L, null, %L)', tests.m7_id(1), 'X'), '42501', null,
  'Colaborador não registra NC');
select is(tests.m7_try(format('insert into public.nonconformities (organization_id, project_id, origin, title) values (%L, %L, %L, %L)',
  tests.org('A'), tests.m7_id(1), 'other', 'X')), '42501', 'Colaborador não insere NC direto');
select is(tests.m7_try('update public.inspections set notes = notes'), '42501', 'Colaborador não altera FVS direto');
select tests.login('cli_a');
select is((select count(*)::int from public.inspections) + (select count(*)::int from public.nonconformities)
  + (select count(*)::int from public.inspection_templates) + (select count(*)::int from public.inspection_template_versions)
  + (select count(*)::int from public.inspection_template_items) + (select count(*)::int from public.inspection_answers), 0,
  'Cliente não lê FVS, respostas, NC nem modelos');
select tests.login('admin_b');
select is((select count(*)::int from public.inspections) + (select count(*)::int from public.nonconformities)
  + (select count(*)::int from public.inspection_templates) + (select count(*)::int from public.inspection_answers)
  + (select count(*)::int from public.inspection_template_versions) + (select count(*)::int from public.inspection_template_items), 0,
  'Outra empresa não lê nada');
select throws_ok(format('select public.change_nonconformity_status(%L, %L)', current_setting('tests.m7_nc'), 'closed'),
  '42501', null, 'Outra empresa não altera NC');
select tests.login_anon();
select is(tests.m7_try('select count(*) from public.inspections'), '42501', 'Anônimo não lê FVS');
select throws_ok(format('select public.create_inspection_template(%L, %L)', tests.org('A'), 'X'), '42501', null,
  'Anônimo não executa RPC');

-- Empresa suspensa e obra cancelada.
select tests.logout();
update public.organizations set suspended_at = now() where id = tests.org('A');
select tests.login('eng_a');
select throws_ok(format('select public.create_nonconformity(%L, null, %L)', tests.m7_id(1), 'X'), '42501', null,
  'Empresa suspensa: não registra NC');
select tests.logout();
update public.organizations set suspended_at = null where id = tests.org('A');
update public.projects set status = 'cancelled' where id = tests.m7_id(1);
select tests.login('eng_a');
select throws_ok(format('select public.create_nonconformity(%L, null, %L)', tests.m7_id(1), 'X'), '23514', null,
  'Obra cancelada: não registra NC');
select tests.logout();

-- Papel de serviço não escreve direto (só as RPCs gravam, com hash e trilha).
select is((select count(*)::int from information_schema.role_table_grants where grantee = 'service_role'
  and table_schema = 'public' and table_name in ('inspection_templates', 'inspection_template_versions',
    'inspection_template_items', 'inspections', 'inspection_answers', 'nonconformities')
  and privilege_type in ('INSERT', 'UPDATE', 'DELETE', 'TRUNCATE')), 0, 'service_role não tem DML nas tabelas do 7a');
-- Auditoria imutável sem texto livre (LGPD); a FVS e a NC continuam com o conteúdo.
select ok((select count(*) from public.audit_logs where table_name in ('inspections', 'nonconformities', 'inspection_answers')) > 0,
  'Escritas do 7a são auditadas');
select is((select count(*)::int from public.audit_logs where table_name in ('inspections', 'nonconformities', 'inspection_answers')
  and (coalesce(old_data, '{}') || coalesce(new_data, '{}')) ?| array['notes', 'reason', 'payload', 'title', 'description',
    'probable_cause', 'corrective_action', 'justification']), 0, 'Auditoria do 7a não guarda texto livre');

-- Sentinela local: FORCE RLS e dono das RPCs com BYPASSRLS.
select is((select coalesce(string_agg(c.relname, ', '), '') from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relname in ('inspection_templates', 'inspection_template_versions', 'inspection_template_items',
    'inspections', 'inspection_answers', 'nonconformities') and not c.relforcerowsecurity), '', 'Tabelas do 7a usam FORCE RLS');
select ok((select r.rolbypassrls from pg_proc f join pg_roles r on r.oid = f.proowner
  where f.oid = 'public.conclude_inspection(uuid, public.inspection_status, text, public.nc_severity)'::regprocedure),
  'Dono das RPCs do 7a tem BYPASSRLS');

select * from finish();
rollback;
