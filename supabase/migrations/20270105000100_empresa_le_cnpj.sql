-- Tela "Dados da empresa": o administrador corrige razão social e CNPJ. A gravação já era permitida (grant update em
-- 20261201000200_m01_identidade.sql, política organizations_update só para admin); faltava ler o CNPJ.
-- A política organizations_select continua limitando a leitura a quem é da empresa.
--
-- CNPJ alfanumérico (IN RFB 2.229/2024, emitido desde julho de 2026): 14 posições, as 12 primeiras letras ou números,
-- os 2 dígitos verificadores só números. O check da tabela passa a aceitar letras, e create_organization deixa de apagá-las:
-- normaliza como app.mask_client_document (maiúsculas, sem ponto, barra, espaço e hífen). O resto da função é o da
-- versão vigente (20261202000100_m01_fix_revisao_g03.sql); create or replace mantém security definer, search_path e grants.
--
-- Reversão (atenção: volta a recusar CNPJ com letras; se já houver algum gravado, o add constraint falha até corrigi-lo):
--   revoke select (cnpj) on public.organizations from authenticated;
--   alter table public.organizations drop constraint organizations_cnpj_check,
--     add constraint organizations_cnpj_check check (cnpj is null or cnpj ~ '^[0-9]{14}$');
--   recriar public.create_organization com o corpo de 20261202000100_m01_fix_revisao_g03.sql.
grant select (cnpj) on public.organizations to authenticated;

alter table public.organizations drop constraint organizations_cnpj_check,
  add constraint organizations_cnpj_check check (cnpj is null or cnpj ~ '^[A-Z0-9]{12}[0-9]{2}$');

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
  v_cnpj text;
begin
  perform app.assert_verified_user();
  if (select count(*) from public.organizations o where o.created_by = v_uid) >= 3 then
    raise exception 'Limite de organizações por usuário atingido' using errcode = 'check_violation';
  end if;
  v_docs := app.assert_latest_documents(p_document_ids, array['terms', 'privacy', 'dpa']::public.legal_document_kind[]);

  -- CNPJ alfanumérico (IN RFB 2.229/2024): mesma normalização de app.mask_client_document; dígito verificador não é calculado.
  v_cnpj := nullif(upper(regexp_replace(trim(coalesce(p_cnpj, '')), '[./ -]', '', 'g')), '');
  if v_cnpj is not null and v_cnpj !~ '^[A-Z0-9]{12}[0-9]{2}$' then
    raise exception 'Confira o formato do CNPJ' using errcode = 'check_violation';
  end if;

  insert into public.organizations (name, legal_name, cnpj, created_by)
  values (trim(p_name), nullif(trim(p_legal_name), ''), v_cnpj, v_uid)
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
