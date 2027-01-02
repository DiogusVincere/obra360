-- C-02 · Isolamento, fonte congelada e armazenamento da exportação de RDO.
begin;
select plan(136);
\ir _fixtures.inc
-- Esta rodada gera muitos PDFs numa transação: a cota diária de PDF (20270108000200) não vale aqui.
create or replace function app.pdf_daily_limits() returns table (org_per_day int, global_per_day int)
language sql stable set search_path = '' as $$ select 100000, 100000 $$;

create function tests.rdo_pdf_id(n integer) returns uuid language sql immutable as $$
  select ('40000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function tests.rdo_pdf_day(n integer) returns date language sql stable as $$
  select (now() at time zone 'America/Sao_Paulo')::date - n;
$$;
grant usage on schema tests to service_role;
grant execute on function tests.org(text), tests.uid(text), tests.rdo_pdf_id(integer), tests.rdo_pdf_day(integer)
  to service_role;
grant execute on function tests.rdo_pdf_id(integer), tests.rdo_pdf_day(integer) to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by)
values (tests.rdo_pdf_id(1), tests.org('A'), 'RDO-PDF-1', 'Obra PDF DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.rdo_pdf_id(2), tests.org('A'), 'RDO-PDF-2', 'Segunda obra DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.rdo_pdf_id(3), tests.org('B'), 'RDO-PDF-3', 'Outra empresa DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_b'));
insert into public.project_members (organization_id, project_id, profile_id, created_by)
values (tests.org('A'), tests.rdo_pdf_id(1), tests.uid('col_a'), tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.rdo_pdf_id(4), tests.org('A'), 'Cliente DEMONSTRATIVO', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
values (tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_id(4), tests.uid('admin_a'));

select tests.login('eng_a');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_id(10), tests.rdo_pdf_day(3),
  0, 'sun', 'cloud', true, true, p_no_activity => true, p_operation => tests.rdo_pdf_id(30)), 1, 'Engenheiro prepara RDO da exportação pela fila');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_id(10), tests.rdo_pdf_day(3),
  0, 'sun', 'cloud', true, true, p_no_activity => true, p_operation => tests.rdo_pdf_id(30)), 1,
  'Retentativa da fila preserva a revisão');
select throws_ok($$ select public.close_daily_report(tests.rdo_pdf_id(10), 0) $$,
  '40001', null, 'Fechamento exige a revisão confirmada do rascunho');
select lives_ok($$ select public.close_daily_report(tests.rdo_pdf_id(10), 1) $$, 'Fecha RDO que pertence ao período');
select is(public.add_daily_report_addendum(tests.rdo_pdf_id(10), 'Primeiro adendo DEMONSTRATIVO', tests.rdo_pdf_id(20)),
  tests.rdo_pdf_id(20), 'RDO fechado tem adendo para a fonte');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_id(11), tests.rdo_pdf_day(2), 0),
  1, 'Cria rascunho dentro do período');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_id(12), tests.rdo_pdf_day(5),
  0, 'sun', 'cloud', true, true, p_no_activity => true), 1, 'Grava RDO fora do período');
reset role;
-- Simula registro fechado antes do trigger de captura de nome/código.
alter table app.daily_report_closure_proofs disable trigger capture_project_identity;
select tests.login('eng_a');
select lives_ok($$ select public.close_daily_report(tests.rdo_pdf_id(12), 1) $$, 'Fecha RDO legado fora do período');
reset role;
alter table app.daily_report_closure_proofs enable trigger capture_project_identity;
select tests.login('eng_a');
select is(public.save_daily_report_draft(tests.org('A'), tests.rdo_pdf_id(2), tests.rdo_pdf_id(13), tests.rdo_pdf_day(3),
  0, 'sun', 'cloud', true, true, p_no_activity => true), 1, 'Grava RDO da outra obra no mesmo dia');
select lives_ok($$ select public.close_daily_report(tests.rdo_pdf_id(13), 1) $$, 'Fecha RDO da outra obra');
select tests.logout();

select ok(has_function_privilege('service_role', signature, 'EXECUTE')
  and not has_function_privilege('anon', signature, 'EXECUTE')
  and not has_function_privilege('authenticated', signature, 'EXECUTE'), signature || ' só tem grant de serviço')
