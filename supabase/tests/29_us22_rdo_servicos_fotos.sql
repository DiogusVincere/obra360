-- US-22: serviços da EAP e fotos do dia no RDO (opcionais, hash, imutabilidade, idempotência e isolamento).
begin;
select plan(102);
\ir _fixtures.inc

create function tests.us(n int) returns uuid language sql immutable as $$
  select ('50000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function tests.us_photo(p_id int, p_org text, p_project int, p_author text) returns void language sql as $$
  insert into public.attachments (id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored,
    uploaded_at, author_id, created_by, upload_status, thumb_key, width, height, thumb_size_bytes, description)
  values (tests.us(p_id), tests.org(p_org), tests.us(p_project), 'photo', 'image/jpeg', 1000, repeat('c', 64),
    repeat('d', 64), now(), tests.uid(p_author), tests.uid(p_author), 'complete',
    'org/' || tests.org(p_org) || '/project/' || tests.us(p_project) || '/' || tests.us(p_id) || '/thumb', 1920, 1080, 100,
    'Legenda DEMONSTRATIVA');
$$;
-- Salva o RDO de uma data da obra 1 (empresa A) com clima fixo e sem atividade; só serviços e fotos variam.
create function tests.us_save(p_rdo int, p_date date, p_rev int, p_services jsonb default null, p_photos jsonb default null,
  p_op uuid default null)
returns integer language sql as $$
  select public.save_daily_report_draft(tests.org('A'), tests.us(1), tests.us(p_rdo), p_date, p_rev,
    'sun', 'cloud', true, true, '[]'::jsonb, true, null, null, p_op,
    p_services => p_services, p_photos => p_photos);
$$;
create function tests.us_svc(p_id int, p_node int, p_note text default null) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', tests.us(p_id), 'wbs_node_id', tests.us(p_node), 'note', p_note);
$$;
create function tests.us_denied(p_actor text)
returns setof text language plpgsql as $$
begin
  return next is((select count(*)::int from public.daily_report_services where project_id = tests.us(1)), 0,
    p_actor || ' não lê serviços do RDO');
  return next is((select count(*)::int from public.daily_report_photos where project_id = tests.us(1)), 0,
    p_actor || ' não lê fotos do RDO');
  return next throws_ok(format($f$ select tests.us_save(10, date '2026-11-03', 99, %L::jsonb) $f$,
    jsonb_build_array(tests.us_svc(40, 11))::text), '42501', null, p_actor || ' não grava serviços pela RPC');
  return next throws_ok($f$ select tests.us_save(10, date '2026-11-03', 99, null, jsonb_build_array(tests.us(50))) $f$,
    '42501', null, p_actor || ' não vincula fotos pela RPC');
  return next throws_ok($f$ insert into public.daily_report_services (organization_id, project_id, daily_report_id, wbs_node_id, node_name)
    values (tests.org('A'), tests.us(1), tests.us(10), tests.us(11), 'Invasão DEMONSTRATIVA') $f$,
    '42501', null, p_actor || ' não insere serviço diretamente');
  return next throws_ok($f$ insert into public.daily_report_photos (organization_id, project_id, daily_report_id, attachment_id)
    values (tests.org('A'), tests.us(1), tests.us(10), tests.us(50)) $f$,
    '42501', null, p_actor || ' não insere foto diretamente');
end;
$$;
grant execute on function tests.us(int), tests.us_photo(int, text, int, text), tests.us_save(int, date, int, jsonb, jsonb, uuid),
  tests.us_svc(int, int, text), tests.us_denied(text) to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by)
values (tests.us(1), tests.org('A'), 'US22-1', 'Obra do RDO DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.us(2), tests.org('A'), 'US22-2', 'Outra obra DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.us(3), tests.org('B'), 'US22-B', 'Obra de outra empresa DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_b'));
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.us(4), tests.org('A'), 'Cliente DEMONSTRATIVO', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
values (tests.org('A'), tests.us(1), tests.us(4), tests.uid('admin_a'));
update public.profiles set full_name = 'Engenharia DEMONSTRATIVA' where id = tests.uid('eng_a');

insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, created_by)
values (tests.us(10), tests.org('A'), tests.us(1), 'group', 'Estrutura DEMONSTRATIVA', null, tests.uid('admin_a')),
  (tests.us(11), tests.org('A'), tests.us(1), 'service', 'Alvenaria DEMONSTRATIVA', 'percent', tests.uid('admin_a')),
  (tests.us(12), tests.org('A'), tests.us(1), 'service', 'Pintura DEMONSTRATIVA', 'percent', tests.uid('admin_a')),
  (tests.us(21), tests.org('A'), tests.us(2), 'service', 'Reboco de outra obra DEMONSTRATIVO', 'percent', tests.uid('admin_a')),
  (tests.us(31), tests.org('B'), tests.us(3), 'service', 'Serviço de outra empresa DEMONSTRATIVO', 'percent', tests.uid('admin_b'));

select tests.us_photo(50, 'A', 1, 'eng_a');
select tests.us_photo(51, 'A', 1, 'eng_a');
select tests.us_photo(52, 'A', 2, 'admin_a');
select tests.us_photo(53, 'B', 3, 'admin_b');

-- RDO 10 (2026-11-03): rascunho com serviço e foto.
select tests.login('eng_a');
select is(tests.us_save(10, date '2026-11-03', 0, jsonb_build_array(tests.us_svc(20, 11, '  Eixo A DEMONSTRATIVO  ')),
  jsonb_build_array(tests.us(50))), 1, 'Grava o RDO com um serviço e uma foto');
select is((select node_name || '|' || note from public.daily_report_services where id = tests.us(20)),
  'Alvenaria DEMONSTRATIVA|Eixo A DEMONSTRATIVO', 'O nome do serviço vem do servidor e a observação é aparada');
select is((select count(*)::int from public.daily_report_photos where daily_report_id = tests.us(10)), 1, 'A foto fica vinculada ao RDO');

-- Sem os parâmetros novos (cliente antigo, fila antiga), serviços e fotos ficam como estavam.
select is(tests.us_save(10, date '2026-11-03', 1), 2, 'Chamada sem serviços e fotos é aceita');
select is((select count(*)::int from public.daily_report_services where daily_report_id = tests.us(10)), 1,
  'Sem p_services, os serviços ficam como estavam');
select is((select count(*)::int from public.daily_report_photos where daily_report_id = tests.us(10)), 1,
  'Sem p_photos, as fotos ficam como estavam');

-- Foto ainda não registrada é aceita (a fila envia rascunho e foto em ordens independentes).
select is(tests.us_save(10, date '2026-11-03', 2, null, jsonb_build_array(tests.us(50), tests.us(60))), 3,
  'Foto ainda não registrada no servidor é aceita no rascunho');
select throws_ok($$ select public.close_daily_report(tests.us(10), 3) $$, '23514', null,
  'O fechamento exige as fotos vinculadas registradas');

-- Lista vazia remove; segunda gravação troca o serviço sem duplicar.
select is(tests.us_save(10, date '2026-11-03', 3, '[]'::jsonb, '[]'::jsonb), 4, 'Listas vazias são aceitas');
select is((select count(*)::int from public.daily_report_services where daily_report_id = tests.us(10))
  + (select count(*)::int from public.daily_report_photos where daily_report_id = tests.us(10)), 0, 'Listas vazias removem serviços e fotos');
select is(tests.us_save(10, date '2026-11-03', 4, jsonb_build_array(tests.us_svc(20, 11, 'Eixo A DEMONSTRATIVO'), tests.us_svc(21, 12)),
  jsonb_build_array(tests.us(50), tests.us(51))), 5, 'Grava dois serviços e duas fotos');

-- Idempotência pelo identificador da operação.
select is(tests.us_save(10, date '2026-11-03', 5, jsonb_build_array(tests.us_svc(20, 11), tests.us_svc(21, 12)),
  jsonb_build_array(tests.us(50), tests.us(51)), tests.us(90)), 6, 'Operação com serviços e fotos é gravada');
select is(tests.us_save(10, date '2026-11-03', 5, jsonb_build_array(tests.us_svc(20, 11), tests.us_svc(21, 12)),
  jsonb_build_array(tests.us(50), tests.us(51)), tests.us(90)), 6, 'Reenvio da mesma operação devolve a mesma revisão');
