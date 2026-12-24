-- C-01b · Casos de compatibilidade e endurecimento.
begin;
select no_plan();
\ir _fixtures.inc

create function tests.c01b_id(n int) returns uuid language sql immutable as $$
  select ('20000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.c01b_id(int) to authenticated;

insert into public.clients (id, organization_id, name, person_type, email, phone, notes, created_by)
values (tests.c01b_id(11), tests.org('A'), 'Cliente de campo DEMONSTRATIVO', 'PF',
  'campo-demonstrativo@teste.local', '+00 0000-0000', 'Nota privada DEMONSTRATIVA', tests.uid('admin_a')),
  (tests.c01b_id(12), tests.org('A'), 'Outro cliente DEMONSTRATIVO', 'PF', null, null, null, tests.uid('admin_a'));
insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values (tests.c01b_id(1), tests.org('A'), 'C01B-A', 'Obra DEMONSTRATIVA A', 'other', 'administration', 'in_progress', tests.uid('admin_a')),
       (tests.c01b_id(2), tests.org('A'), 'C01B-A2', 'Obra DEMONSTRATIVA A2', 'other', 'lump_sum', 'planning', tests.uid('admin_a')),
       (tests.c01b_id(3), tests.org('B'), 'C01B-B', 'Obra DEMONSTRATIVA B', 'other', 'lump_sum', 'planning', tests.uid('admin_b'));
insert into public.project_clients (id, organization_id, project_id, client_id, created_by)
values (tests.c01b_id(21), tests.org('A'), tests.c01b_id(1), tests.c01b_id(11), tests.uid('admin_a')),
       (tests.c01b_id(22), tests.org('A'), tests.c01b_id(2), tests.c01b_id(12), tests.uid('admin_a'));
insert into public.project_members (id, organization_id, project_id, profile_id, created_by)
values (tests.c01b_id(31), tests.org('A'), tests.c01b_id(1), tests.uid('col_a'), tests.uid('admin_a'));
insert into public.documents (id, organization_id, project_id, category, title, created_by)
values (tests.c01b_id(41), tests.org('A'), tests.c01b_id(1), 'legal', 'Documento DEMONSTRATIVO', tests.uid('admin_a'));
insert into public.technical_responsibilities (id, organization_id, project_id, type, number, professional_name, council, uf, activities, registered_on, created_by)
values (tests.c01b_id(51), tests.org('A'), tests.c01b_id(1), 'ART', 'ART DEMONSTRATIVA', 'RT DEMONSTRATIVO', 'CREA', 'SP', '{execution}', current_date, tests.uid('admin_a'));

select is(
  (select row(public, file_size_limit, allowed_mime_types)::text from storage.buckets where id = 'org-files'),
  -- Módulo 4b acrescentou fotos (JPEG/WebP) ao bucket privado.
  '(f,15728640,"{application/pdf,image/jpeg,image/webp}")', 'Bucket privado mantém limite e tipos permitidos');

select tests.login('col_a');
select is((select count(*)::int from public.clients where id = tests.c01b_id(11)), 0, 'Colaborador não lê a tabela base');
select is((select count(notes)::int from public.clients where id = tests.c01b_id(11)), 0, 'Colaborador não lê observações');
select is((select array_agg(id) from public.list_c01_client_contacts(tests.org('A'))),
  array[tests.c01b_id(11)], 'Projeção só retorna cliente de obra atribuída');
select is((select row(name, email, phone)::text from public.list_c01_client_contacts(tests.org('A'), tests.c01b_id(1))),
  '("Cliente de campo DEMONSTRATIVO",campo-demonstrativo@teste.local,"+00 0000-0000")', 'Contato traz nome, e-mail e telefone');
select is((select count(*)::int from public.list_c01_client_contacts(tests.org('A')) c
  where to_jsonb(c) - array['id','name','email','phone'] <> '{}'::jsonb), 0, 'Contato não traz campos internos');
select is((select count(*)::int from public.list_c01_client_contacts(tests.org('A'), tests.c01b_id(2))), 0, 'Colaborador não consulta outra obra');
select is((select count(*)::int from public.list_c01_client_contacts(tests.org('B'))), 0, 'Colaborador não consulta outra empresa');
select throws_ok($$ select public.check_c01_pdf_upload(tests.org('A'), tests.c01b_id(1)) $$,
  '42501', null, 'Colaborador não acessa o preflight do upload');

select tests.login('admin_a');
select is((select notes from public.clients where id = tests.c01b_id(11)), 'Nota privada DEMONSTRATIVA', 'Admin mantém acesso às observações');
select throws_ok($$ update public.projects set client_visibility = '{"costs":true}' where id = tests.c01b_id(1) $$,
  '23514', null, 'Visibilidade exige todas as chaves');
select throws_ok($$ update public.projects set client_visibility = '{"costs":true,"invoices":false,"extra":true}' where id = tests.c01b_id(1) $$,
  '23514', null, 'Visibilidade rejeita chave extra');
select throws_ok($$ update public.projects set client_visibility = '{"costs":"false","invoices":true}' where id = tests.c01b_id(1) $$,
  '23514', null, 'Visibilidade rejeita string em vez de booleano');
select throws_ok($$ update public.projects set client_visibility = '{"costs":true,"invoices":null}' where id = tests.c01b_id(1) $$,
  '23514', null, 'Visibilidade rejeita valor nulo');
select lives_ok($$ update public.projects set client_visibility = '{"costs":false,"invoices":true}' where id = tests.c01b_id(1) $$,
  'Visibilidade aceita opções booleanas completas');

select throws_ok($$ insert into public.project_members (organization_id, project_id, profile_id)
  values (tests.org('A'), tests.c01b_id(1), tests.uid('eng_a')) $$,
  '23514', 'A obra só aceita vínculo com colaborador ativo', 'Engenheiro não entra na atribuição de colaborador');
select throws_ok($$ insert into public.project_members (organization_id, project_id, profile_id)
  values (tests.org('A'), tests.c01b_id(1), tests.uid('cli_a')) $$,
  '23514', 'A obra só aceita vínculo com colaborador ativo', 'Cliente não entra na atribuição de colaborador');
select throws_ok($$ insert into public.project_members (organization_id, project_id, profile_id)
  values (tests.org('A'), tests.c01b_id(1), tests.uid('admin_b')) $$,
  '23514', 'A obra só aceita vínculo com colaborador ativo', 'Pessoa de outra empresa não entra na atribuição');
update public.organization_members set status = 'suspended' where organization_id = tests.org('A') and profile_id = tests.uid('col_a');
select throws_ok($$ insert into public.project_members (organization_id, project_id, profile_id)
  values (tests.org('A'), tests.c01b_id(2), tests.uid('col_a')) $$,
  '23514', 'A obra só aceita vínculo com colaborador ativo', 'Colaborador suspenso não recebe vínculo novo');
select lives_ok($$ update public.project_members set archived_at = now() where id = tests.c01b_id(31) $$,
  'É possível arquivar vínculo histórico de colaborador suspenso');
select throws_ok($$ update public.project_members set archived_at = null where id = tests.c01b_id(31) $$,
  '23514', 'A obra só aceita vínculo com colaborador ativo', 'Vínculo de colaborador suspenso não reativa');
update public.organization_members set status = 'active' where organization_id = tests.org('A') and profile_id = tests.uid('col_a');
select lives_ok($$ update public.project_members set archived_at = null where id = tests.c01b_id(31) $$,
  'Vínculo pode voltar quando colaborador estiver ativo');

create temporary table invitations_c01b (id uuid);
grant select, insert on invitations_c01b to authenticated;
insert into invitations_c01b select invitation_id from public.create_invitation(tests.org('A'), 'CONVITE-DEMONSTRATIVO@teste.local', 'client');
insert into invitations_c01b select invitation_id from public.create_invitation(tests.org('A'), ' convite-demonstrativo@teste.local ', 'client');
select is((select count(*)::int from public.invitations where id in (select id from invitations_c01b) and revoked_at is null), 1,
  'Convites do mesmo e-mail normalizado deixam um único token ativo');
select is((select count(*)::int from public.audit_logs where table_name = 'invitations'
  and row_id in (select id::text from invitations_c01b)), 3, 'Auditoria registra criação e revogação');
select is((select count(*)::int from public.audit_logs where table_name = 'invitations'
  and row_id in (select id::text from invitations_c01b)
  and (old_data ?| array['email', 'token_hash'] or new_data ?| array['email', 'token_hash'])), 0,
  'E-mail e hash do token ficam fora da auditoria');

select tests.logout();
create function tests.c01b_archived_writes(p_message text) returns setof text language plpgsql as $$
begin
  return query select throws_ok(insert_sql, '42501', p_message, p_message || ': INSERT em ' || target)
  from (values
    ('project_clients', 'insert into public.project_clients (organization_id, project_id, client_id) values (tests.org(''A''), tests.c01b_id(1), tests.c01b_id(12))'),
    ('project_members', 'insert into public.project_members (organization_id, project_id, profile_id) values (tests.org(''A''), tests.c01b_id(1), tests.uid(''col_a''))'),
    ('documents', 'insert into public.documents (organization_id, project_id, category, title) values (tests.org(''A''), tests.c01b_id(1), ''legal'', ''DEMONSTRATIVO'')'),
    ('technical_responsibilities', 'insert into public.technical_responsibilities (organization_id, project_id, type, number, professional_name, council, uf, activities, registered_on) values (tests.org(''A''), tests.c01b_id(1), ''ART'', ''DEMONSTRATIVO'', ''RT DEMONSTRATIVO'', ''CREA'', ''SP'', ''{execution}'', current_date)')
  ) proposed(target, insert_sql);
  return query select throws_ok(update_sql, '42501', p_message, p_message || ': UPDATE em ' || target)
  from (values
    ('project_clients', 'update public.project_clients set can_acknowledge = true where id = tests.c01b_id(21)'),
    ('project_members', 'update public.project_members set can_publish = true where id = tests.c01b_id(31)'),
    ('documents', 'update public.documents set title = ''DEMONSTRATIVO'' where id = tests.c01b_id(41)'),
    ('technical_responsibilities', 'update public.technical_responsibilities set number = ''DEMONSTRATIVO'' where id = tests.c01b_id(51)')
  ) proposed(target, update_sql);
end;
$$;
grant execute on function tests.c01b_archived_writes(text) to authenticated;

select tests.login('admin_a');
update public.projects set archived_at = now() where id = tests.c01b_id(1);
select tests.c01b_archived_writes('Obra arquivada ou indisponível');
select throws_ok($$ select public.check_c01_pdf_upload(tests.org('A'), tests.c01b_id(1)) $$,
  '23514', 'Obra arquivada', 'Preflight recusa obra arquivada');
select throws_ok($$ select public.set_project_document_publication(tests.c01b_id(41)) $$,
  '42501', 'Obra arquivada ou indisponível', 'RPC de publicação também respeita arquivamento');
update public.projects set name = 'ALTERADA DEMONSTRATIVA', archived_at = null where id = tests.c01b_id(1);
select is((select name from public.projects where id = tests.c01b_id(1)), 'Obra DEMONSTRATIVA A', 'REST não edita nem restaura obra arquivada');
select tests.login('admin_b');
select throws_ok($$ select public.restore_c01_project(tests.org('A'), tests.c01b_id(1)) $$,
  '42501', null, 'Admin de outra empresa não restaura obra');
select tests.login('admin_a');
select lives_ok($$ select public.restore_c01_project(tests.org('A'), tests.c01b_id(1)) $$, 'Gestor restaura via RPC dedicada');
select is((select status::text from public.projects where id = tests.c01b_id(1)), 'in_progress', 'Restauração mantém a situação anterior');
update public.projects set status = 'archived' where id = tests.c01b_id(2);
select public.restore_c01_project(tests.org('A'), tests.c01b_id(2));
select is((select status::text from public.projects where id = tests.c01b_id(2)), 'planning', 'Restauração de status legado volta para planejamento');

update public.organizations set archived_at = now() where id = tests.org('A');
select tests.c01b_archived_writes('Organização arquivada ou indisponível');
select throws_ok($$ insert into public.clients (organization_id, name, person_type) values (tests.org('A'), 'DEMONSTRATIVO', 'PF') $$,
  '42501', 'Organização arquivada ou indisponível', 'Empresa arquivada não recebe cliente via REST');
select throws_ok($$ update public.clients set name = 'DEMONSTRATIVO' where id = tests.c01b_id(11) $$,
  '42501', 'Organização arquivada ou indisponível', 'Empresa arquivada bloqueia edição de cliente');
select throws_ok($$ insert into public.projects (organization_id, code, name, type, contract_mode)
  values (tests.org('A'), 'C01B-NEW', 'DEMONSTRATIVO', 'other', 'lump_sum') $$,
  '42501', 'Organização arquivada ou indisponível', 'Empresa arquivada não recebe obra via REST');
select throws_ok($$ update public.projects set name = 'DEMONSTRATIVO' where id = tests.c01b_id(1) $$,
  '42501', 'Organização arquivada ou indisponível', 'Empresa arquivada bloqueia edição de obra ativa');
select throws_ok($$ select public.save_client(tests.org('A'), 'DEMONSTRATIVO', 'PF') $$,
  '42501', 'Organização arquivada ou indisponível', 'RPC de cliente também respeita arquivo da empresa');
update public.organizations set archived_at = null where id = tests.org('A');

select tests.logout();
create temp table c01b_pdf as select public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01b_id(1)) as id;
insert into storage.objects(bucket_id, name, metadata)
select 'org-files', 'org/' || tests.org('A') || '/project/' || tests.c01b_id(1) || '/' || id || '/display', '{"size":11}' from c01b_pdf;
select throws_ok($$
  select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01b_id(1),
    (select id from c01b_pdf), 10, repeat('a',64), tests.c01b_id(41), null, null, false, null)
