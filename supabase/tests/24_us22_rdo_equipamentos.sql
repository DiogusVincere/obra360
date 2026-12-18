-- US-22: equipamentos e anotações livres do RDO (compatibilidade, validações, hash, imutabilidade e isolamento).
begin;
select plan(90);
\ir _fixtures.inc

create function tests.eq_id(n int) returns uuid language sql immutable as $$
  select ('40000000-0000-7000-8000-' || lpad(n::text, 12, '0'))::uuid;
$$;
create function tests.eq_wf(p_quantity numeric) returns jsonb language sql immutable as $$
  select jsonb_build_array(jsonb_build_object('id', tests.eq_id(20),
    'role_name', 'Equipe DEMONSTRATIVA', 'own_or_third', 'own', 'quantity', p_quantity));
$$;
create function tests.eq_eq(p_quantity numeric, p_id int default 21) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', tests.eq_id(p_id),
    'role_name', 'Retroescavadeira DEMONSTRATIVA', 'own_or_third', 'third', 'quantity', p_quantity);
$$;
-- Salva o RDO 10 da obra 1 sempre com o mesmo clima; só efetivo, equipamentos e anotações variam.
create function tests.eq_save(p_rev int, p_wf jsonb, p_eq jsonb default null, p_materials text default null,
  p_visits text default null, p_occurrences text default null, p_pending text default null, p_next text default null,
  p_op uuid default null)
returns integer language sql as $$
  select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(10), date '2026-11-03', p_rev,
    'sun', 'cloud', true, true, p_wf, false, null, null, p_op,
    p_eq, p_materials, p_visits, p_occurrences, p_pending, p_next);
$$;
create function tests.eq_raw(p_id int, p_quantity text) returns jsonb language sql immutable as $$
  select jsonb_build_object('id', tests.eq_id(p_id), 'role_name', 'Linha DEMONSTRATIVA', 'own_or_third', 'own', 'quantity', p_quantity);
$$;
create function tests.eq_denied(p_actor text)
returns setof text language plpgsql as $$
begin
  return next is((select count(*)::int from public.daily_report_entries where project_id = tests.eq_id(1) and type = 'equipment'),
    0, p_actor || ' não lê equipamentos');
  return next is((select count(*)::int from public.daily_reports where project_id = tests.eq_id(1) and materials_note is not null),
    0, p_actor || ' não lê anotações do RDO');
  return next throws_ok(format($f$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(10),
    date '2026-11-03', 6, p_equipment => %L::jsonb, p_materials_note => 'Invasão DEMONSTRATIVA') $f$,
    jsonb_build_array(tests.eq_eq(1))::text), '42501', null, p_actor || ' não grava equipamentos pela RPC');
  return next throws_ok(format($f$ insert into public.daily_report_entries (organization_id, project_id, daily_report_id, type, role_name, own_or_third, quantity)
    values (tests.org('A'), tests.eq_id(1), tests.eq_id(10), 'equipment', 'Invasão DEMONSTRATIVA', 'own', 1) $f$),
    '42501', null, p_actor || ' não insere equipamento diretamente');
  return next throws_ok($f$ update public.daily_reports set materials_note = 'Invasão DEMONSTRATIVA' where id = tests.eq_id(10) $f$,
    '42501', null, p_actor || ' não altera anotações diretamente');
end;
$$;
grant execute on function tests.eq_raw(int, text), tests.eq_id(int), tests.eq_wf(numeric), tests.eq_eq(numeric, int),
  tests.eq_save(int, jsonb, jsonb, text, text, text, text, text, uuid), tests.eq_denied(text) to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by)
values (tests.eq_id(1), tests.org('A'), 'EQ-1', 'Obra de equipamentos DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.eq_id(2), tests.org('B'), 'EQ-B', 'Obra de outra empresa DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_b')),
  (tests.eq_id(3), tests.org('A'), 'EQ-3', 'Segunda obra DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a'));
insert into public.clients (id, organization_id, name, person_type, profile_id, created_by)
values (tests.eq_id(4), tests.org('A'), 'Cliente DEMONSTRATIVO', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by)
values (tests.org('A'), tests.eq_id(1), tests.eq_id(4), tests.uid('admin_a'));
update public.profiles set full_name = 'Engenharia DEMONSTRATIVA' where id = tests.uid('eng_a');

-- Segunda obra: equipamento de outro RDO para testar entrada de outra obra.
select tests.login('eng_a');
select is(public.save_daily_report_draft(tests.org('A'), tests.eq_id(3), tests.eq_id(12), date '2026-11-03', 0,
  p_equipment => jsonb_build_array(tests.eq_eq(1, 22))), 1, 'Equipamento é gravado na segunda obra');

