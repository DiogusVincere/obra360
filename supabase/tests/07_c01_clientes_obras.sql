-- Matriz de isolamento e regras de negócio do C-01.
begin;
select plan(392);
\ir _fixtures.inc

insert into auth.users (id, email, aud, role, email_confirmed_at)
values ('00000000-0000-7000-8000-0000000000c2', 'col_a2@teste.local', 'authenticated', 'authenticated', now());

insert into public.organization_members (organization_id, profile_id, role, created_by)
values (tests.org('A'), tests.uid('outsider'), 'client', tests.uid('admin_a')),
       (tests.org('A'), '00000000-0000-7000-8000-0000000000c2', 'collaborator', tests.uid('admin_a'));

create function tests.c01_id(p_n int) returns uuid language sql immutable as $$
  select ('10000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.c01_id(int) to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, permit_expires_on, created_by)
values
  (tests.c01_id(1), tests.org('A'), 'A1', 'Obra A1 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', (now() at time zone 'America/Sao_Paulo')::date - 1, tests.uid('admin_a')),
  (tests.c01_id(2), tests.org('A'), 'A2', 'Obra A2 DEMONSTRATIVO', 'other', 'administration', 'completed', (now() at time zone 'America/Sao_Paulo')::date + 30, tests.uid('admin_a')),
  (tests.c01_id(3), tests.org('A'), 'A3', 'Obra A3 DEMONSTRATIVO', 'other', 'consulting', 'planning', (now() at time zone 'America/Sao_Paulo')::date + 31, tests.uid('admin_a'));

insert into public.clients (id, organization_id, name, email, person_type, profile_id, created_by)
values
  (tests.c01_id(11), tests.org('A'), 'Cliente A1 DEMONSTRATIVO', 'cli_a@teste.local', 'PF', tests.uid('cli_a'), tests.uid('admin_a')),
  (tests.c01_id(12), tests.org('A'), 'Cliente A2 DEMONSTRATIVO', 'outsider@teste.local', 'PJ', tests.uid('outsider'), tests.uid('admin_a')),
  (tests.c01_id(13), tests.org('A'), 'Cliente A3 DEMONSTRATIVO', 'novo@teste.local', 'PF', null, tests.uid('admin_a'));

insert into public.project_clients (id, organization_id, project_id, client_id, created_by)
values (tests.c01_id(21), tests.org('A'), tests.c01_id(1), tests.c01_id(11), tests.uid('admin_a')),
       (tests.c01_id(22), tests.org('A'), tests.c01_id(2), tests.c01_id(12), tests.uid('admin_a'));
insert into public.project_members (id, organization_id, project_id, profile_id, created_by)
values (tests.c01_id(31), tests.org('A'), tests.c01_id(1), tests.uid('col_a'), tests.uid('admin_a')),
       (tests.c01_id(32), tests.org('A'), tests.c01_id(2), '00000000-0000-7000-8000-0000000000c2', tests.uid('admin_a'));

insert into public.documents (id, organization_id, project_id, title, category, created_by)
values (tests.c01_id(41), tests.org('A'), tests.c01_id(1), 'PDF DEMONSTRATIVO', 'legal', tests.uid('admin_a'));
insert into public.attachments (id, organization_id, project_id, size_bytes, sha256_original, sha256_stored, upload_status, uploaded_at, author_id, created_by)
values (tests.c01_id(51), tests.org('A'), tests.c01_id(1), 10, repeat('a',64), repeat('a',64), 'complete', now(), tests.uid('admin_a'), tests.uid('admin_a'));
insert into public.document_versions (id, organization_id, project_id, document_id, attachment_id, version, created_by)
values (tests.c01_id(61), tests.org('A'), tests.c01_id(1), tests.c01_id(41), tests.c01_id(51), 1, tests.uid('admin_a'));
insert into public.technical_responsibilities (id, organization_id, project_id, type, number, professional_name, council, uf, activities, registered_on, status, created_by)
values
  (tests.c01_id(71), tests.org('A'), tests.c01_id(1), 'ART', 'DEMONSTRATIVO', 'RT DEMONSTRATIVO', 'CREA', 'SP', '{execution}', current_date, 'closed', tests.uid('admin_a')),
  (tests.c01_id(72), tests.org('A'), tests.c01_id(2), 'ART', 'DEMONSTRATIVO', 'RT DEMONSTRATIVO', 'CREA', 'SP', '{consulting}', current_date, 'active', tests.uid('admin_a'));

create function tests.c01_visible(p_table text, p_id uuid) returns int language plpgsql as $$
declare quantity int;
begin
  execute format('select count(*) from public.%I where id = $1', p_table) into quantity using p_id;
  return quantity;
exception when insufficient_privilege then return 0;
end;
$$;

create function tests.c01_write_count(p_sql text) returns int language plpgsql as $$
declare quantity int;
begin
  execute p_sql;
  get diagnostics quantity = row_count;
  return quantity;
exception when insufficient_privilege then return 0;
end;
$$;

create function tests.c01_matrix(p_actor text, p_can_read boolean default false) returns setof text language plpgsql as $$
declare item record;
begin
  for item in
    select * from (values
      ('projects', 1, 'name', 'organization_id, code, name, type, contract_mode', 'tests.org(''A''), ''XX'', ''DEMONSTRATIVO'', ''other'', ''lump_sum'''),
      ('clients', 11, 'name', 'organization_id, name, person_type', 'tests.org(''A''), ''DEMONSTRATIVO'', ''PF'''),
      ('project_clients', 21, 'can_acknowledge', 'organization_id, project_id, client_id', 'tests.org(''A''), tests.c01_id(1), tests.c01_id(13)'),
      ('project_members', 31, 'can_publish', 'organization_id, project_id, profile_id', 'tests.org(''A''), tests.c01_id(1), ''00000000-0000-7000-8000-0000000000c2'''),
      ('documents', 41, 'title', 'organization_id, project_id, title, category', 'tests.org(''A''), tests.c01_id(1), ''DEMONSTRATIVO'', ''legal'''),
      ('attachments', 51, 'size_bytes', 'organization_id, project_id, size_bytes, sha256_original, sha256_stored', 'tests.org(''A''), tests.c01_id(1), 10, repeat(''b'',64), repeat(''b'',64)'),
      ('document_versions', 61, 'notes', 'organization_id, project_id, document_id, attachment_id, version', 'tests.org(''A''), tests.c01_id(1), tests.c01_id(41), tests.c01_id(51), 2'),
      ('technical_responsibilities', 71, 'number', 'organization_id, project_id, type, number, professional_name, council, uf, activities, registered_on', 'tests.org(''A''), tests.c01_id(1), ''ART'', ''DEMONSTRATIVO'', ''RT DEMONSTRATIVO'', ''CREA'', ''SP'', ''{execution}'', current_date')
    ) as targets(name, id, col, cols, vals)
  loop
    return next is(tests.c01_visible(item.name, tests.c01_id(item.id)),
      (p_can_read and item.name <> 'clients')::int, p_actor || ' SELECT ' || item.name);
    return next throws_ok(format('insert into public.%I (%s) values (%s)', item.name, item.cols, item.vals), '42501', null, p_actor || ' INSERT ' || item.name);
    return next is(tests.c01_write_count(format('update public.%I set %I = %I where id = %L', item.name, item.col, item.col, tests.c01_id(item.id))), 0, p_actor || ' UPDATE ' || item.name);
    return next is(tests.c01_write_count(format('delete from public.%I where id = %L', item.name, tests.c01_id(item.id))), 0, p_actor || ' DELETE ' || item.name);
  end loop;
end;
$$;
grant execute on function tests.c01_visible(text, uuid), tests.c01_write_count(text), tests.c01_matrix(text, boolean) to anon, authenticated;

select tests.login('admin_b');
select tests.c01_matrix('Org B em A1');
select tests.login('outsider');
select tests.c01_matrix('Cliente A2 em A1');
select tests.login('cli_a');
select tests.c01_matrix('Cliente A1 em dados internos de A1');
select tests.logout();
select set_config('request.jwt.claims', '{"sub":"00000000-0000-7000-8000-0000000000c2","role":"authenticated"}', true);
set local role authenticated;
select tests.c01_matrix('Colaborador A2 em A1');
select tests.login_anon();
select tests.c01_matrix('Anônimo');

select tests.login('admin_a');
select throws_ok(
  $$ delete from public.projects where id = tests.c01_id(1) $$, '42501', null, 'Obra com histórico não pode ser excluída');
select throws_ok(
  $$ delete from public.clients where id = tests.c01_id(11) $$, '42501', null, 'Cliente com histórico não pode ser excluído');
select throws_ok(
  $$ update public.projects set organization_id = tests.org('B') where id = tests.c01_id(1) $$, '42501', null, 'Tenant da obra protegido');
select throws_ok(
  $$ insert into public.project_clients (organization_id, project_id, client_id) values (tests.org('A'), tests.c01_id(1), tests.c01_id(999)) $$,
  '23503', null, 'O vínculo exige cliente da mesma organização');
select lives_ok(
  $$ select public.set_client_document(tests.org('A'), tests.c01_id(11), '000.456.789-00') $$, 'Admin grava CPF opcional');
select is(
  (select document_number_masked from public.clients where id = tests.c01_id(11)), '***.456.789-**', 'CPF persistido com máscara');
select lives_ok(
  $$ select public.set_client_document(tests.org('A'), tests.c01_id(12), '1A.B2C.3D4/E5F6-00') $$, 'CNPJ alfanumérico aceito');
select is(
  (select document_number_masked from public.clients where id = tests.c01_id(12)), '**.B2C.3D4/****-**', 'CNPJ alfanumérico persistido com máscara');
select is(
  (select count(*)::int from public.audit_logs where table_name = 'clients' and new_data::text like '%000.456.789-00%'), 0, 'Auditoria não guarda CPF completo');
update public.clients set email = 'privado-demonstrativo@teste.local', phone = '+00000000000'
where id = tests.c01_id(13);
select is(
  (select count(*)::int from public.audit_logs where table_name = 'clients' and row_id = tests.c01_id(13)::text
    and action = 'UPDATE' and not (old_data ?| array['name', 'email', 'phone', 'address', 'notes'])
    and not (new_data ?| array['name', 'email', 'phone', 'address', 'notes'])), 1, 'Auditoria registra a alteração sem campos privados');
select is(
  (select count(*)::int from public.audit_logs where table_name = 'clients' and row_id = tests.c01_id(13)::text
    and (new_data::text like '%privado-demonstrativo@teste.local%' or new_data::text like '%+00000000000%')),
  0, 'Novos e-mail e telefone não são persistidos na auditoria');

select is(
  (select client_visibility->>'costs' from public.projects where id = tests.c01_id(1)), 'false', 'Empreitada global oculta custos');
select is(
  (select client_visibility->>'costs' from public.projects where id = tests.c01_id(2)), 'true', 'Administração libera custos por padrão');
select is(
  (select client_visibility->>'costs' from public.projects where id = tests.c01_id(3)), 'false', 'Consultoria oculta custos por padrão');
update public.projects set contract_mode = 'lump_sum' where id = tests.c01_id(2);
select is(
  (select client_visibility from public.projects where id = tests.c01_id(2)), '{"costs":false,"invoices":false}'::jsonb,
  'Trocar de administração para empreitada global atualiza as duas opções padrão');
update public.projects set contract_mode = 'administration' where id = tests.c01_id(2);
select is(
  (select client_visibility from public.projects where id = tests.c01_id(2)), '{"costs":true,"invoices":true}'::jsonb,
  'Voltar para administração repõe o padrão para custos e notas');
update public.projects set client_visibility = '{"costs":false,"invoices":true}' where id = tests.c01_id(2);
update public.projects set contract_mode = 'lump_sum' where id = tests.c01_id(2);
select is(
  (select client_visibility from public.projects where id = tests.c01_id(2)), '{"costs":false,"invoices":true}'::jsonb,
  'Troca de modalidade conserva uma visibilidade personalizada');
select is(
  (select missing_execution_responsibility from public.project_indicators where project_id = tests.c01_id(1)), true, 'Obra em andamento com registro baixado sinaliza falta de execução ativa');
update public.projects set archived_at = now() where id = tests.c01_id(1);
select is(
  (select missing_execution_responsibility from public.project_indicators where project_id = tests.c01_id(1)), false,
  'Obra arquivada no meio da execução não sinaliza falta de registro');
select public.restore_c01_project(tests.org('A'), tests.c01_id(1));
select is(
  (select missing_execution_responsibility from public.project_indicators where project_id = tests.c01_id(3)), false, 'Obra em planejamento não sinaliza falta de execução');
update public.technical_responsibilities set status = 'active' where id = tests.c01_id(71);
select is(
  (select missing_execution_responsibility from public.project_indicators where project_id = tests.c01_id(1)), false, 'Registro de execução ativo remove alerta');
select is(
  (select permit_expired from public.project_indicators where project_id = tests.c01_id(1)), true, 'Alvará vencido');
select is(
  (select permit_expiring from public.project_indicators where project_id = tests.c01_id(2)), false, 'Obra concluída não monitora alvará a vencer');
select is(
  (select permit_expiring from public.project_indicators where project_id = tests.c01_id(3)), false, 'Alvará com mais de 30 dias');
update public.projects set permit_expires_on = (now() at time zone 'America/Sao_Paulo')::date + 30 where id = tests.c01_id(3);
select is(
  (select permit_expiring from public.project_indicators where project_id = tests.c01_id(3)), true, 'Obra em planejamento monitora alvará que vence em exatamente 30 dias');
select is(
  (select closure_reminder from public.project_indicators where project_id = tests.c01_id(2)), true, 'Obra concluída com registro ativo');
select is(
  (select closure_reminder from public.project_indicators where project_id = tests.c01_id(1)), false, 'Obra em andamento com registro ativo não pede baixa');
update public.projects set status = 'in_warranty', permit_expires_on = (now() at time zone 'America/Sao_Paulo')::date - 1 where id = tests.c01_id(2);
select is(
  (select row(permit_expired, permit_expiring, closure_reminder)::text from public.project_indicators where project_id = tests.c01_id(2)),
  '(f,f,t)', 'Obra em garantia ignora alvará vencido e mantém o lembrete de baixa');
update public.projects set status = 'cancelled' where id = tests.c01_id(2);
select is(
  (select permit_expired from public.project_indicators where project_id = tests.c01_id(2)), false, 'Obra cancelada não monitora alvará vencido');
update public.projects set status = 'archived' where id = tests.c01_id(2);
select is(
  (select permit_expired from public.project_indicators where project_id = tests.c01_id(2)), false, 'Obra com status arquivado não monitora alvará vencido');
update public.projects set status = 'planning', archived_at = now() where id = tests.c01_id(3);
select is(
  (select permit_expiring from public.project_indicators where project_id = tests.c01_id(3)), false, 'Carimbo de arquivamento desativa o alerta de alvará');
select public.restore_c01_project(tests.org('A'), tests.c01_id(2));
update public.projects set status = 'completed' where id = tests.c01_id(2);
update public.technical_responsibilities set status = 'closed' where id = tests.c01_id(72);
select is(
  (select closure_reminder from public.project_indicators where project_id = tests.c01_id(2)), false, 'Obra concluída sem registro ativo não pede baixa');

select tests.login('col_a');
select is(tests.c01_visible('clients', tests.c01_id(11)), 0, 'Colaborador atribuído usa a projeção de contatos');
select is(tests.c01_visible('projects', tests.c01_id(1)), 1, 'Colaborador atribuído lê a obra');
select is(tests.c01_visible('projects', tests.c01_id(2)), 0, 'Colaborador atribuído não lê a outra obra');
select tests.c01_matrix('Colaborador atribuído lê a obra e não escreve no C-01', true);

select tests.logout();
insert into public.documents (id, organization_id, project_id, title, category, created_by)
values (tests.c01_id(42), tests.org('A'), tests.c01_id(1), 'Publicação DEMONSTRATIVA', 'legal', tests.uid('admin_a'));
insert into public.attachments (
  id, organization_id, project_id, size_bytes, sha256_original, sha256_stored, upload_status, uploaded_at, author_id, created_by
)
select tests.c01_id(n), tests.org('A'), tests.c01_id(1), 10, repeat('a',64), repeat('a',64),
  case when n = 54 then 'pending' else 'complete' end::public.attachment_upload_status,
  case when n <> 54 then now() end, tests.uid('admin_a'), tests.uid('admin_a')
from generate_series(52,54) n;
insert into public.document_versions (id, organization_id, project_id, document_id, attachment_id, version, notes, created_by)
select tests.c01_id(n+10), tests.org('A'), tests.c01_id(1), tests.c01_id(42), tests.c01_id(n), n-51,
  'Observação interna DEMONSTRATIVA', tests.uid('admin_a')
from generate_series(52,54) n;

insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by)
values (tests.c01_id(4), tests.org('B'), 'B1', 'Obra B DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_b'));
select tests.login('eng_a');
select is(tests.c01_visible('projects', tests.c01_id(1)), 1, 'Engenheiro lê a própria empresa');
select is(tests.c01_write_count($$ update public.projects set name = name where id = tests.c01_id(1) $$), 1, 'Engenheiro escreve na própria empresa');
select is(tests.c01_visible('projects', tests.c01_id(4)), 0, 'Engenheiro não lê outra empresa');
select is(tests.c01_write_count($$ update public.projects set name = name where id = tests.c01_id(4) $$), 0, 'Engenheiro não atualiza outra empresa');
select throws_ok($$ insert into public.clients (organization_id, name, person_type) values (tests.org('B'), 'DEMONSTRATIVO', 'PF') $$,
  '42501', null, 'Engenheiro não insere em outra empresa');
