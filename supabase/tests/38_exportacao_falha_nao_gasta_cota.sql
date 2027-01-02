-- Cota de exportação: falha não gasta as 3 em 24 horas, mas tem teto próprio (migração 20270107000100).
begin;
select plan(6);
\ir _fixtures.inc

-- Linhas DEMONSTRATIVAS gravadas direto no banco (como postgres), na empresa B.
create function tests.c04q_add(p_status public.data_export_status, p_n int) returns void language sql as $$
  insert into public.data_exports (organization_id, created_by, status, finished_at, expires_at)
  select tests.org('B'), tests.uid('admin_b'), p_status, now(),
    case when p_status in ('ready', 'expired') then now() + interval '1 day' end
  from generate_series(1, p_n)
$$;
-- O pedido aceito nasce 'requested': vira falha para não ocupar a vaga de "em andamento".
create function tests.c04q_fail_open() returns void language sql as $$
  update public.data_exports set status = 'failed', finished_at = now()
  where organization_id = tests.org('B') and status = 'requested'
$$;

select tests.c04q_add('ready', 2);
select tests.c04q_add('failed', 3);
select tests.login('admin_b');
select lives_ok($$ select public.request_data_export(tests.org('B')) $$, 'Duas prontas e três falhas: ainda pode pedir');
select tests.logout();
select tests.c04q_fail_open();
select tests.login('admin_b');
select lives_ok($$ select public.request_data_export(tests.org('B')) $$, 'Quarta falha não impede o pedido');
select tests.logout();
select tests.c04q_fail_open();
select tests.login('admin_b');
select throws_ok($$ select public.request_data_export(tests.org('B')) $$, 'P0429',
  'Houve 5 falhas de exportação nas últimas 24 horas. Fale com o suporte antes de tentar de novo.',
  'Cinco falhas em 24 horas: teto de falhas');
select tests.logout();

-- Falhas de mais de 24 horas saem da conta; prontas continuam limitadas a 3.
update public.data_exports set created_at = now() - interval '25 hours' where organization_id = tests.org('B') and status = 'failed';
select tests.login('admin_b');
select lives_ok($$ select public.request_data_export(tests.org('B')) $$, 'Falhas antigas não contam');
select tests.logout();
update public.data_exports set status = 'ready', finished_at = now(), expires_at = now() + interval '1 day'
  where organization_id = tests.org('B') and status = 'requested';
select tests.login('admin_b');
select throws_ok($$ select public.request_data_export(tests.org('B')) $$, 'P0429',
  'Limite de 3 exportações em 24 horas atingido. Tente mais tarde.', 'Três que não falharam: cota de 3');
select tests.logout();
select tests.login('admin_a');
select lives_ok($$ select public.request_data_export(tests.org('A')) $$, 'Cota de uma empresa não afeta a outra');

select * from finish();
rollback;
