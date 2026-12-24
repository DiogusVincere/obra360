-- Documento publicado e arquivado pelo admin: o cliente vinculado perde o acesso (lista e download) e o recupera ao
-- restaurar. O arquivamento é o mesmo update da tela (ProjectDocuments), feito como o admin. Dados DEMONSTRATIVOS.
begin;
select plan(8);
\ir _fixtures.inc

create function tests.t35(p_n int) returns uuid language sql immutable as $$
  select ('35000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.t35(int) to authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values (tests.t35(1), tests.org('A'), 'T35-A1', 'Obra T35 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress',
  tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, email, person_type, profile_id, created_by)
values (tests.t35(2), tests.org('A'), 'Cliente T35 DEMONSTRATIVO', 'cli_a@teste.local', 'PF', tests.uid('cli_a'),
  tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
values (tests.org('A'), tests.t35(1), tests.t35(2), tests.uid('admin_a'));
insert into public.documents (id, organization_id, project_id, title, category, created_by)
values (tests.t35(3), tests.org('A'), tests.t35(1), 'Memorial T35 DEMONSTRATIVO', 'design', tests.uid('admin_a'));
insert into public.attachments (id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by)
values (tests.t35(4), tests.org('A'), tests.t35(1), 'document', 'application/pdf', 200, repeat('f', 64), repeat('f', 64),
  'complete', now(), tests.uid('admin_a'), tests.uid('admin_a'));
insert into public.document_versions (id, organization_id, project_id, document_id, attachment_id, version, created_by)
values (tests.t35(5), tests.org('A'), tests.t35(1), tests.t35(3), tests.t35(4), 1, tests.uid('admin_a'));

select tests.login('admin_a');
select public.set_project_document_publication(tests.t35(3), tests.t35(5));

select tests.login('cli_a');
select is((select count(*)::int from public.portal_list_project_documents(tests.t35(1))), 1,
  '1. Cliente vê o documento publicado');
select ok(public.can_download_project_pdf(tests.t35(4)), '2. Cliente baixa o PDF publicado');

select tests.login('admin_a');
select is((with changed as (update public.documents set archived_at = now()
  where organization_id = tests.org('A') and project_id = tests.t35(1) and id = tests.t35(3) returning id)
  select count(*)::int from changed), 1, '3. Admin arquiva o documento publicado');

select tests.login('cli_a');
select is((select count(*)::int from public.portal_list_project_documents(tests.t35(1))), 0,
  '4. Documento arquivado some do portal do cliente');
select ok(not public.can_download_project_pdf(tests.t35(4)), '5. Cliente não baixa o PDF do documento arquivado');

select tests.login('admin_a');
select is((with changed as (update public.documents set archived_at = null
  where organization_id = tests.org('A') and project_id = tests.t35(1) and id = tests.t35(3) returning id)
  select count(*)::int from changed), 1, '6. Admin restaura o documento');

select tests.login('cli_a');
select is((select count(*)::int from public.portal_list_project_documents(tests.t35(1))), 1,
  '7. Documento restaurado volta ao portal com a mesma versão publicada');
select ok(public.can_download_project_pdf(tests.t35(4)), '8. Cliente volta a baixar o PDF');

select * from finish();
rollback;
