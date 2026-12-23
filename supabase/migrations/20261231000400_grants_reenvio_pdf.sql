-- project-pdf: a busca do reenvio (mesmo arquivo e mesmo pedido, resposta perdida) lê estas colunas com a chave de servidor.
-- Em projeto novo da Supabase (sem os privilégios padrão, 20261231000100), sem estas concessões a consulta falha, vai para o
-- log e todo reenvio grava uma versão a mais.
-- Reversão: revoke select (colunas abaixo) on cada tabela from service_role.
grant select (sha256_original, created_at) on public.attachments to service_role;
grant select (organization_id, project_id, document_id, notes) on public.document_versions to service_role;
grant select (id, organization_id, project_id, title, category, visible_to_client, published_version_id, archived_at)
  on public.documents to service_role;