from (values
  ('public.prepare_rdo_pdf(uuid,uuid,uuid,date,date)'),
  ('public.finalize_rdo_pdf(uuid,uuid,uuid,uuid,bigint,text,uuid)'),
  ('public.release_rdo_pdf(uuid,uuid,uuid,uuid,uuid,boolean)')
) as rpc(signature);
select ok(c.relrowsecurity and c.relforcerowsecurity, c.relname || ' exige FORCE RLS')
from pg_class c where c.oid in ('app.daily_report_exports'::regclass, 'app.daily_report_pdf_files'::regclass,
  'app.daily_report_pdf_leases'::regclass, 'app.daily_report_pdf_attempts'::regclass);
select ok(not has_table_privilege(role_name, relation, 'SELECT')
  and not has_table_privilege(role_name, relation, 'INSERT')
  and not has_table_privilege(role_name, relation, 'UPDATE')
  and not has_table_privilege(role_name, relation, 'DELETE')
  and not has_table_privilege(role_name, relation, 'TRUNCATE'),
  role_name || ' não acessa nem altera ' || relation)
from (values ('anon'), ('authenticated'), ('service_role')) actors(role_name)
cross join (values ('app.daily_report_exports'), ('app.daily_report_pdf_files'), ('app.daily_report_pdf_leases'),
  ('app.daily_report_pdf_attempts')) relations(relation);

create temp table rdo_pdf_samples (kind text primary key, result jsonb not null);
grant insert, select on rdo_pdf_samples to service_role;
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('admin_b'), tests.org('A'), tests.rdo_pdf_id(1),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)) $$, '42501', null, 'Admin de outra empresa não prepara a exportação');
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('admin_a'), tests.org('A'), tests.rdo_pdf_id(3),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)) $$, '42501', null, 'Obra fora da empresa informada não é exportada');
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('cli_a'), tests.org('A'), tests.rdo_pdf_id(1),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)) $$, '42501', null, 'Cliente vinculado não prepara a exportação');
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('col_a'), tests.org('A'), tests.rdo_pdf_id(1),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)) $$, '42501', null, 'Colaborador atribuído não prepara a exportação');
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('col_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)) $$, '42501', null, 'Colaborador de outra obra não prepara a exportação');
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  tests.rdo_pdf_day(31), tests.rdo_pdf_day(0)) $$, '23514', null, 'Servidor rejeita mais de 31 dias');
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  tests.rdo_pdf_day(2), tests.rdo_pdf_day(2)) $$, '23514', 'Nenhum RDO fechado nesse período', 'Rascunho isolado não gera PDF');
insert into rdo_pdf_samples (kind, result)
values ('legada', public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_day(5), tests.rdo_pdf_day(5)));
insert into rdo_pdf_samples (kind, result)
values ('original', public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)));
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
update public.projects set name = 'Obra renomeada DEMONSTRATIVA', code = 'RDO-PDF-RENOMEADA' where id = tests.rdo_pdf_id(1);
set local role service_role;
insert into rdo_pdf_samples (kind, result)
values ('repetida', public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)));
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();

select is((select result->'source'->>'project_code' from rdo_pdf_samples where kind = 'legada'),
  tests.rdo_pdf_id(1)::text, 'RDO legado usa o ID da obra sem consultar a identificação atual');
select ok((select not (result->'source'->'reports'->0 ?| array['ip', 'user_agent']) from rdo_pdf_samples where kind = 'original'),
  'IP e agente do navegador ficam fora da fonte');
select is((select result->'source'->>'version' from rdo_pdf_samples where kind = 'original'), '1', 'Fonte tem versão explícita');
select is((select jsonb_array_length(result->'source'->'reports') from rdo_pdf_samples where kind = 'original'),
  1, 'Fonte ignora rascunho, outra obra e RDO fora do período');
select is((select result->'source'->'reports'->0->>'id' from rdo_pdf_samples where kind = 'original'),
  tests.rdo_pdf_id(10)::text, 'Fonte inclui o RDO fechado da obra e período corretos');
select is((select result->'source'->'reports'->0->>'content_hash' from rdo_pdf_samples where kind = 'original'),
  (select content_hash from public.daily_reports where id = tests.rdo_pdf_id(10)), 'Fonte mantém hash original do RDO');
select is((select result->'source'->'reports'->0->'addenda'->0->>'text' from rdo_pdf_samples where kind = 'original'),
  'Primeiro adendo DEMONSTRATIVO', 'Fonte inclui adendos');
select is((select result->>'id' from rdo_pdf_samples where kind = 'original'),
  (select result->>'id' from rdo_pdf_samples where kind = 'repetida'), 'Renomear a obra não muda a fonte fechada nem o id da exportação');
