-- Módulo 4b — fotos de serviço: reserva e registro idempotentes, variantes, original restrito, GPS restrito,
-- visibilidade ao cliente e matriz de isolamento. Os objetos do bucket são simulados em storage.objects.
begin;
select plan(129);
\ir _fixtures.inc

create function tests.m4b(p_n int) returns uuid language sql immutable as $$
  select ('4b000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.m4b(int) to anon, authenticated;

-- Simula o envio dos arquivos pela Edge Function (tamanho nos metadados, como o Storage grava).
create function tests.m4b_objects(p_org uuid, p_project uuid, p_id uuid, p_original boolean default false)
returns void language sql as $$
  insert into storage.objects (bucket_id, name, metadata)
  select 'org-files', 'org/' || p_org || '/project/' || p_project || '/' || p_id || '/' || v,
    jsonb_build_object('size', case v when 'display' then '1000' when 'thumb' then '100' else '5000' end)
  from unnest(case when p_original then array['display', 'thumb', 'original'] else array['display', 'thumb'] end) v;
$$;

-- Registro como a Edge Function faria (service role), com valores padrão.
create function tests.m4b_record(
  p_actor text, p_id int, p_node int default 11, p_visible boolean default false, p_hidden boolean default false,
  p_lat numeric default null, p_project int default 1, p_org text default 'A', p_captured timestamptz default now()
) returns uuid language sql as $$
  select public.record_project_photo(tests.uid(p_actor), tests.org(p_org), tests.m4b(p_project), tests.m4b(p_id),
    tests.m4b(p_node), 'image/jpeg', 1000, 1920, 1080, repeat('a', 64), repeat('b', 64), p_captured,
    'Fachada DEMONSTRATIVO', 'Térreo · sala · parede norte', p_hidden, p_visible, p_hidden, 100,
    case when p_hidden then 5000 end, p_lat, case when p_lat is not null then -46.6 end, case when p_lat is not null then 5 end);
$$;

create function tests.m4b_count(p_table text) returns int language plpgsql as $$
declare n int;
begin
  execute format('select count(*) from public.%I where project_id = %L', p_table, tests.m4b(1)) into n;
  return n;
end;
$$;
grant execute on function tests.m4b_count(text) to authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values (tests.m4b(1), tests.org('A'), 'M4B-1', 'Obra fotos DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
       (tests.m4b(2), tests.org('A'), 'M4B-2', 'Outra obra DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
       (tests.m4b(3), tests.org('B'), 'M4B-3', 'Obra B DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_b'));
insert into public.project_members (organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.org('A'), tests.m4b(1), tests.uid('col_a'), true, tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, email, person_type, profile_id, created_by)
values (tests.m4b(90), tests.org('A'), 'Cliente DEMONSTRATIVO', 'cli_a@teste.local', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
values (tests.org('A'), tests.m4b(1), tests.m4b(90), tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, created_by)
values (tests.m4b(10), tests.org('A'), tests.m4b(1), 'group', 'Estrutura DEMONSTRATIVO', null, tests.uid('admin_a')),
       (tests.m4b(11), tests.org('A'), tests.m4b(1), 'service', 'Alvenaria DEMONSTRATIVO', 'percent', tests.uid('admin_a')),
       (tests.m4b(21), tests.org('A'), tests.m4b(2), 'service', 'Pintura DEMONSTRATIVO', 'percent', tests.uid('admin_a')),
       (tests.m4b(31), tests.org('B'), tests.m4b(3), 'service', 'Reboco B DEMONSTRATIVO', 'percent', tests.uid('admin_b'));

-- =============================================================================================================
-- 1. Grants: só a função de servidor reserva e registra
-- =============================================================================================================
select is(has_function_privilege('authenticated', 'public.reserve_project_photo(uuid, uuid, uuid, uuid, uuid)', 'execute'),
  false, 'Usuário não reserva envio direto');
select is(has_function_privilege('authenticated', 'public.record_project_photo(uuid, uuid, uuid, uuid, uuid, text, bigint, integer, integer, text, text, timestamptz, text, text, boolean, boolean, boolean, bigint, bigint, numeric, numeric, numeric)', 'execute'),
  false, 'Usuário não registra foto direto');
select is(has_function_privilege('anon', 'public.photo_object_key(uuid, text)', 'execute'), false, 'Visitante não pede arquivo');
select is(has_function_privilege('authenticated', 'public.release_project_photo(uuid, uuid, uuid)', 'execute'), false,
  'Usuário não libera reserva direto');
select is((select row(public, file_size_limit, allowed_mime_types)::text from storage.buckets where id = 'org-files'),
  '(f,15728640,"{application/pdf,image/jpeg,image/webp}")', 'Bucket continua privado e aceita JPEG/WebP');

-- =============================================================================================================
-- 2. Envio pela fila: reserva, registro, reenvio
-- =============================================================================================================
select is(public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(101), tests.m4b(401)), 'reserved',
  'Colaborador com permissão reserva o envio');
select throws_ok($$ select public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(101)) $$,
  '55P03', 'Envio desta foto em andamento', 'Reenvio simultâneo espera o pedido em andamento (não sobrescreve arquivos)');
-- Pedido atrasado (outro token) não solta a trava de quem a tomou.
select public.release_project_photo(tests.uid('col_a'), tests.m4b(101), tests.m4b(499));
select throws_ok($$ select public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(101), tests.m4b(402)) $$,
  '55P03', null, 'Liberação por outro pedido (token diferente) não solta a trava');
