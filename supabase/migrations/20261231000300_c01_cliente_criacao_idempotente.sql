-- A criação aceita o mesmo identificador quando a resposta da primeira gravação se perde.
-- Para reverter, remova somente a sobrecarga adicionada aqui.
-- drop function public.save_client(uuid, uuid, text, public.person_type, text, text, text, text);

create function public.save_client(
  p_new_client uuid, p_org uuid, p_name text, p_type public.person_type,
  p_email text default null, p_phone text default null, p_notes text default null, p_document text default null
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  masked_document text;
begin
  if not app.can_manage_projects(p_org) then
    raise exception 'Sem permissão para salvar o cliente' using errcode = '42501';
  end if;

  masked_document := app.mask_client_document(p_type, p_document);
  insert into public.clients (id, organization_id, name, person_type, email, phone, notes, document_number_masked)
  values (p_new_client, p_org, p_name, p_type, p_email, p_phone, p_notes, masked_document)
  on conflict (id) do nothing;
  if found then return p_new_client; end if;

  if exists (
    select 1 from public.clients c
    where c.id = p_new_client and c.organization_id = p_org
      and c.created_by = auth.uid() and c.archived_at is null
      and (c.name, c.person_type, c.email, c.phone, c.notes, c.document_number_masked)
        is not distinct from (p_name, p_type, p_email, p_phone, p_notes, masked_document)
  ) then return p_new_client; end if;
  raise exception 'Cliente indisponível. Atualize a lista e confira o cadastro.' using errcode = '23505';
end;
$$;

revoke execute on function public.save_client(uuid, uuid, text, public.person_type, text, text, text, text)
  from public, anon, authenticated, service_role;
grant execute on function public.save_client(uuid, uuid, text, public.person_type, text, text, text, text)
  to authenticated;