-- Gravação completa.
select is(tests.eq_save(0, tests.eq_wf(3), jsonb_build_array(tests.eq_eq(2)), 'Cimento DEMONSTRATIVO', 'Visita DEMONSTRATIVA',
  'Ocorrência DEMONSTRATIVA', 'Pendência DEMONSTRATIVA', 'Plano DEMONSTRATIVO'), 1, 'Grava efetivo, equipamentos e as cinco anotações');
select is((select count(*)::int from public.daily_report_entries where daily_report_id = tests.eq_id(10) and type = 'equipment'),
  1, 'Equipamento fica como linha do tipo equipment');
select is((select count(*)::int from public.daily_report_entries where daily_report_id = tests.eq_id(10) and type = 'workforce'),
  1, 'Efetivo continua como linha do tipo workforce');
select is((select concat_ws('|', materials_note, visits_note, occurrences_note, pending_note, next_day_plan)
  from public.daily_reports where id = tests.eq_id(10)),
  'Cimento DEMONSTRATIVO|Visita DEMONSTRATIVA|Ocorrência DEMONSTRATIVA|Pendência DEMONSTRATIVA|Plano DEMONSTRATIVO',
  'As cinco anotações são gravadas');

-- Chamada sem p_equipment e sem notas (cliente antigo ou fila já enfileirada) altera só o efetivo.
select is(tests.eq_save(1, tests.eq_wf(4)), 2, 'Chamada sem os parâmetros novos é aceita');
select is((select quantity from public.daily_report_entries where id = tests.eq_id(21)), 2::numeric,
  'Sem p_equipment, os equipamentos ficam como estavam');
select is((select quantity from public.daily_report_entries where id = tests.eq_id(20)), 4::numeric,
  'Salvar o efetivo grava a nova quantidade');
select is((select materials_note from public.daily_reports where id = tests.eq_id(10)), 'Cimento DEMONSTRATIVO',
  'Nota nula não altera a anotação existente');

-- Salvar equipamentos não apaga efetivo.
select is(tests.eq_save(2, tests.eq_wf(4), jsonb_build_array(tests.eq_eq(5))), 3, 'Equipamentos podem ser atualizados com o efetivo');
select is((select quantity from public.daily_report_entries where id = tests.eq_id(21)), 5::numeric, 'Equipamento recebe a nova quantidade');
select is((select count(*)::int from public.daily_report_entries where id = tests.eq_id(20) and type = 'workforce'), 1,
  'Salvar equipamentos não apaga o efetivo');

-- Texto vazio limpa a anotação; as outras ficam.
select is(tests.eq_save(3, tests.eq_wf(4), null, '   '), 4, 'Anotação em branco é aceita');
select is((select materials_note from public.daily_reports where id = tests.eq_id(10)), null, 'Texto vazio limpa a anotação');
select is((select visits_note from public.daily_reports where id = tests.eq_id(10)), 'Visita DEMONSTRATIVA', 'Limpar uma anotação preserva as outras');

-- Lista vazia remove só equipamentos.
select is(tests.eq_save(4, tests.eq_wf(4), '[]'::jsonb), 5, 'Lista vazia de equipamentos é aceita');
select is((select count(*)::int from public.daily_report_entries where daily_report_id = tests.eq_id(10) and type = 'equipment'),
  0, 'Lista vazia remove os equipamentos');
select is((select count(*)::int from public.daily_report_entries where daily_report_id = tests.eq_id(10) and type = 'workforce'),
  1, 'Lista vazia de equipamentos preserva o efetivo');

-- Idempotência com o mesmo identificador de operação.
select is(tests.eq_save(5, tests.eq_wf(4), jsonb_build_array(tests.eq_eq(2)), 'Cimento DEMONSTRATIVO', 'Visita DEMONSTRATIVA',
  'Ocorrência DEMONSTRATIVA', 'Pendência DEMONSTRATIVA', 'Plano DEMONSTRATIVO', tests.eq_id(90)), 6, 'Operação com equipamentos e notas é gravada');
select is(tests.eq_save(5, tests.eq_wf(4), jsonb_build_array(tests.eq_eq(2)), 'Cimento DEMONSTRATIVO', 'Visita DEMONSTRATIVA',
  'Ocorrência DEMONSTRATIVA', 'Pendência DEMONSTRATIVA', 'Plano DEMONSTRATIVO', tests.eq_id(90)), 6, 'Reenvio da mesma operação devolve a mesma revisão');
