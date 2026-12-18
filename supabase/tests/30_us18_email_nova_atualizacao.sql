-- US-18 — Fila do e-mail "nova atualização": desligada por padrão, só publicação real, uma vez por pessoa,
-- cancelada se despublicada, limite diário, isolamento (nenhum papel da aplicação lê ou grava) e sem endereço na fila.
begin;
select plan(65);
\ir _fixtures.inc

create function tests.us18(n int) returns uuid language sql immutable as $$
  select ('00000000-0000-7000-8000-a18' || lpad(n::text, 9, '0'))::uuid
$$;
grant execute on function tests.us18(int) to anon, authenticated, service_role;
grant usage on schema tests to service_role;
grant execute on all functions in schema tests to service_role;

-- service_role não lê a tabela: o teste acha o id do pedido por uma função de teste (definer).
create function tests.us18_outbox(p_update uuid) returns uuid language sql security definer set search_path = '' as $$
  select id from app.email_outbox where update_id = p_update
$$;
grant execute on function tests.us18_outbox(uuid) to service_role;

-- P1 (cli_a vinculado), P2 (mesma empresa, cli_a NÃO vinculado), PB (outra empresa).
insert into public.projects (id, organization_id, code, name, type, contract_mode, created_by) values
  (tests.us18(1), tests.org('A'), 'U1', 'Obra P1 DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.us18(2), tests.org('A'), 'U2', 'Obra P2 DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_a')),
  (tests.us18(3), tests.org('B'), 'U3', 'Obra PB DEMONSTRATIVA', 'other', 'lump_sum', tests.uid('admin_b'));
insert into public.clients (id, organization_id, name, email, person_type, profile_id, created_by) values
  (tests.us18(11), tests.org('A'), 'Cliente DEMONSTRATIVO', 'cli_a@teste.local', 'PF', tests.uid('cli_a'), tests.uid('admin_a'));
insert into public.project_clients (organization_id, project_id, client_id, created_by) values
  (tests.org('A'), tests.us18(1), tests.us18(11), tests.uid('admin_a'));

-- Atualizações (inseridas como postgres, que o guard isenta). 101 publicada; 102 agendada; 103 rascunho; 104 arquivada;
-- 105 publicada há 5 dias (fora da janela); 106 publicada em P2 (cliente não vinculado); 107 publicada em PB.
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, archived_at, author_id, created_by) values
  (tests.us18(101), tests.org('A'), tests.us18(1), 'milestone', 'Publicada', 'Texto secreto', now() - interval '1 hour', null, tests.uid('eng_a'), tests.uid('eng_a')),
  (tests.us18(102), tests.org('A'), tests.us18(1), 'milestone', 'Agendada', 'Texto', now() + interval '1 hour', null, tests.uid('eng_a'), tests.uid('eng_a')),
  (tests.us18(103), tests.org('A'), tests.us18(1), 'milestone', 'Rascunho', 'Texto', null, null, tests.uid('eng_a'), tests.uid('eng_a')),
  (tests.us18(104), tests.org('A'), tests.us18(1), 'milestone', 'Arquivada', 'Texto', now() - interval '2 hours', now() - interval '1 hour', tests.uid('eng_a'), tests.uid('eng_a')),
  (tests.us18(105), tests.org('A'), tests.us18(1), 'milestone', 'Antiga', 'Texto', now() - interval '5 days', null, tests.uid('eng_a'), tests.uid('eng_a')),
  (tests.us18(106), tests.org('A'), tests.us18(2), 'milestone', 'Outra obra', 'Texto', now() - interval '1 hour', null, tests.uid('eng_a'), tests.uid('eng_a')),
  (tests.us18(107), tests.org('B'), tests.us18(3), 'milestone', 'Outra empresa', 'Texto', now() - interval '1 hour', null, tests.uid('admin_b'), tests.uid('admin_b'));

-- ---------------------------------------------------------------- desligado por padrão
select is((select updates_enabled from app.email_settings), false, 'Nasce desligado');
select is((select count(*) from pg_policies where schemaname = 'app' and tablename in ('email_outbox', 'email_settings')),
  0::bigint, 'Sem política: nenhum papel da aplicação passa pela RLS');
select is((select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'app' and c.relname in ('email_outbox', 'email_settings') and c.relrowsecurity and c.relforcerowsecurity),
  2::bigint, 'RLS habilitada e forçada nas duas tabelas');

set local role service_role;
select is(public.email_enqueue_updates(), 0, 'Desligado: a varredura não enfileira');
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Desligado: a reserva não devolve nada');
reset role;
select is((select count(*) from app.email_outbox), 0::bigint, 'Desligado: fila vazia');