$$, '23514', 'Tamanho do PDF difere do objeto armazenado', 'Servidor rejeita tamanho divergente');
select is((select count(*)::int from public.attachments where id = (select id from c01b_pdf)), 0, 'Tamanho divergente não cria anexo');
update storage.objects set metadata = '{"size":10}' where bucket_id = 'org-files' and name like '%/' || (select id from c01b_pdf) || '/display';
select lives_ok($$
  select public.record_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01b_id(1),
    (select id from c01b_pdf), 10, repeat('a',64), tests.c01b_id(41), null, null, false, null)
$$, 'Servidor registra PDF de tamanho conferido');

-- Id do pedido gerado na tela (20270103000100): o reenvio é reconhecido pelo id, não pelo conteúdo.
create function tests.c01b_pdf_slot() returns uuid language plpgsql as $f$
declare v uuid := public.reserve_project_pdf(tests.uid('admin_a'), tests.org('A'), tests.c01b_id(1));
begin
  insert into storage.objects(bucket_id, name, metadata)
  values ('org-files', 'org/' || tests.org('A') || '/project/' || tests.c01b_id(1) || '/' || v || '/display', '{"size":10}');
  return v;
end;
$f$;
create function tests.c01b_send(p_request uuid, p_visible boolean) returns uuid language sql as $f$
  select public.record_project_pdf_request(p_request, tests.uid('admin_a'), tests.org('A'), tests.c01b_id(1),
    tests.c01b_pdf_slot(), 10, repeat('b',64), null, 'Projeto DEMONSTRATIVO', 'other', p_visible, 'mesmas observações');