select is((select count(*)::int from public.daily_report_services where daily_report_id = tests.us(10)), 2, 'Reenvio não duplica serviços');
select is((select count(*)::int from public.daily_report_photos where daily_report_id = tests.us(10)), 2, 'Reenvio não duplica fotos');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 5, jsonb_build_array(tests.us_svc(20, 11)),
  jsonb_build_array(tests.us(50)), tests.us(90)) $$, '42501', null, 'Operação confirmada não aceita outro conteúdo');

-- Validações de serviços.
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, '{}'::jsonb) $$, '23514', null, 'Serviços precisam ser uma lista');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, (select jsonb_agg(tests.us_svc(100 + n, 11)) from generate_series(1, 101) n)) $$,
  '23514', null, 'RDO rejeita mais de 100 serviços');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, jsonb_build_array(tests.us_svc(30, 11), tests.us_svc(31, 11))) $$,
  '23514', null, 'O mesmo serviço duas vezes é rejeitado');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, jsonb_build_array(tests.us_svc(30, 10))) $$,
  '42501', null, 'Grupo da EAP não vale como serviço');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, jsonb_build_array(tests.us_svc(30, 21))) $$,
  '42501', null, 'Serviço de outra obra é rejeitado');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, jsonb_build_array(tests.us_svc(30, 31))) $$,
  '42501', null, 'Serviço de outra empresa é rejeitado');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, jsonb_build_array(tests.us_svc(30, 11, 'CPF 000.000.000-00'))) $$,
  '23514', null, 'Observação rejeita número formatado como CPF');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, jsonb_build_array(tests.us_svc(30, 11, repeat('a', 501)))) $$,
  '23514', null, 'Observação com mais de 500 caracteres é rejeitada');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, jsonb_build_array(tests.us_svc(20, 12))) $$,
  '42501', null, 'O serviço de uma linha não pode ser trocado');

-- Validações de fotos.
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, null, '{}'::jsonb) $$, '23514', null, 'Fotos precisam ser uma lista');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, null, '["nao-e-uuid"]'::jsonb) $$, '23514', null, 'Identificador de foto que não é UUID é rejeitado');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, null, jsonb_build_array(upper(tests.us(50)::text), tests.us(50))) $$, '23514', null, 'O mesmo UUID em maiúsculas conta como foto repetida');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, null, '[1]'::jsonb) $$, '23514', null, 'Fotos precisam ser identificadores em texto');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, null, (select jsonb_agg(gen_random_uuid()) from generate_series(1, 101))) $$,
  '23514', null, 'RDO rejeita mais de 100 fotos');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, null, jsonb_build_array(tests.us(50), tests.us(50))) $$,
  '23514', null, 'A mesma foto duas vezes é rejeitada');
-- Foto de outra obra ou empresa responde como uma ainda não enviada (não revela existência) e não passa no fechamento.
select is(tests.us_save(16, date '2026-10-27', 0, null, jsonb_build_array(tests.us(52))), 1,
  'Foto de outra obra responde como foto ainda não enviada');
select is(tests.us_save(16, date '2026-10-27', 1, null, jsonb_build_array(tests.us(53))), 2,
  'Foto de outra empresa responde como foto ainda não enviada');
select throws_ok($$ select public.close_daily_report(tests.us(16), 2) $$, '23514', null,
  'Foto de outra empresa não passa no fechamento');
select is(tests.us_save(11, date '2026-11-02', 0, null, jsonb_build_array(tests.us(54))), 1, 'Outro RDO vincula outra foto ainda não registrada');
select throws_ok($$ select tests.us_save(11, date '2026-11-02', 1, null, jsonb_build_array(tests.us(50))) $$,
  '42501', 'Foto indisponível para este RDO', 'Foto já vinculada a outro RDO da obra é rejeitada');
select is((select revision from public.daily_reports where id = tests.us(10)), 6, 'Envios rejeitados preservam a revisão');