select tests.login('admin_a');
update public.project_members set archived_at = now() where id = tests.c01_id(31);
select tests.login('col_a');
select is(tests.c01_visible('projects', tests.c01_id(1)), 0, 'Vínculo arquivado retira acesso do colaborador');
select tests.login('admin_a');
update public.project_members set archived_at = null where id = tests.c01_id(31);
select throws_ok($$ select public.set_project_document_publication(tests.c01_id(42), tests.c01_id(64)) $$,
  '42501', null, 'Anexo pendente não pode ser publicado');
select throws_ok($$ select public.set_project_document_publication(tests.c01_id(42), tests.c01_id(61)) $$,
  '42501', null, 'Não se publica a versão de outro documento');
select lives_ok($$ select public.set_project_document_publication(tests.c01_id(42), tests.c01_id(63)) $$, 'Admin publica explicitamente a versão 2');
select tests.login('cli_a');
select is((select array_agg(version_id) from public.list_published_project_documents(tests.org('A'), tests.c01_id(1))),
  array[tests.c01_id(63)], 'Projeção do cliente mostra só a versão 2 publicada');
select is((select count(*)::int from public.list_published_project_documents(tests.org('A'), tests.c01_id(1)) item
  where to_jsonb(item) ?| array['notes', 'created_by', 'author_id', 'sha256_original', 'sha256_stored']),
  0, 'Projeção não inclui observações, autor ou hashes');
