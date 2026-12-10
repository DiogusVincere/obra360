-- G-02c: "Publicar agora" e arquivar com o relógio do servidor; isenção do guard só para cargas administrativas;
-- TRUNCATE bloqueado.
begin;
select plan(15);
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
select lives_ok($$ select tests.g02c_insert(12, now() + interval '4 minutes') $$, 'Relógio 4 min adiantado: publica');
select is(tests.g02c_at(12, 'published_at'), now(), 'Relógio 4 min adiantado: grava a hora do servidor (aparece já no portal)');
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

-- 4. TRUNCATE bloqueado (nem a carga administrativa apaga a linha do tempo de uma vez)
select throws_ok($$ truncate public.project_updates $$, '42501', null, 'TRUNCATE da linha do tempo é bloqueado');

select * from finish();
rollback;
