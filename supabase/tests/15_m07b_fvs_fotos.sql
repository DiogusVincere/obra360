-- Módulo 7b — fotos como evidência da FVS e da NC: foto obrigatória por item, serviço oculto, hash e isolamento.
begin;
select plan(39);
\ir _fixtures.inc

create function tests.m7b(p_n int) returns uuid language sql immutable as $$
  select ('7b000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.m7b(int) to anon, authenticated;

-- Foto já enviada pelo fluxo do 4b (registro completo e vínculo ao serviço), simulada direto no banco.
create function tests.m7b_photo(p_id int, p_org text, p_project int, p_node int, p_author text, p_hidden boolean default false) returns void
language sql as $$
  insert into public.attachments (id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored,
    uploaded_at, author_id, created_by, upload_status, thumb_key, width, height, thumb_size_bytes, is_hidden_work, original_key,
    original_size_bytes, location_text)
  values (tests.m7b(p_id), tests.org(p_org), tests.m7b(p_project), 'photo', 'image/jpeg', 1000, repeat('c', 64),
    repeat('d', 64), now(), tests.uid(p_author), tests.uid(p_author), 'complete',
    'org/' || tests.org(p_org) || '/project/' || tests.m7b(p_project) || '/' || tests.m7b(p_id) || '/thumb', 1920, 1080, 100,
    p_hidden, case when p_hidden then 'org/' || tests.org(p_org) || '/project/' || tests.m7b(p_project) || '/' || tests.m7b(p_id) || '/original' end,
    case when p_hidden then 5000 end, case when p_hidden then 'Laje · banheiro DEMONSTRATIVO' end);
  insert into public.attachment_links (organization_id, project_id, attachment_id, target_type, target_id, created_by)
  values (tests.org(p_org), tests.m7b(p_project), tests.m7b(p_id), 'wbs_node', tests.m7b(p_node), tests.uid(p_author));
$$;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.m7b(1), tests.org('A'), 'M7B-1', 'Obra M7B DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
  (tests.m7b(3), tests.org('B'), 'M7B-3', 'Obra M7B B DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_b'));
insert into public.project_members (organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.org('A'), tests.m7b(1), tests.uid('col_a'), true, tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection,
  is_hidden_work, created_by) values
  (tests.m7b(11), tests.org('A'), tests.m7b(1), 'service', 'Impermeabilização DEMONSTRATIVO', 'percent', true, true, tests.uid('admin_a')),
  (tests.m7b(12), tests.org('A'), tests.m7b(1), 'service', 'Pintura DEMONSTRATIVO', 'percent', false, false, tests.uid('admin_a')),
  (tests.m7b(31), tests.org('B'), tests.m7b(3), 'service', 'Forro B DEMONSTRATIVO', 'percent', true, false, tests.uid('admin_b'));
-- Serviço oculto: a foto da FVS é de serviço oculto, com o original (20270108000300).
select tests.m7b_photo(101, 'A', 1, 11, 'col_a', true);
select tests.m7b_photo(102, 'A', 1, 12, 'col_a');
select tests.m7b_photo(103, 'B', 3, 31, 'admin_b');

-- ---------------------------------------------------------------- Modelo com foto obrigatória
select tests.login('eng_a');
select set_config('tests.tpl', public.create_inspection_template(tests.org('A'), 'Impermeabilização DEMONSTRATIVO')::text, true);
select lives_ok($$ select public.save_inspection_template_draft(current_setting('tests.tpl')::uuid,
  '[{"text":"Foto da manta antes da proteção","requires_photo":true},{"text":"Rodapé da manta conferido"}]') $$,
  'Modelo aceita item com foto obrigatória');
select is(public.publish_inspection_template(current_setting('tests.tpl')::uuid), 1, 'Publica a versão 1');
select set_config('tests.i1', (select it.id::text from public.inspection_template_items it
  join public.inspection_template_versions v on v.id = it.version_id
  where v.template_id = current_setting('tests.tpl')::uuid and it.position = 1), true);
select set_config('tests.i2', (select it.id::text from public.inspection_template_items it
  join public.inspection_template_versions v on v.id = it.version_id
  where v.template_id = current_setting('tests.tpl')::uuid and it.position = 2), true);
select ok((select requires_photo from public.inspection_template_items where id = current_setting('tests.i1')::uuid),
  'Marcação de foto obrigatória gravada');

select tests.login('col_a');
select public.change_service_status(tests.m7b(11), 'in_progress');
select public.change_service_status(tests.m7b(11), 'finished');
select tests.login('eng_a');
select set_config('tests.ins', public.start_inspection(tests.m7b(11), current_setting('tests.tpl')::uuid)::text, true);
select lives_ok(format($f$ select public.save_inspection_answers(%L, %L) $f$, current_setting('tests.ins'),
  jsonb_build_array(jsonb_build_object('item_id', current_setting('tests.i1'), 'answer', 'conforming'),
    jsonb_build_object('item_id', current_setting('tests.i2'), 'answer', 'conforming'))), 'Responde os itens');

