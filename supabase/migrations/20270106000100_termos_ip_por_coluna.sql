-- Aceite de termos: IP e user-agent deixam de ser legíveis pela aplicação (ADR-0014, proposto).
-- Antes, o grant de leitura era da tabela inteira, e o admin da organização e o titular liam essas duas colunas.
-- A trilha de auditoria também copiava a linha inteira para audit_logs, que o admin lê.
--
-- Nenhuma RPC, view ou tela lê terms_acceptances.ip ou user_agent. app.record_acceptance só grava (security definer),
-- e o frontend não consulta esta tabela.
--
-- Reversão (só se a decisão do ADR-0014 for rejeitada):
--   revoke select on public.terms_acceptances from authenticated;
--   grant select on public.terms_acceptances to authenticated;
--   e recriar app.audit() com "- 'token_hash'" no lugar de "- array['token_hash','ip','user_agent']".
-- Linhas de audit_logs gravadas antes desta migração continuam com IP e user-agent em new_data. Limpar esse
-- histórico exige suspender a trava de imutabilidade de audit_logs: decisão à parte, com o usuário.

revoke select on public.terms_acceptances from authenticated;
grant select (id, organization_id, profile_id, legal_document_id, content_hash, chain_hash, accepted_at,
  created_at, updated_at, created_by) on public.terms_acceptances to authenticated;

-- A auditoria genérica não copia IP nem user-agent (nem o hash de token, como antes).
create or replace function app.audit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old jsonb := case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) - array['token_hash', 'ip', 'user_agent'] end;
  v_new jsonb := case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) - array['token_hash', 'ip', 'user_agent'] end;
  v_org uuid;
begin
  v_org := coalesce(v_new ->> 'organization_id', v_old ->> 'organization_id')::uuid;
  if tg_table_name = 'organizations' then
    v_org := coalesce(v_new ->> 'id', v_old ->> 'id')::uuid;
  end if;
  insert into public.audit_logs (organization_id, table_name, row_id, action, old_data, new_data, actor_id)
  values (v_org, tg_table_name, coalesce(v_new ->> 'id', v_old ->> 'id'), tg_op, v_old, v_new, auth.uid());
  return null;
end;
$$;