select public.release_project_photo(tests.uid('col_a'), tests.m4b(101), tests.m4b(401));
select is((select attempts from app.project_photo_uploads where id = tests.m4b(101)), 1, 'Primeira tentativa conta 1');
select is(public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(101)), 'reserved',
  'Depois de pedido que falhou, a reserva continua válida');
select is((select attempts from app.project_photo_uploads where id = tests.m4b(101)), 2,
  'Retomar a mesma reserva conta na cota (repetir o id não escapa do limite)');
select throws_ok($$ select tests.m4b_record('col_a', 101) $$, '23514', 'Arquivo pendente de envio',
  'Registro sem os arquivos no bucket é recusado');
select tests.m4b_objects(tests.org('A'), tests.m4b(1), tests.m4b(101));
select is(tests.m4b_record('col_a', 101), tests.m4b(101), 'Registro com os arquivos grava a foto');
select is((select row(kind::text, upload_status::text, sha256_original, sha256_stored, thumb_key is not null,
    original_key is null, uploaded_at is not null, created_by = tests.uid('col_a'))::text
  from public.attachments where id = tests.m4b(101)),
  row('photo', 'complete', repeat('a', 64), repeat('b', 64), true, true, true, true)::text,
  'Foto guarda hash do original, hash da variante, miniatura e hora do servidor');
select is((select count(*)::int from public.attachment_links where attachment_id = tests.m4b(101)
  and target_type = 'wbs_node' and target_id = tests.m4b(11)), 1, 'Foto fica vinculada ao serviço');
select is((select row(upload_lease_until, upload_lease_token)::text from app.project_photo_uploads where id = tests.m4b(101)),
  '(,)', 'Registro encerra a trava do envio');
select is(public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(101)), 'done',
  'Reenvio depois do registro é confirmado sem novo envio');
select is(tests.m4b_record('col_a', 101), tests.m4b(101), 'Registro repetido confirma a mesma foto');
select is((select count(*)::int from public.attachments where id = tests.m4b(101)), 1, 'Reenvio não duplica a foto');
select is((select count(*)::int from public.attachment_links where attachment_id = tests.m4b(101)), 1,
  'Reenvio não duplica o vínculo');
select throws_ok($$ select public.reserve_project_photo(tests.uid('eng_a'), tests.org('A'), tests.m4b(1), tests.m4b(101)) $$,
  '23505', null, 'Identificador de foto de outra pessoa é recusado');
select throws_ok($$ select public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(2), tests.m4b(101)) $$,
  '42501', null, 'Colaborador não envia para obra da qual não é membro');

-- Hora de captura do aparelho nunca fica no futuro do servidor.
select public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(102));
select tests.m4b_objects(tests.org('A'), tests.m4b(1), tests.m4b(102));
select tests.m4b_record('col_a', 102, p_captured => now() + interval '3 days');
select ok((select captured_at <= now() from public.attachments where id = tests.m4b(102)),
  'Hora de captura no futuro é limitada à hora do servidor');

-- =============================================================================================================
-- 3. Regras do registro
-- =============================================================================================================
select public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(103));
select tests.m4b_objects(tests.org('A'), tests.m4b(1), tests.m4b(103));
select throws_ok($$ select tests.m4b_record('col_a', 103, p_visible => true) $$, '42501', null,
  'Colaborador não marca foto como visível ao cliente');
