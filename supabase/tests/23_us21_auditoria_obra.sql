-- US-21 · Linha do tempo interna (auditoria) por obra: permissões, isolamento, saneamento e paginação por cursor.
begin;
select plan(31);
\ir _fixtures.inc

create function tests.us21(p_n int) returns uuid language sql immutable as $$
  select ('9f210000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;

create function tests.us21_collect_pages(p_org uuid, p_project uuid, p_page_size int)
returns bigint[]
language plpgsql
as $$
declare
  v_before timestamptz := null;
  v_before_id bigint := null;
  v_ids bigint[] := '{}';
  v_batch bigint[];
  v_last_at timestamptz;
  v_last_id bigint;
  v_pages int := 0;
begin
  loop
    v_pages := v_pages + 1;
    if v_pages > 50 then
      raise exception 'Loop excessivo na paginação do teste';
    end if;

    with page as (
      select r.id, r.at
      from public.list_project_audit(p_org, p_project, v_before, v_before_id, p_page_size) r
    )
    select
      coalesce(array_agg(p.id order by p.at desc, p.id desc), '{}'),
      (select p2.at from page p2 order by p2.at asc, p2.id asc limit 1),
      (select p2.id from page p2 order by p2.at asc, p2.id asc limit 1)
    into v_batch, v_last_at, v_last_id
    from page p;

    exit when cardinality(v_batch) = 0;
    v_ids := v_ids || v_batch;
    v_before := v_last_at;
    v_before_id := v_last_id;
  end loop;
  return v_ids;
end;
$$;

grant execute on function tests.us21(int), tests.us21_collect_pages(uuid, uuid, int) to anon, authenticated;

-- Perfis com nome e telefone (telefone nunca deve sair no retorno).
update public.profiles
set full_name = 'Ana Admin (DEMONSTRATIVO)', phone = '11999990000'
where id = tests.uid('admin_a');

update public.profiles
set full_name = 'Bruno Engenheiro (DEMONSTRATIVO)', phone = '11988887777'
where id = tests.uid('eng_a');

-- Obras em Org A (A1 e A2) e Org B (B1).
insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.us21(1), tests.org('A'), 'US21-A1', 'Obra A1 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'planning', tests.uid('admin_a')),
  (tests.us21(2), tests.org('A'), 'US21-A2', 'Obra A2 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'planning', tests.uid('admin_a')),
  (tests.us21(3), tests.org('B'), 'US21-B1', 'Obra B1 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'planning', tests.uid('admin_b'));

-- Vincula col_a e cli_a ativamente à Obra A1 para provar que continuam sem permissão na auditoria.
insert into public.project_members (id, organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.us21(10), tests.org('A'), tests.us21(1), tests.uid('col_a'), true, tests.uid('admin_a'));

insert into public.clients (id, organization_id, name, person_type, email, phone, profile_id, created_by)
values (tests.us21(11), tests.org('A'), 'Cliente A DEMONSTRATIVO', 'PF', 'cli_a@teste.local', '11911112222', tests.uid('cli_a'), tests.uid('admin_a'));

insert into public.project_clients (id, organization_id, project_id, client_id, created_by)
values (tests.us21(12), tests.org('A'), tests.us21(1), tests.us21(11), tests.uid('admin_a'));

-- Eventos reais feitos por engenheiro na Obra A1 (obra e tabela filha com project_id).
select tests.login('eng_a');
update public.projects
set status = 'in_progress'
where organization_id = tests.org('A') and id = tests.us21(1);

-- Eventos em outra obra (A2) e outra empresa (B1). Documentos só entram por função de servidor
-- (authenticated não tem INSERT em documents), por isso são gravados fora da sessão.
select tests.logout();
insert into public.documents (id, organization_id, project_id, category, title, created_by)
values (tests.us21(20), tests.org('A'), tests.us21(1), 'design', 'Planta baixa DEMONSTRATIVO', tests.uid('eng_a'));
insert into public.documents (id, organization_id, project_id, category, title, created_by) values
  (tests.us21(21), tests.org('A'), tests.us21(2), 'design', 'Documento A2 DEMONSTRATIVO', tests.uid('admin_a')),
  (tests.us21(22), tests.org('B'), tests.us21(3), 'design', 'Documento B1 DEMONSTRATIVO', tests.uid('admin_b'));

-- Evento sintético na Obra A1 com colunas sensíveis + campos seguros para validar saneamento na RPC.
insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data, actor_id, at)
values (
  tests.org('A'),
  'projects',
  tests.us21(1)::text,
  'UPDATE',
  jsonb_build_object(
    'id', tests.us21(1),
    'name', 'Obra A1 DEMONSTRATIVO',
    'status', 'planning',
    'ip', '192.0.2.10',
    'user_agent', 'OldAgent/1.0',
    'token_hash', 'hash_antigo_segredo',
    'email', 'antigo@segredo.local',
    'phone', '11900001111',
    'telefone', '11900002222',
    'cpf', '11122233344',
    'cnpj', '11222333000144',
    'latitude', -23.5505,
    'longitude', -46.6333,
    'storage_key', 'org/a/segredo/old'
  ),
  jsonb_build_object(
    'id', tests.us21(1),
    'name', 'Registro saneado DEMONSTRATIVO',
    'status', 'in_progress',
    'ip', '192.0.2.99',
    'user_agent', 'SecretAgent/9.9',
    'token_hash', 'tok_hash_segredo',
    'email', 'vazamento@segredo.local',
    'phone', '11977776666',
    'telefone', '11966665555',
    'cpf', '12345678901',
    'cnpj', '12345678000199',
    'latitude', -22.9068,
    'longitude', -43.1729,
    'storage_key', 'org/a/segredo/new'
  ),
  tests.uid('admin_a'),
  '2026-12-09T10:00:00Z'::timestamptz
);

-- Três eventos adicionais para paginação por cursor (dois com o mesmo `at` para testar desempate por `id`).
insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data, actor_id, at) values
  (
    tests.org('A'), 'wbs_nodes', tests.us21(30)::text, 'INSERT', null,
    jsonb_build_object('id', tests.us21(30), 'project_id', tests.us21(1), 'kind', 'service', 'name', 'Serviço empate 1 DEMONSTRATIVO'),
    tests.uid('eng_a'), '2026-12-08T12:00:00Z'::timestamptz
  ),
  (
    tests.org('A'), 'wbs_nodes', tests.us21(31)::text, 'INSERT', null,
    jsonb_build_object('id', tests.us21(31), 'project_id', tests.us21(1), 'kind', 'service', 'name', 'Serviço empate 2 DEMONSTRATIVO'),
    tests.uid('eng_a'), '2026-12-08T12:00:00Z'::timestamptz
  ),
  (
    tests.org('A'), 'daily_reports', tests.us21(32)::text, 'INSERT', null,
    jsonb_build_object('id', tests.us21(32), 'project_id', tests.us21(1), 'report_date', '2026-12-07', 'status', 'draft'),
    null, '2026-12-07T12:00:00Z'::timestamptz
  );

-- Evento de convite com project_id: fora da lista de tabelas da obra, não aparece.
insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data, actor_id, at) values
  (
    tests.org('A'), 'invitations', tests.us21(33)::text, 'INSERT', null,
    jsonb_build_object('id', tests.us21(33), 'project_id', tests.us21(1), 'email', 'convidado@exemplo.invalid'),
    tests.uid('admin_a'), '2026-12-06T12:00:00Z'::timestamptz
  );

