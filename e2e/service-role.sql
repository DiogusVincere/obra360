-- Só para o E2E, no Supabase local: a chave de servidor monta os dados fictícios direto nas tabelas.
-- Em produção o app não faz isso; o que ele precisa está nas migrações (o pgTAP 33 confere, sem este arquivo).
-- `supabase db query -f` aceita um comando só: tudo num bloco.
do $do$
begin
  grant select, insert, update, delete on all tables in schema public to service_role;
  -- O E2E gera muitos PDFs numa rodada: a cota diária de PDF (20270108000200) não vale aqui.
  execute $f$create or replace function app.pdf_daily_limits() returns table (org_per_day int, global_per_day int)
    language sql stable set search_path = '' as $$ select 100000, 100000 $$$f$;
end
$do$;