-- Refazer a linha do mesmo serviço com outro id no mesmo envio não bate na unicidade por serviço.
select is(tests.us_save(10, date '2026-11-03', 6, jsonb_build_array(tests.us_svc(70, 11), tests.us_svc(21, 12)),
  jsonb_build_array(tests.us(50), tests.us(51))), 7, 'Linha de serviço refeita com outro id é aceita');
select is((select id from public.daily_report_services where daily_report_id = tests.us(10) and wbs_node_id = tests.us(11)),
  tests.us(70), 'A linha refeita substitui a anterior');
select is(tests.us_save(10, date '2026-11-03', 7, jsonb_build_array(tests.us_svc(20, 11), tests.us_svc(21, 12)),
  jsonb_build_array(tests.us(50), tests.us(51))), 8, 'Volta à linha original');

-- Serviço inativo: não entra em linha nova; a linha gravada antes da inativação continua salvável.
select is(tests.us_save(15, date '2026-10-28', 0, jsonb_build_array(tests.us_svc(80, 12))), 1, 'RDO com serviço ainda ativo');
select tests.logout();
update public.wbs_nodes set active = false where id = tests.us(12);
select tests.login('eng_a');
select is(tests.us_save(15, date '2026-10-28', 1, jsonb_build_array(tests.us_svc(80, 12))), 2,
  'Linha já gravada continua salvável depois da inativação');
select throws_ok($$ select tests.us_save(15, date '2026-10-28', 2, jsonb_build_array(tests.us_svc(81, 12))) $$,
  '42501', 'Serviço indisponível para este RDO', 'Serviço inativo não entra em linha nova');
select tests.logout();
update public.wbs_nodes set active = true where id = tests.us(12);
-- Legenda com CPF não segue para o PDF: o fechamento recusa.
insert into public.attachments (id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored,
  uploaded_at, author_id, created_by, upload_status, thumb_key, width, height, thumb_size_bytes, description)
values (tests.us(56), tests.org('A'), tests.us(1), 'photo', 'image/jpeg', 1000, repeat('c', 64), repeat('d', 64), now(),
  tests.uid('eng_a'), tests.uid('eng_a'), 'complete',
  'org/' || tests.org('A') || '/project/' || tests.us(1) || '/' || tests.us(56) || '/thumb', 1920, 1080, 100,
  'CPF 000.000.000-00');
select tests.login('eng_a');
select is(tests.us_save(14, date '2026-10-29', 0, null, jsonb_build_array(tests.us(56))), 1, 'Rascunho vincula a foto');
select throws_ok($$ select public.close_daily_report(tests.us(14), 1) $$, '23514',
  'A legenda de uma foto do RDO contém CPF. Desvincule a foto antes de fechar', 'Legenda com CPF impede o fechamento');

-- Serviço já vinculado que vira grupo na EAP não trava o rascunho; linha nova com ele é recusada.
select is(tests.us_save(17, date '2026-10-26', 0, jsonb_build_array(tests.us_svc(82, 11))), 1, 'RDO com o serviço');
select tests.logout();
alter table public.wbs_nodes disable trigger user;
update public.wbs_nodes set kind = 'group', measurement_method = null, unit = null, planned_qty = null, executed_qty = null,
  percent = null, op_status = null, quality_status = null, requires_inspection = null, is_hidden_work = null
  where id = tests.us(11);
alter table public.wbs_nodes enable trigger user;
select tests.login('eng_a');
select is(tests.us_save(17, date '2026-10-26', 1, jsonb_build_array(tests.us_svc(82, 11, 'Ainda salvável'))), 2,
  'Linha de serviço que virou grupo continua salvável');
select tests.logout();
update public.wbs_nodes set name = 'Grupo renomeado DEMONSTRATIVO' where id = tests.us(11);
select tests.login('eng_a');
select is(tests.us_save(17, date '2026-10-26', 2, jsonb_build_array(tests.us_svc(82, 11, 'Ainda salvável'))), 3,
  'Salvar depois de renomear o nó é aceito');
select is((select node_name from public.daily_report_services where id = tests.us(82)), 'Alvenaria DEMONSTRATIVA',
  'O nome histórico do serviço é preservado');
select throws_ok($$ select tests.us_save(17, date '2026-10-26', 3, jsonb_build_array(tests.us_svc(83, 11))) $$,
  '42501', 'Serviço indisponível para este RDO', 'Grupo não entra em linha nova');

