-- Módulo 3 parte B — Templates de EAP (US-09/11): template demonstrativo por empresa, aplicar, salvar e isolamento.
begin;
select plan(66);
\ir _fixtures.inc

create function tests.m3b_id(p_n int) returns uuid language sql immutable as $$
  select ('3b000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.m3b_id(int) to anon, authenticated;

-- Matriz de RLS (plano de testes §2): resultado de cada operação direta nas duas tabelas, como o papel atual.
create function tests.m3b_try(p_sql text) returns text language plpgsql as $$
declare n int;
begin
  execute p_sql;
  get diagnostics n = row_count;
  return 'ok:' || n;
exception when others then return sqlstate;
end;
$$;
create function tests.m3b_count(p_sql text) returns text language plpgsql as $$
declare n int;
begin
  execute p_sql into n;
  return n::text;
exception when others then return sqlstate;
end;
$$;
create function tests.m3b_matrix() returns text language sql as $$
  select concat_ws(' ',
    'sel_t=' || tests.m3b_count(format('select count(*)::int from public.wbs_templates where organization_id = %L', tests.org('A'))),
    'sel_n=' || tests.m3b_count(format('select count(*)::int from public.wbs_template_nodes where organization_id = %L', tests.org('A'))),
    'ins_t=' || tests.m3b_try(format('insert into public.wbs_templates (organization_id, name) values (%L, %L)', tests.org('A'), 'X')),
    'upd_t=' || tests.m3b_try(format('update public.wbs_templates set description = description where organization_id = %L', tests.org('A'))),
    'del_t=' || tests.m3b_try(format('delete from public.wbs_templates where organization_id = %L', tests.org('A'))),
    'ins_n=' || tests.m3b_try(format('insert into public.wbs_template_nodes (organization_id, template_id, kind, name) select organization_id, id, %L, %L from public.wbs_templates where organization_id = %L', 'group', 'X', tests.org('A'))),
    'upd_n=' || tests.m3b_try(format('update public.wbs_template_nodes set name = name where organization_id = %L', tests.org('A'))),
    'del_n=' || tests.m3b_try(format('delete from public.wbs_template_nodes where organization_id = %L', tests.org('A'))));
$$;
grant execute on function tests.m3b_try(text), tests.m3b_count(text), tests.m3b_matrix() to anon, authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values (tests.m3b_id(1), tests.org('A'), 'M3B-1', 'Obra 1 DEMONSTRATIVO', 'residential_new', 'lump_sum', 'in_progress', tests.uid('admin_a')),
       (tests.m3b_id(2), tests.org('B'), 'M3B-2', 'Obra 2 DEMONSTRATIVO', 'renovation', 'lump_sum', 'in_progress', tests.uid('admin_b')),
       (tests.m3b_id(3), tests.org('A'), 'M3B-3', 'Obra 3 DEMONSTRATIVO', 'renovation', 'lump_sum', 'in_progress', tests.uid('admin_a')),
       (tests.m3b_id(4), tests.org('A'), 'M3B-4', 'Obra 4 DEMONSTRATIVO', 'renovation', 'lump_sum', 'cancelled', tests.uid('admin_a'));

-- Template demonstrativo criado junto com a empresa
select is((select count(*)::int from public.wbs_templates where organization_id = tests.org('A') and is_demo), 1,
  'Empresa nova recebe o template residencial demonstrativo');
select set_config('tests.m3b_demo_a', (select id::text from public.wbs_templates where organization_id = tests.org('A') and is_demo), true);
select set_config('tests.m3b_demo_b', (select id::text from public.wbs_templates where organization_id = tests.org('B') and is_demo), true);
select is((select count(*)::int from public.wbs_template_nodes where template_id = current_setting('tests.m3b_demo_a')::uuid), 51,
  'Template demonstrativo tem 12 grupos e 39 serviços');
select ok((select name like '%DEMONSTRATIVO%' and description like '%responsável técnico%' from public.wbs_templates
  where id = current_setting('tests.m3b_demo_a')::uuid), 'Template demonstrativo é identificado e remete ao responsável técnico');
select is((select count(*)::int from public.wbs_template_nodes where template_id = current_setting('tests.m3b_demo_a')::uuid
  and default_weight <> 0), 0, 'Template demonstrativo vem sem pesos definidos');
select is(app.seed_demo_wbs_template(tests.org('A')), null::uuid, 'Seed não duplica o demonstrativo');
select throws_ok($$ update public.wbs_template_nodes set name = 'X' where template_id = current_setting('tests.m3b_demo_a')::uuid $$,
  '42501', null, 'Nó de template é imutável mesmo para manutenção');
select throws_ok($$ truncate public.wbs_template_nodes $$, '42501', null, 'Nós de template não são truncados');

select tests.login('admin_b');
select is(tests.m3b_matrix(), 'sel_t=0 sel_n=0 ins_t=42501 upd_t=ok:0 del_t=42501 ins_n=42501 upd_n=42501 del_n=42501',
  'Matriz RLS: outra empresa não lê nem escreve');
select tests.login('col_a');
select is(tests.m3b_matrix(), 'sel_t=1 sel_n=51 ins_t=42501 upd_t=ok:0 del_t=42501 ins_n=42501 upd_n=42501 del_n=42501',
  'Matriz RLS: colaborador lê e não escreve');
select tests.login('cli_a');
select is(tests.m3b_matrix(), 'sel_t=0 sel_n=0 ins_t=42501 upd_t=ok:0 del_t=42501 ins_n=42501 upd_n=42501 del_n=42501',
  'Matriz RLS: cliente vinculado não lê nem escreve');
select tests.login_anon();
select is(tests.m3b_matrix(), 'sel_t=42501 sel_n=42501 ins_t=42501 upd_t=42501 del_t=42501 ins_n=42501 upd_n=42501 del_n=42501',
  'Matriz RLS: anônimo não acessa');
select tests.logout();

-- Leitura e escrita direta
select tests.login('eng_a');
select is((select count(*)::int from public.wbs_templates where organization_id = tests.org('B')), 0,
  'Engenheiro não vê templates de outra empresa');
select is((select count(*)::int from public.wbs_template_nodes where organization_id = tests.org('B')), 0,
  'Engenheiro não vê nós de template de outra empresa');
select throws_ok($$ update public.wbs_templates set is_demo = false where id = current_setting('tests.m3b_demo_a')::uuid $$,
  '42501', null, 'Engenheiro não troca o indicador de demonstrativo');
select throws_ok($$ update public.wbs_templates set name = 'Meu modelo' where id = current_setting('tests.m3b_demo_a')::uuid $$,
  '42501', null, 'Demonstrativo não é renomeado (só arquivado)');
select throws_ok($$ update public.wbs_templates set organization_id = tests.org('B') where id = current_setting('tests.m3b_demo_a')::uuid $$,
  '42501', null, 'Engenheiro não move template para outra empresa');
select throws_ok($$ delete from public.wbs_templates where id = current_setting('tests.m3b_demo_a')::uuid $$,
  '42501', null, 'Template não é apagado');
select throws_ok($$ delete from public.wbs_template_nodes where template_id = current_setting('tests.m3b_demo_a')::uuid $$,
  '42501', null, 'Nó de template não é apagado');
update public.wbs_templates set archived_at = now() where id = current_setting('tests.m3b_demo_b')::uuid;
select tests.login('col_a');
select ok((select count(*)::int from public.wbs_templates where organization_id = tests.org('A')) >= 1, 'Colaborador lê templates da empresa');
select tests.login('cli_a');
select is((select count(*)::int from public.wbs_templates), 0, 'Cliente não vê templates');
select is((select count(*)::int from public.wbs_template_nodes), 0, 'Cliente não vê nós de template');
select throws_ok(format('select public.apply_wbs_template(%L, %L)', tests.m3b_id(1), current_setting('tests.m3b_demo_a')),
  '42501', null, 'Cliente não aplica template');
select throws_ok(format('select public.save_wbs_as_template(%L, %L)', tests.m3b_id(1), 'Do cliente'),
  '42501', null, 'Cliente não salva template');
select tests.logout();
select is((select archived_at from public.wbs_templates where id = current_setting('tests.m3b_demo_b')::uuid), null::timestamptz,
  'Engenheiro de outra empresa não arquiva o template');

-- US-09: aplicar
select tests.login('col_a');
select throws_ok(format('select public.apply_wbs_template(%L, %L)', tests.m3b_id(1), current_setting('tests.m3b_demo_a')),
  '42501', null, 'Colaborador não aplica template');
select tests.login('eng_a');
select is(public.apply_wbs_template(tests.m3b_id(1), current_setting('tests.m3b_demo_a')::uuid), 51, 'Engenheiro aplica o template à obra');
select is((select count(*)::int from public.wbs_nodes where project_id = tests.m3b_id(1)), 51, 'Árvore inteira copiada para a obra');
select is((select count(*)::int from public.wbs_nodes where project_id = tests.m3b_id(1) and parent_id is null and kind = 'group'), 12,
  'Grupos do template ficam na raiz');
select is((select count(*)::int from public.wbs_nodes where project_id = tests.m3b_id(1) and kind = 'service'
  and (measurement_method <> 'percent' or percent <> 0 or op_status <> 'not_started')), 0,
  'Serviços entram por percentual e sem execução');
select is((select count(*)::int from public.wbs_nodes where project_id = tests.m3b_id(1) and is_hidden_work), 7,
  'Marcação de obra oculta vem do template');
select ok((select weights_defaulted from public.get_project_progress(tests.org('A'), tests.m3b_id(1)) where node_id is null),
  'EAP aplicada sinaliza pesos não definidos');
update public.wbs_nodes set name = 'Armação de vigas' where project_id = tests.m3b_id(1) and name = 'Armação';
select is((select count(*)::int from public.wbs_template_nodes where template_id = current_setting('tests.m3b_demo_a')::uuid
  and name = 'Armação'), 1, 'Alterar a obra não altera o template');
select set_config('tests.m3b_grp', (select id::text from public.wbs_nodes where project_id = tests.m3b_id(1)
  and parent_id is null and name = 'Serviços preliminares'), true);
select is(public.apply_wbs_template(tests.m3b_id(1), current_setting('tests.m3b_demo_a')::uuid, current_setting('tests.m3b_grp')::uuid), 51,
  'Aplica o template dentro de um grupo');
select ok((select min(position) from public.wbs_nodes where parent_id = current_setting('tests.m3b_grp')::uuid and kind = 'group')
  > (select max(position) from public.wbs_nodes where parent_id = current_setting('tests.m3b_grp')::uuid and kind = 'service'),
  'Itens aplicados entram depois dos que já existiam no grupo');
select throws_ok(format('select public.apply_wbs_template(%L, %L, %L)', tests.m3b_id(1), current_setting('tests.m3b_demo_a'),
  (select id from public.wbs_nodes where project_id = tests.m3b_id(1) and name = 'Locação da obra' limit 1)),
  '23514', null, 'Template não entra dentro de serviço');
select throws_ok(format('select public.apply_wbs_template(%L, %L, %L)', tests.m3b_id(3), current_setting('tests.m3b_demo_a'),
  current_setting('tests.m3b_grp')), '23503', null, 'Grupo de outra obra não recebe o template');
select throws_ok(format('select public.apply_wbs_template(%L, %L)', tests.m3b_id(1), current_setting('tests.m3b_demo_b')),
  '23503', null, 'Template de outra empresa não é aplicado');
select throws_ok(format('select public.apply_wbs_template(%L, %L)', tests.m3b_id(2), current_setting('tests.m3b_demo_b')),
  '42501', null, 'Engenheiro não aplica template em obra de outra empresa');
select throws_ok(format('select public.apply_wbs_template(%L, %L)', tests.m3b_id(4), current_setting('tests.m3b_demo_a')),
  '23514', null, 'Obra cancelada não recebe template');

-- US-11: salvar como template
update public.wbs_nodes set active = false
where project_id = tests.m3b_id(1) and parent_id is null and name = 'Fundações';
select throws_ok(format('select public.apply_wbs_template(%L, %L, %L)', tests.m3b_id(1), current_setting('tests.m3b_demo_a'),
  (select id from public.wbs_nodes where project_id = tests.m3b_id(1) and parent_id is null and name = 'Fundações')),
  '23514', null, 'Grupo inativo não recebe template');
select lives_ok(format('select public.set_wbs_weight(%L, 7, %L)',
  (select id from public.wbs_nodes where project_id = tests.m3b_id(1) and parent_id is null and name = 'Estrutura'), 'Peso definido pelo RT'),
  'Define peso antes de salvar');
select throws_ok(format('select public.save_wbs_as_template(%L, %L)', tests.m3b_id(1), ' '), '23514', null,
  'Salvar template exige nome');
select lives_ok(format('select public.save_wbs_as_template(%L, %L)', tests.m3b_id(1), 'Padrão da empresa'),
  'Engenheiro salva a EAP como template');
select is((select count(*)::int from public.wbs_template_nodes n join public.wbs_templates t on t.id = n.template_id
  where t.name = 'Padrão da empresa'), 96, 'Template salvo deixa de fora o grupo inativo e seus filhos');
select is((select (not is_demo) and project_type = 'residential_new' and created_by = tests.uid('eng_a')
  and description like '%responsável técnico%' from public.wbs_templates where name = 'Padrão da empresa'), true,
  'Template salvo é da empresa, herda o tipo da obra e lembra a revisão pelo RT');
select throws_ok(format('select public.save_wbs_as_template(%L, %L)', tests.m3b_id(3), 'Vazio'), '23514', null,
  'Obra sem itens não vira template');
select throws_ok(format('select public.save_wbs_as_template(%L, %L)', tests.m3b_id(2), 'Alheio'), '42501', null,
  'Engenheiro não salva obra de outra empresa');
select throws_ok($$ insert into public.wbs_template_nodes (organization_id, template_id, kind, name)
  select organization_id, id, 'group', 'X' from public.wbs_templates where name = 'Padrão da empresa' $$,
  '42501', null, 'Nós de template não são gravados direto');
select is(public.apply_wbs_template(tests.m3b_id(3), (select id from public.wbs_templates where name = 'Padrão da empresa')), 96,
  'Template salvo é aplicado em outra obra');
select is((select weight from public.wbs_nodes where project_id = tests.m3b_id(3) and parent_id is null and name = 'Estrutura'),
  7::numeric, 'Peso faz a viagem obra → template → obra');
select tests.login('col_a');
select throws_ok(format('select public.save_wbs_as_template(%L, %L)', tests.m3b_id(1), 'Do colaborador'), '42501', null,
  'Colaborador não salva template');

-- Arquivar
update public.wbs_templates set archived_at = now() where name = 'Padrão da empresa';
select tests.logout();
select is((select archived_at from public.wbs_templates where name = 'Padrão da empresa'), null::timestamptz,
  'Colaborador não arquiva template');
select tests.login('admin_a');
update public.wbs_templates set archived_at = now() where name = 'Padrão da empresa';
select throws_ok(format('select public.apply_wbs_template(%L, %L)', tests.m3b_id(3),
  (select id from public.wbs_templates where name = 'Padrão da empresa')), '23503', null, 'Template arquivado não é aplicado');
select is(public.apply_wbs_template(tests.m3b_id(3), current_setting('tests.m3b_demo_a')::uuid), 51, 'Admin também aplica template');

-- Obra arquivada
select tests.logout();
update public.projects set archived_at = now() where id = tests.m3b_id(3);
select tests.login('eng_a');
select throws_ok(format('select public.apply_wbs_template(%L, %L)', tests.m3b_id(3), current_setting('tests.m3b_demo_a')),
  '23514', null, 'Obra arquivada não recebe template');
select tests.login_anon();
select ok(not has_function_privilege('anon', 'public.apply_wbs_template(uuid, uuid, uuid)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.save_wbs_as_template(uuid, text, text)', 'EXECUTE'),
  'Anônimo não executa as RPCs de template');
select tests.logout();

-- Posições zero ou negativas não intercalam com a obra de destino
insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by)
values (tests.m3b_id(5), tests.org('A'), 'M3B-5', 'Obra 5 DEMONSTRATIVO', 'renovation', 'lump_sum', 'in_progress', tests.uid('admin_a')),
       (tests.m3b_id(6), tests.org('A'), 'M3B-6', 'Obra 6 DEMONSTRATIVO', 'renovation', 'lump_sum', 'in_progress', tests.uid('admin_a'));
