-- GRANTs que o app usa e que vinham dos privilégios padrão da plataforma. Projeto novo da Supabase não os concede mais
-- (changelog 45329). Em projeto com o padrão antigo, não muda nada.
-- Por coluna, só o que o app lê. Em projeto com o padrão antigo a leitura ampla continua como estava.
-- Reversão: revoke select (colunas abaixo) on cada tabela dos respectivos papéis.

-- Tela: empresa, membros e perfis (inclusive embutidos). archived_at: a política wbs_templates_update o lê.
grant select (id, organization_id, profile_id, role, status, can_validate, can_publish, can_manage_users, created_at) on public.organization_members
  to authenticated;
grant select (id, name, legal_name, archived_at) on public.organizations
  to authenticated;
grant select (id, full_name, professional_council, council_number, council_uf) on public.profiles
  to authenticated;

-- Edge Functions com a chave de servidor: só o que leem direto da tabela; o resto é por função (já concedida).
grant select (id, organization_id, project_id, created_by, storage_key) on public.attachments
  to service_role;
grant select (id, attachment_id) on public.document_versions
  to service_role;
grant select (id, parts) on public.data_exports
  to service_role;