-- ---------------------------------------------------------------- Regras de conclusão
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.ins'), 'approved'),
  '23514', null, 'Item que exige foto, sem foto: não aprova');
select throws_ok(format('select public.conclude_inspection(%L, %L, %L)', current_setting('tests.ins'), 'rejected', 'Teste'),
  '23514', null, 'Item que exige foto, sem foto: também não reprova');

-- ---------------------------------------------------------------- Anexar: permissão e origem da foto
select throws_ok(format('select public.add_inspection_photo(%L, %L, %L)', current_setting('tests.ins'),
  current_setting('tests.i1'), tests.m7b(102)), '23514', null, 'Foto de outro serviço não entra na FVS');
select throws_ok(format('select public.add_inspection_photo(%L, %L, %L)', current_setting('tests.ins'),
  current_setting('tests.i1'), tests.m7b(103)), '23514', null, 'Foto de outra empresa não entra na FVS');
select throws_ok(format('select public.add_inspection_photo(%L, %L, %L)', current_setting('tests.ins'),
  tests.m7b(999), tests.m7b(101)), '23514', null, 'Item fora do modelo é recusado');
select tests.login('col_a');
select throws_ok(format('select public.add_inspection_photo(%L, %L, %L)', current_setting('tests.ins'),
  current_setting('tests.i1'), tests.m7b(101)), '42501', null, 'Colaborador não anexa foto à FVS');
select tests.login('admin_b');
select throws_ok(format('select public.add_inspection_photo(%L, %L, %L)', current_setting('tests.ins'),
  current_setting('tests.i1'), tests.m7b(101)), '42501', null, 'Outra empresa não anexa foto à FVS');
select tests.login('cli_a');
select throws_ok(format('select public.add_inspection_photo(%L, %L, %L)', current_setting('tests.ins'),
  current_setting('tests.i1'), tests.m7b(101)), '42501', null, 'Cliente não anexa foto à FVS');

select tests.login('eng_a');
select lives_ok(format('select public.add_inspection_photo(%L, %L, %L)', current_setting('tests.ins'),
  current_setting('tests.i1'), tests.m7b(101)), 'Engenheiro anexa foto do serviço ao item');
select lives_ok(format('select public.add_inspection_photo(%L, %L, %L)', current_setting('tests.ins'),
  current_setting('tests.i1'), tests.m7b(101)), 'Anexar de novo é idempotente');
select is((select count(*)::int from public.inspection_photos where inspection_id = current_setting('tests.ins')::uuid), 1,
  'Uma foto anexada');
select throws_ok(format($f$ insert into public.inspection_photos (organization_id, project_id, inspection_id, attachment_id)
  values (%L, %L, %L, %L) $f$, tests.org('A'), tests.m7b(1), current_setting('tests.ins'), tests.m7b(101)),
  '42501', null, 'Escrita direta na tabela é recusada');
select lives_ok(format('select public.remove_inspection_photo(%L, %L, %L)', current_setting('tests.ins'),
  current_setting('tests.i1'), tests.m7b(101)), 'Retira a foto do rascunho');
select is((select count(*)::int from public.inspection_photos where inspection_id = current_setting('tests.ins')::uuid), 0,
  'Foto retirada');

-- Serviço oculto com a configuração da empresa desligada (US-26: a foto só é exigida "se require_photo_hidden_work").
select tests.logout();
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection,
  is_hidden_work, created_by) values
  (tests.m7b(13), tests.org('A'), tests.m7b(1), 'service', 'Manta sob piso DEMONSTRATIVO', 'percent', true, true, tests.uid('admin_a'));
update public.organizations set settings = settings || '{"require_photo_hidden_work": false}' where id = tests.org('A');
select tests.login('col_a');
select public.change_service_status(tests.m7b(13), 'in_progress');
select public.change_service_status(tests.m7b(13), 'finished');
select tests.login('eng_a');
select set_config('tests.ins_sem_foto', public.start_inspection(tests.m7b(13), current_setting('tests.tpl')::uuid)::text, true);
select public.save_inspection_answers(current_setting('tests.ins_sem_foto')::uuid,
  jsonb_build_array(jsonb_build_object('item_id', current_setting('tests.i1'), 'answer', 'not_applicable',
    'justification', 'Sem acesso DEMONSTRATIVO'), jsonb_build_object('item_id', current_setting('tests.i2'), 'answer', 'conforming')));
select lives_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.ins_sem_foto'), 'approved'),
  'Configuração desligada: serviço oculto aprova sem foto');
select is((select status::text from public.inspections where id = current_setting('tests.ins_sem_foto')::uuid), 'approved',
  'FVS do serviço oculto fica aprovada sem foto');
select tests.logout();
update public.organizations set settings = settings || '{"require_photo_hidden_work": true}' where id = tests.org('A');

-- A foto de um item entra no conteúdo com hash: a FVS aprovada com foto no item grava o hash do payload que a traz, e o hash muda sem ela.
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection,
  is_hidden_work, created_by) values
  (tests.m7b(14), tests.org('A'), tests.m7b(1), 'service', 'Reboco DEMONSTRATIVO', 'percent', true, false, tests.uid('admin_a'));