select tests.login('eng_a');
insert into public.wbs_nodes (organization_id, project_id, kind, name, position)
values (tests.org('A'), tests.m3b_id(5), 'group', 'Raiz A', -1), (tests.org('A'), tests.m3b_id(5), 'group', 'Raiz B', 0),
       (tests.org('A'), tests.m3b_id(6), 'group', 'Existente 1', 1), (tests.org('A'), tests.m3b_id(6), 'group', 'Existente 2', 2);
select lives_ok(format('select public.save_wbs_as_template(%L, %L)', tests.m3b_id(5), 'Posições'), 'Salva EAP com posições não positivas');
select is((select array_agg(n.position order by n.position) from public.wbs_template_nodes n
  join public.wbs_templates t on t.id = n.template_id where t.name = 'Posições'), array[1, 2], 'Template salvo normaliza as posições');
select is(public.apply_wbs_template(tests.m3b_id(6), (select id from public.wbs_templates where name = 'Posições')), 2,
  'Aplica em obra que já tem itens');
select is((select array_agg(name order by position) from public.wbs_nodes where project_id = tests.m3b_id(6) and parent_id is null),
  array['Existente 1', 'Existente 2', 'Raiz A', 'Raiz B'], 'Itens aplicados entram depois dos existentes, na ordem do template');