-- ---------------------------------------------------------------- ligado
update app.email_settings set updates_enabled = true, enabled_since = now() - interval '1 day';
set local role service_role;
select is(public.email_enqueue_updates(), 1, 'Ligado: só a atualização publicada, da obra vinculada, entra');
select is(public.email_enqueue_updates(), 0, 'Segunda varredura não duplica (idempotente)');
reset role;
select is((select update_id from app.email_outbox), tests.us18(101), 'O pedido é da atualização publicada');
select is((select count(*) from app.email_outbox where update_id in (tests.us18(102), tests.us18(103), tests.us18(104))), 0::bigint,
  'Agendada, rascunho e arquivada não entram');
select is((select count(*) from app.email_outbox where update_id = tests.us18(105)), 0::bigint, 'Fora da janela de 48 h não entra');
select is((select count(*) from app.email_outbox where update_id in (tests.us18(106), tests.us18(107))), 0::bigint,
  'Cliente não vinculado à obra e outra empresa não recebem');
select throws_ok($$ insert into app.email_outbox (organization_id, project_id, update_id, recipient_profile_id)
  values (tests.org('A'), tests.us18(1), tests.us18(101), tests.uid('cli_a')) $$, '23505', null,
  'Banco recusa pedido duplicado para a mesma pessoa');
select is((select count(*) from information_schema.columns where table_schema = 'app' and table_name = 'email_outbox'
  and column_name ~ 'mail|body|title|name'), 0::bigint, 'A fila não guarda endereço, título nem texto');

-- Atualização agendada só entra quando o horário chega.
update public.project_updates set published_at = now() - interval '1 minute' where id = tests.us18(102);
set local role service_role;
select is(public.email_enqueue_updates(), 1, 'Agendada entra na fila ao chegar a hora de publicar');
reset role;

-- ---------------------------------------------------------------- reserva e envio
select set_config('tests.lease', gen_random_uuid()::text, true);
set local role service_role;
select is((select count(*) from public.email_claim_batch(current_setting('tests.lease')::uuid)), 2::bigint,
  'Reserva devolve os dois pedidos');
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Reserva ativa não é tomada por outra invocação');
reset role;
select is((select count(*) from app.email_outbox where status = 'sending' and attempts = 0), 2::bigint, 'Reservar não gasta tentativa');

set local role service_role;
select public.email_mark_sent(tests.us18_outbox(tests.us18(101)), gen_random_uuid());
reset role;
select is((select status from app.email_outbox where update_id = tests.us18(101)), 'sending', 'Reserva errada não marca enviado');
set local role service_role;
select public.email_mark_sent(tests.us18_outbox(tests.us18(101)), current_setting('tests.lease')::uuid);
reset role;
select is((select status from app.email_outbox where update_id = tests.us18(101)), 'sent', 'Marcado enviado com a reserva certa');

-- Falha temporária volta para a fila com espera; só sai de novo quando a espera passa.
set local role service_role;
select public.email_mark_failed(tests.us18_outbox(tests.us18(102)),
  current_setting('tests.lease')::uuid, 'http_503', true);
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Em espera não é reservado antes da hora');
reset role;
select is((select status from app.email_outbox where update_id = tests.us18(102)), 'pending', 'Falha temporária volta a pendente');
update app.email_outbox set next_attempt_at = now() - interval '1 second' where update_id = tests.us18(102);

-- Despublicada (arquivada) antes do envio: cancelada, não sai.
update public.project_updates set archived_at = now() where id = tests.us18(102);
set local role service_role;
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Arquivada antes do envio não sai');
reset role;
select is((select status || '/' || error_code from app.email_outbox where update_id = tests.us18(102)), 'cancelled/not_published',
  'Pedido cancelado, com o motivo');

-- Enviado nunca volta: nova varredura e nova reserva não geram nada.
set local role service_role;
select is(public.email_enqueue_updates(), 0, 'Depois do envio a varredura não recria o pedido');
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Depois do envio não há o que reservar');
reset role;

-- Limite diário vira atraso: com 1 enviado nas últimas 24 h e limite 1, o novo pedido espera.
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.us18(108), tests.org('A'), tests.us18(1), 'milestone', 'Nova', 'Texto', now(), tests.uid('eng_a'), tests.uid('eng_a'));
update app.email_settings set daily_limit = 1;
set local role service_role;
select is(public.email_enqueue_updates(), 1, 'Pedido novo entra mesmo com o limite cheio');
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Limite diário cheio: espera, não perde');
reset role;
select is((select status from app.email_outbox where update_id = tests.us18(108)), 'pending', 'O pedido continua pendente');