select is(tests.c01_visible('documents', tests.c01_id(42)), 0, 'Cliente não lê documento na tabela base');
select is(tests.c01_visible('document_versions', tests.c01_id(63)), 0, 'Cliente não lê notes na tabela base');
select is(tests.c01_visible('attachments', tests.c01_id(53)), 0, 'Cliente não lê hashes na tabela base');
select is(public.can_download_project_pdf(tests.c01_id(53)), true, 'Cliente vinculado pode baixar a versão publicada via Edge');
select is(public.can_download_project_pdf(tests.c01_id(53), true), false, 'Cliente não pode pedir URL assinada de equipe');
select is(public.can_download_project_pdf(tests.c01_id(52)), false, 'Cliente não pode baixar versão interna');
select is(public.can_download_project_pdf(tests.c01_id(54)), false, 'Cliente não pode baixar anexo pendente');
select throws_ok($$ select public.set_project_document_publication(tests.c01_id(42), tests.c01_id(62)) $$,
  '42501', null, 'Cliente não pode trocar a versão publicada');
select tests.login('outsider');
select is((select count(*)::int from public.list_published_project_documents(tests.org('A'), tests.c01_id(1))), 0, 'Cliente de outra obra não lista versões publicadas');
select is(public.can_download_project_pdf(tests.c01_id(53)), false, 'Cliente de outra obra não acessa anexo publicado');
select tests.login('admin_b');
select throws_ok($$ select public.set_project_document_publication(tests.c01_id(42), tests.c01_id(62)) $$,
  '42501', null, 'Admin de outra empresa não troca publicação');