-- ---------------------------------------------------------------- Admin da Org A
select tests.login('admin_a');

select lives_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('A'), tests.us21(1)),
  'Admin da empresa lê a auditoria da obra'
);

select ok(
  exists (select 1 from public.list_project_audit(tests.org('A'), tests.us21(1)) where table_name = 'projects')
  and exists (select 1 from public.list_project_audit(tests.org('A'), tests.us21(1)) where table_name = 'documents' and row_id = tests.us21(20)::text),
  'Auditoria traz eventos da própria obra e de tabelas filhas com project_id'
);

select ok(
  exists (
    select 1 from public.list_project_audit(tests.org('A'), tests.us21(1))
    where table_name = 'projects' and action = 'UPDATE' and new_values ->> 'status' = 'in_progress'
      and actor_name = 'Bruno Engenheiro (DEMONSTRATIVO)'
  )
  and not exists (
    select 1 from public.list_project_audit(tests.org('A'), tests.us21(1))
    where actor_name like '%@%' or actor_name like '%11999990000%' or actor_name like '%11988887777%'
  ),
  'actor_name exibe o nome do perfil e nunca e-mail ou telefone'
);

select ok(
  exists (
    select 1 from public.list_project_audit(tests.org('A'), tests.us21(1))
    where table_name = 'projects'
      and action = 'UPDATE'
      and 'status' = any (changed_fields)
      and old_values ->> 'status' = 'planning'
      and new_values ->> 'status' = 'in_progress'
  ),
  'UPDATE na obra retorna changed_fields e valores seguros antes/depois'
);

