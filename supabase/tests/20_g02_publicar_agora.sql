-- G-02c: "Publicar agora" e arquivar com o relógio do servidor; isenção do guard só para cargas administrativas;
-- TRUNCATE bloqueado.
begin;
select plan(26);
\ir _fixtures.inc

create function tests.g02c(p_n int) returns uuid language sql immutable as $$
  select ('9c000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.g02c(int) to authenticated;

create function tests.g02c_insert(p_id int, p_published timestamptz) returns void language sql as $$
  insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at)
  values (tests.g02c(p_id), tests.org('A'), tests.g02c(1), 'progress', 'Aviso DEMONSTRATIVO', 'Texto.', p_published);
$$;
grant execute on function tests.g02c_insert(int, timestamptz) to authenticated;

create function tests.g02c_at(p_id int, p_column text) returns timestamptz language plpgsql as $$
declare v timestamptz;
begin
  execute format('select %I from public.project_updates where id = %L', p_column, tests.g02c(p_id)) into v;
  return v;
end;
$$;
grant execute on function tests.g02c_at(int, text) to authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.g02c(1), tests.org('A'), 'G2C-1', 'Obra avisos DEMONSTRATIVO', 'residential_new', 'lump_sum',
   'in_progress', tests.uid('admin_a'));
-- Carga administrativa: datas gravadas como vieram (publicada há 1 hora e arquivada há 30 min).
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, archived_at,
  author_id, created_by)
values (tests.g02c(10), tests.org('A'), tests.g02c(1), 'progress', 'Carga DEMONSTRATIVO', 'Texto.',
  now() - interval '1 hour', now() - interval '30 minutes', tests.uid('eng_a'), tests.uid('eng_a'));

-- 1. Isenção só para cargas administrativas
select is(tests.g02c_at(10, 'published_at'), now() - interval '1 hour', 'Carga administrativa mantém a data enviada');
select is(tests.g02c_at(10, 'archived_at'), now() - interval '30 minutes', 'Carga administrativa mantém o arquivamento enviado');

-- 2. "Publicar agora" com o relógio do aparelho fora
select tests.login('eng_a');
select lives_ok($$ select tests.g02c_insert(11, now() - interval '4 minutes') $$, 'Relógio 4 min atrasado: publica');
select is(tests.g02c_at(11, 'published_at'), now(), 'Relógio 4 min atrasado: grava a hora do servidor');
select lives_ok($$ select tests.g02c_insert(12, 'now') $$, '"Publicar agora" como a tela envia: publica');
select is(tests.g02c_at(12, 'published_at'), now(), '"Publicar agora" grava a hora do servidor (aparece já no portal)');
select lives_ok($$ select tests.g02c_insert(40, now() + interval '4 minutes') $$, 'Agendado com o relógio do aparelho atrasado: aceito');
select is(tests.g02c_at(40, 'published_at'), now() + interval '4 minutes', 'Data futura próxima fica agendada, não sai na hora');
select lives_ok($$ select tests.g02c_insert(13, now() + interval '2 days') $$, 'Data futura distante: agenda');
select is(tests.g02c_at(13, 'published_at'), now() + interval '2 days', 'Data futura distante continua agendada');
select throws_ok($$ select tests.g02c_insert(14, now() - interval '10 minutes') $$, '23514', null,
  'Mais de 5 min no passado continua recusado');

-- Rascunho publicado depois, com o relógio atrasado: também vira a hora do servidor.
select lives_ok($$ select tests.g02c_insert(15, null) $$, 'Rascunho salvo');
select lives_ok(format($f$ update public.project_updates set published_at = now() - interval '3 minutes' where id = %L $f$,
  tests.g02c(15)), 'Rascunho publicado com relógio atrasado');
select is(tests.g02c_at(15, 'published_at'), now(), 'Rascunho publicado: grava a hora do servidor');

-- 3. Arquivar: o servidor carimba, mesmo com data enviada distante
select lives_ok(format($f$ update public.project_updates set archived_at = now() - interval '3 days' where id = %L $f$,
  tests.g02c(11)), 'Arquivar com relógio do aparelho errado');
select is(tests.g02c_at(11, 'archived_at'), now(), 'Arquivamento carimbado com a hora do servidor');
select tests.logout();

-- 3b. Publicado visível não muda; arquivado não volta nem é rearquivado
select tests.login('eng_a');
select throws_ok(format($f$ update public.project_updates set title = 'Outro' where id = %L $f$, tests.g02c(12)),
  '23514', null, 'Aviso visível no portal não é editado');
select throws_ok(format($f$ update public.project_updates set archived_at = null where id = %L $f$, tests.g02c(11)),
  '23514', null, 'Aviso publicado e arquivado não é desarquivado');
-- Rearquivar é idempotente: o servidor carimba now() e a data original não muda.
select lives_ok(format($f$ update public.project_updates set archived_at = now() + interval '1 day' where id = %L $f$,
  tests.g02c(11)), 'Rearquivar aviso arquivado não muda nada');
select is(tests.g02c_at(11, 'archived_at'), now(), 'Rearquivar mantém a data de arquivamento do servidor');
-- Bordas: futuro é sempre agendamento; passado só até 5 min
select lives_ok($$ select tests.g02c_insert(16, now() + interval '6 minutes') $$, '+6 min: agenda');
select is(tests.g02c_at(16, 'published_at'), now() + interval '6 minutes', '+6 min fica agendado');
select throws_ok($$ select tests.g02c_insert(17, now() - interval '6 minutes') $$, '23514', null, '-6 min é recusado');
select tests.logout();

-- 3c. service_role (seeds de servidor) também grava as datas como vieram
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;
-- Privilégio só deste teste (desfeito no rollback): a chave de servidor não grava avisos no app.
grant insert on public.project_updates to service_role;
set local role service_role;
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.g02c(18), tests.org('A'), tests.g02c(1), 'progress', 'Seed DEMONSTRATIVO', 'Texto.',
  now() - interval '2 hours', tests.uid('eng_a'), tests.uid('eng_a'));
reset role;
select is(tests.g02c_at(18, 'published_at'), now() - interval '2 hours', 'service_role mantém a data enviada');
-- authenticated não usa a isenção mesmo sem sessão de usuário
set local role authenticated;
select throws_ok($$ select tests.g02c_insert(19, now() - interval '2 hours') $$, '23514', null,
  'authenticated sem sessão não tem a isenção administrativa');
reset role;

-- 4. TRUNCATE bloqueado (nem a carga administrativa apaga a linha do tempo de uma vez)
-- cascade: a FK de customer_acknowledgments (C-03) não pode mascarar a falta de privilégio, que é o que o teste prova.
select throws_ok($$ truncate public.project_updates cascade $$, '42501', null, 'TRUNCATE da linha do tempo é bloqueado');

select * from finish();
rollback;