$f$;
create temp table c01b_req as select tests.c01b_send(tests.c01b_id(51), false) as a, tests.c01b_send(tests.c01b_id(52), false) as b;
select ok((select a <> b from c01b_req) and (select count(distinct v.document_id) = 2 from public.document_versions v
  where v.id in ((select a from c01b_req), (select b from c01b_req))),
  'Novo documento igual a um já existente, em outro pedido, cria outro documento');
create temp table c01b_pub as select tests.c01b_send(tests.c01b_id(53), true) as v;
-- A tabela temporária é do dono do teste: o id vai por set_config para a linha que roda como admin_a.
select set_config('tests.c01b_pub_doc', (select document_id::text from public.document_versions where id = (select v from c01b_pub)), true);
select tests.login('admin_a');
select public.set_project_document_publication(current_setting('tests.c01b_pub_doc')::uuid);
select tests.logout();
select set_config('tests.c01b_docs', (select count(*)::text from public.documents where organization_id = tests.org('A')), true);
select is(tests.c01b_send(tests.c01b_id(53), true), (select v from c01b_pub),
  'Reenvio do mesmo pedido depois de despublicado devolve a versão já gravada');
select ok((select count(*)::text from public.documents where organization_id = tests.org('A')) = current_setting('tests.c01b_docs')
  and not (select visible_to_client from public.documents d join public.document_versions v on v.document_id = d.id
    where v.id = (select v from c01b_pub)),
  'Reenvio não cria documento nem publica de novo o PDF retirado');