select is((select result->>'canRender' from rdo_pdf_samples where kind = 'original'), 'true',
  'Primeira reserva pode renderizar');
select is((select result->>'canRender' from rdo_pdf_samples where kind = 'repetida'), 'false',
  'Segunda chamada não pode renderizar durante a primeira reserva');
select is((select result->'source' from rdo_pdf_samples where kind = 'repetida'), 'null'::jsonb,
  'Segunda chamada não recebe fonte enquanto a primeira renderiza');
select is((select e.source_hash from app.daily_report_exports e join rdo_pdf_samples s on e.id = (s.result->>'id')::uuid
  where s.kind = 'original'), (select app.sha256_jsonb(result->'source') from rdo_pdf_samples where kind = 'original'),
  'A origem congelada tem seu próprio hash canônico');

select tests.login('eng_a');
select is(public.add_daily_report_addendum(tests.rdo_pdf_id(10), 'Segundo adendo DEMONSTRATIVO', tests.rdo_pdf_id(21)),
  tests.rdo_pdf_id(21), 'Registra adendo após preparar a primeira exportação');
select tests.logout();
set local role service_role;
insert into rdo_pdf_samples (kind, result)
values ('nova', public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)));
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select isnt((select result->>'id' from rdo_pdf_samples where kind = 'original'),
  (select result->>'id' from rdo_pdf_samples where kind = 'nova'), 'Novo adendo gera nova exportação');
select is((select jsonb_array_length(source->'reports'->0->'addenda') from app.daily_report_exports
  where id = (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original')), 1,
  'Fonte anterior continua congelada');
select is((select jsonb_array_length(result->'source'->'reports'->0->'addenda') from rdo_pdf_samples where kind = 'nova'),
  2, 'Nova fonte incorpora os dois adendos');
select is((select row(result->'source'->>'project_name', result->'source'->>'project_code')::text
  from rdo_pdf_samples where kind = 'nova'), '("Obra PDF DEMONSTRATIVA",RDO-PDF-1)',
  'Nova fonte mantém nome e código de obra registrados no fechamento');

set local role service_role;
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$,
  '23514', 'PDF indisponível no armazenamento', 'Finalização exige que o arquivo exista');
reset role;
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', 'org/' || tests.org('A') || '/project/' || tests.rdo_pdf_id(1) || '/rdo/' || (result->>'id') || '/display',
  jsonb_build_object('size', 10, 'mimetype', 'application/pdf')
from rdo_pdf_samples where kind = 'original';
select set_config('storage.allow_delete_query', 'true', true);
select lives_ok($$ update storage.objects set last_accessed_at = now() where bucket_id = 'org-files'
  and name like '%/rdo/' || (select result->>'id' from rdo_pdf_samples where kind = 'original') || '/display' $$,
  'A manutenção de metadados de acesso continua permitida');
select throws_ok($$ update storage.objects set metadata = '{}' where bucket_id = 'org-files'
  and name like '%/rdo/' || (select result->>'id' from rdo_pdf_samples where kind = 'original') || '/display' $$,
  '42501', 'PDF de RDO registrado é evidência: não pode ser apagado nem substituído', 'Objeto imutável no Storage');
select throws_ok($$ delete from storage.objects where bucket_id = 'org-files'
  and name like '%/rdo/' || (select result->>'id' from rdo_pdf_samples where kind = 'original') || '/display' $$,
  '42501', 'PDF de RDO registrado é evidência: não pode ser apagado nem substituído', 'Objeto do PDF não pode ser apagado');

set local role service_role;
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(2),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$,
  '42501', null, 'Mesmo engenheiro não finaliza o id em outra obra');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('admin_b'), tests.org('B'), tests.rdo_pdf_id(3),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$,
  '42501', null, 'Admin não finaliza o id de outra empresa');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('cli_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$,
  '42501', null, 'Cliente vinculado não finaliza');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('col_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$,
  '42501', null, 'Colaborador atribuído não finaliza');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 11, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$,
  '23514', null, 'Finalização recusa o tamanho divergente');
select is(public.finalize_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')),
  repeat('a', 64), 'Finaliza com o hash registrado');