-- Empresa suspensa e arquivada
select tests.logout();
update public.organizations set suspended_at = now() where id = tests.org('A');
select tests.login('eng_a');
select is((select count(*)::int from public.wbs_templates), 0, 'Empresa suspensa: engenheiro não lê templates');
select throws_ok(format('select public.apply_wbs_template(%L, %L)', tests.m3b_id(1), current_setting('tests.m3b_demo_a')),
  '42501', null, 'Empresa suspensa: não aplica template');
select throws_ok(format('select public.save_wbs_as_template(%L, %L)', tests.m3b_id(1), 'Suspensa'),
  '42501', null, 'Empresa suspensa: não salva template');
select tests.logout();
update public.organizations set suspended_at = null, archived_at = now() where id = tests.org('A');
select tests.login('eng_a');
select throws_ok(format('select public.save_wbs_as_template(%L, %L)', tests.m3b_id(1), 'Arquivada'),
  '23514', null, 'Empresa arquivada: não salva template');
select throws_ok(format('select public.apply_wbs_template(%L, %L)', tests.m3b_id(1), current_setting('tests.m3b_demo_a')),
  '23514', null, 'Empresa arquivada: não aplica template');
update public.wbs_templates set description = 'Alterada' where name = 'Posições';
select tests.logout();
select is((select description from public.wbs_templates where name = 'Posições'),
  'Template da empresa. Revise com o responsável técnico antes de aplicar.', 'Empresa arquivada: template não é alterado');

select * from finish();
rollback;
