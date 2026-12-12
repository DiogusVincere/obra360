-- Inclui as tabelas do C-03 na exportação de dados da empresa (C-04). Depende de 20261222000100_c03_relatorios_ciencia.sql
-- e de 20261217000100_c04_exportacao.sql.
-- report_snapshots e customer_acknowledgments são registros da empresa e da obra (portabilidade).
-- shared_links fica de fora: guarda o hash do token de acesso, que é credencial (exclusão explícita no pgTAP 21).
-- Reversão: delete from app.data_export_tables where table_name in ('report_snapshots', 'customer_acknowledgments');

insert into app.data_export_tables (table_name, scope, excluded_columns, included_columns, position) values
  ('report_snapshots', 'organization_id', '{}', '{}', 342),
  -- IP e navegador de quem deu ciência ficam de fora, como em terms_acceptances (minimização); a trilha segue com
  -- pessoa, data e hora, hashes do conteúdo e a cadeia do integrity_ledger.
  ('customer_acknowledgments', 'organization_id', '{ip,user_agent}', '{}', 344);