-- Desvinculado depois de entrar na fila: o pedido pendente não sai (revalidação na reserva).
update app.email_settings set daily_limit = 100;
update public.project_clients set archived_at = now() where project_id = tests.us18(1);
set local role service_role;
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Cliente desvinculado antes do envio não recebe');
reset role;
select is((select status || '/' || error_code from app.email_outbox where update_id = tests.us18(108)), 'cancelled/not_linked',
  'Pedido cancelado por desvínculo');
update public.project_clients set archived_at = null where project_id = tests.us18(1);

-- Reserva vencida de atualização arquivada no meio do envio também é cancelada, não reenviada.
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.us18(109), tests.org('A'), tests.us18(1), 'milestone', 'Nova2', 'Texto', now(), tests.uid('eng_a'), tests.uid('eng_a'));
set local role service_role;
select is(public.email_enqueue_updates(), 1, 'Nova atualização entra');
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 1::bigint, 'Reservada');
reset role;
update public.project_updates set archived_at = now() where id = tests.us18(109);
update app.email_outbox set lease_until = now() - interval '1 second' where update_id = tests.us18(109);
set local role service_role;
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Reserva vencida de arquivada não reenvia');
reset role;
select is((select status from app.email_outbox where update_id = tests.us18(109)), 'cancelled', 'Cancelada');

-- service_role também não lê nem grava as tabelas direto.
set local role service_role;
select throws_ok($$ select * from app.email_outbox $$, '42501', null, 'Servidor não lê a fila direto');
reset role;

-- Obra arquivada, empresa arquivada: não entra na fila e o que já entrou não sai.
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.us18(110), tests.org('A'), tests.us18(1), 'milestone', 'Nova3', 'Texto', now(), tests.uid('eng_a'), tests.uid('eng_a'));
update public.projects set status = 'archived' where id = tests.us18(1);
set local role service_role;
select is(public.email_enqueue_updates(), 0, 'Obra arquivada não entra na fila');
reset role;
update public.projects set status = 'planning' where id = tests.us18(1);
set local role service_role;
select is(public.email_enqueue_updates(), 1, 'Obra reativada entra');
reset role;
update public.projects set archived_at = now() where id = tests.us18(1);
set local role service_role;
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Obra arquivada antes do envio não sai');
reset role;
select is((select status from app.email_outbox where update_id = tests.us18(110)), 'cancelled', 'Pedido da obra arquivada cancelado');
update public.projects set archived_at = null where id = tests.us18(1);

-- 401/403/429 não gastam tentativa; falha incerta gasta e marca o começo da janela de 24 h.
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.us18(111), tests.org('A'), tests.us18(1), 'milestone', 'Nova4', 'Texto', now(), tests.uid('eng_a'), tests.uid('eng_a'));
select set_config('tests.lease2', gen_random_uuid()::text, true);
set local role service_role;
select is(public.email_enqueue_updates(), 1, 'Pedido para os casos de falha');
select is((select count(*) from public.email_claim_batch(current_setting('tests.lease2')::uuid, 1)), 1::bigint, 'Reserva de um');
select public.email_start_send(tests.us18_outbox(tests.us18(111)), current_setting('tests.lease2')::uuid);
select public.email_mark_failed(tests.us18_outbox(tests.us18(111)), current_setting('tests.lease2')::uuid, 'http_401', true);
reset role;
select is((select status || '/' || attempts || '/' || (uncertain_at is null) from app.email_outbox where update_id = tests.us18(111)),
  'pending/0/true', '401 volta à fila sem gastar tentativa');
update app.email_outbox set next_attempt_at = now() where update_id = tests.us18(111);
set local role service_role;
select is((select count(*) from public.email_claim_batch(current_setting('tests.lease2')::uuid, 1)), 1::bigint, 'Reservado de novo');
select public.email_start_send(tests.us18_outbox(tests.us18(111)), current_setting('tests.lease2')::uuid);
select public.email_mark_failed(tests.us18_outbox(tests.us18(111)), current_setting('tests.lease2')::uuid, 'http_503', true);
reset role;
select is((select status || '/' || attempts || '/' || (uncertain_at is not null) from app.email_outbox where update_id = tests.us18(111)),
  'pending/1/true', '503 gasta tentativa e marca resultado incerto');

