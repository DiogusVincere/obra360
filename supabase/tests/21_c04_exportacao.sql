-- Brief C-04 — Exportação completa dos dados da empresa: só admin, cotas, filtro estrito por empresa, segredos fora,
-- contagens, reserva do processamento, limpeza e auditoria.
begin;
select plan(120);
\ir _fixtures.inc
-- Só neste teste (desfeito no rollback): o próprio teste lê colunas que o app não lê.
grant select on public.data_exports, public.attachments, public.document_versions to service_role;

create function tests.c04(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-7000-8000-c04' || lpad(n::text, 9, '0'))::uuid
$$;
grant execute on function tests.c04(int) to anon, authenticated;
-- As chamadas de servidor rodam como service_role e usam os helpers de teste.
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

-- Contagem esperada calculada fora das RPCs (como postgres), para não comparar o filtro com ele mesmo.
create function tests.c04_expected(p_table text) returns bigint language plpgsql as $$
declare v bigint;
begin
  execute case (select scope from app.data_export_tables where table_name = p_table)
    when 'organization' then format('select count(*) from public.%I where id = $1', p_table)
    when 'member_profile' then format('select count(*) from public.%I where id in (select profile_id from '
      || 'public.organization_members where organization_id = $1)', p_table)
    else format('select count(*) from public.%I where organization_id = $1', p_table) end
  into v using tests.org('A');
  return v;
end $$;

-- Dados das duas empresas (DEMONSTRATIVO).
insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by) values
  (tests.c04(1), tests.org('A'), 'A1', 'Obra A DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.c04(2), tests.org('B'), 'B1', 'Obra B DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_b'));
insert into public.clients (id, organization_id, name, person_type, created_by) values
  (tests.c04(11), tests.org('A'), 'Cliente A DEMONSTRATIVO', 'PF', tests.uid('admin_a')),
  (tests.c04(12), tests.org('B'), 'Cliente B DEMONSTRATIVO', 'PJ', tests.uid('admin_b'));
insert into public.invitations (organization_id, email, role, token_hash, expires_at, created_by) values
  (tests.org('A'), 'convite@demonstrativo.example', 'collaborator', repeat('c', 64), now() + interval '1 day', tests.uid('admin_a')),
  (tests.org('B'), 'convite-b@demonstrativo.example', 'collaborator', repeat('d', 64), now() + interval '1 day', tests.uid('admin_b'));
update public.profiles set phone = '11999990000' where id = tests.uid('admin_a');
insert into public.attachments (id, organization_id, project_id, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by) values
  (tests.c04(21), tests.org('A'), tests.c04(1), 10, repeat('a', 64), repeat('a', 64), 'complete', now(), tests.uid('admin_a'), tests.uid('admin_a')),
  (tests.c04(22), tests.org('A'), tests.c04(1), 10, repeat('a', 64), repeat('a', 64), 'pending', null, tests.uid('admin_a'), tests.uid('admin_a')),
  (tests.c04(23), tests.org('B'), tests.c04(2), 10, repeat('a', 64), repeat('a', 64), 'complete', now(), tests.uid('admin_b'), tests.uid('admin_b'));
-- c04(21) sem tamanho nos metadados (o tamanho vem do anexo); c04(24) concluído depois do início da exportação.
insert into public.attachments (id, organization_id, project_id, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by) values
  (tests.c04(24), tests.org('A'), tests.c04(1), 10, repeat('a', 64), repeat('a', 64), 'complete',
   now() + interval '1 minute', tests.uid('admin_a'), tests.uid('admin_a'));
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', a.storage_key, case when a.id = tests.c04(21) then '{"mimetype": "application/pdf"}'
  else '{"size": "10", "mimetype": "application/pdf"}' end::jsonb
from public.attachments a where a.id in (tests.c04(21), tests.c04(22), tests.c04(23), tests.c04(24));
-- Relatórios de A: um emitido antes do início, um sem PDF e um com o PDF já no Storage, mas finalizado depois do início
-- (registro na cadeia depois); de B, um emitido. Só o emitido antes do início, de A, entra nos arquivos.
insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end, data, content_hash,
  pdf_sha256, pdf_size_bytes, publish_to_client, generated_at, created_by) values
  (tests.c04(41), tests.org('A'), tests.c04(1), 'photo', '2026-12-01', '2026-12-07', '{}', repeat('b', 64), repeat('c', 64), 20,
   false, now(), tests.uid('admin_a')),
  (tests.c04(42), tests.org('A'), tests.c04(1), 'photo', '2026-12-01', '2026-12-07', '{}', repeat('b', 64), null, null,
   false, null, tests.uid('admin_a')),
  (tests.c04(43), tests.org('B'), tests.c04(2), 'photo', '2026-12-01', '2026-12-07', '{}', repeat('b', 64), repeat('c', 64), 20,
   false, now(), tests.uid('admin_b')),
  (tests.c04(44), tests.org('A'), tests.c04(1), 'photo', '2026-12-01', '2026-12-07', '{}', repeat('b', 64), repeat('c', 64), 20,
   false, now(), tests.uid('admin_a')),
  -- Finalizado antes do início, mas sem o PDF no Storage.
  (tests.c04(45), tests.org('A'), tests.c04(1), 'photo', '2026-12-01', '2026-12-07', '{}', repeat('b', 64), repeat('c', 64), 20,
   false, now(), tests.uid('admin_a'));
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', app.c03_report_key(organization_id, project_id, id), '{"size": "20", "mimetype": "application/pdf"}'::jsonb
from public.report_snapshots where id in (tests.c04(41), tests.c04(42), tests.c04(43), tests.c04(44));
-- A finalização registra o relatório na cadeia de integridade; c04(44) só depois do início da exportação.
select app.chain_append(tests.org('A'), 'report_snapshots', tests.c04(41), repeat('c', 64));
select app.chain_append(tests.org('B'), 'report_snapshots', tests.c04(43), repeat('c', 64));
select app.chain_append(tests.org('A'), 'report_snapshots', tests.c04(45), repeat('c', 64));
insert into public.integrity_ledger (organization_id, seq, entity, entity_id, content_hash, prev_hash, chain_hash, at)
values (tests.org('A'), 1000000, 'report_snapshots', tests.c04(44), repeat('c', 64), repeat('0', 64), repeat('f', 64),
  now() + interval '1 minute');