select is(public.finalize_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')),
  repeat('a', 64), 'Repetição idêntica confirma sem duplicar');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 10, repeat('b', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$,
  '23514', null, 'Retentativa com outro hash não altera o PDF');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is((select count(*)::int from public.attachments where id = (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original')),
  0, 'PDF do RDO não aparece nos anexos comuns do C-01');
select is((select row(f.size_bytes, f.sha256)::text from app.daily_report_pdf_files f
  join app.daily_report_exports e on f.id = e.pdf_attachment_id
  where e.id = (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original')),
  '(10,' || repeat('a', 64) || ')', 'Finalização vincula exatamente um arquivo privado com seu tamanho e hash');
select is((select count(*)::int from public.integrity_ledger where entity = 'daily_report_exports'
  and entity_id = (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original') and content_hash = repeat('a', 64)),
  1, 'Finalização registra exatamente uma entrada no encadeamento');
select throws_ok($$ update app.daily_report_exports set source = '{}' where id =
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova') $$, '42501', null, 'Fonte pendente também é imutável');
select throws_ok($$ update app.daily_report_exports set pdf_sha256 = repeat('b', 64) where id =
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original') $$, '42501', null, 'Hash do PDF finalizado não muda');
select throws_ok($$ delete from app.daily_report_exports where id =
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original') $$, '42501', null, 'Exportação não pode ser apagada');
select throws_ok('truncate app.daily_report_exports cascade', '42501', null, 'Exportação não pode ser truncada');
select throws_ok($$ update app.daily_report_pdf_files set size_bytes = 11 where id =
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original') $$, '42501', null, 'Arquivo privado é imutável');
select throws_ok($$ delete from app.daily_report_pdf_files where id =
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original') $$, '42501', null, 'Arquivo privado não pode ser apagado');
select throws_ok('truncate app.daily_report_pdf_files cascade', '42501', null, 'Arquivo privado não pode ser truncado');

select set_config('tests.rdo_pdf_export', (select result->>'id' from rdo_pdf_samples where kind = 'original'), true);
select tests.login('col_a');
select is(public.can_download_project_pdf(current_setting('tests.rdo_pdf_export')::uuid, true), false,
  'Colaborador não obtém o PDF de RDO pela rota genérica de documentos do C-01');
select tests.login('cli_a');
select is(public.can_download_project_pdf(current_setting('tests.rdo_pdf_export')::uuid, false), false,
  'Cliente vinculado não obtém o PDF de RDO pela rota genérica do C-01');
select tests.logout();
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('cli_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(3)) $$, '42501', null, 'Cliente sem vínculo não prepara PDF');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('cli_a'), tests.org('A'), tests.rdo_pdf_id(2),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$,
  '42501', null, 'Cliente sem vínculo não finaliza PDF');

-- Liberação da reserva quando a geração falha: só o pedido dono do token apaga a própria reserva.
select throws_ok($$ select public.release_rdo_pdf(tests.uid('admin_b'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'nova')) $$, '42501', null,
  'Admin de outra empresa não libera a reserva');
select throws_ok($$ select public.release_rdo_pdf(tests.uid('cli_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'nova')) $$, '42501', null,
  'Cliente vinculado não libera a reserva');
select throws_ok($$ select public.release_rdo_pdf(tests.uid('col_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'nova')) $$, '42501', null,
  'Colaborador atribuído não libera a reserva');
select throws_ok($$ select public.release_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(2),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'nova')) $$, '42501', null,
  'Mesmo engenheiro não libera o id em outra obra');
select is(public.release_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'original'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')), false,
  'Exportação finalizada não tem reserva a liberar');
select is(public.release_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova'), pg_catalog.gen_random_uuid()), false,
  'Token de outro pedido não libera a reserva');
select is(public.release_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'nova')), true,
  'Dono do token libera a reserva da geração que falhou');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is((select count(*)::int from app.daily_report_pdf_leases where export_id = (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova')), 0,
  'Liberação apaga a reserva sem gravar PDF');
set local role service_role;
insert into rdo_pdf_samples (kind, result) values ('liberada', public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)));
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is((select row(l.result->>'id' = n.result->>'id', l.result->>'canRender')::text
  from rdo_pdf_samples l, rdo_pdf_samples n where l.kind = 'liberada' and n.kind = 'nova'), '(t,true)',
  'Retentativa logo após a liberação reaproveita a exportação e pode renderizar');
select is((select result->>'leaseToken' from rdo_pdf_samples where kind = 'repetida'), null,
  'Chamada sem reserva não recebe token');
-- Simula pedido atrasado: a reserva vence e outro pedido a retoma antes da liberação do primeiro.
update app.daily_report_pdf_leases set expires_at = clock_timestamp() - interval '1 second' where export_id = (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'liberada');
set local role service_role;
insert into rdo_pdf_samples (kind, result) values ('retomada', public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1), tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)));
select ok((select (r.result->>'canRender')::boolean and r.result->>'leaseToken' <> l.result->>'leaseToken'
  from rdo_pdf_samples r, rdo_pdf_samples l where r.kind = 'retomada' and l.kind = 'liberada'),
  'Reserva vencida é retomada com outro token');
select is(public.release_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'liberada'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'liberada')), false,
  'Pedido atrasado não apaga a reserva retomada por outro');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'liberada'), 10, repeat('c', 64),
  (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'liberada')) $$,
  '23514', 'Reserva de geração do PDF vencida ou de outro pedido', 'Finalização com a reserva de outro pedido é recusada');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'liberada'), 10, repeat('c', 64), null) $$,
  '23514', 'Reserva de geração do PDF vencida ou de outro pedido', 'Finalização sem reserva é recusada');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is((select count(*)::int from app.daily_report_pdf_leases where export_id = (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'retomada')
  and lease_token = (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'retomada')), 1, 'Reserva do pedido que retomou continua de pé');
