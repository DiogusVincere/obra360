-- Remover senha não usada ao confirmar o e-mail (o app entra só por link).
-- Reversão: drop trigger drop_unused_password on auth.users; drop function app.drop_unused_password();
-- Depende de como o Supabase Auth grava a confirmação: o E2E e o pgTAP 31 conferem a cada mudança de versão.

create function app.drop_unused_password()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Só a atribuição: nada aqui pode falhar e derrubar o login.
  new.encrypted_password := null;
  return new;
end;
$$;
revoke execute on function app.drop_unused_password() from public, anon, authenticated, service_role;

-- confirmation_sent_at: só confirmação por mensagem; usuário criado já confirmado não passa por aqui.
create trigger drop_unused_password
before update on auth.users
for each row
when (old.email_confirmed_at is null and new.email_confirmed_at is not null and new.confirmation_sent_at is not null)
execute function app.drop_unused_password();
