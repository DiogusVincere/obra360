-- G-02 (revisão): publicação da linha do tempo sem data retroativa e sem edição depois de visível ao cliente.
begin;
select plan(9);
\ir _fixtures.inc

create function tests.g02t(p_n int) returns uuid language sql immutable as $$
  select ('9e000000-0000-7000-8000-' || lpad(p_n::text, 12, '0'))::uuid;
$$;
grant execute on function tests.g02t(int) to authenticated;

insert into public.projects (id, organization_id, code, name, type, contract_mode, status, created_by) values
  (tests.g02t(1), tests.org('A'), 'G2T-1', 'Obra linha do tempo DEMONSTRATIVO', 'residential_new', 'lump_sum',
   'in_progress', tests.uid('admin_a'));
-- Publicada há uma hora (carga administrativa, fora da regra).
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.g02t(10), tests.org('A'), tests.g02t(1), 'progress', 'Fundação concluída DEMONSTRATIVO', 'Texto.',
  now() - interval '1 hour', tests.uid('eng_a'), tests.uid('eng_a'));

select tests.login('eng_a');
select throws_ok(format($f$ insert into public.project_updates (id, organization_id, project_id, type, title, body,
  published_at) values (%L, %L, %L, 'progress', 'Retroativa DEMONSTRATIVO', 'Texto.', now() - interval '2 days') $f$,
  tests.g02t(11), tests.org('A'), tests.g02t(1)), '23514', null, 'Publicação com data retroativa é recusada');
select lives_ok(format($f$ insert into public.project_updates (id, organization_id, project_id, type, title, body,
  published_at) values (%L, %L, %L, 'progress', 'Agora DEMONSTRATIVO', 'Texto.', now()) $f$,
  tests.g02t(12), tests.org('A'), tests.g02t(1)), 'Publicação com data atual é aceita');
select lives_ok(format($f$ insert into public.project_updates (id, organization_id, project_id, type, title, body,
  published_at) values (%L, %L, %L, 'schedule', 'Agendada DEMONSTRATIVO', 'Texto.', now() + interval '1 day') $f$,
  tests.g02t(13), tests.org('A'), tests.g02t(1)), 'Agendamento no futuro é aceito');
select lives_ok(format($f$ update public.project_updates set title = 'Agendada revista DEMONSTRATIVO' where id = %L $f$,
  tests.g02t(13)), 'Agendada ainda não visível pode ser editada');
select throws_ok(format($f$ update public.project_updates set published_at = now() - interval '1 day' where id = %L $f$,
  tests.g02t(13)), '23514', null, 'Agendada não ganha data retroativa');
select throws_ok(format($f$ update public.project_updates set body = 'Texto trocado.' where id = %L $f$, tests.g02t(10)),
  '23514', null, 'Publicada não tem o texto trocado');
select throws_ok(format($f$ update public.project_updates set published_at = null where id = %L $f$, tests.g02t(10)),
  '23514', null, 'Publicada não volta a rascunho');
select lives_ok(format($f$ update public.project_updates set archived_at = now() where id = %L $f$, tests.g02t(10)),
  'Publicada pode ser arquivada (sai do portal)');
select throws_ok(format($f$ update public.project_updates set archived_at = null where id = %L $f$, tests.g02t(10)),
  '23514', null, 'Arquivada não volta ao portal');

select * from finish();
rollback;