set local role service_role;
select is(public.release_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'retomada'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'retomada')), true,
  'Pedido que retomou libera a própria reserva');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();

-- Upload inválido ainda sem vínculo: só a função de servidor remove, e só se for inválido para a finalização.
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', 'org/' || tests.org('A') || '/project/' || tests.rdo_pdf_id(1) || '/rdo/' || (result->>'id') || '/display',
  jsonb_build_object('size', 3, 'mimetype', 'application/pdf')
from rdo_pdf_samples where kind = 'nova';
select throws_ok($$ delete from storage.objects where bucket_id = 'org-files'
  and name like '%/rdo/' || (select result->>'id' from rdo_pdf_samples where kind = 'nova') || '/display' $$,
  '42501', null, 'Fora da função de servidor o upload inválido continua protegido');
set local role service_role;
select lives_ok($$ delete from storage.objects where bucket_id = 'org-files'
  and name like '%/rdo/' || (select result->>'id' from rdo_pdf_samples where kind = 'nova') || '/display' $$,
  'Função de servidor remove upload inválido sem vínculo');
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'org-files'
  and name like '%/rdo/' || (select result->>'id' from rdo_pdf_samples where kind = 'nova') || '/display'), 0,
  'Upload removido libera a fonte para novo envio');
insert into storage.objects (bucket_id, name, metadata)
select 'org-files', 'org/' || tests.org('A') || '/project/' || tests.rdo_pdf_id(1) || '/rdo/' || (result->>'id') || '/display',
  jsonb_build_object('size', 10, 'mimetype', 'application/pdf')
from rdo_pdf_samples where kind = 'nova';
set local role service_role;
select lives_ok($$ delete from storage.objects where bucket_id = 'org-files'
  and name like '%/rdo/' || (select result->>'id' from rdo_pdf_samples where kind = 'nova') || '/display' $$,
  'Função de servidor remove também objeto válido ainda não finalizado');
select throws_ok($$ delete from storage.objects where bucket_id = 'org-files'
  and name like '%/rdo/' || (select result->>'id' from rdo_pdf_samples where kind = 'original') || '/display' $$,
  '42501', 'PDF de RDO registrado é evidência: não pode ser apagado nem substituído',
  'Objeto finalizado não é apagável nem pela função de servidor');
reset role;

-- Teto de adendos por período.
select tests.login('eng_a');
select public.save_daily_report_draft(tests.org('A'), tests.rdo_pdf_id(2), tests.rdo_pdf_id(14), tests.rdo_pdf_day(8),
  0, 'sun', 'cloud', true, true, p_no_activity => true);
select public.close_daily_report(tests.rdo_pdf_id(14), 1);
select count(public.add_daily_report_addendum(tests.rdo_pdf_id(14), 'Adendo DEMONSTRATIVO ' || g, tests.rdo_pdf_id(100 + g)))
from generate_series(1, 200) g;
select public.save_daily_report_draft(tests.org('A'), tests.rdo_pdf_id(2), tests.rdo_pdf_id(15), tests.rdo_pdf_day(10),
  0, 'sun', 'cloud', true, true, p_no_activity => true);
