-- Onboarding, convites (US-01, US-02), aceite de termos, imutabilidade e helpers padrão.
begin;
select plan(39);
\ir _fixtures.inc
-- Só neste teste (desfeito no rollback): o próprio teste lê colunas que o app não lê.
grant select on public.organizations, public.organization_members, public.profiles to authenticated;

create temp table docs as
  select array_agg(id order by kind) filter (where kind in ('terms', 'privacy', 'dpa')) as all3,
         array_agg(id order by kind) filter (where kind in ('terms', 'privacy')) as tp
  from public.legal_documents;
grant select on docs to anon, authenticated;

-- ---------------------------------------------------------------- create_organization (US-01)
select tests.login('outsider');
select throws_ok($$ select public.create_organization('Sem termos', '{}') $$, '23514', null, 'Criar organização exige aceitar termos, privacidade e DPA');
select throws_ok($$ select public.create_organization('Só termos', (select tp from docs)) $$, '23514', null, 'Falta o DPA → negado');
-- Cabeçalhos do pedido simulados como o PostgREST os entrega: o IP é o último item do x-forwarded-for (gateway).
select set_config('request.headers', '{"x-forwarded-for":"203.0.113.9, 198.51.100.7","user-agent":"Navegador DEMONSTRATIVO"}', true);
select lives_ok($$ select public.create_organization('Nova Org (DEMONSTRATIVO)', (select all3 from docs), null, '12.345.678/0001-90', 'Fulano') $$, 'Cria organização com documentos vigentes');
select is((select role::text from public.organization_members m join public.organizations o on o.id = m.organization_id
           where o.name = 'Nova Org (DEMONSTRATIVO)' and m.profile_id = tests.uid('outsider')), 'admin', 'Criador vira admin');
select is((select cnpj from public.organizations where name = 'Nova Org (DEMONSTRATIVO)'), '12345678000190', 'CNPJ normalizado');
select is((select count(*)::int from public.terms_acceptances where profile_id = tests.uid('outsider')), 3, '3 aceites registrados');
select is((select full_name from public.profiles where id = tests.uid('outsider')), 'Fulano', 'Nome do perfil gravado');
select tests.logout();
select ok((select bool_and(t.content_hash = d.content_hash and t.accepted_at is not null and length(t.chain_hash) = 64)
           from public.terms_acceptances t join public.legal_documents d on d.id = t.legal_document_id
           where t.profile_id = tests.uid('outsider')), 'Aceite guarda hash do conteúdo, hora do servidor e encadeamento');
select ok((select bool_and(t.ip = '198.51.100.7'::inet and t.user_agent = 'Navegador DEMONSTRATIVO')
           from public.terms_acceptances t join public.organizations o on o.id = t.organization_id
           where o.name = 'Nova Org (DEMONSTRATIVO)' and t.profile_id = tests.uid('outsider')),
          'US-01: aceite na criação da empresa grava IP e user-agent do pedido');
select set_config('request.headers', '{}', true);
select ok((select bool_and(l2.prev_hash = l1.chain_hash) from public.integrity_ledger l1
           join public.integrity_ledger l2 on l2.organization_id = l1.organization_id and l2.seq = l1.seq + 1),
          'Ledger encadeado: prev_hash = chain_hash anterior');
select tests.login('outsider');
select lives_ok($$ select public.create_organization('Org 2', (select all3 from docs)) $$, '2ª organização');
select lives_ok($$ select public.create_organization('Org 3', (select all3 from docs)) $$, '3ª organização');
select throws_ok($$ select public.create_organization('Org 4', (select all3 from docs)) $$, '23514', null, 'Limite de 3 organizações por usuário');

-- ---------------------------------------------------------------- create_invitation (US-02)
select tests.login('eng_a');
select throws_ok(format($$ select * from public.create_invitation(%L, 'x@teste.local', 'collaborator') $$, tests.org('A')), '42501', null, 'Engenheiro sem permissão não convida');
select tests.login('col_a');
select throws_ok(format($$ select * from public.create_invitation(%L, 'x@teste.local', 'collaborator') $$, tests.org('A')), '42501', null, 'Colaborador não convida');
select tests.login('admin_b');
select throws_ok(format($$ select * from public.create_invitation(%L, 'x@teste.local', 'collaborator') $$, tests.org('A')), '42501', null, 'Admin de outra org não convida em A');
select tests.logout();
update public.organization_members set can_manage_users = true where profile_id = tests.uid('eng_a');
select tests.login('eng_a');
select throws_ok(format($$ select * from public.create_invitation(%L, 'x@teste.local', 'admin') $$, tests.org('A')), '42501', null, 'Engenheiro com permissão não convida administrador');
select lives_ok(format($$ select * from public.create_invitation(%L, 'col2@teste.local', 'collaborator') $$, tests.org('A')), 'Engenheiro com permissão convida colaborador');

select tests.login('admin_b');
select lives_ok(format($$ select (public.create_invitation(%L, 'r' || g || '@teste.local', 'collaborator')).invitation_id from generate_series(1, 10) g $$, tests.org('B')), '10 convites na mesma hora');
select throws_ok(format($$ select * from public.create_invitation(%L, 'r11@teste.local', 'collaborator') $$, tests.org('B')), 'P0429', null, '11º convite na hora bloqueado (rate limit)');