select is(
  (
    select count(*)::int from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100)
    where row_id in (tests.us21(2)::text, tests.us21(3)::text, tests.us21(21)::text, tests.us21(22)::text)
  ),
  0,
  'Nenhum evento de outra obra ou outra empresa aparece na auditoria da Obra A1'
);

select throws_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('A'), tests.us21(3)),
  '42501',
  null,
  'Admin da Org A recebe erro de permissão ao informar obra da Org B'
);

-- ---------------------------------------------------------------- Engenheiro da Org A
select tests.login('eng_a');

select lives_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('A'), tests.us21(1)),
  'Engenheiro da empresa lê a auditoria da obra'
);

select ok(
  (select count(*) from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100)) >= 8
  and not exists (
    select 1 from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100)
    where row_id in (tests.us21(2)::text, tests.us21(3)::text, tests.us21(21)::text, tests.us21(22)::text)
  ),
  'Engenheiro recebe os eventos da obra A1 sem vazar outras obras ou empresas'
);

-- ---------------------------------------------------------------- Papéis bloqueados
select tests.login('col_a');
select throws_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('A'), tests.us21(1)),
  '42501',
  null,
  'Colaborador (mesmo vinculado à obra) recebe erro de permissão'
);

select tests.login('cli_a');
select throws_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('A'), tests.us21(1)),
  '42501',
  null,
  'Cliente (mesmo vinculado à obra) recebe erro de permissão'
);

select tests.login('outsider');
select throws_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('A'), tests.us21(1)),
  '42501',
  null,
  'Usuário sem organização recebe erro de permissão'
);

select tests.login('admin_b');
select throws_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('A'), tests.us21(1)),
  '42501',
  null,
  'Admin de outra empresa recebe erro de permissão'
);

select tests.login_anon();
select throws_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('A'), tests.us21(1)),
  '42501',
  null,
  'Anônimo não pode executar list_project_audit'
);

-- ---------------------------------------------------------------- Saneamento de colunas sensíveis e paginação
select tests.login('admin_a');

select is(
  (
    select count(*)::int
    from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100) r
    where coalesce(r.old_values, '{}'::jsonb) ?| array[
            'ip', 'user_agent', 'token_hash', 'email', 'e_mail', 'phone', 'telefone',
            'cpf', 'cnpj', 'document_number', 'document_number_masked', 'latitude', 'longitude', 'storage_key'
          ]
       or coalesce(r.new_values, '{}'::jsonb) ?| array[
            'ip', 'user_agent', 'token_hash', 'email', 'e_mail', 'phone', 'telefone',
            'cpf', 'cnpj', 'document_number', 'document_number_masked', 'latitude', 'longitude', 'storage_key'
          ]
       or r.changed_fields && array[
            'ip', 'user_agent', 'token_hash', 'email', 'e_mail', 'phone', 'telefone',
            'cpf', 'cnpj', 'document_number', 'document_number_masked', 'latitude', 'longitude', 'storage_key'
          ]
       or (coalesce(r.old_values::text, '') || coalesce(r.new_values::text, '') || coalesce(r.actor_name, ''))
          ~* '(192\.0\.2\.|SecretAgent|OldAgent|tok_hash_segredo|hash_antigo_segredo|vazamento@segredo|antigo@segredo|11977776666|11966665555|12345678901|12345678000199|org/a/segredo)'
  ),
  0,
  'Colunas e valores sensíveis nunca aparecem no retorno da auditoria'
);

select ok(
  exists (
    select 1
    from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100)
    where at = '2026-12-09T10:00:00Z'::timestamptz
      and new_values ->> 'name' = 'Registro saneado DEMONSTRATIVO'
      and 'name' = any (changed_fields)
  ),
  'Campos seguros do mesmo evento continuam presentes após o saneamento'
);