select public.close_daily_report(tests.rdo_pdf_id(15), 1);
select count(public.add_daily_report_addendum(tests.rdo_pdf_id(15), repeat('a', 4000), tests.rdo_pdf_id(400 + g)))
from generate_series(1, 26) g;
select tests.logout();
set local role service_role;
select lives_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(8), tests.rdo_pdf_day(8)) $$, 'Período com 200 adendos ainda gera a fonte');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.login('eng_a');
select public.add_daily_report_addendum(tests.rdo_pdf_id(14), 'Adendo DEMONSTRATIVO 201', tests.rdo_pdf_id(301));
select tests.logout();
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(8), tests.rdo_pdf_day(8)) $$, '23514',
  'O período tem adendos demais para um único PDF (até 200 adendos e 100 mil caracteres). Selecione um período menor.',
  'Mais de 200 adendos no período pede período menor');
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(10), tests.rdo_pdf_day(10)) $$, '23514',
  'O período tem adendos demais para um único PDF (até 200 adendos e 100 mil caracteres). Selecione um período menor.',
  'Mais de 100 mil caracteres de adendos no período pede período menor');
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('cli_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(8), tests.rdo_pdf_day(8)) $$, '42501', null, 'Cliente não descobre o teto de outra obra');
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('admin_b'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(8), tests.rdo_pdf_day(8)) $$, '42501', null, 'Outra empresa não descobre o teto da obra');
reset role;

-- Teto em bytes da fonte congelada, exercitado com um limite reduzido só nesta transação.
select ok(not has_function_privilege(role_name, 'app.rdo_pdf_max_source_bytes()', 'EXECUTE'),
  role_name || ' não executa o teto interno da fonte')
from (values ('anon'), ('authenticated'), ('service_role')) actors(role_name);
create or replace function app.rdo_pdf_max_source_bytes()
returns integer language sql immutable set search_path = '' as $$ select 100 $$;
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)) $$, '23514',
  'O período tem conteúdo demais para um único PDF. Selecione um período menor.',
  'Fonte acima do teto em bytes pede período menor');
reset role;
create or replace function app.rdo_pdf_max_source_bytes()
returns integer language sql immutable set search_path = '' as $$ select 2097152 $$;

-- Período que mistura RDO legado (sem nome capturado) com RDO novo usa a identificação registrada mais recente.
select set_config('request.jwt.claim.sub', '', true);
alter table app.daily_report_closure_proofs disable trigger capture_project_identity;
select tests.login('eng_a');
select public.save_daily_report_draft(tests.org('A'), tests.rdo_pdf_id(2), tests.rdo_pdf_id(16), tests.rdo_pdf_day(1),
  0, 'sun', 'cloud', true, true, p_no_activity => true);
select public.close_daily_report(tests.rdo_pdf_id(16), 1);
reset role;
alter table app.daily_report_closure_proofs enable trigger capture_project_identity;
select tests.logout();
set local role service_role;
insert into rdo_pdf_samples (kind, result) values ('mista', public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'),
  tests.rdo_pdf_id(2), tests.rdo_pdf_day(3), tests.rdo_pdf_day(1)));
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is((select row(result->'source'->>'project_name', result->'source'->>'project_code',
  jsonb_array_length(result->'source'->'reports'))::text from rdo_pdf_samples where kind = 'mista'),
  '("Segunda obra DEMONSTRATIVA",RDO-PDF-2,2)', 'RDO legado mais recente não apaga o nome registrado no período');

-- Identificação do fechamento sem RDO ou obra falha com erro claro em vez de gravar nome vazio.
select throws_ok($$ insert into app.daily_report_closure_proofs (daily_report_id) values (tests.rdo_pdf_id(999)) $$,
  '23503', 'RDO ou obra não encontrados ao registrar a identificação do fechamento',
  'Identificação do fechamento exige RDO e obra existentes');

-- Limpeza das preparações: cada prepare apaga as da própria empresa com mais de 2 h e preserva as recentes.
insert into app.daily_report_pdf_attempts (organization_id, created_by, rendered, created_at)
select tests.org('A'), tests.uid('col_a'), false, now() - interval '3 hours' from generate_series(1, 5);
insert into app.daily_report_pdf_attempts (organization_id, created_by, rendered, created_at)
values (tests.org('A'), tests.uid('col_a'), false, now() - interval '90 minutes');
insert into app.daily_report_pdf_attempts (organization_id, created_by, rendered, created_at)
select tests.org('B'), tests.uid('admin_b'), false, now() - interval '3 hours' from generate_series(1, 2);
set local role service_role;
select lives_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(1)) $$, 'Preparação roda a limpeza das tentativas antigas');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is((select count(*)::int from app.daily_report_pdf_attempts
  where organization_id = tests.org('A') and created_at < now() - interval '2 hours'), 0,
  'Tentativas com mais de 2 h da empresa são apagadas');