select tests.login('admin_a');
update public.project_clients set archived_at = now() where id = tests.c01_id(21);
select tests.login('cli_a');
select is((select count(*)::int from public.list_published_project_documents(tests.org('A'), tests.c01_id(1))), 0, 'Vínculo de cliente arquivado não lista versão publicada');
select is(public.can_download_project_pdf(tests.c01_id(53)), false, 'Vínculo de cliente arquivado não acessa o anexo');
select tests.login('admin_a');
update public.project_clients set archived_at = null where id = tests.c01_id(21);
select lives_ok($$ select public.set_project_document_publication(tests.c01_id(42)) $$, 'Admin despublica o documento');
select tests.login('cli_a');
select is((select count(*)::int from public.list_published_project_documents(tests.org('A'), tests.c01_id(1))), 0, 'Despublicar corta leitura imediatamente');
select is(public.can_download_project_pdf(tests.c01_id(53)), false, 'Despublicar impede o download imediatamente');
select tests.login('admin_a');
select lives_ok($$ select public.set_project_document_publication(tests.c01_id(41), tests.c01_id(61)) $$, 'Publica o PDF da matriz de suspensão');

select tests.logout();
insert into storage.objects (bucket_id, name)
select 'org-files', storage_key from public.attachments where id = tests.c01_id(51);
update public.organizations set suspended_at = now() where id = tests.org('A');
select tests.login('admin_a');
select tests.c01_matrix('Admin de empresa suspensa');
select is((select count(*)::int from storage.objects where bucket_id = 'org-files'), 0, 'Admin suspenso não lê diretamente do bucket');
select tests.login('cli_a');
select tests.c01_matrix('Cliente vinculado de empresa suspensa');
select is((select count(*)::int from storage.objects where bucket_id = 'org-files'), 0, 'Cliente suspenso não lê diretamente do bucket');
select is(public.can_download_project_pdf(tests.c01_id(51)), false, 'Cliente suspenso não pode baixar pelo servidor');
select tests.login('col_a');
select is(tests.c01_visible('projects', tests.c01_id(1)), 0, 'Colaborador de empresa suspensa não lê obra atribuída');
select tests.logout();
select throws_ok($$ select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1)) $$,
  '42501', 'Obra indisponível para envio', 'A reserva de upload recusa admin de empresa suspensa');