select throws_ok($$ select tests.m4b_record('col_a', 103, p_node => 10) $$, '23503', null, 'Foto não vincula a grupo');
select throws_ok($$ select tests.m4b_record('col_a', 103, p_node => 21) $$, '23503', null,
  'Foto não vincula a serviço de outra obra');
select throws_ok($$ select tests.m4b_record('col_a', 103, p_hidden => true) $$, '23514', 'Arquivo pendente de envio',
  'Serviço oculto sem o original no bucket é recusado');
select throws_ok($$ select public.record_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(103),
    tests.m4b(11), 'image/jpeg', 1000, 1920, 1080, repeat('a', 64), repeat('b', 64), now(), null, 'Térreo DEMONSTRATIVO',
    true, false, false, 100, null, null, null, null) $$, '23514', 'Foto de serviço oculto precisa do arquivo original',
  'Serviço oculto exige o original');
select throws_ok($$ select public.record_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(103),
    tests.m4b(11), 'image/jpeg', 1000, 1920, 1080, repeat('a', 64), repeat('b', 64), now(), null, '  ',
    true, false, true, 100, 5000, null, null, null) $$, '23514', 'Em serviço oculto, informe o local (pavimento, cômodo, elemento)',
  'Serviço oculto sem local é recusado');
select throws_ok($$ select public.record_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(103),
    tests.m4b(11), 'image/jpeg', 1000, 1920, 1080, repeat('a', 64), repeat('b', 64), now(), null, E'\n\t',
    true, false, true, 100, 5000, null, null, null) $$, '23514', null, 'Local só com quebra de linha ou tab também é recusado');
select throws_ok($$ select public.record_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(103),
    tests.m4b(11), 'image/gif', 1000, 1920, 1080, repeat('a', 64), repeat('b', 64), now(), null, null,
    false, false, false, 100, null, null, null, null) $$, '23514', null, 'Tipo fora de JPEG/WebP é recusado');
select throws_ok($$ select public.record_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(103),
    tests.m4b(11), 'image/jpeg', 999, 1920, 1080, repeat('a', 64), repeat('b', 64), now(), null, null,
    false, false, false, 100, null, null, null, null) $$, '23514', 'Arquivo pendente de envio',
  'Tamanho diferente do objeto no bucket é recusado');
select throws_ok($$ select tests.m4b_record('cli_a', 103) $$, '42501', null, 'Cliente não registra foto');
select throws_ok($$ select public.reserve_project_photo(tests.uid('admin_b'), tests.org('A'), tests.m4b(1), tests.m4b(104)) $$,
  '42501', null, 'Outra empresa não reserva envio');

-- Colaborador sem permissão de atualizar serviços não envia.
update public.project_members set can_update_services = false where project_id = tests.m4b(1) and profile_id = tests.uid('col_a');
select throws_ok($$ select public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(107)) $$,
  '42501', null, 'Colaborador sem permissão de serviços não envia foto');
select throws_ok($$ select tests.m4b_record('col_a', 101) $$, '42501', null,
  'Sem permissão, nem o reenvio de foto já registrada é confirmado');
select throws_ok($$ select public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(101)) $$,
  '42501', null, 'Sem permissão, a reserva de foto já registrada também é recusada');
update public.project_members set can_update_services = true where project_id = tests.m4b(1) and profile_id = tests.uid('col_a');

-- Serviço oculto: original preservado, com localização da câmera (só equipe de gestão lê).
select public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.m4b(1), tests.m4b(105));
select tests.m4b_objects(tests.org('A'), tests.m4b(1), tests.m4b(105), true);
select is(tests.m4b_record('col_a', 105, p_hidden => true, p_lat => -23.5), tests.m4b(105),
  'Serviço oculto com original é registrado');
select is((select row(is_hidden_work, original_key is not null, original_size_bytes)::text from public.attachments
  where id = tests.m4b(105)), '(t,t,5000)', 'Original do serviço oculto fica guardado');

-- Obra cancelada não recebe foto nova.
update public.projects set status = 'cancelled' where id = tests.m4b(2);
select throws_ok($$ select public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.m4b(2), tests.m4b(106)) $$,
  '23514', null, 'Obra cancelada não recebe foto');