select is((select count(*)::int from public.daily_report_entries where daily_report_id = tests.eq_id(10) and type = 'equipment'),
  1, 'Reenvio não duplica equipamentos');
select is((select revision from public.daily_reports where id = tests.eq_id(10)), 6, 'Reenvio não incrementa a revisão');
select throws_ok($$ select tests.eq_save(5, tests.eq_wf(4), jsonb_build_array(tests.eq_eq(7)), null, null, null, null, null, tests.eq_id(90)) $$,
  '42501', null, 'Operação confirmada não aceita outros equipamentos');

-- Validações.
select throws_ok($$ select tests.eq_save(6, tests.eq_wf(4), null, null, 'CPF DEMONSTRATIVO 000.000.000-00') $$,
  '23514', null, 'Anotação rejeita número formatado como CPF');
select throws_ok($$ select tests.eq_save(6, tests.eq_wf(4), null, null, null, null, null, repeat('a', 2001)) $$,
  '23514', null, 'Anotação com mais de 2000 caracteres é rejeitada');
select throws_ok($$ select tests.eq_save(6, tests.eq_wf(4), '{}'::jsonb) $$, '23514', null, 'Equipamentos precisam ser uma lista');
select throws_ok($$ select tests.eq_save(6, tests.eq_wf(4), (select jsonb_agg(tests.eq_eq(1, 100 + n)) from generate_series(1, 201) n)) $$,
  '23514', null, 'RDO rejeita mais de 200 linhas de equipamentos');
select throws_ok($$ select tests.eq_save(6, tests.eq_wf(4), jsonb_build_array(tests.eq_eq(1), tests.eq_eq(2))) $$,
  '23514', null, 'Id de equipamento duplicado é rejeitado');
select throws_ok($$ select tests.eq_save(6, tests.eq_wf(4), jsonb_build_array(tests.eq_eq(-1))) $$,
  '23514', null, 'Quantidade negativa de equipamento é rejeitada');
select throws_ok($$ select tests.eq_save(6, tests.eq_wf(4), jsonb_build_array(tests.eq_eq(1, 20))) $$,
  '42501', null, 'Linha de efetivo não pode ser enviada como equipamento');
select throws_ok($$ select tests.eq_save(6, jsonb_build_array(tests.eq_eq(1, 21))) $$,
  '42501', null, 'Linha de equipamento não pode ser enviada como efetivo');
select throws_ok($$ select tests.eq_save(6, tests.eq_wf(4), jsonb_build_array(tests.eq_eq(1, 22))) $$,
  '42501', null, 'Equipamento de outra obra é rejeitado');
select is((select revision from public.daily_reports where id = tests.eq_id(10)), 6, 'Envios rejeitados preservam a revisão');
select is((select count(*)::int from public.daily_report_entries where daily_report_id = tests.eq_id(10)), 2,
  'Envios rejeitados preservam as linhas do RDO');

-- Fechamento: equipamentos não substituem o efetivo.
select is(public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(14), date '2026-11-01', 0,
  'sun', 'sun', true, true, p_equipment => jsonb_build_array(tests.eq_eq(3, 24))), 1, 'RDO só com equipamentos fica como rascunho');
select throws_ok($$ select public.close_daily_report(tests.eq_id(14), 1) $$, '23514',
  'Informe o efetivo do dia ou marque que não houve atividade', 'Equipamento positivo não substitui o efetivo no fechamento');

-- RDO sem equipamentos e sem notas: chamada no formato antigo e hash sem as chaves novas.
select is(public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(13), date '2026-11-02', 0), 1,
  'Chamada posicional antiga continua criando rascunho');
select is(public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(13), date '2026-11-02', 1,
  'sun', 'sun', true, true, p_no_activity => true), 2, 'RDO sem equipamentos nem notas é preenchido');
select lives_ok($$ select public.close_daily_report(tests.eq_id(13), 2) $$, 'Engenheiro fecha o RDO sem equipamentos');
select lives_ok($$ select public.close_daily_report(tests.eq_id(10), 6) $$, 'Engenheiro fecha o RDO com equipamentos e notas');

select tests.logout();
select is((select app.rdo_close_payload(r, r.closed_at, r.closed_by) ?| array['equipment', 'materials_note', 'visits_note',
  'occurrences_note', 'pending_note', 'next_day_plan'] from public.daily_reports r where r.id = tests.eq_id(13)), false,
  'Payload do RDO sem equipamentos nem notas não tem as chaves novas');
select is((select r.content_hash = app.sha256_jsonb(app.rdo_close_payload(r, r.closed_at, r.closed_by))
  from public.daily_reports r where r.id = tests.eq_id(13)), true, 'Hash do formato antigo continua reproduzível');