update public.organizations set suspended_at = null where id = tests.org('A');

select tests.login('admin_a');
update public.clients set archived_at = now() where id = tests.c01_id(11);
select is(tests.c01_visible('project_clients', tests.c01_id(21)), 1, 'Arquivar cliente preserva o histórico de vínculos');
select tests.login('cli_a');
select is(public.can_download_project_pdf(tests.c01_id(51)), false, 'Cliente arquivado perde acesso ao PDF publicado');
select tests.login('admin_a');
update public.clients set archived_at = null where id = tests.c01_id(11);
select lives_ok($$ select public.revoke_client_access(tests.org('A'), tests.c01_id(11)) $$, 'Admin revoga acesso do cliente');
select tests.login('cli_a');
select is(public.can_download_project_pdf(tests.c01_id(51)), false, 'Cliente revogado perde acesso imediatamente');

select tests.logout();
insert into auth.users (id, email, aud, role, email_confirmed_at)
values (tests.c01_id(100), 'novo@teste.local', 'authenticated', 'authenticated', now());
insert into public.clients (id, organization_id, name, person_type, email, created_by)
values (tests.c01_id(14), tests.org('A'), 'Novo cliente DEMONSTRATIVO', 'PF', 'novo@teste.local', tests.uid('admin_a')),
       (tests.c01_id(15), tests.org('A'), 'Conta ativa DEMONSTRATIVO', 'PF', 'outsider@teste.local', tests.uid('admin_a'));
