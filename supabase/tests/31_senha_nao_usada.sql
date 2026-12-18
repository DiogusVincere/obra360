-- Remover senha não usada ao confirmar o e-mail.
begin;
select plan(6);

insert into auth.users (id, email, aud, role, encrypted_password, confirmation_sent_at, email_confirmed_at) values
  ('00000000-0000-7000-8000-000000003101', 'por-mensagem@teste.local', 'authenticated', 'authenticated', 'hash', now(), null),
  ('00000000-0000-7000-8000-000000003102', 'ja-confirmado@teste.local', 'authenticated', 'authenticated', 'hash', null, now()),
  ('00000000-0000-7000-8000-000000003103', 'sem-mensagem@teste.local', 'authenticated', 'authenticated', 'hash', null, null);

update auth.users set raw_user_meta_data = '{}' where id = '00000000-0000-7000-8000-000000003101';
select is((select encrypted_password::text from auth.users where id = '00000000-0000-7000-8000-000000003101'), 'hash',
  'Atualização sem confirmação não mexe na senha');

update auth.users set email_confirmed_at = now() where id = '00000000-0000-7000-8000-000000003101';
select is((select encrypted_password::text from auth.users where id = '00000000-0000-7000-8000-000000003101'), null,
  'Confirmação por mensagem remove a senha');

update auth.users set encrypted_password = 'nova', email_confirmed_at = now()
  where id = '00000000-0000-7000-8000-000000003101';
select is((select encrypted_password::text from auth.users where id = '00000000-0000-7000-8000-000000003101'), 'nova',
  'Quem já estava confirmado não perde nada');

update auth.users set last_sign_in_at = now() where id = '00000000-0000-7000-8000-000000003102';
select is((select encrypted_password::text from auth.users where id = '00000000-0000-7000-8000-000000003102'), 'hash',
  'Usuário criado já confirmado mantém a senha');

update auth.users set email_confirmed_at = now() where id = '00000000-0000-7000-8000-000000003103';
select is((select encrypted_password::text from auth.users where id = '00000000-0000-7000-8000-000000003103'), 'hash',
  'Confirmação sem mensagem enviada mantém a senha');

select ok(not has_function_privilege('authenticated', 'app.drop_unused_password()', 'execute'),
  'Função não é executável pelos papéis do app');

select * from finish();
rollback;