select tests.m7b_photo(104, 'A', 1, 14, 'col_a');
select tests.login('col_a');
select public.change_service_status(tests.m7b(14), 'in_progress');
select public.change_service_status(tests.m7b(14), 'finished');
select tests.login('eng_a');
select set_config('tests.ins_item', public.start_inspection(tests.m7b(14), current_setting('tests.tpl')::uuid)::text, true);
select public.save_inspection_answers(current_setting('tests.ins_item')::uuid,
  jsonb_build_array(jsonb_build_object('item_id', current_setting('tests.i1'), 'answer', 'conforming'),
    jsonb_build_object('item_id', current_setting('tests.i2'), 'answer', 'conforming')));
select lives_ok(format('select public.add_inspection_photo(%L, %L, %L)', current_setting('tests.ins_item'),
  current_setting('tests.i1'), tests.m7b(104)), 'Anexa foto ao item da FVS que será aprovada');
select lives_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.ins_item'), 'approved'),
  'Aprova a FVS com foto no item');
select tests.logout();
select is((select payload -> 'answers' -> 0 -> 'photos' -> 0 ->> 'sha256' from public.inspections
  where id = current_setting('tests.ins_item')::uuid), repeat('c', 64), 'A foto do item está no conteúdo da FVS');
select ok((select content_hash = app.sha256_jsonb(payload) from public.inspections
  where id = current_setting('tests.ins_item')::uuid), 'O hash gravado é o do conteúdo, com a foto do item');
select ok((select content_hash <> app.sha256_jsonb(payload #- '{answers,0,photos}') from public.inspections
  where id = current_setting('tests.ins_item')::uuid), 'Sem a foto do item o hash seria outro');
select tests.login('eng_a');

-- Serviço oculto: item com foto marcado "não se aplica" deixa a FVS sem foto nenhuma.
select lives_ok(format($f$ select public.save_inspection_answers(%L, %L) $f$, current_setting('tests.ins'),
  jsonb_build_array(jsonb_build_object('item_id', current_setting('tests.i1'), 'answer', 'not_applicable',
    'justification', 'Sem acesso DEMONSTRATIVO'))), 'Item com foto passa a não se aplicar');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.ins'), 'approved'),
  '23514', 'Serviço oculto: anexe ao menos uma foto de serviço oculto (com o arquivo original) antes de aprovar',
  'Serviço oculto sem foto não é aprovado');
select lives_ok(format('select public.add_inspection_photo(%L, null, %L)', current_setting('tests.ins'), tests.m7b(101)),
  'Anexa foto geral da FVS');
select lives_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.ins'), 'approved'),
  'Com foto, o serviço oculto é aprovado');

-- ---------------------------------------------------------------- Hash e imutabilidade
select is((select payload ->> 'format' from public.inspections where id = current_setting('tests.ins')::uuid), '2',
  'Conteúdo com hash no formato 2');
select is((select payload -> 'photos' -> 0 ->> 'sha256' from public.inspections where id = current_setting('tests.ins')::uuid),
  repeat('c', 64), 'Hash da foto entra no conteúdo com hash');
select throws_ok(format('select public.remove_inspection_photo(%L, null, %L)', current_setting('tests.ins'), tests.m7b(101)),
  '23514', null, 'Foto de FVS concluída não é retirada');
select tests.logout();
select throws_ok(format('delete from public.inspection_photos where inspection_id = %L', current_setting('tests.ins')),
  '42501', null, 'Nem o dono do banco apaga foto de FVS concluída');

-- ---------------------------------------------------------------- NC
select tests.login('eng_a');
select set_config('tests.nc', public.create_nonconformity(tests.m7b(1), tests.m7b(12), 'Bolha na pintura DEMONSTRATIVO')::text, true);
select throws_ok(format('select public.add_nonconformity_photo(%L, %L)', current_setting('tests.nc'), tests.m7b(101)),
  '23514', null, 'NC de um serviço não recebe foto de outro');
select lives_ok(format('select public.add_nonconformity_photo(%L, %L)', current_setting('tests.nc'), tests.m7b(102)),
  'Gestor anexa foto do serviço à NC');
select set_config('tests.nc0', public.create_nonconformity(tests.m7b(1), null, 'Entulho no acesso DEMONSTRATIVO')::text, true);
select throws_ok(format('select public.add_nonconformity_photo(%L, %L)', current_setting('tests.nc0'), tests.m7b(102)),
  '23514', 'Vincule a NC a um serviço para anexar fotos', 'NC sem serviço não recebe foto');
select is((select count(*)::int from public.nonconformity_photos where nonconformity_id = current_setting('tests.nc0')::uuid), 0,
  'Nada anexado à NC sem serviço');
select tests.login('col_a');
select throws_ok(format('select public.add_nonconformity_photo(%L, %L)', current_setting('tests.nc'), tests.m7b(102)),
  '42501', null, 'Colaborador não anexa foto à NC');
select tests.login('admin_b');
select is((select count(*)::int from public.nonconformity_photos), 0, 'Outra empresa não lê fotos da NC');

select * from finish();
rollback;