select is((select jsonb_array_length(app.rdo_close_payload(r, r.closed_at, r.closed_by) -> 'equipment')
  from public.daily_reports r where r.id = tests.eq_id(10)), 1, 'Payload do fechamento inclui os equipamentos');
select is((select jsonb_array_length(app.rdo_close_payload(r, r.closed_at, r.closed_by) -> 'workforce')
  from public.daily_reports r where r.id = tests.eq_id(10)), 1, 'Equipamentos não entram na lista de efetivo do payload');
select is((select app.rdo_close_payload(r, r.closed_at, r.closed_by) ->> 'next_day_plan'
  from public.daily_reports r where r.id = tests.eq_id(10)), 'Plano DEMONSTRATIVO', 'Payload do fechamento inclui as anotações');
select is((select app.rdo_close_payload(r, r.closed_at, r.closed_by) ->> 'visits_note'
  from public.daily_reports r where r.id = tests.eq_id(10)), 'Visita DEMONSTRATIVA', 'Payload inclui a anotação de visitas');
select is((select r.content_hash = app.sha256_jsonb(app.rdo_close_payload(r, r.closed_at, r.closed_by))
  from public.daily_reports r where r.id = tests.eq_id(10)), true, 'Hash do fechamento com equipamentos e notas confere');

-- Imutabilidade após o fechamento.
select throws_ok($$ update public.daily_report_entries set quantity = 9 where id = tests.eq_id(21) $$,
  '42501', null, 'Equipamento de RDO fechado não muda');
select throws_ok($$ delete from public.daily_report_entries where id = tests.eq_id(21) $$,
  '42501', null, 'Equipamento de RDO fechado não pode ser apagado');
select throws_ok($$ insert into public.daily_report_entries (organization_id, project_id, daily_report_id, type, role_name, own_or_third, quantity, created_by)
  values (tests.org('A'), tests.eq_id(1), tests.eq_id(10), 'equipment', 'Novo DEMONSTRATIVO', 'own', 1, tests.uid('admin_a')) $$,
  '42501', null, 'Não se acrescenta equipamento ao RDO fechado');
select throws_ok($$ update public.daily_reports set next_day_plan = 'Alterado DEMONSTRATIVO' where id = tests.eq_id(10) $$,
  '42501', null, 'Anotação de RDO fechado não muda');
select throws_ok($$ update public.daily_reports set materials_note = 'Alterado DEMONSTRATIVO' where id = tests.eq_id(10) $$,
  '42501', null, 'Anotação de materiais de RDO fechado não muda');
select throws_ok($$ update public.daily_reports set visits_note = 'Alterado DEMONSTRATIVO' where id = tests.eq_id(10) $$,
  '42501', null, 'Anotação de visitas de RDO fechado não muda');
select throws_ok($$ update public.daily_reports set occurrences_note = 'Alterado DEMONSTRATIVO' where id = tests.eq_id(10) $$,
  '42501', null, 'Anotação de ocorrências de RDO fechado não muda');
select throws_ok($$ update public.daily_reports set pending_note = 'Alterado DEMONSTRATIVO' where id = tests.eq_id(10) $$,
  '42501', null, 'Anotação de pendências de RDO fechado não muda');
select tests.login('eng_a');
select throws_ok($$ select tests.eq_save(6, tests.eq_wf(4), jsonb_build_array(tests.eq_eq(8)), 'Outro texto DEMONSTRATIVO') $$,
  '42501', null, 'RPC não altera equipamentos nem notas depois do fechamento');
select is((select count(*)::int from public.daily_report_entries where project_id = tests.eq_id(1) and type = 'equipment'), 2,
  'Equipe interna lê os equipamentos da obra');

-- Valores fora do domínio permitido.
select tests.logout();
select throws_ok($$ insert into public.daily_report_entries (organization_id, project_id, daily_report_id, type, role_name, own_or_third, quantity, created_by)
  values (tests.org('A'), tests.eq_id(3), tests.eq_id(12), 'material', 'Outro DEMONSTRATIVO', 'own', 1, tests.uid('admin_a')) $$,
  '23514', null, 'O tipo da linha só aceita efetivo ou equipamento');
select is((select count(*)::int from public.audit_logs where table_name = 'daily_reports'
  and (new_data ?| array['materials_note', 'visits_note', 'occurrences_note', 'pending_note', 'next_day_plan']
    or old_data ?| array['materials_note', 'visits_note', 'occurrences_note', 'pending_note', 'next_day_plan'])), 0,
  'Auditoria omite as anotações livres');

