-- Só para o E2E, no Supabase local: a chave de servidor monta os dados fictícios direto nas tabelas.
-- Em produção o app não faz isso; o que ele precisa está nas migrações (o pgTAP 33 confere, sem este arquivo).
grant select, insert, update, delete on all tables in schema public to service_role;
