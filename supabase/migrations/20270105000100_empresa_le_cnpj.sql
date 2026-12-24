-- Tela "Dados da empresa": o administrador corrige razão social e CNPJ. A gravação já era permitida (grant update em
-- 20261201000200_m01_identidade.sql, política organizations_update só para admin); faltava ler o CNPJ.
-- A política organizations_select continua limitando a leitura a quem é da empresa.
--
-- Reversão: revoke select (cnpj) on public.organizations from authenticated;
grant select (cnpj) on public.organizations to authenticated;
