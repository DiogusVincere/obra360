-- Exportação completa (20270108000100): páginas por bytes, estado gravado com a parte, arquivos ausentes, PDF de RDO,
-- uma exportação pronta por empresa, conferência de espaço e auditoria dos retratos sem a árvore.
begin;
select plan(29);
\ir _fixtures.inc
-- As chamadas de servidor rodam como service_role e usam os helpers de teste.
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

create function tests.exp(p_n int) returns uuid language sql immutable as $$
  select ('41410000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.exp(int) to anon, authenticated, service_role;

-- Dados DEMONSTRATIVOS.
insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by) values
  (tests.exp(1), tests.org('A'), 'E1', 'Obra E1 DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.exp(2), tests.org('B'), 'E2', 'Obra E2 DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_b'));
insert into public.progress_snapshots (id, organization_id, project_id, kind, physical_percent, validated_percent,
  weights_defaulted, tree, created_by)
select tests.exp(10 + n), tests.org('A'), tests.exp(1), 'manual', n, 0, false,
  jsonb_build_array(jsonb_build_object('name', repeat('x', 5000))), tests.uid('eng_a')
from generate_series(1, 5) n;

-- ---------------------------------------------------------------- auditoria dos retratos
select is((select count(*)::int from public.audit_logs where table_name = 'progress_snapshots'
  and row_id = tests.exp(11)::text and action = 'INSERT'), 1, 'Retrato novo continua auditado');
select ok((select not (new_data ? 'tree') and new_data ->> 'physical_percent' = '1'
    and new_data ->> 'created_by' = tests.uid('eng_a')::text
  from public.audit_logs where table_name = 'progress_snapshots' and row_id = tests.exp(11)::text),
  'A auditoria guarda quem fez e os percentuais, sem a cópia da árvore');
select ok((select tree -> 0 ? 'name' from public.progress_snapshots where id = tests.exp(11)), 'O retrato guarda a árvore');

-- Anexos: 21 com objeto, 22 sem; 23 é de outra empresa, sem objeto.
insert into public.attachments (id, organization_id, project_id, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by) values
  (tests.exp(21), tests.org('A'), tests.exp(1), 10, repeat('a', 64), repeat('a', 64), 'complete', now(), tests.uid('admin_a'), tests.uid('admin_a')),
  (tests.exp(22), tests.org('A'), tests.exp(1), 10, repeat('a', 64), repeat('a', 64), 'complete', now(), tests.uid('admin_a'), tests.uid('admin_a')),
  (tests.exp(23), tests.org('B'), tests.exp(2), 10, repeat('a', 64), repeat('a', 64), 'complete', now(), tests.uid('admin_b'), tests.uid('admin_b'));
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', storage_key, '{"size": "10", "mimetype": "application/pdf"}' from public.attachments where id = tests.exp(21);
-- PDFs de RDO: 31 com objeto, 32 sem; 33 é de outra empresa; 34 foi gravado depois do início.
insert into app.daily_report_pdf_files (id, organization_id, project_id, created_at, created_by, size_bytes, sha256) values
  (tests.exp(31), tests.org('A'), tests.exp(1), now(), tests.uid('admin_a'), 30, repeat('b', 64)),
  (tests.exp(32), tests.org('A'), tests.exp(1), now(), tests.uid('admin_a'), 30, repeat('b', 64)),
  (tests.exp(33), tests.org('B'), tests.exp(2), now(), tests.uid('admin_b'), 30, repeat('b', 64)),
  (tests.exp(34), tests.org('A'), tests.exp(1), now() + interval '1 minute', tests.uid('admin_a'), 30, repeat('b', 64));
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', 'org/' || organization_id || '/project/' || project_id || '/rdo/' || id || '/display', '{"size": "30"}'
from app.daily_report_pdf_files where id in (tests.exp(31), tests.exp(33), tests.exp(34));

-- ---------------------------------------------------------------- permissões
select ok(not has_function_privilege(r, f, 'execute'), r || ' não executa ' || f)
from unnest(array['anon', 'authenticated']) r, unnest(array['public.data_export_state(uuid,uuid)',
  'public.data_export_page(uuid,uuid,text,bigint,int,jsonb,int)', 'public.record_data_export_part(uuid,uuid,jsonb,jsonb)']) f;

-- ---------------------------------------------------------------- primeira exportação
create function tests.exp_part(p_export uuid, p_n int) returns jsonb language sql stable as $$
  select jsonb_build_object('n', p_n, 'path', tests.org('A') || '/' || p_export || '/parte-0' || p_n || '-' || tests.exp(90) || '.zip',
    'bytes', 10, 'sha256', repeat('e', 64), 'files', 1);
$$;
grant execute on function tests.exp_part(uuid, int) to service_role;

select tests.login('admin_a');
select set_config('tests.exp_first', public.request_data_export(tests.org('A'))::text, true);
select tests.logout();
set local role service_role;
select public.claim_data_export(current_setting('tests.exp_first')::uuid, tests.exp(90));
select throws_ok(format($$ select public.data_export_state(%L, gen_random_uuid()) $$, current_setting('tests.exp_first')),
  '55P03', null, 'O estado exige a reserva vigente');
select throws_ok(format($$ select public.record_data_export_part(%L, tests.exp(90), tests.exp_part(%L, 1), '{}') $$,
  current_setting('tests.exp_first'), current_setting('tests.exp_first')), '22023', null,
  'Parte de dados sem o plano de arquivos é recusada');

create temp table exp_plano as
  select * from public.data_export_files(current_setting('tests.exp_first')::uuid, tests.exp(90));
select is((select array_agg(variant order by variant) from exp_plano where attachment_id = tests.exp(22)),
  array['display_missing', 'record'], 'Anexo concluído sem objeto fica marcado, com o registro nos dados');
select is((select array_agg(variant order by variant) from exp_plano where attachment_id = tests.exp(21)),
  array['display', 'record'], 'Anexo com objeto não é marcado');
select is((select object_key from exp_plano where attachment_id = tests.exp(22) and variant = 'display_missing'), null,
  'Arquivo ausente não tem objeto a baixar');
select is((select string_agg(variant || ':' || (object_key is not null), ',' order by variant) from exp_plano
  where attachment_id in (tests.exp(31), tests.exp(32), tests.exp(33), tests.exp(34))), 'rdo:true,rdo_missing:false',
  'PDF de RDO da empresa entra até o início; o que falta fica marcado; de outra empresa, não');
select is((select count(*)::int from exp_plano where attachment_id = tests.exp(23)), 0, 'Anexo de outra empresa fica fora');

-- Páginas por bytes: cada retrato tem mais de 5 mil bytes.
select is(jsonb_array_length(public.data_export_page(current_setting('tests.exp_first')::uuid, tests.exp(90),
  'progress_snapshots', 0, 1000, null, 1)), 1, 'Teto menor que uma linha ainda traz uma linha');
select is(jsonb_array_length(public.data_export_page(current_setting('tests.exp_first')::uuid, tests.exp(90),
  'progress_snapshots', 0, 1000, null, 8000)), 2, 'A página para na linha que alcança o teto');
select is(jsonb_array_length(public.data_export_page(current_setting('tests.exp_first')::uuid, tests.exp(90),
  'progress_snapshots', 0, 1000)), 5, 'Sem teto de bytes, a página traz todas');
reset role;
select is_empty($$ select t.table_name, a.attname from app.data_export_tables t
  join pg_index i on i.indrelid = format('public.%I', t.table_name)::regclass and i.indisprimary
  join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
  where a.attname !~ '^(id|.+_id)$' $$, 'Toda chave primária exportada é um identificador (é o que o cursor guarda)');

create function tests.exp_walk(p_export uuid) returns uuid[] language plpgsql as $$
declare
  v_page jsonb;
  v_after jsonb;
  v_ids uuid[] := '{}';
begin
  for i in 1..20 loop
    v_page := public.data_export_page(p_export, tests.exp(90), 'progress_snapshots', 0, 1000, v_after, 8000);
    exit when v_page = '[]';
    v_ids := v_ids || array(select (e ->> 'id')::uuid from jsonb_array_elements(v_page) e);
    v_after := (v_page -> -1) - 'tree';
  end loop;
  return v_ids;
end $$;
grant execute on function tests.exp_walk(uuid) to service_role;
set local role service_role;
select is((select array_agg(x order by x) from unnest(tests.exp_walk(current_setting('tests.exp_first')::uuid)) x),
  (select array_agg(tests.exp(10 + n)) from generate_series(1, 5) n),
  'Seguir o cursor até a página vazia traz cada linha uma vez');

-- Estado gravado com a parte.
select is(public.data_export_state(current_setting('tests.exp_first')::uuid, tests.exp(90)), null, 'Sem parte, sem estado');
select public.record_data_export_part(current_setting('tests.exp_first')::uuid, tests.exp(90),
  tests.exp_part(current_setting('tests.exp_first')::uuid, 1), '{"n": 1}');
select public.record_data_export_part(current_setting('tests.exp_first')::uuid, tests.exp(90),
  tests.exp_part(current_setting('tests.exp_first')::uuid, 2));
select is(public.data_export_state(current_setting('tests.exp_first')::uuid, tests.exp(90)), '{"n": 1}'::jsonb,
  'O estado volta igual, e a parte de arquivos não mexe nele');
select public.finish_data_export(current_setting('tests.exp_first')::uuid, tests.exp(90));
reset role;
select tests.login('admin_a');
select is((select missing_files from public.data_exports where id = current_setting('tests.exp_first')::uuid), 2,
  'O administrador vê quantos arquivos faltaram');

-- ---------------------------------------------------------------- a nova substitui a anterior
select set_config('tests.exp_second', public.request_data_export(tests.org('A'))::text, true);
select tests.logout();
insert into public.data_exports (id, organization_id, created_by, status, finished_at, expires_at)
values (tests.exp(80), tests.org('B'), tests.uid('admin_b'), 'ready', now(), now() + interval '1 day');
set local role service_role;
select public.claim_data_export(current_setting('tests.exp_second')::uuid, tests.exp(90));
select public.record_data_export_part(current_setting('tests.exp_second')::uuid, tests.exp(90),
  tests.exp_part(current_setting('tests.exp_second')::uuid, 1));
reset role;
select is((select status::text from public.data_exports where id = current_setting('tests.exp_first')::uuid), 'ready',
  'Enquanto a nova não termina, a anterior continua disponível');
set local role service_role;
select public.finish_data_export(current_setting('tests.exp_second')::uuid, tests.exp(90));
reset role;
select is((select string_agg(status::text, ',' order by status::text) from public.data_exports
  where id in (current_setting('tests.exp_first')::uuid, current_setting('tests.exp_second')::uuid)), 'expired,ready',
  'A nova pronta vence a anterior');
select is((select status::text from public.data_exports where id = tests.exp(80)), 'ready', 'A de outra empresa não muda');
set local role service_role;
select ok(current_setting('tests.exp_first')::uuid in (select id from public.data_exports_to_clean(100)),
  'A substituída entra na limpeza dos ZIPs');
reset role;

-- ---------------------------------------------------------------- espaço
insert into storage.objects (bucket_id, name, metadata)
values ('org-exports', tests.org('B') || '/' || tests.exp(80) || '/parte-01-x.zip', '{"size": "2000000000"}');
select tests.login('admin_a');
select throws_ok($$ select public.request_data_export(tests.org('A')) $$, 'P0507', null,
  'Sem espaço para os ZIPs, o pedido é recusado');
select tests.logout();

select * from finish();
rollback;
