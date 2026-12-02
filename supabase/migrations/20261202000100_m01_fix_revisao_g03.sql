-- Módulo 1 — correções da revisão cruzada G-03 (Gemini), 01/12/2026.
-- Não altera migrações já mergeadas; substitui funções via create or replace.
-- Reversão: reaplicar as definições de 20261201000200 (guard_member_change) e 20261201000300 (RPCs) e
--           drop function app.latest_document_ids(public.legal_document_kind[]).

-- ---------------------------------------------------------------- documentos legais: correspondência exata (G-03 #4)
-- Versões vigentes de cada tipo pedido, uma por tipo (mesmo desempate do frontend: published_at desc, id desc).
create or replace function app.latest_document_ids(p_kinds public.legal_document_kind[])
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_kind public.legal_document_kind;
  v_id uuid;
  v_ids uuid[] := '{}';
begin
  foreach v_kind in array p_kinds loop
    select d.id into v_id
    from public.legal_documents d
    where d.kind = v_kind
    order by d.published_at desc, d.id desc
    limit 1;
    if v_id is null then
      raise exception 'Documento legal "%" não publicado', v_kind using errcode = 'no_data_found';
    end if;
    v_ids := v_ids || v_id;
  end loop;
  return v_ids;
end;
$$;

-- O usuário precisa enviar EXATAMENTE as versões vigentes: sem faltar, sem versões antigas, sem extras, sem repetição.
-- Retorna as versões vigentes, que são as únicas registradas como aceitas.
-- O retorno muda de void para uuid[]: exige drop antes (corpos plpgsql não criam dependência).
drop function app.assert_latest_documents(uuid[], public.legal_document_kind[]);
create function app.assert_latest_documents(p_document_ids uuid[], p_kinds public.legal_document_kind[])
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_latest uuid[] := app.latest_document_ids(p_kinds);
  v_sent uuid[] := coalesce(p_document_ids, '{}');
begin
  if cardinality(v_sent) <> (select count(distinct x) from unnest(v_sent) x)
     or array(select x from unnest(v_sent) x order by x) <> array(select x from unnest(v_latest) x order by x) then
    raise exception 'É necessário aceitar exatamente as versões vigentes dos documentos' using errcode = 'check_violation';
  end if;
  return v_latest;
end;
$$;
revoke execute on function app.latest_document_ids(public.legal_document_kind[]) from public, anon, authenticated;
revoke execute on function app.assert_latest_documents(uuid[], public.legal_document_kind[]) from public, anon, authenticated;

create or replace function public.create_organization(
  p_name text,
  p_document_ids uuid[],
  p_legal_name text default null,
  p_cnpj text default null,
  p_full_name text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_org uuid;
  v_doc uuid;
  v_docs uuid[];
begin
  perform app.assert_verified_user();
  if (select count(*) from public.organizations o where o.created_by = v_uid) >= 3 then
    raise exception 'Limite de organizações por usuário atingido' using errcode = 'check_violation';
  end if;
  v_docs := app.assert_latest_documents(p_document_ids, array['terms', 'privacy', 'dpa']::public.legal_document_kind[]);

  insert into public.organizations (name, legal_name, cnpj, created_by)
  values (trim(p_name), nullif(trim(p_legal_name), ''), nullif(regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g'), ''), v_uid)
  returning id into v_org;

  insert into public.organization_members (organization_id, profile_id, role, can_validate, can_publish, can_manage_users, created_by)
  values (v_org, v_uid, 'admin', true, true, true, v_uid);

  if nullif(trim(p_full_name), '') is not null then
    update public.profiles set full_name = trim(p_full_name) where id = v_uid;
  end if;

  foreach v_doc in array v_docs loop
    perform app.record_acceptance(v_org, v_doc);
  end loop;
  return v_org;
end;
$$;

create or replace function public.accept_invitation(p_token text, p_document_ids uuid[])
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
  -- membro suspenso só volta por reativação explícita de um administrador
  if exists (select 1 from public.organization_members m
             where m.organization_id = v_inv.organization_id and m.profile_id = v_uid and m.status = 'suspended') then
    raise exception 'Seu acesso a esta organização está suspenso. Fale com o administrador.' using errcode = 'insufficient_privilege';
  end if;
  v_docs := app.assert_latest_documents(p_document_ids, array['terms', 'privacy']::public.legal_document_kind[]);

  if exists (select 1 from public.organization_members m
             where m.organization_id = v_inv.organization_id and m.profile_id = v_uid and m.status = 'active') then
    raise exception 'Você já participa desta organização' using errcode = 'unique_violation';
  end if;

  insert into app.trusted_transactions (txid, reason) values (txid_current(), 'accept_invitation');
  insert into public.organization_members (organization_id, profile_id, role, status, created_by)
  values (v_inv.organization_id, v_uid, v_inv.role, 'active', v_inv.created_by)
  on conflict (organization_id, profile_id) do update
    set role = excluded.role, status = 'active',
        can_validate = false, can_publish = false, can_manage_users = false;
  delete from app.trusted_transactions where txid = txid_current();

  update public.invitations set used_at = now(), used_by = v_uid where id = v_inv.id;

  foreach v_doc in array v_docs loop
    perform app.record_acceptance(v_inv.organization_id, v_doc);
  end loop;
  return v_inv.organization_id;
end;
$$;

-- ---------------------------------------------------------------- guard: limpar permissões ao trocar de papel (G-03 #2)
-- Regras de limpeza, aplicadas ANTES das checagens (assim um gestor não-admin não consegue, por rebaixamento,
-- retirar "gerenciar usuários" de outro gestor):
--   role -> client:        can_validate, can_publish e can_manage_users = false (exigido pela constraint)
--   role -> collaborator:  can_validate e can_manage_users = false (can_publish segue "conforme permissão")
--   só quando o papel muda; com o papel igual, flags podem ser concedidas explicitamente.
create or replace function app.guard_member_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_is_admin boolean := app.has_role(old.organization_id, array['admin']::public.member_role[]);
begin
  if auth.uid() is null or exists (select 1 from app.trusted_transactions t where t.txid = txid_current()) then
    return new;
  end if;

  if new.role is distinct from old.role then
    if new.role = 'client' then
      new.can_validate := false;
      new.can_publish := false;
      new.can_manage_users := false;
    elsif new.role = 'collaborator' then
      new.can_validate := false;
      new.can_manage_users := false;
    end if;
  end if;

  if old.profile_id = auth.uid() and (new.role, new.can_validate, new.can_publish, new.can_manage_users, new.status)
       is distinct from (old.role, old.can_validate, old.can_publish, old.can_manage_users, old.status) then
    raise exception 'Não é permitido alterar as próprias permissões' using errcode = 'insufficient_privilege';
  end if;
  if not v_actor_is_admin and (old.role = 'admin' or new.role = 'admin' or new.can_manage_users <> old.can_manage_users) then
    raise exception 'Somente administradores alteram administradores ou a permissão de gerenciar usuários'
      using errcode = 'insufficient_privilege';
  end if;
  if new.profile_id <> old.profile_id then
    raise exception 'profile_id é imutável' using errcode = 'check_violation';
  end if;

  perform 1 from public.organization_members m
  where m.organization_id = old.organization_id and m.role = 'admin' and m.status = 'active'
  for update;
  if old.role = 'admin' and old.status = 'active' and (new.role <> 'admin' or new.status <> 'active')
     and not exists (
       select 1 from public.organization_members m
       where m.organization_id = old.organization_id and m.id <> old.id and m.role = 'admin' and m.status = 'active'
     ) then
    raise exception 'A organização precisa de ao menos um administrador ativo' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;