-- =============================================================================================================
-- 4. Imutabilidade
-- =============================================================================================================
select throws_ok($$ update public.attachments set description = 'X' where id = tests.m4b(101) $$, '42501', 'Anexo imutável',
  'Descrição da foto não muda depois do registro');
select throws_ok($$ update public.attachments set sha256_stored = repeat('c', 64) where id = tests.m4b(101) $$, '42501',
  'Anexo imutável', 'Hash não muda');
select throws_ok($$ delete from public.attachments where id = tests.m4b(101) $$, '42501', null, 'Foto não é excluída');
select throws_ok($$ delete from public.attachment_links where attachment_id = tests.m4b(101) $$, '42501', null,
  'Vínculo não é excluído');
select throws_ok($$ update public.attachment_locations set latitude = 0 where attachment_id = tests.m4b(105) $$, '42501',
  null, 'Localização não muda');

-- =============================================================================================================
-- 5. Leitura, visibilidade ao cliente e arquivos por papel
-- =============================================================================================================
-- record_project_photo fixa o autor na transação (como a Edge Function, que usa uma transação por chamada).
select set_config('request.jwt.claim.sub', '', true);
select tests.login('col_a');
select is(tests.m4b_count('attachments'), 3, 'Colaborador da obra lê as fotos');
select is(tests.m4b_count('attachment_locations'), 0, 'Colaborador não lê a localização GPS');
select is(public.photo_object_key(tests.m4b(105), 'original'), null, 'Colaborador não abre o original');
select ok(public.photo_object_key(tests.m4b(105), 'display') like '%/display', 'Colaborador abre a variante display');
select throws_ok($$ select public.set_photo_visibility(tests.m4b(101), true) $$, '42501', null,
  'Colaborador não muda a visibilidade');
select throws_ok($$ insert into public.attachment_links (organization_id, project_id, attachment_id, target_type, target_id, created_by)
    values (tests.org('A'), tests.m4b(1), tests.m4b(102), 'wbs_node', tests.m4b(11), tests.uid('col_a')) $$, '42501', null,
  'Usuário não grava vínculo direto');
select throws_ok($$ insert into public.attachment_locations (attachment_id, organization_id, project_id, latitude, longitude)
    values (tests.m4b(102), tests.org('A'), tests.m4b(1), 0, 0) $$, '42501', null, 'Usuário não grava localização direto');
select is((select count(*)::int from public.list_service_photos(tests.m4b(11))), 3, 'Lista do serviço traz as 3 fotos');
select is((select row(author_id = tests.uid('col_a'), is_hidden_work, has_original)::text
    from public.list_service_photos(tests.m4b(11)) where id = tests.m4b(105)),
  '(t,t,t)', 'Equipe interna vê autor, serviço oculto e original');
select is((select count(*)::int from public.list_service_photos(tests.m4b(999))), 0, 'Serviço inexistente: lista vazia');
select is(has_function_privilege('anon', 'public.list_service_photos(uuid)', 'execute'), false, 'Visitante não lista fotos');

select lives_ok($$ select public.check_project_photo_upload(tests.org('A'), tests.m4b(1)) $$,
  'Checagem prévia libera colaborador com permissão');

select tests.login('cli_a');
select throws_ok($$ select public.check_project_photo_upload(tests.org('A'), tests.m4b(1)) $$, '42501', null,
  'Checagem prévia barra cliente');

select tests.login('eng_a');
select throws_ok($$ select public.check_project_photo_upload(tests.org('A'), tests.m4b(2)) $$, '23514', null,
  'Checagem prévia barra obra cancelada');
select is(tests.m4b_count('attachment_locations'), 1, 'Engenheiro lê a localização GPS');
select ok(public.photo_object_key(tests.m4b(105), 'original') like '%/original', 'Engenheiro abre o original');
select is(public.photo_object_key(tests.m4b(101), 'original'), null, 'Foto comum não tem original');
select is(public.photo_object_key(tests.m4b(101), 'exif'), null, 'Variante desconhecida não abre');

select tests.login('cli_a');
select is(tests.m4b_count('attachments'), 0, 'Cliente não vê foto não publicada');
select is(public.photo_object_key(tests.m4b(101), 'display'), null, 'Cliente não abre foto não publicada');