-- Cópia de linha na auditoria com colunas que não podem sair (IP, navegador, telefone).
insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data) values
  (tests.org('A'), 'terms_acceptances', 'demonstrativo', 'UPDATE', '{"ip": "10.0.0.1", "phone": "11999990000"}',
   '{"ip": "10.0.0.1", "user_agent": "Navegador DEMONSTRATIVO", "accepted": true,
     "nested": {"lista": [{"user_agent": "Aninhado DEMONSTRATIVO", "keep": 1}]}}');

insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data) values
  (tests.org('A'), 'invitations', 'demonstrativo', 'UPDATE', '{"email": "convite@demonstrativo.example", "used_by": null}',
   '{"email": "convite@demonstrativo.example", "revoked_at": "2026-01-01T00:00:00Z"}');

-- RDO fechado com efetivo nas duas empresas (pelas RPCs, como no app).
create function tests.c04_rdo(p_user text, p_org uuid, p_project uuid, p_report uuid, p_entry uuid)
returns void language plpgsql as $$
declare rev int;
begin
  perform tests.login(p_user);
  rev := public.save_daily_report_draft(p_org, p_project, p_report, date '2026-11-03', 0, 'sun', 'cloud', true, true,
    jsonb_build_array(jsonb_build_object('id', p_entry, 'role_name', 'Equipe DEMONSTRATIVA', 'own_or_third', 'own',
      'quantity', 3)));
  perform public.close_daily_report(p_report, rev);
  perform set_config('role', 'postgres', true);
end $$;
select tests.c04_rdo('eng_a', tests.org('A'), tests.c04(1), tests.c04(31), tests.c04(33));
select tests.c04_rdo('admin_b', tests.org('B'), tests.c04(2), tests.c04(32), tests.c04(34));
reset role;

-- Ids da empresa B que não podem aparecer em nenhuma página exportada da empresa A.
create function tests.c04_has_b(p jsonb) returns boolean language sql stable as $$
  select p::text ~ (tests.org('B')::text || '|' || tests.uid('admin_b')::text || '|' || tests.c04(2)::text || '|'
    || tests.c04(12)::text || '|' || tests.c04(23)::text || '|' || tests.c04(32)::text || '|' || tests.c04(34)::text
    || '|' || tests.c04(43)::text
    || '|convite-b@')
$$;

-- ---------------------------------------------------------------- estrutura e lista única de tabelas
select has_table('public', 'data_exports', 'Tabela de exportações existe');
select ok((select relrowsecurity and relforcerowsecurity from pg_class where oid = 'public.data_exports'::regclass),
  'RLS habilitada e forçada em data_exports');
select is_empty($$
  select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
    -- shared_links: hash do token de acesso (credencial), não sai na exportação.
    and c.relname not in ('data_exports', 'legal_documents', 'platform_announcements', 'shared_links')
  except select table_name from app.data_export_tables $$,
  'Toda tabela do schema public está na lista de exportação ou na exclusão explícita');