create temp table c01_invite (token text);
grant select, insert on c01_invite to authenticated;
select tests.login('admin_a');
update public.organizations set archived_at = now() where id = tests.org('A');
select throws_ok($$ select public.create_client_invitation(tests.org('A'), tests.c01_id(15)) $$,
  '23514', 'Organização arquivada', 'Organização arquivada não pode vincular conta ativa');
select throws_ok($$ select public.create_client_invitation(tests.org('A'), tests.c01_id(14)) $$,
  '23514', 'Organização arquivada', 'Organização arquivada não pode convidar conta nova');
update public.organizations set archived_at = null where id = tests.org('A');
select throws_ok($$ select public.create_client_invitation(tests.org('A'), tests.c01_id(15)) $$,
  '23514', 'A conta já está vinculada a outro cliente desta organização', 'Conta ativa não pode ser vinculada a dois cadastros');
insert into c01_invite select token from public.create_client_invitation(tests.org('A'), tests.c01_id(14));
select tests.logout();
select set_config('request.jwt.claims', jsonb_build_object('sub', tests.c01_id(100), 'role', 'authenticated')::text, true);
set local role authenticated;
select lives_ok($$
  select public.accept_invitation((select token from c01_invite), array(
    select distinct on (kind) id from public.legal_documents
    where kind in ('terms', 'privacy') order by kind, published_at desc
  ), 'Cliente DEMONSTRATIVO')
$$, 'Cliente novo aceita o convite da Fundação');
select tests.login('admin_a');
select is((select profile_id from public.clients where id = tests.c01_id(14)),
  tests.c01_id(100), 'Aceite associa a conta ao cliente convidado');
select tests.logout();

insert into public.technical_responsibilities (
  id, organization_id, project_id, type, number, professional_name, council, uf, activities, registered_on, parent_id, created_by
) values (
  tests.c01_id(73), tests.org('A'), tests.c01_id(1), 'ART', 'DEMONSTRATIVO', 'RT DEMONSTRATIVO', 'CREA', 'SP', '{execution}',
  current_date, tests.c01_id(71), tests.uid('admin_a')
);
select tests.login('admin_a');
select throws_ok($$ update public.technical_responsibilities set parent_id = tests.c01_id(73) where id = tests.c01_id(71) $$,
  '23514', 'O vínculo entre registros principais cria um ciclo', 'Registro principal não pode apontar para seu dependente');
-- A tela envia o id do registro novo (TechnicalResponsibilitiesView.vue): repetir depois de perder a resposta não duplica.
select lives_ok($$ insert into public.technical_responsibilities (id, organization_id, project_id, type, number, professional_name, council, uf, activities, registered_on)
  values (tests.c01_id(74), tests.org('A'), tests.c01_id(1), 'ART', 'DEMONSTRATIVO-74', 'RT DEMONSTRATIVO', 'CREA', 'SP', '{execution}', current_date) $$,
  'Cadastro de responsabilidade técnica aceita o id enviado pela tela');
select throws_ok($$ insert into public.technical_responsibilities (id, organization_id, project_id, type, number, professional_name, council, uf, activities, registered_on)
  values (tests.c01_id(74), tests.org('A'), tests.c01_id(1), 'ART', 'DEMONSTRATIVO-74', 'RT DEMONSTRATIVO', 'CREA', 'SP', '{execution}', current_date) $$,
  '23505', null, 'Repetir o cadastro com o mesmo id é recusado como repetido, sem criar outro registro');
select tests.logout();

create temp table c01_upload as
  select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1)) as id;
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', 'org/' || tests.org('A') || '/project/' || tests.c01_id(1) || '/' || id || '/display', '{"size":10}' from c01_upload;
update public.projects set archived_at = now() where id = tests.c01_id(1);
select throws_ok($$ select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1)) $$,
  '23514', 'Obra arquivada', 'Obra arquivada não aceita nova reserva');
select throws_ok($$
  select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1),
    (select id from c01_upload), 10, repeat('b',64), tests.c01_id(41), null, null, false, null)
$$, '23514', 'Obra arquivada', 'Arquivamento entre reserva e confirmação impede o registro');
update public.projects set archived_at = null, status = 'archived' where id = tests.c01_id(1);
select throws_ok($$ select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1)) $$,
  '23514', 'Obra arquivada', 'Status legado arquivado também impede reserva');
