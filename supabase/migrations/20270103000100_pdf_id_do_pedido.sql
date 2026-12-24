-- Envio de PDF da obra com id do pedido gerado na tela. O reenvio depois de uma resposta perdida era adivinhado pelo
-- conteúdo (mesmo arquivo, título, categoria, observações e publicação). Isso falhava em dois casos:
-- 1. "Novo documento" igual a um documento já existente devolvia a versão dele, e nada era criado.
-- 2. Se outra pessoa despublicasse o documento entre o envio e o reenvio, a comparação não achava a versão, e o
--    reenvio criava outro documento e publicava de novo um PDF retirado.
-- Agora a tela manda um id por pedido (o mesmo enquanto o formulário não muda). O servidor grava o par
-- (pessoa, id) com a versão na mesma transação, e o reenvio com o mesmo id devolve a mesma versão.
-- Cliente antigo, sem o id, continua pelo caminho anterior (record_project_pdf).
-- Reversão: drop function public.record_project_pdf_request(uuid, uuid, uuid, uuid, uuid, bigint, text, uuid, text,
--   public.document_category, boolean, text, boolean); drop function public.project_pdf_request_version(uuid, uuid, uuid, uuid);
--   drop table app.project_pdf_requests.

create table app.project_pdf_requests (
  actor_id uuid not null,
  request_id uuid not null,
  organization_id uuid not null,
  project_id uuid not null,
  version_id uuid not null references public.document_versions(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (actor_id, request_id)
);
-- Só as funções de servidor (security definer) leem e gravam.
alter table app.project_pdf_requests enable row level security;
revoke all on app.project_pdf_requests from public, anon, authenticated, service_role;

-- Versão já gravada para este pedido desta pessoa nesta obra (resposta perdida), ou nulo. O mesmo id em outra obra
-- não devolve a versão da primeira; a gravação nova esbarra na chave e falha em vez de fingir que gravou.
create function public.project_pdf_request_version(p_actor uuid, p_org uuid, p_project uuid, p_request uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select r.version_id from app.project_pdf_requests r
  where r.actor_id = p_actor and r.request_id = p_request and r.organization_id = p_org and r.project_id = p_project
$$;

create function public.record_project_pdf_request(
  p_request uuid, p_actor uuid, p_org uuid, p_project uuid, p_attachment uuid, p_size bigint, p_hash text,
  p_document uuid, p_title text, p_category public.document_category, p_visible boolean, p_notes text,
  p_require_internal boolean default false
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  result uuid;
begin
  if p_request is null then raise exception 'Pedido sem identificador' using errcode = '22023'; end if;
  -- Dois envios do mesmo pedido ao mesmo tempo (duas abas): o segundo espera o primeiro e devolve a mesma versão.
  perform pg_advisory_xact_lock(hashtextextended(p_actor::text || p_request::text, 0));
  result := public.project_pdf_request_version(p_actor, p_org, p_project, p_request);
  if result is not null then return result; end if;
  result := public.record_project_pdf(p_actor, p_org, p_project, p_attachment, p_size, p_hash, p_document, p_title,
    p_category, p_visible, p_notes, p_require_internal);
  insert into app.project_pdf_requests (actor_id, request_id, organization_id, project_id, version_id)
  values (p_actor, p_request, p_org, p_project, result);
  return result;
end;
$$;

revoke execute on function public.project_pdf_request_version(uuid, uuid, uuid, uuid) from public, anon, authenticated;
revoke execute on function public.record_project_pdf_request(uuid, uuid, uuid, uuid, uuid, bigint, text, uuid, text,
  public.document_category, boolean, text, boolean) from public, anon, authenticated;
grant execute on function public.project_pdf_request_version(uuid, uuid, uuid, uuid) to service_role;
grant execute on function public.record_project_pdf_request(uuid, uuid, uuid, uuid, uuid, bigint, text, uuid, text,
  public.document_category, boolean, text, boolean) to service_role;