-- Fechamento: serviços e fotos são opcionais; RDO sem eles fecha como antes.
select throws_ok($$ select public.close_daily_report(tests.us(11), 1) $$, '23514',
  'Há fotos do RDO ainda não enviadas ao servidor. Aguarde a sincronização', 'Foto vinculada ainda não registrada impede o fechamento');
select is(tests.us_save(12, date '2026-11-01', 0), 1, 'RDO sem serviços nem fotos é preenchido');
select lives_ok($$ select public.close_daily_report(tests.us(12), 1) $$, 'RDO sem serviços nem fotos fecha (seções opcionais)');
select lives_ok($$ select public.close_daily_report(tests.us(10), 8) $$, 'RDO com serviços e fotos registradas fecha');
-- Foto registrada depois em outra obra ou empresa não passa no fechamento.
select is(tests.us_save(13, date '2026-10-30', 0, null, jsonb_build_array(tests.us(55))), 1, 'RDO vincula foto ainda não registrada');
select tests.logout();
select tests.us_photo(55, 'B', 3, 'admin_b');
select tests.us_photo(54, 'A', 1, 'eng_a');
select tests.login('eng_a');
select throws_ok($$ select public.close_daily_report(tests.us(13), 1) $$, '23514', null,
  'Foto registrada depois em outra empresa impede o fechamento');
select lives_ok($$ select public.close_daily_report(tests.us(11), 1) $$, 'A foto registrada depois libera o fechamento');

-- Hash e payload.
select tests.logout();
select is((select app.rdo_close_payload(r, r.closed_at, r.closed_by) ?| array['services', 'photos']
  from public.daily_reports r where r.id = tests.us(12)), false, 'Payload do RDO sem serviços nem fotos não tem as chaves novas');
select is((select r.content_hash = app.sha256_jsonb(app.rdo_close_payload(r, r.closed_at, r.closed_by))
  from public.daily_reports r where r.id = tests.us(12)), true, 'Hash do RDO sem serviços nem fotos continua reproduzível');
select is((select jsonb_array_length(app.rdo_close_payload(r, r.closed_at, r.closed_by) -> 'services')
  from public.daily_reports r where r.id = tests.us(10)), 2, 'Payload do fechamento inclui os serviços');
select is((select jsonb_array_length(app.rdo_close_payload(r, r.closed_at, r.closed_by) -> 'photos')
  from public.daily_reports r where r.id = tests.us(10)), 2, 'Payload do fechamento inclui as fotos');
select is((select app.rdo_close_payload(r, r.closed_at, r.closed_by) -> 'photos' -> 0 ->> 'sha256_stored'
  from public.daily_reports r where r.id = tests.us(10)), repeat('d', 64), 'O hash da foto entra no payload');
select is((select app.rdo_close_payload(r, r.closed_at, r.closed_by) -> 'photos' -> 0 ->> 'description'
  from public.daily_reports r where r.id = tests.us(10)), 'Legenda DEMONSTRATIVA', 'A legenda da foto entra no payload');
select is((select app.rdo_close_payload(r, r.closed_at, r.closed_by) -> 'services' -> 0 ->> 'node_name'
  from public.daily_reports r where r.id = tests.us(10)), 'Alvenaria DEMONSTRATIVA', 'O nome do serviço entra no payload');
select is((select r.content_hash = app.sha256_jsonb(app.rdo_close_payload(r, r.closed_at, r.closed_by))
  from public.daily_reports r where r.id = tests.us(10)), true, 'Hash do fechamento com serviços e fotos confere');
-- Renomear o serviço depois do fechamento não muda o RDO fechado.
update public.wbs_nodes set name = 'Alvenaria renomeada DEMONSTRATIVA' where id = tests.us(11);
select is((select r.content_hash = app.sha256_jsonb(app.rdo_close_payload(r, r.closed_at, r.closed_by))
  from public.daily_reports r where r.id = tests.us(10)), true, 'Renomear o serviço da EAP não altera o hash do RDO fechado');