select tests.login('eng_a');
select lives_ok($$ select public.set_photo_visibility(tests.m4b(101), true) $$, 'Engenheiro publica a foto ao cliente');
select lives_ok($$ select public.set_photo_visibility(tests.m4b(105), true) $$, 'Engenheiro publica foto de serviço oculto');

-- Foto publicada de serviço que o cliente não vê: nada aparece nem abre (mesma regra do snapshot, M03).
select tests.login('cli_a');
select is((select count(*)::int from public.list_service_photos(tests.m4b(11))), 0,
  'Serviço não visível ao cliente: lista vazia mesmo com foto publicada');
select is(public.photo_object_key(tests.m4b(101), 'display'), null, 'Serviço não visível ao cliente: foto publicada não abre');
select tests.logout();
update public.wbs_nodes set active = false, visible_to_client = true where id = tests.m4b(11);
select tests.login('cli_a');
select is((select count(*)::int from public.list_service_photos(tests.m4b(11))), 0, 'Serviço inativo: lista vazia ao cliente');
select is(public.photo_object_key(tests.m4b(101), 'display'), null, 'Serviço inativo: foto publicada não abre ao cliente');
select tests.logout();
update public.wbs_nodes set active = true where id = tests.m4b(11);

select tests.login('cli_a');
select is(tests.m4b_count('attachments'), 0, 'Cliente não lê a tabela de anexos (original_key, serviço oculto, autor)');
select is(tests.m4b_count('attachment_links'), 0, 'Cliente não lê a tabela de vínculos');
select is((select row(author_id, is_hidden_work, has_original, visible_to_client)::text
    from public.list_service_photos(tests.m4b(11)) where id = tests.m4b(105)),
  '(,,,t)', 'Serviço oculto publicado: cliente não vê autor, "serviço oculto" nem "tem original"');
select is((select row(is_hidden_work, has_original)::text from public.list_service_photos(tests.m4b(11)) where id = tests.m4b(101)),
  '(,)', 'Foto comum publicada: mesmos campos nulos (não dá para distinguir da oculta)');
select is((select count(*)::int from public.list_service_photos(tests.m4b(21))), 0, 'Cliente não lista serviço de outra obra');
select is(tests.m4b_count('attachment_locations'), 0, 'Cliente não lê localização');
select ok(public.photo_object_key(tests.m4b(101), 'display') like '%/display', 'Cliente abre a display publicada');
select is(public.photo_object_key(tests.m4b(101), 'original'), null, 'Cliente nunca abre original');
select is(public.photo_object_key(tests.m4b(105), 'original'), null, 'Cliente não abre original de serviço oculto publicado');
select ok(public.photo_object_key(tests.m4b(105), 'display') like '%/display', 'Cliente abre a display do serviço oculto');
select is((select array_agg(id order by id)::text from public.list_service_photos(tests.m4b(11))),
  array[tests.m4b(101), tests.m4b(105)]::text, 'Lista do serviço ao cliente traz só as publicadas');

select tests.login('eng_a');
select lives_ok($$ select public.set_photo_visibility(tests.m4b(105), false) $$, 'Engenheiro despublica a foto');
select tests.login('cli_a');
select is(public.photo_object_key(tests.m4b(105), 'display'), null, 'Cliente perde acesso à foto despublicada');

-- Cliente sem vínculo com a obra (vínculo removido) não lê nada.
select tests.logout();
delete from public.project_clients where project_id = tests.m4b(1) and client_id = tests.m4b(90);
select tests.login('cli_a');
select is(tests.m4b_count('attachments'), 0, 'Cliente sem vínculo com a obra não vê fotos publicadas');
select is((select count(*)::int from public.list_service_photos(tests.m4b(11))), 0, 'Cliente sem vínculo: lista vazia');
select is(public.photo_object_key(tests.m4b(101), 'display'), null, 'Cliente sem vínculo não abre a foto');

-- Colaborador fora da obra não lê as fotos.
select tests.logout();
delete from public.project_members where project_id = tests.m4b(1) and profile_id = tests.uid('col_a');
select tests.login('col_a');
select is(tests.m4b_count('attachments'), 0, 'Colaborador fora da obra não lê as fotos');
select is((select count(*)::int from public.list_service_photos(tests.m4b(11))), 0, 'Colaborador fora da obra: lista vazia');

