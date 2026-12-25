-- Aceite de termos: IP e user-agent fora da leitura da aplicação e da auditoria (ADR-0014, proposto).
begin;
select no_plan();
\ir _fixtures.inc

-- Aceites DEMONSTRATIVOS gravados como a RPC grava (com IP e user-agent).
insert into public.terms_acceptances (organization_id, profile_id, legal_document_id, content_hash, chain_hash,
  ip, user_agent, created_by)
select o, p, d.id, d.content_hash, repeat('c', 64), inet '198.51.100.23', 'Navegador DEMONSTRATIVO', p
from (values (tests.org('A'), tests.uid('col_a')), (tests.org('A'), tests.uid('admin_a')), (tests.org('B'), tests.uid('admin_b')))
  as who(o, p)
cross join lateral (select id, content_hash from public.legal_documents where kind = 'terms' order by published_at desc limit 1) d;

select ok(not has_column_privilege('authenticated', 'public.terms_acceptances', c, 'SELECT'), c || ' fora do grant')
from unnest(array['ip', 'user_agent']) c;
select ok(has_column_privilege('authenticated', 'public.terms_acceptances', c, 'SELECT'), c || ' continua legível')
from unnest(array['id', 'organization_id', 'profile_id', 'legal_document_id', 'content_hash', 'chain_hash',
  'accepted_at', 'created_at', 'updated_at', 'created_by']) c;
select ok(not has_column_privilege('anon', 'public.terms_acceptances', 'id', 'SELECT'), 'Anônimo não lê aceites');

select tests.login('col_a');
select throws_ok($$ select ip from public.terms_acceptances $$, '42501', null, 'Titular não lê o IP');
select throws_ok($$ select user_agent from public.terms_acceptances $$, '42501', null, 'Titular não lê o user-agent');
select throws_ok($$ select * from public.terms_acceptances $$, '42501', null, 'select * também é negado');
select is((select count(*)::int from public.terms_acceptances), 1, 'Titular lê só o próprio aceite');
select is((select content_hash from public.terms_acceptances limit 1) is not null, true, 'Titular lê as demais colunas');

select tests.login('admin_a');
select throws_ok($$ select ip from public.terms_acceptances $$, '42501', null, 'Admin não lê o IP');
select throws_ok($$ select user_agent from public.terms_acceptances $$, '42501', null, 'Admin não lê o user-agent');
select is((select count(*)::int from public.terms_acceptances), 2, 'Admin lê os aceites da própria organização');
select is((select count(*)::int from public.terms_acceptances where organization_id = tests.org('B')), 0,
  'Admin não lê aceites de outra organização');
select is((select count(*)::int from public.audit_logs where table_name = 'terms_acceptances'
  and (new_data ? 'ip' or new_data ? 'user_agent')), 0, 'Auditoria nova não copia IP nem user-agent');
select is((select count(*)::int from public.audit_logs where table_name = 'terms_acceptances'), 2,
  'Auditoria do aceite continua registrada');

select tests.login('eng_a');
select is((select count(*)::int from public.terms_acceptances), 0, 'Engenheiro não lê aceites alheios');
select tests.login('cli_a');
select is((select count(*)::int from public.terms_acceptances), 0, 'Cliente não lê aceites alheios');
select tests.login('admin_b');
select is((select count(*)::int from public.terms_acceptances), 1, 'Outra empresa lê só o próprio aceite');
select tests.login('outsider');
select is((select count(*)::int from public.terms_acceptances), 0, 'Sem organização não lê aceites');
select tests.logout();

-- O dado continua gravado para a prova (leitura só fora da aplicação).
select is((select count(*)::int from public.terms_acceptances where ip = inet '198.51.100.23'
  and user_agent = 'Navegador DEMONSTRATIVO'), 3, 'IP e user-agent continuam gravados');

select * from finish();
rollback;
