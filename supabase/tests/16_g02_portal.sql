-- Brief G-02 (Fase B) — Isolamento e regras do Portal do Cliente (US-18, US-19, US-20).
begin;
select plan(70);
\ir _fixtures.inc

-- Segundo cliente na Org A (Cliente A2, vinculado somente à Obra A2).
insert into auth.users (id, email, aud, role, email_confirmed_at)
values ('00000000-0000-7000-8000-0000000000d2', 'cli_a2@teste.local', 'authenticated', 'authenticated', now());

insert into public.organization_members (organization_id, profile_id, role, created_by)
values (tests.org('A'), '00000000-0000-7000-8000-0000000000d2', 'client', tests.uid('admin_a'));

update public.organizations set brand_color = '#1B4332' where id = tests.org('A');
update public.profiles set full_name = 'Eng. Responsável DEMONSTRATIVO' where id = tests.uid('eng_a');

create function tests.g02_id(p_n int) returns uuid language sql immutable as $$
  select ('20000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.g02_id(int) to anon, authenticated;

-- Obras DEMONSTRATIVAS na Org A: A1 (ativa, cliente A1), A2 (ativa, cliente A2), A3 (arquivada, cliente A1).
insert into public.projects (
  id, organization_id, code, name, description, type, contract_mode, status,
  address, planned_start, planned_end, archived_at, created_by
) values
  (tests.g02_id(1), tests.org('A'), 'G02-A1', 'Obra A1 DEMONSTRATIVO', 'Descrição pública DEMONSTRATIVO',
   'residential_new', 'lump_sum', 'in_progress', '{"text":"Jardim Europa · Campinas/SP"}'::jsonb,
   date '2026-08-10', date '2027-07-20', null, tests.uid('admin_a')),
  (tests.g02_id(2), tests.org('A'), 'G02-A2', 'Obra A2 DEMONSTRATIVO', 'Obra de outro cliente DEMONSTRATIVO',
   'renovation', 'administration', 'in_progress', '{"text":"Cambuí · Campinas/SP"}'::jsonb,
   date '2026-09-01', date '2027-02-01', null, tests.uid('admin_a')),
  (tests.g02_id(3), tests.org('A'), 'G02-A3', 'Obra A3 Arquivada DEMONSTRATIVO', null,
   'other', 'lump_sum', 'planning', '{}'::jsonb,
   null, null, now(), tests.uid('admin_a'));

insert into public.clients (id, organization_id, name, email, person_type, profile_id, created_by) values
  (tests.g02_id(11), tests.org('A'), 'Cliente A1 DEMONSTRATIVO', 'cli_a@teste.local', 'PF', tests.uid('cli_a'), tests.uid('admin_a')),
  (tests.g02_id(12), tests.org('A'), 'Cliente A2 DEMONSTRATIVO', 'cli_a2@teste.local', 'PF', '00000000-0000-7000-8000-0000000000d2', tests.uid('admin_a'));

insert into public.project_clients (id, organization_id, project_id, client_id, created_by) values
  (tests.g02_id(21), tests.org('A'), tests.g02_id(1), tests.g02_id(11), tests.uid('admin_a')),
  (tests.g02_id(22), tests.org('A'), tests.g02_id(2), tests.g02_id(12), tests.uid('admin_a')),
  (tests.g02_id(23), tests.org('A'), tests.g02_id(3), tests.g02_id(11), tests.uid('admin_a'));

-- Responsabilidade técnica ativa em A1.
insert into public.technical_responsibilities (
  id, organization_id, project_id, type, number, professional_name, council, uf, activities, registered_on, status, created_by
) values (
  tests.g02_id(31), tests.org('A'), tests.g02_id(1), 'ART', '000000-DEMO', 'Eng. Responsável DEMONSTRATIVO',
  'CREA', 'SP', '{execution}', date '2026-08-05', 'active', tests.uid('admin_a')
);

-- EAP da Obra A1: grupo visível (2 serviços visíveis + 1 interno + 1 cancelado) e grupo oculto.
insert into public.wbs_nodes (
  id, organization_id, project_id, parent_id, kind, position, name, weight, active,
  measurement_method, requires_inspection, is_hidden_work, visible_to_client, created_by
) values
  (tests.g02_id(100), tests.org('A'), tests.g02_id(1), null, 'group', 1, 'Infraestrutura DEMONSTRATIVO', 1, true,
   null, null, null, true, tests.uid('admin_a')),
  (tests.g02_id(101), tests.org('A'), tests.g02_id(1), tests.g02_id(100), 'service', 1, 'Estacas ocultas DEMONSTRATIVO', 1, true,
   'percent', false, true, true, tests.uid('admin_a')),
  (tests.g02_id(102), tests.org('A'), tests.g02_id(1), tests.g02_id(100), 'service', 2, 'Alvenaria visível DEMONSTRATIVO', 1, true,
   'percent', false, false, true, tests.uid('admin_a')),
  (tests.g02_id(103), tests.org('A'), tests.g02_id(1), tests.g02_id(100), 'service', 3, 'Serviço interno secreto DEMONSTRATIVO', 1, true,
   'percent', false, false, false, tests.uid('admin_a')),
  (tests.g02_id(104), tests.org('A'), tests.g02_id(1), tests.g02_id(100), 'service', 4, 'Serviço cancelado DEMONSTRATIVO', 1, true,
   'percent', false, false, true, tests.uid('admin_a')),
  (tests.g02_id(105), tests.org('A'), tests.g02_id(1), null, 'group', 2, 'Grupo oculto DEMONSTRATIVO', 1, true,
   null, null, null, false, tests.uid('admin_a')),
  -- Serviço visível em A2 (para testar isolamento de fotos de A2)
  (tests.g02_id(201), tests.org('A'), tests.g02_id(2), null, 'service', 1, 'Serviço A2 DEMONSTRATIVO', 1, true,
   'percent', false, true, true, tests.uid('admin_a'));

-- Progresso inicial em A1 como eng_a: 101=100% (concluído), 102=50%, 103=0% (interno), 104=cancelado => físico=50%.
select tests.login('eng_a');
select public.update_service_progress(tests.g02_id(101), 100);
select public.change_service_status(tests.g02_id(101), 'finished');
select public.update_service_progress(tests.g02_id(102), 50);
select public.change_service_status(tests.g02_id(104), 'cancelled', 'Cancelado em teste DEMONSTRATIVO');

-- Snapshot 1 publicado (físico = 50% = (100+50+0)/3).
create temp table g02_snaps (s1 uuid, s2 uuid);
insert into g02_snaps (s1) values (public.take_progress_snapshot(tests.g02_id(1), 'manual'));
select public.publish_progress_snapshot((select s1 from g02_snaps));

-- Depois de publicar Snapshot 1, engenheiro avança serviço 102 para 100% e tira Snapshot 2 NÃO publicado (físico ~ 66.7%).
select public.update_service_progress(tests.g02_id(102), 100);
update g02_snaps set s2 = public.take_progress_snapshot(tests.g02_id(1), 'manual');

-- Fotos DEMONSTRATIVAS (como postgres, respeitando todos os CHECKs de attachments e attachment_links).
select tests.logout();
insert into public.attachments (
  id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by,
  thumb_key, original_key, width, height, captured_at, description, location_text,
  is_hidden_work, visible_to_client, thumb_size_bytes, original_size_bytes
) values
  -- 301: visível + serviço oculto + serviço visível (101)
  (tests.g02_id(301), tests.org('A'), tests.g02_id(1), 'photo', 'image/jpeg', 12000, repeat('1', 64), repeat('2', 64),
   'complete', now() - interval '2 hours', tests.uid('eng_a'), tests.uid('eng_a'),
   'org/' || tests.org('A') || '/project/' || tests.g02_id(1) || '/' || tests.g02_id(301) || '/thumb',
   'org/' || tests.org('A') || '/project/' || tests.g02_id(1) || '/' || tests.g02_id(301) || '/original',
   1200, 900, now() - interval '3 hours', 'Ferragem das estacas DEMONSTRATIVO', 'Fundação · Eixo A',
   true, true, 4000, 25000),
  -- 302: visível + comum + serviço visível (102)
  (tests.g02_id(302), tests.org('A'), tests.g02_id(1), 'photo', 'image/jpeg', 11000, repeat('3', 64), repeat('4', 64),
   'complete', now() - interval '1 hour', tests.uid('eng_a'), tests.uid('eng_a'),
   'org/' || tests.org('A') || '/project/' || tests.g02_id(1) || '/' || tests.g02_id(302) || '/thumb',
   null, 1200, 900, now() - interval '1 hour', 'Alvenaria térreo DEMONSTRATIVO', 'Térreo · Sala',
   false, true, 3500, null),
  -- 303: NÃO visível ao cliente + serviço visível (102)
  (tests.g02_id(303), tests.org('A'), tests.g02_id(1), 'photo', 'image/jpeg', 10000, repeat('5', 64), repeat('6', 64),
   'complete', now(), tests.uid('eng_a'), tests.uid('eng_a'),
   'org/' || tests.org('A') || '/project/' || tests.g02_id(1) || '/' || tests.g02_id(303) || '/thumb',
   null, 1200, 900, now(), 'Foto interna não publicada DEMONSTRATIVO', 'Interno',
   false, false, 3000, null),
  -- 304: marcada visível mas ligada a serviço INTERNO (103) -> não pode aparecer
  (tests.g02_id(304), tests.org('A'), tests.g02_id(1), 'photo', 'image/jpeg', 10000, repeat('7', 64), repeat('8', 64),
   'complete', now(), tests.uid('eng_a'), tests.uid('eng_a'),
   'org/' || tests.org('A') || '/project/' || tests.g02_id(1) || '/' || tests.g02_id(304) || '/thumb',
   null, 1200, 900, now(), 'Foto em serviço oculto da EAP DEMONSTRATIVO', 'Interno',
   false, true, 3000, null),
  -- 305: foto visível da Obra A2
  (tests.g02_id(305), tests.org('A'), tests.g02_id(2), 'photo', 'image/jpeg', 10000, repeat('9', 64), repeat('a', 64),
   'complete', now(), tests.uid('eng_a'), tests.uid('eng_a'),
   'org/' || tests.org('A') || '/project/' || tests.g02_id(2) || '/' || tests.g02_id(305) || '/thumb',
   null, 1200, 900, now(), 'Foto da obra A2 DEMONSTRATIVO', 'A2',
   false, true, 3000, null);

insert into public.attachment_links (organization_id, project_id, attachment_id, target_type, target_id, created_by) values
  (tests.org('A'), tests.g02_id(1), tests.g02_id(301), 'wbs_node', tests.g02_id(101), tests.uid('eng_a')),
  (tests.org('A'), tests.g02_id(1), tests.g02_id(302), 'wbs_node', tests.g02_id(102), tests.uid('eng_a')),
  (tests.org('A'), tests.g02_id(1), tests.g02_id(303), 'wbs_node', tests.g02_id(102), tests.uid('eng_a')),
  (tests.org('A'), tests.g02_id(1), tests.g02_id(304), 'wbs_node', tests.g02_id(103), tests.uid('eng_a')),
  (tests.org('A'), tests.g02_id(2), tests.g02_id(305), 'wbs_node', tests.g02_id(201), tests.uid('eng_a'));

-- Atualizações da linha do tempo (project_updates).
insert into public.project_updates (
  id, organization_id, project_id, type, title, body, published_at, author_id, wbs_node_id, archived_at, created_by
) values
  -- 401: publicada mais recente em A1 (ligada a serviço visível 101)
  (tests.g02_id(401), tests.org('A'), tests.g02_id(1), 'validation', 'Estacas conferidas DEMONSTRATIVO',
   'Conferência técnica concluída.', now() - interval '30 minutes', tests.uid('eng_a'), tests.g02_id(101), null, tests.uid('eng_a')),
  -- 402: publicada mais antiga em A1 (ligada a serviço INTERNO 103 -> vínculo deve sair nulo ao cliente)
  (tests.g02_id(402), tests.org('A'), tests.g02_id(1), 'progress', 'Avanço publicado DEMONSTRATIVO',
   'Atualização de progresso.', now() - interval '2 hours', tests.uid('eng_a'), tests.g02_id(103), null, tests.uid('eng_a')),
  -- 403: rascunho em A1 (published_at null)
  (tests.g02_id(403), tests.org('A'), tests.g02_id(1), 'progress', 'Rascunho interno DEMONSTRATIVO',
   'Não deve aparecer.', null, tests.uid('eng_a'), null, null, tests.uid('eng_a')),
  -- 404: agendada no futuro em A1
  (tests.g02_id(404), tests.org('A'), tests.g02_id(1), 'schedule', 'Post futuro DEMONSTRATIVO',
   'Ainda não publicado.', now() + interval '1 day', tests.uid('eng_a'), null, null, tests.uid('eng_a')),
  -- 405: arquivada em A1
  (tests.g02_id(405), tests.org('A'), tests.g02_id(1), 'issue', 'Post arquivado DEMONSTRATIVO',
   'Removido.', now() - interval '3 hours', tests.uid('eng_a'), null, now(), tests.uid('eng_a')),
  -- 406: publicada em A2
  (tests.g02_id(406), tests.org('A'), tests.g02_id(2), 'progress', 'Atualização A2 DEMONSTRATIVO',
   'Só do cliente A2.', now() - interval '1 hour', tests.uid('eng_a'), null, null, tests.uid('eng_a'));

-- Documentos em A1 (1 publicado, 1 interno) e em A2 (1 publicado).
insert into public.documents (id, organization_id, project_id, title, category, created_by) values
  (tests.g02_id(501), tests.org('A'), tests.g02_id(1), 'ART Execução Publicada DEMONSTRATIVO', 'technical_responsibility', tests.uid('admin_a')),
  (tests.g02_id(502), tests.org('A'), tests.g02_id(1), 'Documento Interno DEMONSTRATIVO', 'legal', tests.uid('admin_a')),
  (tests.g02_id(503), tests.org('A'), tests.g02_id(2), 'Documento A2 Publicado DEMONSTRATIVO', 'design', tests.uid('admin_a'));

insert into public.attachments (
  id, organization_id, project_id, kind, mime, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by
) values
  (tests.g02_id(511), tests.org('A'), tests.g02_id(1), 'document', 'application/pdf', 200, repeat('c', 64), repeat('c', 64), 'complete', now(), tests.uid('admin_a'), tests.uid('admin_a')),
  (tests.g02_id(512), tests.org('A'), tests.g02_id(1), 'document', 'application/pdf', 200, repeat('d', 64), repeat('d', 64), 'complete', now(), tests.uid('admin_a'), tests.uid('admin_a')),
  (tests.g02_id(513), tests.org('A'), tests.g02_id(2), 'document', 'application/pdf', 200, repeat('e', 64), repeat('e', 64), 'complete', now(), tests.uid('admin_a'), tests.uid('admin_a'));

insert into public.document_versions (id, organization_id, project_id, document_id, attachment_id, version, created_by) values
  (tests.g02_id(521), tests.org('A'), tests.g02_id(1), tests.g02_id(501), tests.g02_id(511), 1, tests.uid('admin_a')),
  (tests.g02_id(522), tests.org('A'), tests.g02_id(1), tests.g02_id(502), tests.g02_id(512), 1, tests.uid('admin_a')),
  (tests.g02_id(523), tests.org('A'), tests.g02_id(2), tests.g02_id(503), tests.g02_id(513), 1, tests.uid('admin_a'));

select tests.login('admin_a');
select public.set_project_document_publication(tests.g02_id(501), tests.g02_id(521));
select public.set_project_document_publication(tests.g02_id(503), tests.g02_id(523));

-- ===============================================================================================================
-- 1. Cliente A1 (cli_a): vê somente Obra A1 e itens publicados/visíveis
-- ===============================================================================================================
select tests.login('cli_a');

-- [1..6] portal_list_projects
select is((select count(*)::int from public.portal_list_projects()), 1,
  '1. Cliente A1 vê apenas 1 obra (exclui A2 de outro cliente e A3 arquivada)');
select is((select project_id from public.portal_list_projects()), tests.g02_id(1),
  '2. Obra retornada para Cliente A1 é A1');
select is((select organization_brand_color from public.portal_list_projects()), '#1B4332',
  '3. Lista de obras retorna brand_color da empresa');
select is((select round(published_physical, 2) from public.portal_list_projects()), 50.00,
  '4. Lista de obras retorna progresso do último snapshot publicado (50%), nunca cálculo ao vivo');
select is((select last_update_title from public.portal_list_projects()), 'Estacas conferidas DEMONSTRATIVO',
  '5. Lista de obras retorna título da última atualização publicada (nunca rascunho)');
select is((select cover_photo_id from public.portal_list_projects()), tests.g02_id(302),
  '6. Lista de obras retorna cover_photo_id da foto visível mais recente');

-- [7..14] portal_get_project
select is((select count(*)::int from public.portal_get_project(tests.g02_id(1))), 1,
  '7. Cliente A1 abre detalhes da Obra A1');
select is((select technical_responsible from public.portal_get_project(tests.g02_id(1))),
  'Eng. Responsável DEMONSTRATIVO · CREA/SP',
  '8. Detalhes da obra exibem responsável técnico ativo');
select is((select round((published_snapshot ->> 'physical')::numeric, 2) from public.portal_get_project(tests.g02_id(1))),
  50.00,
  '9. Detalhes da obra usam somente o último snapshot publicado (50%, ignora avanço ao vivo e snapshot não publicado)');
select is(
  (select jsonb_array_length(published_snapshot -> 'nodes') from public.portal_get_project(tests.g02_id(1))),
  3,
  '10. Snapshot do portal inclui apenas os 3 nós visíveis e ativos (exclui interno, cancelado e grupo oculto)'
);
select ok(
  (select exists (
    select 1 from jsonb_array_elements(published_snapshot -> 'nodes') n
    where (n ->> 'id')::uuid = tests.g02_id(101)
      and (n ->> 'is_hidden_work')::boolean = true
      and (n ->> 'photo_count')::int = 1
  ) from public.portal_get_project(tests.g02_id(1))),
  '11. Nó de serviço oculto no snapshot traz is_hidden_work = true e photo_count = 1'
);
select is((select count(*)::int from public.portal_get_project(tests.g02_id(2))), 0,
  '12. Cliente A1 recebe 0 linhas ao consultar Obra A2');
select is((select count(*)::int from public.portal_get_project(tests.g02_id(999))), 0,
  '13. Cliente A1 recebe 0 linhas para UUID inexistente (indistinguível de A2)');
select is((select count(*)::int from public.portal_get_project(tests.g02_id(3))), 0,
  '14. Cliente A1 recebe 0 linhas para obra arquivada A3');

-- [15..19] portal_list_project_photos
select is((select count(*)::int from public.portal_list_project_photos(tests.g02_id(1))), 2,
  '15. Galeria da Obra A1 retorna 2 fotos (oculta não publicada e foto em serviço interno)');
select is((select distinct hidden_count::int from public.portal_list_project_photos(tests.g02_id(1))), 1,
  '16. Galeria informa hidden_count = 1');
select is((select count(*)::int from public.portal_list_project_photos(tests.g02_id(1), true)), 1,
  '17. Filtro Serviços ocultos retorna apenas a foto de serviço oculto');
select is((select count(*)::int from public.portal_list_project_photos(tests.g02_id(1), false, tests.g02_id(100))), 2,
  '18. Filtro por grupo visível retorna as 2 fotos da subárvore');
select is((select count(*)::int from public.portal_list_project_photos(tests.g02_id(2))), 0,
  '19. Cliente A1 não vê fotos da Obra A2');

-- [20..23] portal_list_project_updates
select is((select count(*)::int from public.portal_list_project_updates(tests.g02_id(1))), 2,
  '20. Linha do tempo retorna apenas 2 atualizações publicadas (oculta rascunho, futura e arquivada)');
select ok(
  (select wbs_node_id is null and wbs_node_name is null
   from public.portal_list_project_updates(tests.g02_id(1)) where id = tests.g02_id(402)),
  '21. Atualização publicada ligada a serviço interno não vaza wbs_node_id nem wbs_node_name'
);
select is((select count(*)::int from public.portal_list_project_updates(tests.g02_id(1), 'validation'::public.project_update_type)), 1,
  '22. Filtro por tipo na linha do tempo retorna 1 atualização');
select is((select count(*)::int from public.portal_list_project_updates(tests.g02_id(2))), 0,
  '23. Cliente A1 não vê linha do tempo da Obra A2');

-- [24..27] portal_list_project_documents e acesso direto negado
select is((select count(*)::int from public.portal_list_project_documents(tests.g02_id(1))), 1,
  '24. Cliente A1 vê apenas o 1 documento publicado da Obra A1');
select is((select count(*)::int from public.portal_list_project_documents(tests.g02_id(2))), 0,
  '25. Cliente A1 não vê documentos da Obra A2');
select is((select count(*)::int from public.project_updates), 0,
  '26. Cliente A1 não lê public.project_updates diretamente');
select throws_ok(
  $$ insert into public.project_updates (organization_id, project_id, type, title, body)
     values (tests.org('A'), tests.g02_id(1), 'progress', 'Invasão', 'Teste') $$,
  '42501', null,
  '27. Cliente A1 não insere em public.project_updates'
);

-- ===============================================================================================================
-- 2. Cliente A2 (cli_a2): isolamento simétrico contra Obra A1
-- ===============================================================================================================
select tests.logout();
select set_config('request.jwt.claims', '{"sub":"00000000-0000-7000-8000-0000000000d2","role":"authenticated"}', true);
set local role authenticated;

select is((select array_agg(project_id) from public.portal_list_projects()), array[tests.g02_id(2)],
  '28. Cliente A2 vê apenas a Obra A2');
select is((select count(*)::int from public.portal_get_project(tests.g02_id(1))), 0,
  '29. Cliente A2 não lê detalhes da Obra A1');
select is((select count(*)::int from public.portal_list_project_photos(tests.g02_id(1))), 0,
  '30. Cliente A2 não lê fotos da Obra A1');
select is((select count(*)::int from public.portal_list_project_updates(tests.g02_id(1))), 0,
  '31. Cliente A2 não lê atualizações da Obra A1');
select is((select count(*)::int from public.portal_list_project_documents(tests.g02_id(1))), 0,
  '32. Cliente A2 não lê documentos da Obra A1');

-- ===============================================================================================================
-- 3. Outra empresa (admin_b da Org B): zero leitura e escrita negada
-- ===============================================================================================================
select tests.login('admin_b');

select is((select count(*)::int from public.portal_list_projects()), 0,
  '33. Usuário de outra empresa recebe 0 obras no portal');
select is((select count(*)::int from public.portal_get_project(tests.g02_id(1))), 0,
  '34. Outra empresa não lê detalhes de Obra A1 via portal');
select is((select count(*)::int from public.portal_list_project_photos(tests.g02_id(1))), 0,
  '35. Outra empresa não lê fotos de Obra A1 via portal');
select is((select count(*)::int from public.portal_list_project_updates(tests.g02_id(1))), 0,
  '36. Outra empresa não lê atualizações de Obra A1 via portal');
select is((select count(*)::int from public.portal_list_project_documents(tests.g02_id(1))), 0,
  '37. Outra empresa não lê documentos de Obra A1 via portal');
select is((select count(*)::int from public.project_updates), 0,
  '38. Outra empresa não lê public.project_updates da Org A');
select throws_ok(
  $$ insert into public.project_updates (organization_id, project_id, type, title, body)
     values (tests.org('A'), tests.g02_id(1), 'progress', 'Cross-tenant', 'Teste') $$,
  '42501', null,
  '39. Outra empresa não insere em public.project_updates da Org A'
);

-- ===============================================================================================================
-- 4. Anônimo (anon): execução das RPCs e leitura direta negadas
-- ===============================================================================================================
select tests.login_anon();

select throws_ok($$ select * from public.portal_list_projects() $$, '42501', null,
  '40. Anônimo não executa portal_list_projects');
select throws_ok($$ select * from public.portal_get_project(tests.g02_id(1)) $$, '42501', null,
  '41. Anônimo não executa portal_get_project');
select throws_ok($$ select * from public.portal_list_project_photos(tests.g02_id(1)) $$, '42501', null,
  '42. Anônimo não executa portal_list_project_photos');
select throws_ok($$ select * from public.portal_list_project_updates(tests.g02_id(1)) $$, '42501', null,
  '43. Anônimo não executa portal_list_project_updates');
select throws_ok($$ select * from public.portal_list_project_documents(tests.g02_id(1)) $$, '42501', null,
  '44. Anônimo não executa portal_list_project_documents');
select throws_ok($$ select * from public.project_updates $$, '42501', null,
  '45. Anônimo não lê public.project_updates');

-- ===============================================================================================================
-- 5. Matriz interna de project_updates (colaborador, engenheiro, admin)
-- ===============================================================================================================
select tests.login('col_a');
select is((select count(*)::int from public.project_updates where project_id = tests.g02_id(2)), 0,
  '46. Colaborador não atribuído a A2 não lê project_updates de A2');
select throws_ok(
  $$ insert into public.project_updates (organization_id, project_id, type, title, body)
     values (tests.org('A'), tests.g02_id(1), 'progress', 'Colab', 'Teste') $$,
  '42501', null,
  '47. Colaborador não insere em public.project_updates'
);

select tests.login('eng_a');
select lives_ok(
  $$ insert into public.project_updates (organization_id, project_id, type, title, body, published_at)
     values (tests.org('A'), tests.g02_id(1), 'milestone', 'Novo marco DEMONSTRATIVO', 'Texto', now()) $$,
  '48. Engenheiro insere atualização em A1'
);

select tests.login('admin_a');
select throws_ok(
  $$ delete from public.project_updates where id = tests.g02_id(401) $$,
  '42501', null,
  '49. DELETE em public.project_updates é negado mesmo para admin'
);

-- ===============================================================================================================
-- 5b. Cliente revogado (US-05): com a sessão do próprio cliente ainda válida, nada mais volta
-- ===============================================================================================================
-- Cliente A2 (Obra A2). Antes, uma leitura com acesso: sem ela, o teste passaria por estar sempre vazio.
select tests.logout();
select set_config('request.jwt.claims', '{"sub":"00000000-0000-7000-8000-0000000000d2","role":"authenticated"}', true);
set local role authenticated;
select is((select array_agg(project_id) from public.portal_list_projects()), array[tests.g02_id(2)],
  '55. Antes da revogação: o Cliente A2 lista a Obra A2');
select is((select count(*)::int from public.portal_get_project(tests.g02_id(2))), 1,
  '56. Antes da revogação: abre os detalhes da Obra A2');
select is((select count(*)::int from public.portal_list_project_photos(tests.g02_id(2))), 1,
  '57. Antes da revogação: vê a foto publicada da Obra A2');
select is((select count(*)::int from public.portal_list_project_updates(tests.g02_id(2))), 1,
  '58. Antes da revogação: vê a atualização publicada da Obra A2');
select is((select count(*)::int from public.portal_list_project_documents(tests.g02_id(2))), 1,
  '59. Antes da revogação: vê o documento publicado da Obra A2');
select ok(public.photo_object_key(tests.g02_id(305), 'thumb') like '%/thumb',
  '60. Antes da revogação: abre a miniatura da foto da Obra A2');
select is(public.can_download_project_pdf(tests.g02_id(513)), true,
  '61. Antes da revogação: baixa o PDF publicado da Obra A2');

select tests.login('admin_a');
select lives_ok($$ select public.revoke_client_access(tests.org('A'), tests.g02_id(12)) $$,
  '62. Admin revoga o acesso do Cliente A2');

-- A mesma sessão do cliente (mesmo token, mesmo papel de banco): a revogação vale na hora.
select tests.logout();
select set_config('request.jwt.claims', '{"sub":"00000000-0000-7000-8000-0000000000d2","role":"authenticated"}', true);
set local role authenticated;
select is((select count(*)::int from public.portal_list_projects()), 0,
  '63. Depois da revogação: o Cliente A2 não lista nenhuma obra');
select is((select count(*)::int from public.portal_get_project(tests.g02_id(2))), 0,
  '64. Depois da revogação: não abre os detalhes da obra');
select is((select count(*)::int from public.portal_list_project_photos(tests.g02_id(2))), 0,
  '65. Depois da revogação: não vê fotos');
select is((select count(*)::int from public.portal_list_project_updates(tests.g02_id(2))), 0,
  '66. Depois da revogação: não vê atualizações');
select is((select count(*)::int from public.portal_list_project_documents(tests.g02_id(2))), 0,
  '67. Depois da revogação: não vê documentos');
select is(public.photo_object_key(tests.g02_id(305), 'thumb'), null,
  '68. Depois da revogação: não abre a miniatura da foto');
select is(public.can_download_project_pdf(tests.g02_id(513)), false,
  '69. Depois da revogação: não baixa o PDF publicado');
select is(
  (select count(*) from public.projects) + (select count(*) from public.project_clients) + (select count(*) from public.project_updates)
  + (select count(*) from public.wbs_nodes) + (select count(*) from public.documents) + (select count(*) from public.attachments),
  0::bigint,
  '70. Depois da revogação: as tabelas do portal seguem ilegíveis para o cliente'
);
select tests.logout();

-- ===============================================================================================================
-- 6. Revogação imediata: ocultar serviço da EAP e suspender empresa
-- ===============================================================================================================
update public.wbs_nodes set visible_to_client = false where id = tests.g02_id(101);
select tests.login('cli_a');

select is(
  (select jsonb_array_length(published_snapshot -> 'nodes') from public.portal_get_project(tests.g02_id(1))),
  2,
  '50. Desmarcar visible_to_client no serviço 101 remove o nó imediatamente do portal_get_project'
);
select is((select count(*)::int from public.portal_list_project_photos(tests.g02_id(1))), 1,
  '51. Desmarcar visible_to_client no serviço 101 oculta imediatamente sua foto da galeria');

select tests.logout();
update public.organizations set suspended_at = now(), suspended_reason = 'Teste suspensão DEMONSTRATIVO'
where id = tests.org('A');

select tests.login('cli_a');
select is((select count(*)::int from public.portal_list_projects()), 0,
  '52. Empresa suspensa remove obras de portal_list_projects');
select is((select count(*)::int from public.portal_get_project(tests.g02_id(1))), 0,
  '53. Empresa suspensa bloqueia portal_get_project');
select is((select count(*)::int from public.portal_list_project_documents(tests.g02_id(1))), 0,
  '54. Empresa suspensa bloqueia portal_list_project_documents');

select * from finish();
rollback;