select tests.login('admin_b');
select is(tests.m4b_count('attachments'), 0, 'Outra empresa não lê as fotos');
select is((select count(*)::int from public.list_service_photos(tests.m4b(11))), 0, 'Outra empresa: lista vazia');
select is(public.photo_object_key(tests.m4b(101), 'display'), null, 'Outra empresa não abre a foto');
select throws_ok($$ select public.set_photo_visibility(tests.m4b(101), false) $$, '42501', null,
  'Outra empresa não muda visibilidade');
select tests.logout();
select is((select count(*)::int from public.audit_logs where table_name = 'attachments' and row_id = tests.m4b(105)::text and action = 'UPDATE'), 2,
  'Publicar e despublicar ficam na auditoria');
select is((select count(*)::int from public.audit_logs where coalesce(new_data::text, '') || coalesce(old_data::text, '') ~ 'latitude|longitude'), 0,
  'Auditoria nunca guarda coordenadas GPS');

-- Cota: 300 envios por pessoa por hora.
insert into app.project_photo_uploads (id, organization_id, project_id, created_by)
select gen_random_uuid(), tests.org('A'), tests.m4b(1), tests.uid('eng_a') from generate_series(1, 300);
select throws_ok($$ select public.reserve_project_photo(tests.uid('eng_a'), tests.org('A'), tests.m4b(1), tests.m4b(108)) $$,
  'P0429', null, 'Acima de 300 envios na hora o envio espera');

-- =============================================================================================================
-- 6. Revisão (2ª rodada): serviço inativo, despublicar em obra encerrada
-- =============================================================================================================
select set_config('request.jwt.claim.sub', '', true);
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, active, created_by)
values (tests.m4b(12), tests.org('A'), tests.m4b(1), 'service', 'Forro inativo DEMONSTRATIVO', 'percent', false, tests.uid('admin_a'));
select public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.m4b(1), tests.m4b(109));
select tests.m4b_objects(tests.org('A'), tests.m4b(1), tests.m4b(109));
select throws_ok($$ select tests.m4b_record('admin_a', 109, p_node => 12) $$, '23514', 'Serviço inativo não recebe fotos',
  'Serviço inativo não recebe foto');
select set_config('request.jwt.claim.sub', '', true);

-- =============================================================================================================
-- 7. Fila do 4a com permissão retirada: 42501, sem revelar se o item ou o envio existem
-- =============================================================================================================
select tests.login('eng_a');
select public.change_service_status(tests.m4b(11), 'in_progress', null, tests.m4b(301));
select public.update_service_progress(tests.m4b(11), 10, p_client_entry_id => tests.m4b(302));
select tests.logout();
insert into public.project_members (organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.org('A'), tests.m4b(1), tests.uid('col_a'), false, tests.uid('admin_a'));

select tests.login('col_a');
select throws_ok($$ select public.update_service_progress(tests.m4b(11), 20, p_client_entry_id => tests.m4b(302)) $$,
  '42501', 'Sem permissão para atualizar este serviço', 'Colaborador sem permissão: progresso com envio de outra pessoa recusado');
select throws_ok($$ select public.update_service_progress(tests.m4b(999), 20, p_client_entry_id => tests.m4b(302)) $$,
  '42501', 'Sem permissão para atualizar este serviço', 'Item inexistente responde igual (não revela existência)');
select throws_ok($$ select public.change_service_status(tests.m4b(11), 'in_progress', null, tests.m4b(301)) $$,
  '42501', null, 'Colaborador sem permissão: status com envio de outra pessoa recusado');
select throws_ok($$ select public.change_service_status(tests.m4b(11), 'finished', null, tests.m4b(303)) $$,
  '42501', null, 'Colaborador sem permissão não conclui serviço');
select throws_ok($$ select public.change_service_status(tests.m4b(999), 'finished', null, tests.m4b(301)) $$,
  '42501', null, 'Status de item inexistente: 42501');
select tests.logout();

update public.organizations set suspended_at = now() where id = tests.org('A');
select tests.login('eng_a');
select throws_ok($$ select public.update_service_progress(tests.m4b(11), 30, p_client_entry_id => tests.m4b(304)) $$,
  '42501', null, 'Empresa suspensa: progresso recusado');
select throws_ok($$ select public.update_service_progress(tests.m4b(11), 10, p_client_entry_id => tests.m4b(302)) $$,
  '42501', null, 'Empresa suspensa: reenvio do mesmo progresso também recusado');