select is(
  tests.us21_collect_pages(tests.org('A'), tests.us21(1), 2),
  (
    select array_agg(r.id order by r.at desc, r.id desc)
    from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100) r
  ),
  'Paginação por cursor (at, id) percorre todos os eventos sem duplicar nem pular'
);

select is(
  (
    with tied as (
      select r.id, r.at
      from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100) r
      where r.at = '2026-12-08T12:00:00Z'::timestamptz
      order by r.id desc
      limit 1
    )
    select nxt.row_id
    from tied t
    cross join lateral public.list_project_audit(tests.org('A'), tests.us21(1), t.at, t.id, 1) nxt
  ),
  tests.us21(30)::text,
  'Desempate por id no cursor traz o segundo evento com mesmo carimbo de tempo'
);

select is(
  (
    with last_row as (
      select r.id, r.at
      from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100) r
      order by r.at asc, r.id asc
      limit 1
    )
    select count(*)::int
    from last_row l
    cross join lateral public.list_project_audit(tests.org('A'), tests.us21(1), l.at, l.id, 10) nxt
  ),
  0,
  'Cursor posicionado no último evento devolve zero registros'
);

-- ---------------------------------------------------------------- Revisão RLS: casos extras
select tests.logout();

-- Registro forjado: Org B com project_id da Obra A1 não pode aparecer para a Org A.
-- Registro movido da A2 para a A1: aparece nas duas obras.
insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data, actor_id, at) values
  (tests.org('B'), 'wbs_nodes', tests.us21(40)::text, 'INSERT', null,
   jsonb_build_object('id', tests.us21(40), 'project_id', tests.us21(1), 'name', 'Forjado DEMONSTRATIVO'),
   tests.uid('admin_b'), '2026-12-09T11:00:00Z'::timestamptz),
  (tests.org('A'), 'documents', tests.us21(41)::text, 'UPDATE',
   jsonb_build_object('id', tests.us21(41), 'project_id', tests.us21(2), 'title', 'Movido DEMONSTRATIVO'),
   jsonb_build_object('id', tests.us21(41), 'project_id', tests.us21(1), 'title', 'Movido DEMONSTRATIVO'),
   tests.uid('admin_a'), '2026-12-09T11:30:00Z'::timestamptz);

select is(
  app.audit_safe_data(jsonb_build_object(
    'name', repeat('x', 300), 'reason', 'texto livre', 'status', jsonb_build_object('a', 1), 'code', 'C1')),
  jsonb_build_object('name', repeat('x', 159) || '…', 'code', 'C1'),
  'Saneamento corta texto longo em 160 e descarta texto livre (reason) e objeto aninhado'
);

select ok(
  not has_function_privilege('anon', 'public.list_project_audit(uuid, uuid, timestamptz, bigint, int)', 'execute')
  and has_function_privilege('authenticated', 'public.list_project_audit(uuid, uuid, timestamptz, bigint, int)', 'execute'),
  'anon sem execute e authenticated com execute em list_project_audit'
);

select ok(
  not has_function_privilege('authenticated', 'app.audit_safe_data(jsonb)', 'execute')
  and not has_function_privilege('authenticated', 'app.audit_changed_fields(jsonb, jsonb)', 'execute')
  and not has_function_privilege('anon', 'app.audit_safe_data(jsonb)', 'execute'),
  'Helpers app.audit_* sem execute para anon e authenticated'
);

select is(
  (select array_agg(k order by k) from jsonb_object_keys(app.audit_safe_data(jsonb_build_object(
    'nota_livre', 'x', 'text', 'y', 'observacao', 'z', 'status', 'ok', 'unit', 'm2'))) k),
  array['status', 'unit'],
  'Só chaves da lista de permissão saem do saneamento'
);

select tests.login('admin_a');

select is(
  (select count(*)::int from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100)
   where row_id = tests.us21(40)::text),
  0,
  'Registro de outra empresa com project_id da Obra A1 não aparece'
);

select ok(
  exists (select 1 from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100) where row_id = tests.us21(41)::text)
  and exists (select 1 from public.list_project_audit(tests.org('A'), tests.us21(2), null, null, 100) where row_id = tests.us21(41)::text),
  'Registro movido entre obras aparece na obra de origem e na de destino'
);

