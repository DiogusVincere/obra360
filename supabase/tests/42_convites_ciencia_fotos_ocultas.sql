-- Convites, ciência só depois de abrir o PDF, fotos de serviço oculto, perfil novo e relatórios que contêm uma foto
-- (migração 20270108000300).
begin;
select plan(36);
\ir _fixtures.inc

create function tests.t42(n int) returns uuid language sql immutable as $$
  select ('42000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.t42(int) to authenticated;

-- Registro como a Edge Function faria (service role).
create function tests.t42_record(p_id int, p_hidden boolean) returns uuid language sql as $$
  select public.record_project_photo(tests.uid('col_a'), tests.org('A'), tests.t42(1), tests.t42(p_id), tests.t42(11),
    'image/jpeg', 1000, 1920, 1080, repeat('a', 64), repeat('b', 64), now(), 'Manta DEMONSTRATIVA',
    'Laje · banheiro DEMONSTRATIVO', p_hidden, false, p_hidden, 100, case when p_hidden then 5000 end, null, null, null);
$$;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.t42(1), tests.org('A'), 'T42-1', 'Obra 42 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a'));
insert into public.project_members (organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.org('A'), tests.t42(1), tests.uid('col_a'), true, tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection,
  is_hidden_work, created_by) values
  (tests.t42(11), tests.org('A'), tests.t42(1), 'service', 'Impermeabilização DEMONSTRATIVO', 'percent', true, true,
   tests.uid('admin_a'));
update public.organizations set settings = settings || '{"require_photo_hidden_work": true}' where id = tests.org('A');

-- =============================================================================================================
-- 1. Serviço oculto: foto comum da fila entra como foto comum; a FVS exige foto de serviço oculto
-- =============================================================================================================
select is(public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.t42(1), tests.t42(101)), 'reserved',
  'Foto comum da fila reserva o envio');
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', 'org/' || tests.org('A') || '/project/' || tests.t42(1) || '/' || tests.t42(101) || '/' || v,
  jsonb_build_object('size', case v when 'display' then '1000' else '100' end)
from unnest(array['display', 'thumb']) v;
-- Tirada sem rede ou num app antigo, com o serviço já oculto: recusar perderia o único registro.
select is(tests.t42_record(101, false), tests.t42(101),
  'Foto comum (tirada sem saber que o serviço é oculto) é registrada, não recusada');
select is((select is_hidden_work from public.attachments where id = tests.t42(101)), false,
  'Ela entra como foto comum, sem virar foto de serviço oculto');
select is((select count(*)::int from public.attachment_links where attachment_id = tests.t42(101) and target_id = tests.t42(11)),
  1, 'E fica no serviço');

select is(public.reserve_project_photo(tests.uid('col_a'), tests.org('A'), tests.t42(1), tests.t42(102)), 'reserved',
  'Foto de serviço oculto reserva o envio');
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', 'org/' || tests.org('A') || '/project/' || tests.t42(1) || '/' || tests.t42(102) || '/' || v,
  jsonb_build_object('size', case v when 'display' then '1000' when 'thumb' then '100' else '5000' end)
from unnest(array['display', 'thumb', 'original']) v;
select is(tests.t42_record(102, true), tests.t42(102), 'Foto de serviço oculto, com original, é registrada');
select tests.logout();
select set_config('request.jwt.claim.sub', '', true);

-- Foto comum registrada antes de o serviço virar oculto (direto no banco, como já estava).
insert into public.attachments (id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored,
  uploaded_at, author_id, created_by, upload_status, thumb_key, width, height, thumb_size_bytes)
values (tests.t42(103), tests.org('A'), tests.t42(1), 'photo', 'image/jpeg', 1000, repeat('c', 64), repeat('d', 64), now(),
  tests.uid('col_a'), tests.uid('col_a'), 'complete',
  'org/' || tests.org('A') || '/project/' || tests.t42(1) || '/' || tests.t42(103) || '/thumb', 1920, 1080, 100);
insert into public.attachment_links (organization_id, project_id, attachment_id, target_type, target_id, created_by)
values (tests.org('A'), tests.t42(1), tests.t42(103), 'wbs_node', tests.t42(11), tests.uid('col_a'));

select tests.login('col_a');
select public.change_service_status(tests.t42(11), 'in_progress');
select public.change_service_status(tests.t42(11), 'finished');
select tests.login('eng_a');
select set_config('tests.tpl', public.create_inspection_template(tests.org('A'), 'Manta DEMONSTRATIVO')::text, true);
select public.save_inspection_template_draft(current_setting('tests.tpl')::uuid, '[{"text":"Sobreposição da manta conferida"}]');
select public.publish_inspection_template(current_setting('tests.tpl')::uuid);
select set_config('tests.ins', public.start_inspection(tests.t42(11), current_setting('tests.tpl')::uuid)::text, true);
select public.save_inspection_answers(current_setting('tests.ins')::uuid, jsonb_build_array(jsonb_build_object(
  'item_id', (select it.id from public.inspection_template_items it join public.inspection_template_versions v
    on v.id = it.version_id where v.template_id = current_setting('tests.tpl')::uuid), 'answer', 'conforming')));