select throws_ok($$ select public.change_service_status(tests.m4b(11), 'finished', null, tests.m4b(305)) $$,
  '42501', null, 'Empresa suspensa: status recusado');
select throws_ok($$ select public.change_service_status(tests.m4b(11), 'in_progress', null, tests.m4b(301)) $$,
  '42501', null, 'Empresa suspensa: reenvio do mesmo status também recusado');
select tests.login('col_a');
select throws_ok($$ select public.update_service_progress(tests.m4b(11), 30, p_client_entry_id => tests.m4b(302)) $$,
  '42501', null, 'Empresa suspensa: colaborador com envio de outra pessoa recusado');
select tests.logout();

update public.organizations set suspended_at = null, archived_at = now() where id = tests.org('A');
select tests.login('eng_a');
select throws_ok($$ select public.update_service_progress(tests.m4b(11), 30, p_client_entry_id => tests.m4b(306)) $$,
  '42501', null, 'Empresa arquivada: progresso recusado');
select throws_ok($$ select public.change_service_status(tests.m4b(11), 'finished', null, tests.m4b(307)) $$,
  '42501', null, 'Empresa arquivada: status recusado');
select tests.login('col_a');
select throws_ok($$ select public.change_service_status(tests.m4b(11), 'in_progress', null, tests.m4b(301)) $$,
  '42501', null, 'Empresa arquivada: colaborador com envio de outra pessoa recusado');
select tests.logout();
update public.organizations set archived_at = null where id = tests.org('A');

-- Obra cancelada: a foto publicada ainda pode ser retirada do cliente, mas não publicada de novo.
update public.projects set status = 'cancelled' where id = tests.m4b(1);
select tests.login('eng_a');
select lives_ok($$ select public.set_photo_visibility(tests.m4b(101), false) $$, 'Obra cancelada: retirar foto do cliente funciona');
select throws_ok($$ select public.set_photo_visibility(tests.m4b(101), true) $$, '23514', null,
  'Obra cancelada: não publica foto');
select tests.logout();

-- =============================================================================================================
-- 8. Limpeza de envios não concluídos sem apagar evidência (ADR-0004)
-- =============================================================================================================
select set_config('request.jwt.claim.sub', '', true);
update public.projects set status = 'in_progress' where id = tests.m4b(1);
-- Falha no meio do upload: só a display chegou; o registro é recusado e a trava é liberada pelo próprio pedido.
select public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.m4b(1), tests.m4b(504), tests.m4b(601));
insert into storage.objects (bucket_id, name, metadata)
values ('org-files', 'org/' || tests.org('A') || '/project/' || tests.m4b(1) || '/' || tests.m4b(504) || '/display',
  '{"size": "1000"}');
select throws_ok($$ select tests.m4b_record('admin_a', 504) $$, '23514', 'Arquivo pendente de envio',
  'Upload interrompido (só display) não vira foto');
select set_config('request.jwt.claim.sub', '', true);
select public.release_project_photo(tests.uid('admin_a'), tests.m4b(504), tests.m4b(601));
select lives_ok($$ update storage.objects set metadata = '{"size": "1000"}' where name like '%/' || tests.m4b(504) || '/display' $$,
  'Reenvio pode substituir arquivo de envio não concluído (upsert)');

-- Reservas com mais de 7 dias: órfã com arquivos, foto registrada e envio em andamento.
insert into app.project_photo_uploads (id, organization_id, project_id, created_by, created_at, upload_lease_until)
values (tests.m4b(501), tests.org('A'), tests.m4b(1), tests.uid('admin_a'), now() - interval '8 days', null),
       (tests.m4b(503), tests.org('A'), tests.m4b(1), tests.uid('admin_a'), now() - interval '8 days', now() + interval '5 minutes');
update app.project_photo_uploads set created_at = now() - interval '8 days' where id in (tests.m4b(101), tests.m4b(504));
select tests.m4b_objects(tests.org('A'), tests.m4b(1), tests.m4b(501));
create temp table m4b_expired as select * from public.expired_project_photo_uploads();
select is((select array_agg(e.id::text || ':' || e.has_attachment order by e.id) from m4b_expired e)::text,
  array[tests.m4b(101)::text || ':true', tests.m4b(501)::text || ':false', tests.m4b(504)::text || ':false']::text,
  'Limpeza lista órfãs e foto registrada (marcada), nunca envio em andamento');