select is_empty($$ select table_name from app.data_export_tables
  except select c.relname::text from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' $$, 'A lista só tem tabelas existentes');
select is_empty($$ select t.table_name from app.data_export_tables t
  where not exists (select 1 from pg_index i where i.indrelid = format('public.%I', t.table_name)::regclass and i.indisprimary) $$,
  'Toda tabela da lista tem chave primária (paginação estável)');
select ok((select not public from storage.buckets where id = 'org-exports'), 'Bucket org-exports é privado');

-- ---------------------------------------------------------------- pedido: só admin da própria empresa
select tests.login('eng_a');
select throws_ok($$ select public.request_data_export(tests.org('A')) $$, '42501', null, 'Engenheiro não solicita');
select tests.login('col_a');
select throws_ok($$ select public.request_data_export(tests.org('A')) $$, '42501', null, 'Colaborador não solicita');
select tests.login('cli_a');
select throws_ok($$ select public.request_data_export(tests.org('A')) $$, '42501', null, 'Cliente não solicita');
select tests.login('outsider');
select throws_ok($$ select public.request_data_export(tests.org('A')) $$, '42501', null, 'Pessoa de fora não solicita');
select tests.login('admin_b');
select throws_ok($$ select public.request_data_export(tests.org('A')) $$, '42501', null,
  'Admin de outra empresa não solicita');
select tests.login_anon();
select throws_ok($$ select public.request_data_export(tests.org('A')) $$, '42501', null, 'Anônimo não solicita');
select tests.login('admin_a');
select throws_ok($$ select public.request_data_export(null) $$, '42501', null, 'Empresa nula não passa pela guarda (falha fechada)');

select tests.login('admin_a');
select lives_ok($$ select set_config('tests.c04_first', public.request_data_export(tests.org('A'))::text, true) $$,
  'Admin solicita a exportação');
select throws_ok($$ select public.request_data_export(tests.org('A')) $$, 'P0429',
  'Já há uma exportação em andamento para esta empresa. Aguarde a conclusão.', 'Uma exportação em andamento por vez');
select is((select count(*)::int from public.data_exports), 1, 'Admin lê a exportação da própria empresa');
select throws_ok($$ select lease from public.data_exports $$, '42501', null, 'Reserva do servidor não é legível');
select throws_ok($$ update public.data_exports set status = 'ready' $$, '42501', null, 'Admin não altera a exportação');
select throws_ok($$ select public.claim_data_export(current_setting('tests.c04_first')::uuid, gen_random_uuid()) $$,
  '42501', null, 'Admin não reserva o processamento (só o servidor)');
select tests.login('eng_a');
select is((select count(*)::int from public.data_exports), 0, 'Engenheiro não lê exportações');
select tests.login('admin_b');
select is((select count(*)::int from public.data_exports), 0, 'Admin de outra empresa não lê a exportação');
select tests.logout();

-- ---------------------------------------------------------------- processamento (service_role)
select set_config('tests.c04_lease', gen_random_uuid()::text, true);
set local role service_role;
select is(public.claim_data_export(current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid),
  tests.org('A'), 'Servidor reserva a exportação e recebe a empresa dela');
select throws_ok($$ update public.data_exports set status = 'ready' $$, '42501', null, 'Servidor não altera a tabela direto');
select is(public.claim_data_export(current_setting('tests.c04_first')::uuid, gen_random_uuid()), null,
  'Reserva válida não é tomada por outra invocação');
select throws_ok($$ select public.claim_data_export(current_setting('tests.c04_first')::uuid, null) $$, '22023', null,
  'Reserva com lease nula é recusada');
select throws_ok($$ select public.claim_data_export(null, gen_random_uuid()) $$, '22023', null,
  'Reserva sem exportação é recusada');
select throws_ok($$ select public.data_export_page(current_setting('tests.c04_first')::uuid, gen_random_uuid(),
  'projects', 0, 10) $$, '55P03', null, 'Página exige a reserva vigente');
reset role;
select ok((select bool_and(not has_function_privilege(r, p.oid, 'execute')) and count(*) = 34
  from pg_proc p join pg_namespace n on n.oid = p.pronamespace, unnest(array['anon', 'authenticated']) r
  where (n.nspname = 'public' and p.proname in ('claim_data_export', 'release_data_export', 'data_export_tables',
    'data_export_page', 'data_export_count', 'data_export_files', 'record_data_export_part', 'finish_data_export',
    'fail_data_export', 'data_exports_to_clean', 'mark_data_export_cleaned', 'record_data_export_links',
    'renew_data_export'))
    or (n.nspname = 'app' and p.proname in ('data_export_org', 'data_export_source', 'data_export_strip', 'data_export_mask_invite'))),
  'anon e authenticated não executam RPCs de servidor');
-- Reserva vencida não serve; outra invocação retoma; release devolve a vez.
update public.data_exports set lease_until = now() - interval '1 second' where id = current_setting('tests.c04_first')::uuid;
set local role service_role;
select throws_ok($$ select public.data_export_count(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid, 'projects') $$, '55P03', null, 'Reserva vencida não lê dados');
select is(public.claim_data_export(current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid),
  tests.org('A'), 'Exportação com reserva vencida é retomada');
select lives_ok($$ select public.release_data_export(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid) $$, 'Invocação devolve a reserva');
select lives_ok($$ select public.fail_data_export(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid, 'tarde demais') $$, 'Falha tardia da invocação anterior não quebra');
select is((select status::text from public.data_exports where id = current_setting('tests.c04_first')::uuid), 'running',
  'Depois do release, a invocação anterior não marca falha');
select is(public.claim_data_export(current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid),
  tests.org('A'), 'Continuação reserva de novo depois do release');
select throws_ok($$ select public.data_export_page(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid, 'legal_documents', 0, 10) $$, '22023', null, 'Tabela fora da lista é recusada');
select throws_ok($$ select public.data_export_page(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid, 'projects', 0, 5000) $$, '22023', null, 'Página acima de 2.000 linhas é recusada');
reset role;
create temp table c04_pages (table_name text, rows jsonb, total bigint);
grant all on c04_pages to service_role;
set local role service_role;
insert into c04_pages
select t,
  public.data_export_page(current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid, t, 0, 2000) as rows,
  public.data_export_count(current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid, t) as total
from public.data_export_tables() t;
reset role;

select is((select count(*)::int from c04_pages), (select count(*)::int from app.data_export_tables),
  'Todas as tabelas da lista são lidas');
select ok((select bool_and(not tests.c04_has_b(rows)) from c04_pages),
  'Nenhuma página da empresa A contém ids ou dados da empresa B');
select ok((select bool_and(jsonb_array_length(rows) = total and total = tests.c04_expected(table_name)) from c04_pages),
  'Linhas exportadas = contagem da RPC = count(*) da empresa, em toda tabela');
-- Paginação por chave: a página depois da primeira linha começa na segunda, sem depender de deslocamento.
set local role service_role;
select is(
  public.data_export_page(current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid, 'profiles', 0, 1,
    public.data_export_page(current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid, 'profiles', 0, 1) -> 0) -> 0 -> 'id',
  (select rows -> 1 -> 'id' from c04_pages where table_name = 'profiles'),
  'Página pelo cursor começa na linha seguinte à última lida');
select throws_ok($$ select public.data_export_page(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid, 'profiles', 0, 1, '{}'::jsonb) $$, '22023', null, 'Cursor sem a chave é recusado');
reset role;
select is((select total from c04_pages where table_name = 'daily_reports'), 1::bigint,
  'Exporta o RDO fechado da empresa A (e só ele)');
select ok((select rows::text like '%' || tests.c04(31) || '%' and rows::text like '%"status": "closed"%'
  from c04_pages where table_name = 'daily_reports'), 'A linha exportada é o RDO fechado da empresa A');
select ok((select total = 1 and rows::text like '%' || tests.c04(33) || '%' and rows::text not like '%' || tests.c04(34) || '%'
  from c04_pages where table_name = 'daily_report_entries'), 'Exporta o efetivo da empresa A e nenhum da empresa B');
select is((select total from c04_pages where table_name = 'projects'),
  (select count(*) from public.projects where organization_id = tests.org('A')), 'Contagem = count(*) da empresa');
select is((select total from c04_pages where table_name = 'audit_logs'),
  (select count(*) from public.audit_logs where organization_id = tests.org('A')), 'Auditoria da empresa é incluída');
select ok((select total > 0 from c04_pages where table_name = 'audit_logs'), 'Auditoria exportada não está vazia');
select is((select total from c04_pages where table_name = 'organizations'), 1::bigint, 'Só a própria empresa');
select is((select total from c04_pages where table_name = 'profiles'), 4::bigint, 'Só os perfis dos membros da empresa');
select ok((select bool_and(not (e ? 'token_hash')) from c04_pages, jsonb_array_elements(rows) e
  where table_name = 'invitations'), 'Hash do token de convite fica fora');
select is((select total from c04_pages where table_name = 'invitations'), 1::bigint, 'Convite da empresa exportado');
select ok((select bool_and(not ((e -> 'new_data') ?| array['ip', 'user_agent', 'phone', 'token_hash'])
    and not (coalesce(e -> 'old_data', '{}') ?| array['ip', 'user_agent', 'phone', 'token_hash']))
  from c04_pages, jsonb_array_elements(rows) e where table_name = 'audit_logs' and jsonb_typeof(e -> 'new_data') = 'object'),
  'Colunas excluídas também saem das cópias guardadas na auditoria');
select ok((select bool_or(e -> 'new_data' ? 'accepted') from c04_pages, jsonb_array_elements(rows) e
  where table_name = 'audit_logs' and jsonb_typeof(e -> 'new_data') = 'object'), 'Demais campos da auditoria são mantidos');
select ok((select bool_and(e ->> 'email' = '[omitido: convite sem vínculo]') from c04_pages, jsonb_array_elements(rows) e
  where table_name = 'invitations'), 'E-mail de convite sem vínculo sai como marcador');
select ok((select bool_and(rows::text !~ 'convite@demonstrativo') from c04_pages where table_name in ('invitations', 'audit_logs')),
  'E-mail de convite sem vínculo não aparece nem nas cópias da auditoria');
select is(app.data_export_mask_invite('{"email": "a@b.example", "used_by": "00000000-0000-7000-8000-000000000001"}'),
  '{"email": "a@b.example", "used_by": "00000000-0000-7000-8000-000000000001"}'::jsonb, 'Convite com vínculo mantém o e-mail');
select ok((select bool_and(not (e ? 'phone')) from c04_pages, jsonb_array_elements(rows) e where table_name = 'profiles'),
  'Telefone do perfil fica fora');
select ok((select bool_and(array(select jsonb_object_keys(e)) <@ array['id', 'full_name', 'professional_council',
    'council_number', 'council_uf']) from c04_pages, jsonb_array_elements(rows) e where table_name = 'profiles'),
  'Perfis saem só com as colunas da lista branca');
select throws_ok($$ insert into app.data_export_tables (table_name, scope, position) values ('x', 'member_profile', 999) $$,
  '23514', null, 'Perfil exige lista branca de colunas');
select ok((select bool_and(array(select jsonb_object_keys(e)) <@ array['id', 'organization_id', 'table_name', 'row_id',
    'action', 'old_data', 'new_data', 'actor_id', 'at']) from c04_pages, jsonb_array_elements(rows) e
  where table_name = 'audit_logs'), 'Auditoria sai só com as colunas da lista branca');
select is(app.data_export_strip('{"a": {"ip": 1, "b": [{"phone": 2, "c": 3}]}, "ip": 4}', array['ip', 'phone']),
  '{"a": {"b": [{"c": 3}]}}'::jsonb, 'Remoção de segredos vale em qualquer nível do JSON');
select ok((select rows::text !~ '"(ip|user_agent|token_hash|phone)"' from c04_pages where table_name = 'audit_logs'),
  'Segredos aninhados também saem das cópias da auditoria');
select ok((select rows::text like '%"keep": 1%' from c04_pages where table_name = 'audit_logs'),
  'Campos aninhados não secretos da auditoria são mantidos');
select ok((select bool_and(e ->> 'created_at' like '%+00:00') from c04_pages, jsonb_array_elements(rows) e
  where table_name = 'projects'), 'Datas saem em UTC');
select ok((select bool_and(coalesce(e ->> 'organization_id' = tests.org('A')::text, false)) from c04_pages, jsonb_array_elements(rows) e
  where table_name not in ('organizations', 'profiles')), 'Toda linha exportada tem a empresa A');

set local role service_role;
select isnt(
  public.data_export_page(current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid,
    'organization_members', 0, 1) -> 0 ->> 'id',
  public.data_export_page(current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid,
    'organization_members', 1, 1) -> 0 ->> 'id', 'Paginação avança sem repetir linha');
select is((select array_agg(attachment_id::text || ':' || size_bytes order by attachment_id) from public.data_export_files(
  current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid) where variant in ('display', 'thumb', 'original')), array[tests.c04(21)::text || ':10'],
  'Arquivos: só os concluídos da empresa A até o início, com o tamanho do anexo quando falta no Storage');
select is((select array_agg(attachment_id::text || ':' || size_bytes || ':' || object_key order by attachment_id) from public.data_export_files(
  current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid) where variant = 'report'),
  array[tests.c04(41)::text || ':20:org/' || tests.org('A') || '/project/' || tests.c04(1) || '/reports/' || tests.c04(41) || '/display'],
  'Arquivos: PDF de relatório emitido da empresa A entra; sem PDF ou de outra empresa, não');
select ok(not exists (select 1 from public.data_export_files(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid) where attachment_id = tests.c04(44)),
  'Arquivos: relatório finalizado depois do início fica fora, mesmo com o PDF gravado antes (as partes não se deslocam)');
select is((select variant || ':' || coalesce(object_key, 'sem objeto') from public.data_export_files(
  current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid) where attachment_id = tests.c04(45)),
  'report_missing:sem objeto', 'Arquivos: relatório finalizado antes do início sem PDF no Storage volta marcado, sem objeto');
-- Plano em páginas pela chave (attachment_id, variant): página de 1 traz a primeira linha, a seguinte começa depois dela.
create temp table c04_plano as select * from public.data_export_files(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid);
select is((select array_agg(attachment_id::text || '/' || variant) from public.data_export_files(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid, (select attachment_id from c04_plano order by attachment_id, variant limit 1),
  (select variant from c04_plano order by attachment_id, variant limit 1), 2)),
  (select array_agg(attachment_id::text || '/' || variant) from (select * from c04_plano order by attachment_id, variant offset 1 limit 2) x),
  'Arquivos: a página seguinte começa depois da última linha lida, na mesma ordem');
select ok((select bool_and(total = (select count(*) from c04_plano)) from c04_plano) and (select count(*) from c04_plano) > 2,
  'Arquivos: cada linha traz o total do plano, para conferir que a leitura foi inteira');
select throws_ok(format($$ select * from public.data_export_files(%L, %L, null, null, 1001) $$,
  current_setting('tests.c04_first'), current_setting('tests.c04_lease')), '22023', null, 'Página acima de 1000 linhas é recusada');
-- Anexo que fica visível depois da primeira leitura (gravação que começou antes do início): o plano não muda.
reset role;
insert into public.attachments (id, organization_id, project_id, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by) values
  (tests.c04(25), tests.org('A'), tests.c04(1), 10, repeat('a', 64), repeat('a', 64), 'complete', now(), tests.uid('admin_a'), tests.uid('admin_a'));
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', storage_key, '{"size": "10", "mimetype": "application/pdf"}'::jsonb from public.attachments where id = tests.c04(25);
set local role service_role;
select is((select array_agg(attachment_id::text || '/' || variant order by attachment_id, variant) from public.data_export_files(
  current_setting('tests.c04_first')::uuid, current_setting('tests.c04_lease')::uuid)),
  (select array_agg(attachment_id::text || '/' || variant order by attachment_id, variant) from c04_plano),
  'Arquivos: registro que aparece entre duas continuações não muda o plano (as partes não se deslocam)');
select throws_ok(format($$ select public.record_data_export_part(%L, %L, %L) $$,
  current_setting('tests.c04_first'), current_setting('tests.c04_lease'),
  jsonb_build_object('n', 1, 'path', tests.org('B') || '/' || current_setting('tests.c04_first') || '/parte-01-' || current_setting('tests.c04_lease') || '.zip',
    'bytes', 10, 'sha256', repeat('e', 64), 'files', 1)), '22023', null, 'Parte com caminho de outra empresa é recusada');
select throws_ok(format($$ select public.record_data_export_part(%L, %L, %L) $$,
  current_setting('tests.c04_first'), current_setting('tests.c04_lease'),
  jsonb_build_object('n', 1, 'path', tests.org('A') || '/' || current_setting('tests.c04_first') || '/parte-01.zip',
    'bytes', 10, 'sha256', repeat('e', 64), 'files', 1)), '22023', null, 'Parte sem a reserva no caminho é recusada');
select throws_ok(format($$ select public.record_data_export_part(%L, %L, %L) $$,
  current_setting('tests.c04_first'), current_setting('tests.c04_lease'),
  jsonb_build_object('n', 1, 'path', tests.org('A') || '/' || current_setting('tests.c04_first') || '/parte-01-' || gen_random_uuid() || '.zip',
    'bytes', 10, 'sha256', repeat('e', 64), 'files', 1)), '22023', null, 'Parte com a reserva de outra invocação é recusada');
select throws_ok(format($$ select public.record_data_export_part(%L, %L, %L) $$,
  current_setting('tests.c04_first'), current_setting('tests.c04_lease'),
  jsonb_build_object('n', 1, 'path', tests.org('A') || '/' || current_setting('tests.c04_first') || '/../x.zip',
    'bytes', 10, 'sha256', repeat('e', 64), 'files', 1)), '22023', null, 'Parte com caminho fora do padrão é recusada');
select throws_ok(format($$ select public.record_data_export_part(%L, %L, %L) $$,
  current_setting('tests.c04_first'), current_setting('tests.c04_lease'),
  jsonb_build_object('path', tests.org('A') || '/' || current_setting('tests.c04_first') || '/parte-01.zip',
    'bytes', 10, 'sha256', repeat('e', 64), 'files', 1)), '22023', null, 'Parte sem número é recusada');
select throws_ok(format($$ select public.finish_data_export(%L, %L) $$, current_setting('tests.c04_first'),
  current_setting('tests.c04_lease')), '23514', null, 'Exportação sem parte não fica pronta');
select lives_ok(format($$ select public.record_data_export_part(%L, %L, %L) $$,
  current_setting('tests.c04_first'), current_setting('tests.c04_lease'),
  jsonb_build_object('n', 1, 'path', tests.org('A') || '/' || current_setting('tests.c04_first') || '/parte-01-' || current_setting('tests.c04_lease') || '.zip',
    'bytes', 10, 'sha256', repeat('e', 64), 'files', 1)), 'Parte da própria exportação é registrada');
select throws_ok(format($$ select public.record_data_export_part(%L, %L, %L) $$,
  current_setting('tests.c04_first'), current_setting('tests.c04_lease'),
  jsonb_build_object('n', 1, 'path', tests.org('A') || '/' || current_setting('tests.c04_first') || '/parte-01-' || current_setting('tests.c04_lease') || '.zip',
    'bytes', 10, 'sha256', repeat('e', 64), 'files', 1)), '22023', null, 'Parte repetida é recusada');
-- Uma chamada só (BETWEEN repetiria a função, e a segunda já não tem reserva).
select lives_ok($$ select set_config('tests.c04_expires', public.finish_data_export(current_setting('tests.c04_first')::uuid,
  current_setting('tests.c04_lease')::uuid)::text, true) $$, 'Exportação concluída');
select ok(current_setting('tests.c04_expires')::timestamptz
  between now() + interval '23 hours 59 minutes' and now() + interval '24 hours 1 minute', 'Arquivos ficam 24 horas');
reset role;
select is((select count(*)::int from app.data_export_plans where export_id = current_setting('tests.c04_first')::uuid), 0,
  'Plano de arquivos é apagado quando a exportação termina');
set local role service_role;
select throws_ok($$ select public.record_data_export_links(current_setting('tests.c04_first')::uuid, tests.uid('eng_a')) $$,
  '42501', null, 'Só admin gera links');
select throws_ok($$ select public.record_data_export_links(current_setting('tests.c04_first')::uuid, tests.uid('admin_b')) $$,
  '42501', null, 'Admin de outra empresa não gera links desta');
select throws_ok($$ select public.record_data_export_links(current_setting('tests.c04_first')::uuid, null) $$,
  '22023', null, 'Autor nulo é recusado');
select lives_ok($$ select public.record_data_export_links(current_setting('tests.c04_first')::uuid, tests.uid('admin_a')) $$,
  'Geração de links registrada');
-- Cota: 10 gerações por hora por exportação (a primeira já foi); a 11ª é recusada, sem nova linha de auditoria.
select lives_ok($$ select public.record_data_export_links(current_setting('tests.c04_first')::uuid, tests.uid('admin_a'))
  from generate_series(1, 9) $$, 'Até 10 gerações por hora');
select throws_ok($$ select public.record_data_export_links(current_setting('tests.c04_first')::uuid, tests.uid('admin_a')) $$,
  'P0429', null, 'A 11ª geração na hora é recusada');
reset role;
select tests.login('admin_a');
select throws_ok($$ select public.record_data_export_links(current_setting('tests.c04_first')::uuid, tests.uid('admin_a')) $$,
  '42501', null, 'Admin não grava a trilha de links direto');
select is((select last_links_by from public.data_exports where id = current_setting('tests.c04_first')::uuid),
  tests.uid('admin_a'), 'Trilha mostra quem gerou os links');
select tests.logout();
select is((select status::text || coalesce(lease::text, '') from public.data_exports
  where id = current_setting('tests.c04_first')::uuid), 'ready', 'Pronta e sem reserva');

-- ---------------------------------------------------------------- cotas: 1 em andamento e 3 por 24 h
select tests.login('admin_a');
select lives_ok($$ select set_config('tests.c04_second', public.request_data_export(tests.org('A'))::text, true) $$,
  'Segunda exportação depois da primeira pronta');
select tests.logout();
set local role service_role;
select is(public.claim_data_export(current_setting('tests.c04_second')::uuid, current_setting('tests.c04_lease')::uuid),
  tests.org('A'), 'Segunda exportação reservada');
select lives_ok($$ select public.fail_data_export(current_setting('tests.c04_second')::uuid,
  current_setting('tests.c04_lease')::uuid, 'Falha simulada') $$, 'Falha registrada');
reset role;
select tests.login('admin_a');
select lives_ok($$ select public.request_data_export(tests.org('A')) $$, 'Terceira exportação depois de uma falha');
select tests.logout();
-- A terceira termina com falha (simulada direto no banco) para liberar a vaga de "em andamento".
update public.data_exports set status = 'failed', finished_at = now() where status = 'requested'
  and organization_id = tests.org('A');
-- Uma pronta e duas falhas: falha não gasta a cota de 3 (20270107000100; teto de falhas em 38_exportacao_falha_nao_gasta_cota).
select tests.login('admin_a');
select lives_ok($$ select public.request_data_export(tests.org('A')) $$, 'Falhas não gastam a cota de 3 em 24 horas');
select tests.logout();
update public.data_exports set status = 'failed', finished_at = now() where status = 'requested'
  and organization_id = tests.org('A');

-- Pedido que nunca começou (10 min) libera a vaga.
select tests.login('admin_b');
select lives_ok($$ select set_config('tests.c04_b', public.request_data_export(tests.org('B'))::text, true) $$,
  'Admin B solicita');
select tests.logout();
update public.data_exports set created_at = now() - interval '11 minutes' where id = current_setting('tests.c04_b')::uuid;
select tests.login('admin_b');
select lives_ok($$ select public.request_data_export(tests.org('B')) $$, 'Pedido parado há 10 min não bloqueia um novo');
select tests.logout();
select is((select status::text from public.data_exports where id = current_setting('tests.c04_b')::uuid), 'failed',
  'Pedido parado vira falha');

-- ---------------------------------------------------------------- limpeza dos ZIPs (sem pg_cron)
update public.data_exports set expires_at = now() - interval '1 minute' where id = current_setting('tests.c04_first')::uuid;
-- Exportação abandonada em andamento (reserva vencida há 11 min) de B, sem novo pedido da empresa.
update public.data_exports set status = 'running', started_at = now(), lease = gen_random_uuid(),
  lease_until = now() - interval '11 minutes' where status = 'requested' and organization_id = tests.org('B');
create temp table c04_clean (id uuid, organization_id uuid);
grant all on c04_clean to service_role;
set local role service_role;
insert into c04_clean select * from public.data_exports_to_clean(100);
reset role;
select ok(current_setting('tests.c04_first')::uuid in (select id from c04_clean), 'Exportação vencida entra na limpeza');
select ok((select bool_and(e.status in ('failed', 'ready')) from c04_clean c join public.data_exports e using (id)),
  'Limpeza não pega exportação em andamento');
select is((select count(*)::int from public.data_exports where organization_id = tests.org('B') and status = 'running'), 0,
  'Limpeza marca como falha o processamento abandonado');
select ok((select bool_and(cleanup_claimed_at is not null) from public.data_exports where id in (select id from c04_clean)),
  'Linhas da limpeza ficam reservadas');
set local role service_role;
select is((select count(*)::int from public.data_exports_to_clean(100)), 0, 'Reservadas não voltam em chamada simultânea');
select lives_ok($$ select public.mark_data_export_cleaned(current_setting('tests.c04_first')::uuid) $$, 'Limpeza marcada');
select throws_ok($$ select public.record_data_export_links(current_setting('tests.c04_first')::uuid, tests.uid('admin_a')) $$,
  '42501', null, 'Sem arquivos guardados não há link');
reset role;
-- Exportação com falha: sobrou um ZIP no bucket (remoção parcial); só limpa depois que o bucket esvazia.
insert into storage.objects (bucket_id, name) values ('org-exports',
  tests.org('A') || '/' || current_setting('tests.c04_second') || '/parte-01-' || current_setting('tests.c04_lease') || '.zip');
set local role service_role;
select throws_ok($$ select public.mark_data_export_cleaned(current_setting('tests.c04_second')::uuid) $$, '55000', null,
  'Limpeza não fecha com objeto remanescente no bucket');
reset role;
-- Outra exportação com falha, sem objetos no bucket, fecha normalmente.
select set_config('tests.c04_third', (select id::text from public.data_exports where status = 'failed'
  and organization_id = tests.org('A') and files_removed_at is null and cleanup_claimed_at is not null
  and id <> current_setting('tests.c04_second')::uuid limit 1), true);
set local role service_role;
select lives_ok($$ select public.mark_data_export_cleaned(current_setting('tests.c04_third')::uuid) $$,
  'Limpeza fecha com o bucket sem objetos da exportação');
reset role;
select is((select count(*)::int from public.audit_logs where table_name = 'data_exports'
  and row_id = current_setting('tests.c04_third') and old_data ->> 'files_removed_at' is null
  and new_data ->> 'files_removed_at' is not null), 1, 'Eliminação dos ZIPs de exportação com falha é auditada');
select is((select status::text || ':' || (files_removed_at is not null)::text from public.data_exports
  where id = current_setting('tests.c04_first')::uuid), 'expired:true', 'Vencida e sem arquivos');

-- ---------------------------------------------------------------- auditoria: troca de estado, não renovação de reserva
select is((select count(*)::int from public.audit_logs where table_name = 'data_exports'
  and row_id = current_setting('tests.c04_first') and action = 'UPDATE'), 13,
  'Auditoria registra trocas de estado, 10 gerações de link e a limpeza, não a renovação da reserva');
select is((select count(*)::int from public.audit_logs where table_name = 'data_exports'
  and row_id = current_setting('tests.c04_first') and new_data ->> 'last_links_by' is not null
  and actor_id = tests.uid('admin_a')), 10, 'Cada geração de link tem o admin como autor da auditoria');
select ok((select bool_and(not (new_data ?| array['links_in_window', 'links_window_start', 'cleanup_claimed_at']))
  from public.audit_logs where table_name = 'data_exports'), 'Contadores e reservas do servidor não vão para a auditoria');
select ok((select bool_and(not (coalesce(new_data, '{}') ? 'lease') and not (coalesce(old_data, '{}') ? 'lease'))
  from public.audit_logs where table_name = 'data_exports'), 'Reserva do servidor não vai para a auditoria');
select is((select count(*)::int from public.audit_logs where table_name = 'data_exports'
  and row_id = current_setting('tests.c04_first') and action = 'INSERT'), 1, 'Pedido auditado');

select is((select actor_id from public.audit_logs where table_name = 'data_exports'
  and row_id = current_setting('tests.c04_first') and new_data ->> 'last_links_by' is not null
  order by id limit 1), tests.uid('admin_a'), 'Auditoria da geração de links registra quem gerou');

-- Empresa suspensa pela plataforma não exporta (decisão a validar com produto e jurídico).
update public.organizations set suspended_at = now() where id = tests.org('B');
select tests.login('admin_b');
select throws_ok($$ select public.request_data_export(tests.org('B')) $$, '42501', null, 'Empresa suspensa não exporta');
select tests.logout();

select * from finish();
rollback;