-- Passadas 23 h do resultado incerto, a chave do provedor pode ter expirado: não reenvia.
update app.email_outbox set next_attempt_at = now(), uncertain_at = now() - interval '23 hours 1 minute'
where update_id = tests.us18(111);
set local role service_role;
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Incerto antigo não é reenviado');
reset role;
select is((select status || '/' || error_code from app.email_outbox where update_id = tests.us18(111)),
  'failed/result_unknown', 'Termina como resultado desconhecido');

-- Reserva cuja resposta se perdeu (envio nunca começou): mesmo dias depois, volta à fila sem gastar tentativa.
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.us18(113), tests.org('A'), tests.us18(1), 'milestone', 'Nova6', 'Texto', now(), tests.uid('eng_a'), tests.uid('eng_a'));
set local role service_role;
select is(public.email_enqueue_updates(), 1, 'Pedido para a reserva perdida');
select is((select count(*) from public.email_claim_batch(current_setting('tests.lease2')::uuid, 1)), 1::bigint, 'Reservado');
reset role;
update app.email_outbox set lease_until = now() - interval '30 hours' where update_id = tests.us18(113);
set local role service_role;
select is((select count(*) from public.email_claim_batch(current_setting('tests.lease2')::uuid, 1)), 1::bigint,
  'Reserva perdida e antiga é reservada de novo, não vira resultado desconhecido');
select is(public.email_start_send(tests.us18_outbox(tests.us18(113)), gen_random_uuid()), false, 'Reserva errada não começa');
select is(public.email_start_send(tests.us18_outbox(tests.us18(113)), current_setting('tests.lease2')::uuid), true,
  'Começo do envio confirmado');
reset role;
select is((select attempts from app.email_outbox where update_id = tests.us18(113)), 1, 'Começar o envio gasta a tentativa');

-- Envio começado e função morta: passadas 23 h, não reenvia.
update app.email_outbox set lease_until = now() - interval '24 hours', sending_since = now() - interval '24 hours'
where update_id = tests.us18(113);
set local role service_role;
select is((select count(*) from public.email_claim_batch(gen_random_uuid())), 0::bigint, 'Envio começado e antigo não sai de novo');
reset role;
select is((select status || '/' || error_code from app.email_outbox where update_id = tests.us18(113)),
  'failed/result_unknown', 'Resultado desconhecido só para envio começado');

-- Desvínculo entre a reserva e o começo do envio: o próprio começo revalida e cancela.
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.us18(114), tests.org('A'), tests.us18(1), 'milestone', 'Nova7', 'Texto', now(), tests.uid('eng_a'), tests.uid('eng_a'));
set local role service_role;
select is(public.email_enqueue_updates(), 1, 'Pedido para o desvínculo tardio');
select is((select count(*) from public.email_claim_batch(current_setting('tests.lease2')::uuid, 1)), 1::bigint, 'Reservado antes do desvínculo');
reset role;
update public.project_clients set archived_at = now() where project_id = tests.us18(1);
set local role service_role;
select is(public.email_start_send(tests.us18_outbox(tests.us18(114)), current_setting('tests.lease2')::uuid), false,
  'Desvinculado depois da reserva não começa o envio');
reset role;
select is((select status || '/' || error_code || '/' || attempts from app.email_outbox where update_id = tests.us18(114)),
  'cancelled/not_linked/0', 'Cancelado sem gastar tentativa');
update public.project_clients set archived_at = null where project_id = tests.us18(1);

update public.organizations set archived_at = now() where id = tests.org('A');
insert into public.project_updates (id, organization_id, project_id, type, title, body, published_at, author_id, created_by)
values (tests.us18(112), tests.org('A'), tests.us18(1), 'milestone', 'Nova5', 'Texto', now(), tests.uid('eng_a'), tests.uid('eng_a'));
set local role service_role;
select is(public.email_enqueue_updates(), 0, 'Empresa arquivada não entra na fila');
reset role;

-- ---------------------------------------------------------------- isolamento: nenhum papel da aplicação
select tests.login('admin_a');
select throws_ok($$ select * from app.email_outbox $$, '42501', null, 'Admin da empresa não lê a fila');
select throws_ok($$ select public.email_claim_batch(gen_random_uuid()) $$, '42501', null, 'Admin não executa a reserva');
select tests.login('cli_a');
select throws_ok($$ select public.email_enqueue_updates() $$, '42501', null, 'Cliente não executa a varredura');
select tests.login('admin_b');
select throws_ok($$ select * from app.email_settings $$, '42501', null, 'Outra empresa não lê a configuração');
select tests.login_anon();
select throws_ok($$ select public.email_mark_sent(gen_random_uuid(), gen_random_uuid()) $$, '42501', null, 'Anônimo não executa');
select tests.logout();
select * from finish();
rollback;