select is((select count(*)::int from app.daily_report_pdf_attempts
  where organization_id = tests.org('A') and created_at = now() - interval '90 minutes'), 1,
  'Tentativa com menos de 2 h é preservada');
select is((select count(*)::int from app.daily_report_pdf_attempts
  where organization_id = tests.org('B') and created_at < now() - interval '2 hours'), 2,
  'Limpeza não toca tentativas de outra empresa');

-- Recusas não deixam rastro: exportações, reservas e preparações (contagem total) ficam iguais.
create function tests.rdo_pdf_counts() returns text language sql stable as $$
  select format('%s/%s/%s', (select count(*) from app.daily_report_exports), (select count(*) from app.daily_report_pdf_leases),
    (select count(*) from app.daily_report_pdf_attempts));
$$;

-- Autenticado sem empresa não usa nenhuma das RPCs.
select set_config('tests.rdo_pdf_counts', tests.rdo_pdf_counts(), true);
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('outsider'), tests.org('A'), tests.rdo_pdf_id(1),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)) $$, '42501', 'Sem permissão para gravar o RDO', 'Usuário sem empresa não prepara PDF');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('outsider'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$, '42501', 'Sem permissão para gravar o RDO',
  'Usuário sem empresa não finaliza PDF');
select throws_ok($$ select public.release_rdo_pdf(tests.uid('outsider'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'retomada'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'retomada')) $$, '42501', 'Sem permissão para gravar o RDO',
  'Usuário sem empresa não libera reserva');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is(tests.rdo_pdf_counts(), current_setting('tests.rdo_pdf_counts'), 'Recusas ao usuário sem empresa não gravam nada');

-- Cota de exportações novas: 20 por pessoa e 60 por empresa na última hora. Reabrir fonte existente não conta.
-- As linhas de preenchimento levam a pessoa a 19 e a empresa a 59, para testar a fronteira exata.
insert into app.daily_report_exports (organization_id, project_id, created_by, source, source_hash)
select tests.org('A'), tests.rdo_pdf_id(1), tests.uid('eng_a'), '{}'::jsonb, encode(sha256(('cota-eng-' || g)::bytea), 'hex')
from generate_series(1, 19 - (select count(*)::int from app.daily_report_exports where created_by = tests.uid('eng_a') and created_at > now() - interval '1 hour')) g;
set local role service_role;
select lives_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(3)) $$, 'Vigésima exportação nova da pessoa na hora passa');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select set_config('tests.rdo_pdf_counts', tests.rdo_pdf_counts(), true);
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(1), tests.rdo_pdf_day(1)) $$, 'P0429', 'Limite de exportações atingido. Tente mais tarde.',
  'Vigésima primeira exportação nova da pessoa na hora é recusada');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is(tests.rdo_pdf_counts(), current_setting('tests.rdo_pdf_counts'), 'Recusa pela cota da pessoa não grava nada');
