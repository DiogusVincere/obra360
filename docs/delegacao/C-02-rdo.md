# Brief C-02 — RDO (Relatório Diário de Obra)

**Responsável:** Codex · **Branch:** `feat/c-02-rdo` · **Fatia:** 0.1b · **Depende de:** módulos 2 (C-01) e 4 (fila offline e fotos) mergeados.

## Objetivo
RDO com rascunho offline e fechamento imutável com hash e carimbo de tempo do servidor. É **prova**, não "Livro de Ordem" (nunca usar esse nome).

## Leia antes
`AGENTS.md`; prompt mestre §20; modelo de domínio "Campo (RDO)"; backlog E8 (US-22 a US-24) e máquina de estados do RDO; ADR-0003 e ADR-0005; código de `src/offline/` (fila do módulo 4 — **reutilizar, não reescrever**).

## Escopo
**Banco:** `daily_reports`, `daily_report_entries`, `daily_report_addenda`.
- Único `(project_id, report_date)`. Rascunho editável por colaborador atribuído; fechamento só por engenheiro/admin.
- RPC `close_daily_report(id)`: valida papel, gera JSON canônico (relatório + entradas + hashes dos anexos), grava `content_hash`, `closed_at = now()`, encadeamento (`prev_chain_hash`) conforme padrão do módulo 1.
- Trigger: UPDATE/DELETE em RDO `closed` e em suas entradas → erro para todos os papéis. Adendo = insert em `daily_report_addenda` com hash.
- Entradas de SST (`type=occurrence` com subtipo de segurança, se houver): visíveis só a admin/engenheiro; nunca ao cliente.

**Offline:** novos tipos de operação na fila existente: `daily_report.upsert_draft`, `daily_report_entry.create`. Idempotentes por `id`.
Fechar exige conexão (botão indica "precisa de internet").

**Frontend:** `src/features/daily-reports`. Formulário em passos curtos para celular (clima por turno, praticável, efetivo, equipamentos, serviços da EAP, materiais, visitas, orientações, ocorrências, pendências, plano do dia seguinte, fotos). Pré-preencher efetivo e equipamentos do RDO anterior para confirmar. Ditado por voz = teclado nativo (não implementar).
Exportação de RDOs por período em PDF **somente após o ADR-0006** — se ainda não existir, entregar sem PDF e registrar pendência.

## Fora do escopo
Cálculo de atraso por dias impraticáveis (fase 2), publicação de trechos ao cliente (deixar campo `visible_to_client` nas entradas, sem UI).

## Pronto quando
- pgTAP: matriz RLS; colaborador não fecha; edição pós-fechamento falha (inclusive admin); hash recalculado confere; adendo não altera original.
- E2E Playwright (etapa 6 §4): rascunho offline → reabre app → sincroniza; RDO fechado no servidor enquanto aparelho editava offline → edição rejeitada com aviso e sugestão de adendo.
- Lint, type-check, Vitest, pgTAP, E2E verdes; saída no PR.