-- Quantidades não finitas ou acima do teto.
select throws_ok($$ insert into public.daily_report_entries (organization_id, project_id, daily_report_id, type, role_name, own_or_third, quantity, created_by)
  values (tests.org('A'), tests.eq_id(3), tests.eq_id(12), 'equipment', 'NaN DEMONSTRATIVO', 'own', 'NaN', tests.uid('admin_a')) $$,
  '23514', null, 'Inserção direta de quantidade NaN é recusada');
select tests.login('eng_a');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(14), date '2026-11-01', 1,
  p_workforce => jsonb_build_array(tests.eq_raw(30, 'NaN'))) $$, '23514', null, 'Efetivo com quantidade NaN é recusado');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(14), date '2026-11-01', 1,
  p_workforce => jsonb_build_array(tests.eq_raw(30, 'Infinity'))) $$, '23514', null, 'Efetivo com quantidade Infinity é recusado');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(14), date '2026-11-01', 1,
  p_workforce => jsonb_build_array(tests.eq_raw(30, '-Infinity'))) $$, '23514', null, 'Efetivo com quantidade -Infinity é recusado');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(14), date '2026-11-01', 1,
  p_equipment => jsonb_build_array(tests.eq_raw(31, 'NaN'))) $$, '23514', null, 'Equipamento com quantidade NaN é recusado');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(14), date '2026-11-01', 1,
  p_equipment => jsonb_build_array(tests.eq_raw(31, 'Infinity'))) $$, '23514', null, 'Equipamento com quantidade Infinity é recusado');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(14), date '2026-11-01', 1,
  p_equipment => jsonb_build_array(tests.eq_raw(31, '100001'))) $$, '23514', null, 'Equipamento acima do teto de quantidade é recusado');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(14), date '2026-11-01', 1,
  p_workforce => jsonb_build_array(tests.eq_raw(30, '100001'))) $$, '23514', null, 'Efetivo acima do teto de quantidade é recusado');
-- Sem identidade (JWT sem sub) as funções recusam antes de qualquer leitura.
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(14), date '2026-11-01', 1) $$,
  '42501', 'Sem permissão para gravar o RDO', 'Gravação sem auth.uid() é recusada');
select throws_ok($$ select public.close_daily_report(tests.eq_id(10), 6) $$,
  '42501', 'Sem permissão para gravar o RDO', 'Fechamento sem auth.uid() é recusado');
select tests.logout();
-- Portal: nenhuma função ou visão pública referencia o RDO (equipamentos e anotações internas não chegam ao cliente).
select is((select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname like 'portal\_%'
  and p.prosrc ~* 'daily_report'), 0, 'Funções do portal do cliente não leem o RDO');
select is((select count(*)::int from pg_views v where v.schemaname = 'public' and v.definition ~* 'daily_report'), 0,
  'Nenhuma visão pública expõe o RDO');

-- Isolamento.
select tests.login('admin_b');
select tests.eq_denied('Admin de outra empresa');
select tests.login('cli_a');
select tests.eq_denied('Cliente vinculado');
select tests.login('outsider');
select tests.eq_denied('Usuário sem vínculo');
select tests.login_anon();
select throws_ok('select id from public.daily_report_entries', '42501', null, 'Anônimo não lê equipamentos');
select throws_ok($$ select public.save_daily_report_draft(tests.org('A'), tests.eq_id(1), tests.eq_id(10), date '2026-11-03', 6,
  p_equipment => '[]'::jsonb) $$, '42501', null, 'Anônimo não grava equipamentos');
select tests.logout();

select ok(p.prosecdef and owner_role.rolbypassrls and has_function_privilege('authenticated', p.oid, 'EXECUTE')
  and not has_function_privilege('anon', p.oid, 'EXECUTE') and not has_function_privilege('service_role', p.oid, 'EXECUTE'),
  'save_daily_report_draft usa definidor com BYPASSRLS e execução só da equipe autenticada')
from pg_proc p join pg_roles owner_role on owner_role.oid = p.proowner
where p.oid = 'public.save_daily_report_draft(uuid,uuid,uuid,date,integer,public.daily_report_weather,public.daily_report_weather,boolean,boolean,jsonb,boolean,text,text,uuid,jsonb,text,text,text,text,text,jsonb,jsonb)'::regprocedure;
select is((select count(*)::int from pg_proc where proname = 'save_daily_report_draft' and pronamespace = 'public'::regnamespace), 1,
  'Só existe uma assinatura de save_daily_report_draft');

select * from finish();
rollback;