select is(public.project_pdf_request_version(tests.uid('admin_a'), tests.org('A'), tests.c01b_id(99), tests.c01b_id(53), repeat('b',64)), null,
  'Mesmo id de pedido em outra obra não devolve a versão da primeira');
select throws_ok($$ select public.record_project_pdf_request(tests.c01b_id(53), tests.uid('admin_a'), tests.org('A'), tests.c01b_id(1),
    tests.c01b_pdf_slot(), 10, repeat('c',64), null, 'Projeto DEMONSTRATIVO', 'other', true, 'mesmas observações') $$,
  '23514', 'O arquivo mudou depois do primeiro envio. Escolha o arquivo de novo e envie.',
  'Mesmo id com arquivo diferente é recusado, em vez de devolver a versão antiga');
select throws_ok($$ select public.project_pdf_request_version(tests.uid('admin_a'), tests.org('A'), tests.c01b_id(1), tests.c01b_id(53),
    repeat('c',64)) $$, '23514', null, 'Conferência antes do envio também recusa arquivo diferente');
select ok(not has_function_privilege('authenticated', 'public.record_project_pdf_request(uuid, uuid, uuid, uuid, uuid, bigint, text, uuid, text, public.document_category, boolean, text, boolean)', 'execute')
  and not has_function_privilege('authenticated', 'public.project_pdf_request_version(uuid, uuid, uuid, uuid, text)', 'execute'),
  'Gravação por pedido só pelo servidor');

