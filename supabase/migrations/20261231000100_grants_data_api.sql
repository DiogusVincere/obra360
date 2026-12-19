-- GRANTs que o app usa e que vinham dos privilégios padrão da plataforma. Projeto novo da Supabase não os concede mais
-- (changelog 45329). Em projeto com o padrão antigo, não muda nada.
-- Reversão: revoke select on public.organizations, public.organization_members, public.profiles from authenticated;
--           revoke select on public.attachments, public.data_exports, public.document_versions from service_role;
--           (só em projeto sem os privilégios padrão; no antigo eles continuam concedidos por padrão.)

-- Tela: listas de empresa, membros e perfis (inclusive embutidos). Escrita continua limitada por coluna (m01).
grant select on public.organizations, public.organization_members, public.profiles to authenticated;

-- Edge Functions com a chave de servidor: só o que leem direto da tabela; o resto é por função (já concedida).
grant select on public.attachments, public.data_exports, public.document_versions to service_role;