-- ---------------------------------------------------------------- get/accept_invitation
-- Regra: um único convite válido por e-mail/organização (criar um novo revoga o anterior). Por isso a ordem abaixo.
select tests.login('admin_a');
create temp table inv_exp as select * from public.create_invitation(tests.org('A'), 'outsider@teste.local', 'engineer');
create temp table inv_other as select * from public.create_invitation(tests.org('A'), 'alguem@teste.local', 'collaborator');
select tests.logout();
grant select on inv_exp, inv_other to anon, authenticated;
update public.invitations set expires_at = now() - interval '1 minute' where id = (select invitation_id from inv_exp);
select tests.login('outsider');
select throws_ok($$ select public.accept_invitation((select token from inv_exp), (select tp from docs), 'Nome DEMONSTRATIVO') $$, '23514', null, 'Convite expirado negado');
select tests.login('admin_a');
create temp table inv_rev as select * from public.create_invitation(tests.org('A'), 'outsider@teste.local', 'engineer');
select public.revoke_invitation((select invitation_id from inv_rev));
create temp table inv as select * from public.create_invitation(tests.org('A'), 'outsider@teste.local', 'collaborator');
select tests.logout();
grant select on inv, inv_rev to anon, authenticated;

select is((select length(token)::int from inv), 43, 'Token com 256 bits (base64url sem padding)');
select tests.logout();
select isnt((select token_hash from public.invitations where id = (select invitation_id from inv)), (select token from inv), 'Banco guarda só o hash do token');

select tests.login_anon();
select results_eq($$ select status, email_hint from public.get_invitation((select token from inv)) $$,
                  $$ values ('valid', 'ou***@teste.local') $$, 'Pré-visualização anônima mascara e-mail');
select is_empty($$ select * from public.get_invitation('token-falso') $$, 'Token falso não revela nada');
select throws_ok($$ select public.accept_invitation((select token from inv), (select tp from docs), 'Nome DEMONSTRATIVO') $$, '42501', null, 'Anônimo não aceita convite');

select tests.login('outsider');
select throws_ok($$ select public.accept_invitation((select token from inv_other), (select tp from docs), 'Nome DEMONSTRATIVO') $$, '42501', null, 'Convite de outro e-mail negado');
select throws_ok($$ select public.accept_invitation((select token from inv), '{}', 'Nome DEMONSTRATIVO') $$, '23514', null, 'Aceitar convite exige termos e privacidade');
select tests.login('outsider');
select throws_ok($$ select public.accept_invitation((select token from inv_rev), (select tp from docs), 'Nome DEMONSTRATIVO') $$, '23514', null, 'Convite revogado negado');
select set_config('request.headers', '{"cf-connecting-ip":"192.0.2.33","user-agent":"Celular DEMONSTRATIVO"}', true);
select is(public.accept_invitation((select token from inv), (select tp from docs), 'Nome DEMONSTRATIVO'), tests.org('A'), 'Convite válido aceito');
select set_config('request.headers', '{}', true);
select is((select role::text from public.organization_members where organization_id = tests.org('A') and profile_id = tests.uid('outsider')), 'collaborator', 'Vínculo criado com o papel do convite');
select throws_ok($$ select public.accept_invitation((select token from inv), (select tp from docs), 'Nome DEMONSTRATIVO') $$, '23514', null, 'Convite não pode ser reutilizado');
select tests.logout();
select ok((select count(*) = 2 and bool_and(ip = '192.0.2.33'::inet and user_agent = 'Celular DEMONSTRATIVO')
           from public.terms_acceptances where organization_id = tests.org('A') and profile_id = tests.uid('outsider')),
          'US-01: aceite do convite grava IP e user-agent do pedido');

-- ---------------------------------------------------------------- get_invitation: o estado que a tela traduz em mensagem
select tests.login('admin_a');
create temp table inv_st_exp as select * from public.create_invitation(tests.org('A'), 'estado-exp@teste.local', 'collaborator');
create temp table inv_st_rev as select * from public.create_invitation(tests.org('A'), 'estado-rev@teste.local', 'collaborator');
select public.revoke_invitation((select invitation_id from inv_st_rev));
select tests.logout();
grant select on inv_st_exp, inv_st_rev to anon, authenticated;
update public.invitations set expires_at = now() - interval '1 minute' where id = (select invitation_id from inv_st_exp);
select tests.login_anon();
select results_eq($$ select status from public.get_invitation((select token from inv_st_exp)) $$, $$ values ('expired') $$,
  'Convite vencido volta com o estado expired');
select results_eq($$ select status from public.get_invitation((select token from inv_st_rev)) $$, $$ values ('revoked') $$,
  'Convite cancelado volta com o estado revoked');
select results_eq($$ select status from public.get_invitation((select token from inv)) $$, $$ values ('used') $$,
  'Convite já aceito volta com o estado used');

-- ---------------------------------------------------------------- imutabilidade e guardas
select tests.logout();
select throws_ok($$ update public.terms_acceptances set ip = '1.1.1.1' $$, '42501', null, 'Aceite de termos é imutável (até para o dono do banco)');
select throws_ok($$ delete from public.audit_logs $$, '42501', null, 'Auditoria é append-only (até para o dono do banco)');
select tests.login('admin_a');
select throws_ok(format($$ update public.organization_members set role = 'engineer' where profile_id = %L $$, tests.uid('admin_a')), '42501', null, 'Admin não altera as próprias permissões');

select * from finish();
rollback;
