-- Membro suspenso ou retirado pela tela de equipe, com vínculo de obra ainda ativo: não lê mais nada da empresa nem da obra,
-- as gravações da fila (progresso, status, RDO, foto) são recusadas com 42501, e reativado pelo administrador ele volta a ler.
-- Quem atualiza o status é o administrador, pelo update de status que a tela faz (políticas e guard_member_change valem).
begin;
select plan(175);
\ir _fixtures.inc

create function tests.mr(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-7000-8000-d' || lpad(n::text, 11, '0'))::uuid
$$;
grant execute on function tests.mr(int) to anon, authenticated;

-- Tabelas da empresa e da obra que quem trabalha na obra lê (cada uma recebe linha na preparação abaixo).
create function tests.mr_tables() returns text[] language sql immutable as $$
  select array['projects', 'project_members', 'wbs_nodes', 'progress_entries', 'status_history', 'daily_reports', 'attachments',
    'documents', 'inspections', 'inspection_templates', 'nonconformities', 'project_updates', 'report_snapshots']
$$;
-- Uma verificação por tabela: com linhas (p_rows) ou sem nenhuma, vendo o que a pessoa logada vê.
create function tests.mr_check(p_label text, p_rows boolean) returns setof text language plpgsql as $$
declare t text; n bigint;
begin
  foreach t in array tests.mr_tables() loop
    execute format('select count(*) from public.%I', t) into n;
    return next ok((n > 0) = p_rows, p_label || (case when p_rows then ' lê ' else ' não lê ' end) || t);
  end loop;
end $$;
-- Qualquer outra tabela de public com organization_id (inclusive as que vierem depois): quem saiu não pode ter linha nela.
-- Ficam de fora a própria linha em organization_members e as próprias aceitações dos termos.
create function tests.mr_sweep() returns text language plpgsql as $$
declare t record; n bigint; leaks text := '';
begin
  for t in
    select c.relname from pg_class c join pg_namespace s on s.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'organization_id' and not a.attisdropped
    where s.nspname = 'public' and c.relkind in ('r', 'p') and c.relname not in ('organization_members', 'terms_acceptances')
    order by c.relname
  loop
    begin
      execute format('select count(*) from public.%I', t.relname) into n;
      if n > 0 then leaks := leaks || t.relname || ' '; end if;
    exception when insufficient_privilege then null;  -- sem grant: também não lê
    end;
  end loop;
  return trim(leaks);
end $$;

-- A atualização de status que a tela faz (RLS e guard_member_change valem para o administrador logado).
create function tests.mr_set_status(p_who text, p_status public.member_status) returns int language sql as $$
  with u as (
    update public.organization_members set status = p_status
    where organization_id = tests.org('A') and profile_id = tests.uid(p_who) returning 1
  ) select count(*)::int from u
$$;
grant execute on function tests.mr_tables(), tests.mr_check(text, boolean), tests.mr_sweep(), tests.mr_set_status(text, public.member_status) to authenticated;

-- ---------------------------------------------------------------- preparação: obra, vínculo do colaborador e dados da obra
insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values (tests.mr(1), tests.org('A'), 'MR-1', 'Obra MR DEMONSTRATIVA', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a'));
insert into public.project_members (organization_id, project_id, profile_id, can_update_services, created_by)
values (tests.org('A'), tests.mr(1), tests.uid('col_a'), true, tests.uid('admin_a'));
insert into public.wbs_nodes (id, organization_id, project_id, kind, name, measurement_method, requires_inspection, is_hidden_work, created_by) values
  (tests.mr(11), tests.org('A'), tests.mr(1), 'service', 'Alvenaria MR DEMONSTRATIVA', 'percent', false, false, tests.uid('admin_a')),
  (tests.mr(12), tests.org('A'), tests.mr(1), 'service', 'Reboco MR DEMONSTRATIVO', 'percent', true, false, tests.uid('admin_a'));
insert into public.attachments (id, organization_id, project_id, size_bytes, sha256_original, sha256_stored,
  upload_status, uploaded_at, author_id, created_by)
values (tests.mr(21), tests.org('A'), tests.mr(1), 10, repeat('a', 64), repeat('a', 64), 'complete', now(),
  tests.uid('admin_a'), tests.uid('admin_a'));
insert into storage.objects (bucket_id, name) select 'org-files', storage_key from public.attachments where id = tests.mr(21);
insert into public.documents (id, organization_id, project_id, title, category, created_by)
values (tests.mr(31), tests.org('A'), tests.mr(1), 'Documento MR DEMONSTRATIVO', 'legal', tests.uid('admin_a'));
insert into public.nonconformities (id, organization_id, project_id, origin, title, created_by)
values (tests.mr(41), tests.org('A'), tests.mr(1), 'other', 'NC MR DEMONSTRATIVA', tests.uid('admin_a'));
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.mr(51), tests.org('A'), tests.mr(1), 'progress', 'Aviso MR DEMONSTRATIVO', 'Texto DEMONSTRATIVO.', now(),
  tests.uid('admin_a'), tests.uid('admin_a'));
insert into public.report_snapshots (id, organization_id, project_id, kind, period_start, period_end, data, content_hash,
  pdf_sha256, pdf_size_bytes, publish_to_client, generated_at, created_by)
values (tests.mr(61), tests.org('A'), tests.mr(1), 'photo', '2026-12-01', '2026-12-07', '{}', repeat('b', 64), repeat('c', 64), 20,
  false, now(), tests.uid('admin_a'));

-- Progresso e status pelo colaborador, e a FVS e o RDO pelo engenheiro (como o app).
select tests.login('col_a');
select public.change_service_status(tests.mr(11), 'in_progress');
select public.update_service_progress(tests.mr(11), 10);
select public.change_service_status(tests.mr(12), 'in_progress');
select public.change_service_status(tests.mr(12), 'finished');
select tests.login('eng_a');
select set_config('tests.mr_tpl', public.create_inspection_template(tests.org('A'), 'Modelo MR DEMONSTRATIVO')::text, true);
select public.save_inspection_template_draft(current_setting('tests.mr_tpl')::uuid, '[{"text":"Item MR DEMONSTRATIVO"}]');
select public.publish_inspection_template(current_setting('tests.mr_tpl')::uuid);
select public.start_inspection(tests.mr(12), current_setting('tests.mr_tpl')::uuid);
select public.save_daily_report_draft(tests.org('A'), tests.mr(1), tests.mr(71), date '2026-11-03', 0, 'sun', 'cloud', true, true,
  '[]'::jsonb, true, null, null, null);
select tests.logout();

-- ---------------------------------------------------------------- antes: os dois leem tudo (senão o zero não prova nada)
select tests.login('col_a');
select * from tests.mr_check('Colaborador ativo', true);
select tests.login('eng_a');
select * from tests.mr_check('Engenheiro ativo', true);
select tests.logout();
select ok(exists (select 1 from storage.objects where bucket_id = 'org-files' and name in
  (select storage_key from public.attachments where id = tests.mr(21))), 'O arquivo da obra existe no bucket (o zero abaixo não é bucket vazio)');

-- ---------------------------------------------------------------- uma volta: sai, nada lê nem grava; volta, lê e grava
create function tests.mr_cycle(p_who text, p_status public.member_status) returns setof text language plpgsql as $$
declare who text := p_who || ' ' || p_status::text;
begin
  perform tests.login('admin_a');
  return next is(tests.mr_set_status(p_who, p_status), 1, 'Administrador passa ' || p_who || ' para ' || p_status::text);

  perform tests.login(p_who);
  return next is((select count(*)::int from public.organization_members
    where organization_id = tests.org('A') and profile_id <> auth.uid()), 0, who || ' não vê a equipe');
  return query select * from tests.mr_check(who, false);
  return next is(tests.mr_sweep(), '', who || ': nenhuma outra tabela com organization_id entrega linha');
  return next is((select count(*)::int from public.organizations), 0, who || ' não lê a empresa');
  return next is((select count(*)::int from storage.objects where bucket_id = 'org-files'), 0, who || ' não lê o bucket direto');

  -- Gravações que a fila do aparelho reenvia.
  return next throws_ok(format('select public.change_service_status(%L, %L)', tests.mr(11), 'finished'), '42501', null,
    who || ': mudança de status é recusada');
  return next throws_ok(format('select public.update_service_progress(%L, 90)', tests.mr(11)), '42501', null,
    who || ': progresso é recusado');
  return next throws_ok(format($f$ select public.save_daily_report_draft(%L, %L, %L, date '2026-11-04', 0, 'sun', 'cloud', true, true,
    '[]'::jsonb, true, null, null, null) $f$, tests.org('A'), tests.mr(1), tests.mr(72)), '42501', null, who || ': RDO é recusado');
  -- A foto entra pela função do servidor, que recebe quem enviou: roda como o dono, com a pessoa como autor.
  perform tests.logout();
  return next throws_ok(format('select public.reserve_project_photo(%L, %L, %L, %L)', tests.uid(p_who), tests.org('A'), tests.mr(1),
    tests.mr(22)), '42501', null, who || ': envio de foto é recusado');
  perform set_config('request.jwt.claim.sub', '', true);

  perform tests.login('admin_a');
  return next is(tests.mr_set_status(p_who, 'active'), 1, 'Administrador reativa ' || p_who);

  perform tests.login(p_who);
  return query select * from tests.mr_check(p_who || ' reativado', true);
  return next lives_ok(format('select public.update_service_progress(%L, %s)', tests.mr(11),
    5 + 5 * (select count(*) from public.progress_entries where wbs_node_id = tests.mr(11))), p_who || ' reativado grava progresso');
  perform tests.logout();
end $$;
select * from tests.mr_cycle('col_a', 'suspended');
select * from tests.mr_cycle('col_a', 'revoked');
select * from tests.mr_cycle('eng_a', 'suspended');
select * from tests.mr_cycle('eng_a', 'revoked');

select * from finish();
rollback;
