# Brief C-04 — Exportação completa dos dados da empresa

**Responsável:** Codex · **Branch:** `feat/c-04-exportacao` · **Fatia:** 0.1b · **Depende de:** todos os módulos com tabelas de dados mergeados.

## Objetivo
Admin da empresa exporta todos os dados (portabilidade, LGPD, saída do sistema) em ZIP, por link assinado temporário.

## Leia antes
`AGENTS.md`; prompt mestre §32 (Portabilidade), §33; modelo de domínio; backlog US-32; ADR-0004.

## Escopo
- Tabela `data_exports` (status `requested → running → ready → expired | failed`).
- Edge Function assíncrona (usa `service_role` **somente** no servidor): para a organização solicitante, gera ZIP com
  `/<tabela>.json` e `/<tabela>.csv` (UTF-8, separador `;`, datas ISO 8601 UTC) para cada tabela de negócio, `manifest.json`
  (versão do schema, data, contagens por tabela, SHA-256 de cada arquivo) e `/arquivos/<project_id>/...` com as variantes armazenadas.
- Filtrar **estritamente** por `organization_id` (teste obrigatório com duas organizações).
- ZIP gravado no storage privado; link assinado com validade de 24 h; e-mail ao admin; job remove ZIPs expirados.
- Somente admin; limite de 1 exportação em andamento por organização e 3 por dia.
- Inclui `audit_logs` da organização. Exclui dados de outras organizações e segredos.

## Fora do escopo
Importação, exportação parcial com filtros, exclusão da organização (fluxo de encerramento é posterior).

## Pronto quando
- Teste de integração: org A exporta → ZIP não contém nenhum id da org B (varrer todos os arquivos).
- Engenheiro, colaborador e cliente não conseguem solicitar.
- Manifest confere: contagens = `count(*)` por tabela; hashes conferem.
- Funciona com volume de teste de 2.000 fotos sem estourar limite de memória/tempo da Edge Function (se estourar: proposta de processamento em lotes no PR).
- Lint, type-check, testes verdes; saída no PR.