select is((select count(*)::int from public.expired_project_photo_uploads()), 0, 'Reserva já reclamada não volta na mesma janela');
select throws_ok($$ select public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.m4b(1), tests.m4b(501), tests.m4b(602)) $$,
  '55P03', 'Envio antigo em limpeza. Tente de novo mais tarde.',
  'Reenvio de reserva em limpeza espera (503), não é recusado: a foto fica no aparelho');
update app.project_photo_uploads set created_at = now() - interval '8 days', upload_lease_until = null,
  attempts = 299, last_attempt_at = now() - interval '2 hours' where id = tests.m4b(503);
select is(public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.m4b(1), tests.m4b(503), tests.m4b(603)), 'reserved',
  'Reserva com mais de 7 dias é reciclada (não depende de a limpeza estar agendada)');
select is((select row(created_at > now() - interval '1 minute', attempts, cleanup_claimed_at)::text
    from app.project_photo_uploads where id = tests.m4b(503)),
  '(t,1,)', 'Reciclada: prazo recomeça e tentativas de mais de 1 hora não contam na cota');
update app.project_photo_uploads set created_at = now() - interval '8 days', upload_lease_until = now() + interval '5 minutes'
where id = tests.m4b(503);

-- Foto registrada: arquivos são evidência, nem a service role apaga ou troca. A Storage API liga
-- storage.allow_delete_query ao apagar; o teste faz o mesmo para que a recusa venha do gatilho de evidência.
select set_config('storage.allow_delete_query', 'true', true);
select throws_ok($$ delete from storage.objects where name like '%/' || tests.m4b(101) || '/display' $$, '42501',
  'Arquivo de foto registrada é evidência: não pode ser apagado nem substituído', 'Arquivo de foto registrada não é apagado');
select throws_ok($$ update storage.objects set metadata = '{"size": "1"}' where name like '%/' || tests.m4b(101) || '/thumb' $$,
  '42501', 'Arquivo de foto registrada é evidência: não pode ser apagado nem substituído', 'Arquivo de foto registrada não é substituído');
select throws_ok($$ delete from storage.objects where name like '%/' || tests.m4b(105) || '/original' $$, '42501',
  'Arquivo de foto registrada é evidência: não pode ser apagado nem substituído', 'Original de serviço oculto não é apagado');
-- Órfãos (envio que nunca virou foto) saem.
select lives_ok($$ delete from storage.objects where name like '%/' || tests.m4b(501) || '/%' or name like '%/' || tests.m4b(504) || '/%' $$,
  'Arquivos de envio não concluído são apagados');
select is((select count(*)::int from storage.objects where name like '%/' || tests.m4b(501) || '/%' or name like '%/' || tests.m4b(504) || '/%'), 0,
  'Nenhum arquivo órfão sobra');
select lives_ok($$ update storage.objects set last_accessed_at = now() where name like '%/' || tests.m4b(101) || '/display' $$,
  'Atualização que não troca o conteúdo (acesso) passa na foto registrada');
select public.clear_expired_project_photo_upload(e.id) from m4b_expired e;
select public.clear_expired_project_photo_upload(tests.m4b(503));
select is((select array_agg(u.id order by u.id)::text from app.project_photo_uploads u
    where u.id in (tests.m4b(101), tests.m4b(501), tests.m4b(503), tests.m4b(504))),
  array[tests.m4b(503)]::text, 'Reservas limpas saem; envio em andamento (não reclamado) fica');
select is((select count(*)::int from storage.objects where name like '%/' || tests.m4b(101) || '/%'), 2,
  'Arquivos da foto registrada continuam no bucket');
select is((select count(*)::int from public.attachments where id = tests.m4b(101)), 1, 'Foto registrada continua');

-- Cota soma tentativas: uma reserva retomada 300 vezes esgota a hora como 300 reservas.
select set_config('request.jwt.claim.sub', '', true);
update app.project_photo_uploads set attempts = 300, last_attempt_at = now() where id = tests.m4b(109);
select throws_ok($$ select public.reserve_project_photo(tests.uid('admin_a'), tests.org('A'), tests.m4b(1), tests.m4b(110), tests.m4b(604)) $$,
  'P0429', null, 'Tentativas repetidas contam na cota por pessoa');

select * from finish();
rollback;