select lives_ok(format('select public.add_inspection_photo(%L, null, %L)', current_setting('tests.ins'), tests.t42(101)),
  'A foto comum que veio da fila pode ser anexada à FVS');
select lives_ok(format('select public.add_inspection_photo(%L, null, %L)', current_setting('tests.ins'), tests.t42(103)),
  'Foto comum antiga do serviço pode ser anexada à FVS');
select throws_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.ins'), 'approved'), '23514',
  'Serviço oculto: anexe ao menos uma foto de serviço oculto (com o arquivo original) antes de aprovar',
  'FVS de serviço oculto só com fotos comuns não é aprovada: a foto da fila não conta como evidência');
select lives_ok(format('select public.add_inspection_photo(%L, null, %L)', current_setting('tests.ins'), tests.t42(102)),
  'Anexa a foto de serviço oculto');
select lives_ok(format('select public.conclude_inspection(%L, %L)', current_setting('tests.ins'), 'approved'),
  'Com foto de serviço oculto, a FVS é aprovada');
select tests.logout();

-- =============================================================================================================
-- 2. Ciência de relatório só depois de o servidor registrar que aquela pessoa abriu o PDF
-- =============================================================================================================
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.t42(4), tests.org('A'), 'Cliente 42 DEMONSTRATIVO', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, can_acknowledge, created_by)
values (tests.org('A'), tests.t42(1), tests.t42(4), true, tests.uid('admin_a'));
insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end, data, content_hash,
  pdf_sha256, pdf_size_bytes, publish_to_client, generated_at, created_by)
select tests.t42(r), tests.org('A'), tests.t42(1), 'photo', current_date - 1, current_date,
  jsonb_build_object('version', '1', 'photos', jsonb_build_array(jsonb_build_object('key',
    'org/' || tests.org('A') || '/project/' || tests.t42(1) || '/' || tests.t42(102) || '/display'))),
  repeat('f', 64), repeat('e', 64), 10, publish, now(), tests.uid('eng_a')
from (values (10, true), (11, true), (12, false)) as samples(r, publish);

select ok(has_table_privilege('authenticated', 'app.report_pdf_opens', 'select') is false
  and has_table_privilege('authenticated', 'app.report_pdf_opens', 'insert') is false,
  'Registro de abertura do PDF não é lido nem escrito pelo app');
select ok((select c.relrowsecurity and c.relforcerowsecurity from pg_class c where c.oid = 'app.report_pdf_opens'::regclass),
  'Registro de abertura do PDF tem FORCE RLS');

select tests.login('cli_a');
select throws_ok($$ select public.portal_acknowledge(tests.t42(1), 'report_snapshot', tests.t42(10), repeat('e', 64), '1') $$,
  '55000', 'Abra o PDF do relatório antes de registrar ciência. Se você abriu antes da última atualização do sistema, toque de novo em "Carregar PDF" e abra o relatório: isso basta.',
  'Sem abrir o PDF (ou aberto antes desta regra), a ciência pede para abrir de novo');
select tests.logout();

-- A equipe abre o PDF: não conta como abertura do cliente.
select ok(public.get_report_pdf(tests.uid('eng_a'), tests.t42(10)) like '%/display', 'Engenheiro abre o PDF');
select is((select count(*)::int from app.report_pdf_opens where report_id = tests.t42(10)), 0,
  'Abertura pela equipe não é registrada');
select ok(public.get_report_pdf(tests.uid('cli_a'), tests.t42(10)) like '%/display', 'Cliente abre o PDF');
select ok(public.get_report_pdf(tests.uid('cli_a'), tests.t42(10)) like '%/display', 'Cliente abre o PDF de novo');
select is((select count(*)::int from app.report_pdf_opens where report_id = tests.t42(10) and profile_id = tests.uid('cli_a')),
  1, 'Abertura do cliente fica registrada uma vez');
select set_config('request.jwt.claim.sub', '', true);

select tests.login('cli_a');
select ok(public.portal_acknowledge(tests.t42(1), 'report_snapshot', tests.t42(10), repeat('e', 64), '1') is not null,
  'Depois de abrir o PDF, a ciência é registrada');
select throws_ok($$ select public.portal_acknowledge(tests.t42(1), 'report_snapshot', tests.t42(11), repeat('e', 64), '1') $$,
  '55000', null, 'A abertura vale só para o relatório aberto');
select tests.logout();

-- Ciência registrada antes da regra (sem abertura registrada): a retentativa devolve o mesmo registro.
delete from app.report_pdf_opens where report_id = tests.t42(10);
select tests.login('cli_a');
select ok(public.portal_acknowledge(tests.t42(1), 'report_snapshot', tests.t42(10), repeat('e', 64), '1') is not null,
  'Quem já tinha dado ciência não é travado pela nova regra');