select set_config('request.jwt.claim.sub', '', true);
select tests.login('admin_a');
select is((select count(*)::int from storage.objects where bucket_id = 'org-files'), 0, 'Admin ativo não lê o bucket diretamente');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('org-files', 'DEMONSTRATIVO') $$,
  '42501', null, 'Admin ativo não escreve no bucket diretamente');
select tests.login_anon();
select is((select count(*)::int from storage.objects where bucket_id = 'org-files'), 0, 'Anônimo não lê o bucket diretamente');
select tests.logout();

-- Contatos: cliente arquivado com vínculo ativo some para quem não gerencia obras.
select tests.login('admin_a');
update public.clients set archived_at = now() where id = tests.c01b_id(11);
select is((select count(*)::int from public.list_c01_client_contacts(tests.org('A'), null, true) where id = tests.c01b_id(11)), 1,
  'Gestor consulta cliente arquivado');
select tests.login('col_a');
select is((select count(*)::int from public.list_c01_client_contacts(tests.org('A'), tests.c01b_id(1))), 0,
  'Colaborador não vê cliente arquivado mesmo com vínculo ativo');
select is((select count(*)::int from public.list_c01_client_contacts(tests.org('A'), null, true)), 0,
  'Colaborador não consulta arquivados com p_archived');
select is((select count(*)::int from public.list_c01_client_contacts(tests.org('A'), null, true) where id = tests.c01b_id(12)), 0,
  'p_archived ignorado não devolve cliente fora das obras do colaborador');

-- LGPD: revogar acesso funciona com obra ou empresa arquivada.
select is((select count(*)::int from public.projects where id = tests.c01b_id(1)), 1, 'Colaborador vinculado lê a obra');
select tests.login('admin_a');
update public.project_members set can_publish = true, can_update_services = true where id = tests.c01b_id(31);
update public.project_clients set can_acknowledge = true where id = tests.c01b_id(21);
update public.projects set archived_at = now() where id = tests.c01b_id(1);
select lives_ok($$ update public.project_members set can_publish = false where id = tests.c01b_id(31) $$,
  'Obra arquivada: retira permissão de publicar do colaborador');
select throws_ok($$ update public.project_members set can_publish = true where id = tests.c01b_id(31) $$,
  '42501', 'Obra arquivada ou indisponível', 'Obra arquivada: não devolve permissão');
select throws_ok($$ update public.project_members set can_update_services = false, profile_id = tests.uid('col_a') where id = tests.c01b_id(31) $$,
  '42501', null, 'Revogação não aceita outras colunas');
select lives_ok($$ update public.project_clients set can_acknowledge = false, archived_at = now() where id = tests.c01b_id(21) $$,
  'Obra arquivada: arquiva o vínculo do cliente');
update public.organizations set archived_at = now() where id = tests.org('A');
select lives_ok($$ update public.project_members set can_update_services = false where id = tests.c01b_id(31) $$,
  'Empresa arquivada: retira permissão de atualizar serviços');
select lives_ok($$ update public.project_members set archived_at = now() where id = tests.c01b_id(31) $$,
  'Empresa e obra arquivadas: arquiva o vínculo do colaborador');
select throws_ok($$ update public.project_members set archived_at = null where id = tests.c01b_id(31) $$,
  '42501', 'Organização arquivada ou indisponível', 'Arquivamento não reativa vínculo');
update public.organizations set archived_at = null where id = tests.org('A');
select public.restore_c01_project(tests.org('A'), tests.c01b_id(1));
select tests.login('col_a');
select is((select count(*)::int from public.projects where id = tests.c01b_id(1)), 0, 'Colaborador deixa de ler a obra, mesmo reativada, após a revogação');
select is((select count(*)::int from public.project_members where id = tests.c01b_id(31)), 0, 'Colaborador deixa de ler o vínculo');

select tests.logout();
select * from finish();
rollback;