update public.projects set status = 'in_progress' where id = tests.c01_id(1);
update public.organizations set archived_at = now() where id = tests.org('A');
select throws_ok($$ select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1)) $$,
  '23514', 'Organização arquivada', 'Organização arquivada não aceita reserva');
select throws_ok($$
  select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1),
    (select id from c01_upload), 10, repeat('b',64), tests.c01_id(41), null, null, false, null)
$$, '23514', 'Organização arquivada', 'Arquivar organização impede confirmação de reserva anterior');
update public.organizations set archived_at = null where id = tests.org('A');
update public.organizations set suspended_at = now() where id = tests.org('A');
select throws_ok($$
  select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1),
    (select id from c01_upload), 10, repeat('b',64), tests.c01_id(41), null, null, false, null)
$$, '42501', 'Sem permissão para enviar documentos', 'A suspensão entre reserva e confirmação impede o registro');
update public.organizations set suspended_at = null where id = tests.org('A');
select throws_ok($$
  select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1),
    (select id from c01_upload), 10, repeat('b',64), tests.c01_id(41), null, null, false, null, true)
$$, '23514', 'O documento foi publicado. Atualize a tela antes de substituir o PDF', 'Substituição interna não anexa versão a documento publicado');
select lives_ok($$
  select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1),
    (select id from c01_upload), 10, repeat('b',64), tests.c01_id(41), null, null, false, null)
$$, 'Enviar PDF cria uma nova versão interna por padrão');
select is((select array_agg(version order by version) from public.document_versions where document_id = tests.c01_id(41)),
  array[1, 2], 'Nova versão preserva a anterior');
select is((select published_version_id from public.documents where id = tests.c01_id(41)),
  tests.c01_id(61), 'O envio interno preserva a publicação anterior');
create temp table c01_publish as
  select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1)) as id;
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', 'org/' || tests.org('A') || '/project/' || tests.c01_id(1) || '/' || id || '/display', '{"size":10}' from c01_publish;
select lives_ok($$
  select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1),
    (select id from c01_publish), 10, repeat('c',64), null, 'Teste de publicação DEMONSTRATIVO', 'legal', true, null)
$$, 'Envio com publicação explícita cria e publica a primeira versão');
select is((select v.version from public.documents d join public.document_versions v on v.id = d.published_version_id
  where d.title = 'Teste de publicação DEMONSTRATIVO'), 1, 'A publicação explícita aponta para a primeira versão');
create temp table c01_orphan as
  select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1)) as id;
update app.project_pdf_uploads set created_at = now() - interval '8 days'
where id in (select id from c01_upload union all select id from c01_orphan);
create temp table c01_expired as select * from public.expired_project_pdf_uploads();
select is((select has_attachment from c01_expired where id = (select id from c01_upload)), true, 'Limpeza preserva PDF registrado');
select is((select has_attachment from c01_expired where id = (select id from c01_orphan)), false, 'Limpeza encontra objeto órfão');
select is((select count(*)::int from public.expired_project_pdf_uploads()), 0, 'Segunda limpeza não assume reserva em processamento');
select throws_ok($$
  select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01_id(1),
    (select id from c01_orphan), 10, repeat('b',64), tests.c01_id(41), null, null, false, null)
$$, '42501', 'Reserva de envio indisponível', 'Limpeza impede confirmação do órfão');
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select ok(not has_function_privilege(role, signature, 'EXECUTE'), role || ' não executa ' || signature)
from (values ('anon'), ('authenticated')) roles(role)
cross join (values
  ('public.reserve_project_pdf(uuid,uuid,uuid)'),
  ('public.record_project_pdf(uuid,uuid,uuid,uuid,bigint,text,uuid,text,public.document_category,boolean,text,boolean)'),
  ('public.expired_project_pdf_uploads()'),
  ('public.clear_expired_project_pdf_upload(uuid)')
) rpc(signature);
select ok(not has_function_privilege('anon', signature, 'EXECUTE'), 'Anônimo não executa ' || signature)
from (values
  ('public.can_download_project_pdf(uuid,boolean)'),
  ('public.list_published_project_documents(uuid,uuid)'),
  ('public.set_project_document_publication(uuid,uuid)')
) rpc(signature);
select throws_ok(
  format('select public.reserve_project_pdf(%L, tests.org(''A''), tests.c01_id(1))', tests.uid(role)),
  '42501', null, 'Reserva rejeita ' || role
)
from (values ('col_a'), ('outsider'), ('admin_b')) actors(role);
select throws_ok(
  format('select public.record_project_pdf(%L, tests.org(''A''), tests.c01_id(1), tests.c01_id(51), 10, repeat(''a'',64), null, null, null, false, null)', tests.uid(role)),
  '42501', null, 'Confirmação rejeita ' || role
)
from (values ('col_a'), ('outsider'), ('admin_b')) actors(role);

select throws_ok($$ update public.attachments set sha256_stored = repeat('b',64) where id = tests.c01_id(51) $$,
  '42501', 'Anexo imutável', 'Postgres não altera o hash de anexo');