-- Imutabilidade depois do fechamento.
select throws_ok($$ update public.daily_report_services set note = 'Alterado DEMONSTRATIVO' where id = tests.us(20) $$,
  '42501', null, 'Serviço de RDO fechado não muda');
select throws_ok($$ delete from public.daily_report_services where id = tests.us(20) $$,
  '42501', null, 'Serviço de RDO fechado não pode ser apagado');
select throws_ok($$ insert into public.daily_report_services (organization_id, project_id, daily_report_id, wbs_node_id, node_name, created_by)
  values (tests.org('A'), tests.us(1), tests.us(10), tests.us(12), 'Novo DEMONSTRATIVO', tests.uid('admin_a')) $$,
  '42501', null, 'Não se acrescenta serviço ao RDO fechado');
select throws_ok($$ delete from public.daily_report_photos where daily_report_id = tests.us(10) $$,
  '42501', null, 'Foto de RDO fechado não pode ser desvinculada');
select throws_ok($$ insert into public.daily_report_photos (organization_id, project_id, daily_report_id, attachment_id, created_by)
  values (tests.org('A'), tests.us(1), tests.us(10), tests.us(51), tests.uid('admin_a')) $$,
  '42501', null, 'Não se acrescenta foto ao RDO fechado');
select throws_ok($$ truncate public.daily_report_services $$, '42501', null, 'Serviços do RDO não sofrem truncate');
select throws_ok($$ truncate public.daily_report_photos $$, '42501', null, 'Fotos do RDO não sofrem truncate');
select tests.login('eng_a');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, jsonb_build_array(tests.us_svc(20, 11, 'Outro texto DEMONSTRATIVO'))) $$,
  '42501', null, 'RPC não altera serviços depois do fechamento');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, null, '[]'::jsonb) $$,
  '42501', null, 'RPC não desvincula fotos depois do fechamento');
select is((select count(*)::int from public.daily_report_services where project_id = tests.us(1)), 4,
  'Equipe interna lê os serviços da obra');
select is((select count(*)::int from public.daily_report_photos where project_id = tests.us(1)), 6,
  'Equipe interna lê as fotos vinculadas da obra');
select tests.logout();
select is((select count(*)::int from public.audit_logs where table_name = 'daily_report_services' and new_data ->> 'note' is not null),
  0, 'Auditoria omite a observação livre do serviço');

-- Isolamento.
select tests.login('admin_b');
select tests.us_denied('Admin de outra empresa');
select tests.login('cli_a');
select tests.us_denied('Cliente vinculado');
select tests.login('outsider');
select tests.us_denied('Usuário sem vínculo');
select tests.login_anon();
select throws_ok('select id from public.daily_report_services', '42501', null, 'Anônimo não lê serviços');
select throws_ok('select id from public.daily_report_photos', '42501', null, 'Anônimo não lê fotos');
select throws_ok($$ select tests.us_save(10, date '2026-11-03', 6, '[]'::jsonb, '[]'::jsonb) $$, '42501', null, 'Anônimo não grava serviços nem fotos');
select tests.logout();

select is((select count(*)::int from pg_class where relname in ('daily_report_services', 'daily_report_photos')
  and relnamespace = 'public'::regnamespace and relrowsecurity and relforcerowsecurity), 2, 'As duas tabelas novas têm RLS forçada');
select ok(p.prosecdef and owner_role.rolbypassrls and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  and not has_function_privilege('anon', p.oid, 'EXECUTE') and not has_function_privilege('service_role', p.oid, 'EXECUTE'),
  'save_daily_report_draft usa definidor com BYPASSRLS e execução só da equipe autenticada')
from pg_proc p join pg_roles owner_role on owner_role.oid = p.proowner
where p.oid = 'public.save_daily_report_draft(uuid,uuid,uuid,date,integer,public.daily_report_weather,public.daily_report_weather,boolean,boolean,jsonb,boolean,text,text,uuid,jsonb,text,text,text,text,text,jsonb,jsonb)'::regprocedure;
select is((select count(*)::int from pg_proc where proname = 'save_daily_report_draft' and pronamespace = 'public'::regnamespace), 1,
  'Só existe uma assinatura de save_daily_report_draft');

select * from finish();
rollback;
