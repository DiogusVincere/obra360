-- Membros e convites: "pode validar" no convite do engenheiro e nome completo no aceite.
-- B1 (can_update_services em project_members) NÃO precisa de mudança: a RLS project_members_update e o grant de coluna
-- (20261204000100) já limitam o UPDATE a admin/engenheiro (app.can_manage_projects) da própria organização.
-- Reversão:
--   drop function public.create_invitation(uuid, text, public.member_role, int, boolean);
--   drop function public.accept_invitation(text, uuid[], text);
--   reaplicar public.create_invitation (20261205000100) e public.accept_invitation (20261203000100);
--   alter table public.invitations drop constraint invitations_can_validate_role_check, drop column can_validate;

alter table public.invitations add column can_validate boolean not null default false;
alter table public.invitations add constraint invitations_can_validate_role_check
  check (not can_validate or role in ('admin', 'engineer'));

-- ---------------------------------------------------------------- create_invitation (+ p_can_validate)
drop function public.create_invitation(uuid, text, public.member_role, int);
create function public.create_invitation(
  p_org uuid,
  p_email text,
  p_role public.member_role,
  p_ttl_hours int default 72,
  p_can_validate boolean default false
)
returns table (invitation_id uuid, token text, expires_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text := app.new_token();
  v_id uuid;
  v_exp timestamptz := now() + make_interval(hours => least(greatest(p_ttl_hours, 1), 168));
begin
  if coalesce(app.can_manage_users(p_org), false) is not true then
    raise exception 'Sem permissão para convidar' using errcode = 'insufficient_privilege';
  end if;
  if p_role = 'admin' and coalesce(app.has_role(p_org, array['admin']::public.member_role[]), false) is not true then
    raise exception 'Somente administradores convidam administradores' using errcode = 'insufficient_privilege';
  end if;
  -- Compartilhe a chave com a chamada de convite do cadastro de clientes.
  perform pg_advisory_xact_lock(hashtextextended('client-invitation:' || p_org || ':' || lower(trim(p_email)), 0));
  perform pg_advisory_xact_lock(hashtextextended('invitation-actor:' || auth.uid(), 0));
  if coalesce(not app.org_is_suspended(p_org), false) is not true then
    raise exception 'Esta empresa está com o acesso suspenso.' using errcode = 'check_violation';
  end if;
  if coalesce(app.can_manage_users(p_org), false) is not true
    or (p_role = 'admin' and coalesce(app.has_role(p_org, array['admin']::public.member_role[]), false) is not true) then
    raise exception 'Sem permissão para convidar' using errcode = '42501';
  end if;
  if coalesce(p_can_validate, false) then
    if coalesce(app.has_role(p_org, array['admin']::public.member_role[]), false) is not true
      and not exists (
        select 1 from public.organization_members m
        where m.organization_id = p_org and m.profile_id = auth.uid()
          and m.status = 'active' and m.can_validate
      ) then
      raise exception 'Você não pode conceder validação de serviços' using errcode = 'insufficient_privilege';
    end if;
    if p_role not in ('admin', 'engineer') then
      raise exception 'Só administrador ou engenheiro pode validar serviços' using errcode = 'check_violation';
    end if;
  end if;
  if (select count(*) from public.invitations i
      where i.created_by = auth.uid() and i.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Limite de 10 convites por hora atingido. Tente mais tarde.' using errcode = 'P0429';
  end if;
  if exists (select 1 from public.organizations o where o.id = p_org and o.archived_at is not null) then
    raise exception 'Organização arquivada' using errcode = 'check_violation';
  end if;
  -- um único convite válido por e-mail e organização
  update public.invitations set revoked_at = now()
  where organization_id = p_org and email = lower(trim(p_email)) and used_at is null and revoked_at is null;

  insert into public.invitations (organization_id, email, role, token_hash, expires_at, created_by, can_validate)
  values (p_org, lower(trim(p_email)), p_role, app.token_hash(v_token), v_exp, auth.uid(), coalesce(p_can_validate, false))
  returning id into v_id;

  return query select v_id, v_token, v_exp;
end;
$$;
revoke execute on function public.create_invitation(uuid, text, public.member_role, int, boolean) from public, anon;
grant execute on function public.create_invitation(uuid, text, public.member_role, int, boolean) to authenticated;

-- ---------------------------------------------------------------- accept_invitation (+ nome completo, + can_validate do convite)
drop function public.accept_invitation(text, uuid[]);
create function public.accept_invitation(p_token text, p_document_ids uuid[], p_full_name text default null)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_email text := app.assert_verified_user();
  v_inv public.invitations;
  v_doc uuid;
  v_docs uuid[];
  v_member_status public.member_status;
  v_profile_name text;
  v_name text;
  v_whitespace constant text := U&'[[:space:]\0085\00A0\1680\2000-\200A\2028\2029\202F\205F\3000]';
  v_control constant text := U&'[[:cntrl:]\0080-\009F]';
begin
  select * into v_inv from public.invitations i where i.token_hash = app.token_hash(p_token) for update;
  if v_inv.id is null or v_inv.revoked_at is not null or v_inv.used_at is not null or v_inv.expires_at <= now() then
    raise exception 'Convite inválido, expirado ou já utilizado' using errcode = 'check_violation';
  end if;
  if v_inv.email is distinct from v_email then
    raise exception 'Este convite foi enviado para outro e-mail' using errcode = 'insufficient_privilege';
  end if;
  -- quem convidou ainda precisa ter autoridade para conceder este papel
  if not exists (
    select 1 from public.organization_members m
    where m.organization_id = v_inv.organization_id and m.profile_id = v_inv.created_by and m.status = 'active'
      and (m.role = 'admin' or (v_inv.role <> 'admin' and m.role = 'engineer' and m.can_manage_users))
  ) then
    raise exception 'Convite inválido: quem convidou não tem mais permissão. Peça um novo convite.' using errcode = 'check_violation';
  end if;
  if exists (select 1 from public.organizations o where o.id = v_inv.organization_id and o.archived_at is not null) then
    raise exception 'Organização arquivada' using errcode = 'check_violation';
  end if;
  if coalesce(not app.org_is_suspended(v_inv.organization_id), false) is not true then
    raise exception 'Esta empresa está com o acesso suspenso. Fale com quem convidou você.' using errcode = 'check_violation';
  end if;
  select m.status into v_member_status
  from public.organization_members m
  where m.organization_id = v_inv.organization_id and m.profile_id = v_uid
  for update;

  -- membro suspenso só volta por reativação explícita de um administrador
  if v_member_status = 'suspended' then
    raise exception 'Seu acesso a esta organização está suspenso. Fale com o administrador.' using errcode = 'insufficient_privilege';
  end if;
  v_docs := app.assert_latest_documents(p_document_ids, array['terms', 'privacy']::public.legal_document_kind[]);

  if v_member_status = 'active' then
    raise exception 'Você já participa desta organização' using errcode = 'unique_violation';
  end if;

  select p.full_name into v_profile_name from public.profiles p where p.id = v_uid for no key update;
  if nullif(regexp_replace(regexp_replace(v_profile_name, v_whitespace, '', 'g'), v_control, '', 'g'), '') is null then
    v_name := regexp_replace(p_full_name, v_whitespace, ' ', 'g');
    v_name := regexp_replace(v_name, v_control, '', 'g');
    v_name := btrim(regexp_replace(v_name, ' +', ' ', 'g'));
    -- Igual à tela (organizations/rules.ts): 2 a 120 caracteres e pelo menos 2 letras.
    -- Letra = caractere com maiúscula e minúscula distintas (cobre acentos do português).
    if v_name is null or char_length(v_name) not between 2 and 120
      or (select count(*) from regexp_split_to_table(v_name, '') as ch where lower(ch) <> upper(ch)) < 2 then
      raise exception 'Informe o nome completo (2 a 120 caracteres)' using errcode = 'check_violation';
    end if;
  end if;

  insert into app.trusted_transactions (txid, reason) values (txid_current(), 'accept_invitation');
  insert into public.organization_members (organization_id, profile_id, role, status, can_validate, created_by)
  values (v_inv.organization_id, v_uid, v_inv.role, 'active', v_inv.can_validate, v_inv.created_by)
  on conflict (organization_id, profile_id) do update
    set role = excluded.role, status = 'active',
        can_validate = excluded.can_validate, can_publish = false, can_manage_users = false
    where organization_members.status <> 'suspended';
  if not found then
    raise exception 'Seu acesso a esta organização está suspenso. Fale com o administrador.' using errcode = 'insufficient_privilege';
  end if;
  delete from app.trusted_transactions where txid = txid_current();

  -- O perfil está travado e v_name só é preenchido quando falta um nome.
  if v_name is not null then
    update public.profiles set full_name = v_name where id = v_uid;
  end if;

  update public.invitations set used_at = now(), used_by = v_uid where id = v_inv.id;

  foreach v_doc in array v_docs loop
    perform app.record_acceptance(v_inv.organization_id, v_doc);
  end loop;
  return v_inv.organization_id;
end;
$$;
revoke execute on function public.accept_invitation(text, uuid[], text) from public, anon;
grant execute on function public.accept_invitation(text, uuid[], text) to authenticated;