select tests.logout();

-- =============================================================================================================
-- 3. Relatórios publicados que contêm a foto (aviso antes de ocultá-la)
-- =============================================================================================================
select tests.login('eng_a');
select is((select array_agg(id order by id) from public.published_reports_with_photo(tests.t42(102))),
  array[tests.t42(10), tests.t42(11)], 'Lista só os relatórios publicados ao cliente que trazem a foto');
select is((select count(*)::int from public.published_reports_with_photo(tests.t42(103))), 0,
  'Foto que não está em relatório: lista vazia');
select tests.login('col_a');
select throws_ok($$ select * from public.published_reports_with_photo(tests.t42(102)) $$, '42501', null,
  'Colaborador não consulta');
select tests.login('admin_b');
select throws_ok($$ select * from public.published_reports_with_photo(tests.t42(102)) $$, '42501', null,
  'Admin de outra empresa não consulta');
select tests.logout();
select ok(not has_function_privilege('anon', 'public.published_reports_with_photo(uuid)', 'execute'),
  'Anônimo não executa a consulta');

-- =============================================================================================================
-- 4. Convites
-- =============================================================================================================
insert into public.clients (id, organization_id, name, person_type, email, created_by)
values (tests.t42(5), tests.org('A'), 'Cliente com e-mail da equipe DEMONSTRATIVO', 'PF', 'ENG_A@teste.local', tests.uid('admin_a'));
select tests.login('admin_a');
select throws_ok($$ select public.create_client_invitation(tests.org('A'), tests.t42(5)) $$, '23514',
  'Este e-mail já é de um membro ativo da equipe desta empresa. Use outro e-mail para o cliente.',
  'Convite de cliente para e-mail de membro ativo com outro papel é recusado');
select throws_ok($$ select * from public.create_invitation(tests.org('A'), ' Eng_A@teste.local ', 'client') $$, '23514',
  'Este e-mail já é de um membro ativo da equipe desta empresa. Use outro e-mail para o cliente.',
  'Convite direto com papel cliente para e-mail de membro ativo da equipe também é recusado');
select lives_ok($$ select * from public.create_invitation(tests.org('A'), 'cliente-novo-42@teste.local', 'client') $$,
  'Convite de cliente para e-mail de fora da equipe continua sendo criado');
-- Conta de cliente que já existe segue o caminho de antes (vínculo), sem cair na recusa da equipe.
-- O cadastro de apoio é feito pelo dono da transação, fora da sessão de admin_a.
select tests.logout();
insert into public.clients (id, organization_id, name, person_type, email, created_by)
values (tests.t42(6), tests.org('A'), 'Cliente com conta já vinculada DEMONSTRATIVO', 'PF', 'cli_a@teste.local', tests.uid('admin_a'));
select tests.login('admin_a');
select throws_ok($$ select public.create_client_invitation(tests.org('A'), tests.t42(6)) $$, '23514',
  'A conta já está vinculada a outro cliente desta organização',
  'Conta de cliente existente: vale a regra de vínculo de antes, não a recusa de membro da equipe');
select set_config('tests.inv_admin', (select invitation_id::text from public.create_invitation(tests.org('A'),
  'novo-admin@teste.local', 'admin')), true);
select set_config('tests.inv_col', (select invitation_id::text from public.create_invitation(tests.org('A'),
  'novo-col@teste.local', 'collaborator')), true);
select tests.logout();
update public.organization_members set can_manage_users = true where profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select throws_ok(format('select public.revoke_invitation(%L)', current_setting('tests.inv_admin')), '42501',
  'Só um administrador revoga convite de administrador.', 'Engenheiro que gere usuários não revoga convite de administrador');
select throws_ok($$ select * from public.create_invitation(tests.org('A'), 'novo-admin@teste.local', 'collaborator') $$, '42501',
  'Já existe um convite de administrador pendente para este e-mail. Só um administrador pode substituí-lo.',
  'Nem o substitui por outro convite');
select lives_ok(format('select public.revoke_invitation(%L)', current_setting('tests.inv_col')),
  'Engenheiro que gere usuários revoga convite de colaborador');
select tests.login('admin_a');
select lives_ok(format('select public.revoke_invitation(%L)', current_setting('tests.inv_admin')),
  'Administrador revoga convite de administrador');
select tests.logout();

-- =============================================================================================================
-- 5. Perfil novo: o nome não vem do metadado enviado por quem se cadastra
-- =============================================================================================================
insert into auth.users (id, email, aud, role, email_confirmed_at, raw_user_meta_data)
values (tests.t42(900), 'meta42@teste.local', 'authenticated', 'authenticated', now(), '{"full_name":"Nome Forjado"}');
select is((select full_name from public.profiles where id = tests.t42(900)), '', 'full_name do metadado não é copiado');

select * from finish();
rollback;