select throws_ok($$ update public.attachments set size_bytes = 11 where id = tests.c01_id(51) $$,
  '42501', 'Anexo imutável', 'Postgres não altera o tamanho de anexo');
select throws_ok($$ update public.attachments set storage_key = 'demonstrativo' where id = tests.c01_id(51) $$,
  '428C9', null, 'Postgres não altera a chave gerada');
select throws_ok($$ delete from public.attachments where id = tests.c01_id(51) $$,
  '42501', 'Anexo imutável', 'Postgres não exclui anexo');
select throws_ok($$ truncate public.document_versions, public.attachments cascade $$,
  '42501', null, 'Postgres não pode truncar anexos junto com dependências');
-- Privilégio só deste teste (desfeito no rollback): prova que o gatilho barra mesmo quem pode atualizar.
grant update on public.attachments to service_role;
set local role service_role;
select throws_ok($$ update public.attachments set sha256_stored = repeat('b',64)
  where id = '10000000-0000-7000-8000-000000000051' $$, '42501', 'Anexo imutável', 'Service role não altera o hash de anexo');
select throws_ok($$ update public.attachments set size_bytes = 11
  where id = '10000000-0000-7000-8000-000000000051' $$, '42501', 'Anexo imutável', 'Service role não altera o tamanho de anexo');
select throws_ok($$ update public.attachments set storage_key = 'demonstrativo'
  where id = '10000000-0000-7000-8000-000000000051' $$, '428C9', null, 'Service role não altera a chave gerada');
reset role;
select throws_ok($$ update public.attachments set upload_status = 'complete', size_bytes = 11 where id = tests.c01_id(54) $$,
  '42501', 'Anexo imutável', 'Confirmação não altera campos do anexo');
select throws_ok($$ update public.attachments set upload_status = 'complete' where id = tests.c01_id(54) $$,
  '23514', 'Arquivo pendente de envio', 'Anexo não conclui sem objeto no Storage');
insert into storage.objects (bucket_id, name)
select 'org-files', storage_key from public.attachments where id = tests.c01_id(54);
select lives_ok($$ update public.attachments set upload_status = 'complete' where id = tests.c01_id(54) $$,
  'Servidor pode concluir anexo pendente');
select is((select uploaded_at is not null from public.attachments where id = tests.c01_id(54)),
  true, 'Servidor carimba a conclusão sem entrada do chamador');

select tests.login('admin_a');
select is(public.save_client(p_new_client => tests.c01_id(901), p_org => tests.org('A'),
  p_name => 'Repetição DEMONSTRATIVA', p_type => 'PF', p_document => '000.456.789-00'),
  tests.c01_id(901), 'Criação usa o identificador do formulário');
select is(public.save_client(p_new_client => tests.c01_id(901), p_org => tests.org('A'),
  p_name => 'Repetição DEMONSTRATIVA', p_type => 'PF', p_document => '000.456.789-00'),
  tests.c01_id(901), 'Repetição confirma o identificador original');
select is((select count(*) from public.clients where organization_id = tests.org('A') and name = 'Repetição DEMONSTRATIVA'),
  1::bigint, 'Repetição não cria um segundo cliente');
select is((select document_number_masked from public.clients where id = tests.c01_id(901)),
  '***.456.789-**', 'Criação com identificador mantém a máscara');
select throws_ok($$ select public.save_client(tests.c01_id(901), tests.org('A'), 'Alterado DEMONSTRATIVO', 'PF') $$,
  '23505', null, 'Repetição divergente não sobrescreve o cliente');
select tests.login('cli_a');
select throws_ok($$ select public.save_client(tests.c01_id(902), tests.org('A'), 'Cliente DEMONSTRATIVO', 'PF') $$,
  '42501', null, 'Cliente do portal não cria cadastro');
select tests.login('admin_b');
select throws_ok($$ select public.save_client(tests.c01_id(901), tests.org('A'), 'Repetição DEMONSTRATIVA', 'PF') $$,
  '42501', null, 'Outra empresa não grava na empresa A');
select throws_ok($$ select public.save_client(tests.c01_id(901), tests.org('B'), 'Repetição DEMONSTRATIVA', 'PF') $$,
  '23505', null, 'Colisão na empresa B não confirma o cadastro da empresa A');
select tests.logout();

select throws_ok($$ update public.attachments set upload_status = 'pending' where id = tests.c01_id(54) $$,
  '42501', 'Anexo imutável', 'Anexo concluído não volta para pendente');
select throws_ok($$ update public.document_versions set notes = 'alterado' where id = tests.c01_id(61) $$,
  '42501', null, 'Versão imutável mesmo para manutenção');
select throws_ok($$ delete from public.document_versions where id = tests.c01_id(61) $$,
  '42501', null, 'Versão não pode ser apagada nem por manutenção');
select * from finish();
rollback;