set local role service_role;
select lives_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(1)) $$, 'Pessoa acima da cota ainda reabre exportação existente');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
insert into app.daily_report_exports (organization_id, project_id, created_by, source, source_hash)
select tests.org('A'), tests.rdo_pdf_id(1), tests.uid('col_a'), '{}'::jsonb, encode(sha256(('cota-org-' || g)::bytea), 'hex')
from generate_series(1, 59 - (select count(*)::int from app.daily_report_exports where organization_id = tests.org('A') and created_at > now() - interval '1 hour')) g;
set local role service_role;
select lives_ok($$ select public.prepare_rdo_pdf(tests.uid('admin_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(1), tests.rdo_pdf_day(1)) $$,
  'Outra pessoa da empresa cria a sexagésima exportação enquanto a primeira está no limite');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select set_config('tests.rdo_pdf_counts', tests.rdo_pdf_counts(), true);
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('admin_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)) $$, 'P0429', 'Limite de exportações atingido. Tente mais tarde.',
  'Sexagésima primeira exportação nova da empresa é recusada para outra pessoa');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is(tests.rdo_pdf_counts(), current_setting('tests.rdo_pdf_counts'), 'Recusa pela cota da empresa não grava nada');

-- A cota cheia da empresa A não afeta a B, e exportação com mais de uma hora não conta.
select tests.login('admin_b');
select public.save_daily_report_draft(tests.org('B'), tests.rdo_pdf_id(3), tests.rdo_pdf_id(17), tests.rdo_pdf_day(3),
  0, 'sun', 'cloud', true, true, p_no_activity => true);
select public.close_daily_report(tests.rdo_pdf_id(17), 1);
select public.save_daily_report_draft(tests.org('B'), tests.rdo_pdf_id(3), tests.rdo_pdf_id(18), tests.rdo_pdf_day(4),
  0, 'sun', 'cloud', true, true, p_no_activity => true);
select public.close_daily_report(tests.rdo_pdf_id(18), 1);
select tests.logout();
set local role service_role;
select lives_ok($$ select public.prepare_rdo_pdf(tests.uid('admin_b'), tests.org('B'), tests.rdo_pdf_id(3),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(3)) $$, 'Cota cheia da empresa A não afeta a empresa B');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
insert into app.daily_report_exports (organization_id, project_id, created_by, source, source_hash, created_at)
select tests.org('B'), tests.rdo_pdf_id(3), tests.uid('admin_b'), '{}'::jsonb, encode(sha256(('cota-antiga-' || g)::bytea), 'hex'),
  now() - interval '61 minutes'
from generate_series(1, 60) g;
set local role service_role;
select lives_ok($$ select public.prepare_rdo_pdf(tests.uid('admin_b'), tests.org('B'), tests.rdo_pdf_id(3),
  tests.rdo_pdf_day(4), tests.rdo_pdf_day(4)) $$, 'Exportações com mais de uma hora não contam na cota');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();

-- Cota de renderizações (30 por pessoa na hora) e de preparações (120 por pessoa na hora).
insert into app.daily_report_pdf_attempts (organization_id, created_by, rendered)
select tests.org('A'), tests.uid('admin_a'), true from generate_series(1, 30);
update app.daily_report_pdf_leases set expires_at = clock_timestamp() - interval '1 second'
where export_id = (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'mista');
select set_config('tests.rdo_pdf_counts', tests.rdo_pdf_counts(), true);
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('admin_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(1)) $$, 'P0429', 'Limite de gerações de PDF atingido. Tente mais tarde.',
  'Pessoa acima da cota de renderizações não recebe nova reserva');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is(tests.rdo_pdf_counts(), current_setting('tests.rdo_pdf_counts'), 'Recusa pela cota de renderizações não grava nada');
insert into app.daily_report_pdf_attempts (organization_id, created_by, rendered)
select tests.org('A'), tests.uid('admin_a'), false from generate_series(1, 90);
select set_config('tests.rdo_pdf_counts', tests.rdo_pdf_counts(), true);
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('admin_a'), tests.org('A'), tests.rdo_pdf_id(2),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(1)) $$, 'P0429', 'Limite de exportações atingido. Tente mais tarde.',
  'Pessoa acima da cota de preparações é recusada antes de montar a fonte');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is(tests.rdo_pdf_counts(), current_setting('tests.rdo_pdf_counts'), 'Recusa pela cota de preparações não grava nada');

-- Obra cancelada fecha as três RPCs.
update public.projects set status = 'cancelled' where id = tests.rdo_pdf_id(1);
select set_config('tests.rdo_pdf_counts', tests.rdo_pdf_counts(), true);
set local role service_role;
select throws_ok($$ select public.prepare_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  tests.rdo_pdf_day(3), tests.rdo_pdf_day(2)) $$, '42501', 'Obra indisponível para gravar o RDO',
  'Obra cancelada não prepara PDF');
select throws_ok($$ select public.finalize_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'nova'), 10, repeat('a', 64), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'original')) $$, '42501', 'Obra indisponível para gravar o RDO',
  'Obra cancelada não finaliza PDF');
select throws_ok($$ select public.release_rdo_pdf(tests.uid('eng_a'), tests.org('A'), tests.rdo_pdf_id(1),
  (select (result->>'id')::uuid from rdo_pdf_samples where kind = 'retomada'), (select (result->>'leaseToken')::uuid from rdo_pdf_samples where kind = 'retomada')) $$, '42501', 'Obra indisponível para gravar o RDO',
  'Obra cancelada não libera reserva');
reset role;
select set_config('request.jwt.claim.sub', '', true);
select tests.logout();
select is(tests.rdo_pdf_counts(), current_setting('tests.rdo_pdf_counts'), 'Recusas em obra cancelada não gravam nada');

select * from finish();
rollback;