select throws_ok(
  format('select * from public.list_project_audit(%L, %L, %L, null)', tests.org('A'), tests.us21(1), '2026-12-09T00:00:00Z'),
  '22023',
  null,
  'Cursor incompleto (só p_before) é rejeitado'
);

select tests.login('admin_b');
select throws_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('B'), tests.us21(1)),
  '42501',
  null,
  'Admin da Org B informando a própria empresa com obra da Org A recebe erro de permissão'
);

-- ---------------------------------------------------------------- Respostas de FVS (só têm inspection_id)
select tests.login('eng_a');
select set_config('tests.us21_tpl',
  public.create_inspection_template(tests.org('A'), 'Alvenaria DEMONSTRATIVO', 'Vedação')::text, true);
select public.save_inspection_template_draft(current_setting('tests.us21_tpl')::uuid, '[{"text":"Prumo conferido"}]');
select public.publish_inspection_template(current_setting('tests.us21_tpl')::uuid);
select tests.logout();
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, created_by)
values (tests.us21(50), tests.org('A'), tests.us21(1), 'service', 'Alvenaria A1 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a')),
  (tests.us21(51), tests.org('A'), tests.us21(2), 'service', 'Alvenaria A2 DEMONSTRATIVO', 'percent', true, tests.uid('admin_a'));
insert into public.inspections (id, organization_id, project_id, wbs_node_id, template_version_id, attempt, created_by)
select x.id, tests.org('A'), x.project, x.node, v.id, 1, tests.uid('eng_a')
from public.inspection_template_versions v,
  (values (tests.us21(52), tests.us21(1), tests.us21(50)), (tests.us21(53), tests.us21(2), tests.us21(51))) x(id, project, node)
where v.template_id = current_setting('tests.us21_tpl')::uuid and v.version = 1;
-- Resposta da A1 (com observação livre no registro), resposta da A2 e registro forjado da Org B apontando a FVS da A1.
insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data, actor_id, at) values
  (tests.org('A'), 'inspection_answers', tests.us21(54)::text, 'INSERT', null,
   jsonb_build_object('id', tests.us21(54), 'inspection_id', tests.us21(52), 'answer', 'non_conforming',
     'justification', 'Observação livre DEMONSTRATIVA'), tests.uid('eng_a'), '2026-12-09T12:00:00Z'::timestamptz),
  (tests.org('A'), 'inspection_answers', tests.us21(55)::text, 'INSERT', null,
   jsonb_build_object('id', tests.us21(55), 'inspection_id', tests.us21(53), 'answer', 'conforming'),
   tests.uid('eng_a'), '2026-12-09T12:01:00Z'::timestamptz),
  (tests.org('B'), 'inspection_answers', tests.us21(56)::text, 'INSERT', null,
   jsonb_build_object('id', tests.us21(56), 'inspection_id', tests.us21(52), 'answer', 'conforming'),
   tests.uid('admin_b'), '2026-12-09T12:02:00Z'::timestamptz);

select tests.login('admin_a');
select is(
  (select new_values ->> 'answer' from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100)
   where table_name = 'inspection_answers' and row_id = tests.us21(54)::text),
  'non_conforming',
  'Resposta de FVS da Obra A1 aparece no histórico da A1'
);
select is(
  (select count(*)::int from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100)
   where row_id in (tests.us21(55)::text, tests.us21(56)::text)),
  0,
  'Resposta de FVS de outra obra ou de outra empresa não aparece'
);
select ok(
  not exists (select 1 from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 100)
    where row_id = tests.us21(54)::text and (new_values ? 'justification' or new_values::text like '%Observação livre%')),
  'Observação livre da resposta de FVS não sai'
);

select tests.logout();
update public.organizations set suspended_at = now() where id = tests.org('A');
select tests.login('admin_a');
select throws_ok(
  format('select * from public.list_project_audit(%L, %L)', tests.org('A'), tests.us21(1)),
  '42501',
  null,
  'Empresa suspensa não lê a auditoria'
);
select tests.logout();
update public.organizations set suspended_at = null where id = tests.org('A');


select tests.login('admin_a');
select ok(
  not exists (select 1 from public.list_project_audit(tests.org('A'), tests.us21(1), null, null, 200)
              where table_name = 'invitations'),
  'Convites não entram no histórico da obra, mesmo com project_id'
);
select tests.logout();

select * from finish();
rollback;
