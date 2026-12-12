# Cobertura do backlog do MVP

**Data:** 10/12/2026 · **Base:** `origin/main` em `5339279` · Backlog de referência: [05-backlog-mvp.md](05-backlog-mvp.md).

PRs abertos considerados (nenhum mergeado): #12 (RDO em PDF), #15 (origem da porta no E2E de fotos), #16 (E2E no CI), #17 (avisos ao cliente), #18 (a11y das telas internas), #19 (publicar agora com hora do servidor), #20 (corrida no E2E do RDO), #21 (relatórios, ciência, links), #22 (exportação dos dados, HEAD desta worktree), #23 (aviso do RDO após releitura).

Legenda: **na main** = código e teste achados em `origin/main`; **em PR #N** = só no PR; **parcial** = parte na main ou no PR, com lacuna descrita; **faltando** = nada encontrado.
Marcações: **[FATO]** conferido em arquivo; **[HIPÓTESE]** inferido por busca de texto, sem leitura completa do código.
Testes citados: pgTAP em `supabase/tests/NN_*.sql`; Vitest `*.spec.ts`; E2E em `e2e/*.spec.ts`. Onde só consta o arquivo pgTAP, não há E2E da história.

Resumo (33 histórias): 22 na main, 4 parciais, 5 em PR, 2 faltando. Nenhuma história concluída depende só de PR: as 5 "em PR" ficam fora do MVP até o merge.

## E1. Acesso e empresa

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-01 | na main | — (aceite grava versão, hash, IP e user-agent [FATO]) | pgTAP 02, 03 |
| US-02 | na main | — (limite de 10 convites/h em `m01_rpcs`) | pgTAP 03, 04, 05, 08 |
| US-03 | na main | — (alerta em `MembersView`, não bloqueia) | `organizations/api.spec.ts`, pgTAP 02 |

## E2. Clientes

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-04 | na main | — | pgTAP 07, 08 (sem Vitest da máscara) |
| US-05 | na main | — | pgTAP 07, 16; E2E `portal-cliente` |

## E3. Obras e responsabilidade técnica

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-06 | na main | — (custos ocultos por padrão em empreitada global, `c01`) | pgTAP 07, 08 |
| US-07 | na main | — (alertas em `ProjectAlerts.vue`, texto do conselho na tela) | pgTAP 07; sem Vitest/E2E dos alertas |
| US-08 | na main | — | pgTAP 07 (alerta de 30 dias só na tela, sem teste de UI) |

## E4. EAP e serviços

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-09 | na main | — | pgTAP 09, 10; `wbs/tree.spec.ts` |
| US-10 | na main | — (`weight_changes` na migração m03) | pgTAP 09; `wbs/progress.spec.ts` |
| US-11 | na main | — | pgTAP 10 |

## E5. Progresso

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-12 | na main | — | E2E `offline-progresso`; pgTAP 09, 11; `offline/sync.spec.ts` |
| US-13 | na main | — (44% do §16.3 testado) | pgTAP 09; `wbs/progress.spec.ts` |
| US-14 | parcial | "Domingo 23h": agendamento `pg_cron` (seg. 02:00 UTC = dom. 23:00 BRT) só roda se a extensão existir; senão vira pendência de implantação [FATO] | pgTAP 09 (função), sem teste do agendamento |

## E6. Fotos

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-15 | na main | — | E2E `fotos`; pgTAP 12 |
| US-16 | na main | — | E2E `fotos` (oculto); pgTAP 12 |
| US-17 | na main | — | `photos/exif.spec.ts`; E2E `fotos`; pgTAP 12, 16 |

## E7. Linha do tempo e portal

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-18 | parcial | Tabela `project_updates`, gatilho de publicação e leitura no portal na main. Tela da equipe em PR #17, hora do servidor em PR #19. E-mail "nova atualização": sem provedor, não implementado [FATO, citado no PR #22] | pgTAP 18; E2E `avisos` e pgTAP 20 só nos PRs |
| US-19 | na main | — (o texto "capa/previsão" não foi conferido linha a linha [HIPÓTESE]) | E2E `portal-cliente` (isolamento A/B); pgTAP 16 |
| US-20 | na main | — (filtro "Serviços ocultos" em `PortalStagesView`) | E2E `portal-cliente`; `client-portal/*.spec.ts` |
| US-21 | faltando | Nenhuma tela de auditoria por obra: `audit_logs` só é lido em `PlatformView` (plataforma) [HIPÓTESE: busca por texto] | sem teste |

## E8. RDO

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-22 | parcial | Só efetivo (`type = 'workforce'`) está modelado. Faltam equipamentos, materiais, visitas, ocorrências, pendências, plano do dia seguinte e fotos do RDO [FATO, `c02_rdo` e C-02-execucao]. Pré-preenchimento do dia anterior existe para o efetivo | E2E `offline-rdo`; pgTAP 13; `daily-reports/offline.spec.ts` |
| US-23 | na main | Hash visível "no PDF" depende do PR #12; fechamento, imutabilidade e hash estão na main | pgTAP 13; `DailyReportView.spec.ts`; E2E `offline-rdo` |
| US-24 | em PR #12 | Exportação em PDF (até 31 dias) só no PR; render real na Cloudflare não testado | pgTAP 17, `pdf.spec.ts`, `RdoPdfExport.spec.ts` (no PR) |

## E9. FVS e qualidade

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-25 | na main | Selo "Sugestão — validar com o RT" não conferido [HIPÓTESE] | pgTAP 14 (versionamento) |
| US-26 | na main | — (N/A, foto, NC, attempt+1, serviço oculto) | pgTAP 14, 15; E2E `qualidade`; `quality/rules.spec.ts` |
| US-27 | parcial | Transição automática ao finalizar existe; botão explícito "enviar para inspeção" não encontrado [HIPÓTESE]. `revalidate_on_change` só existe como configuração, sem regra aplicada | pgTAP 14 |

## E10. Não conformidades

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-28 | na main | — (aviso na tela de alta/crítica oculta) | pgTAP 14; E2E `qualidade`; sem teste do aviso |

## E11. Ciência e relatórios (tudo em PR)

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-29 | em PR #21 | `report_snapshots`, hash e identificador no rodapé só no PR (PR empilhado sobre #12, ainda draft) | pgTAP 19, `report-pdf_test.ts` (no PR); sem E2E do PDF real |
| US-30 | em PR #21 | Links com validade/revogação só no PR; sem rate limit por IP para token inválido | pgTAP 19 (no PR) |
| US-31 | em PR #21 | Ciência só no PR; o engenheiro ainda não lê a trilha de ciência; base legal de IP/user-agent sem ADR | pgTAP 19, E2E `portal-cliente` (no PR) |

## E12. Dados e conformidade

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-32 | em PR #22 | Só no PR; CI ainda não rodou o pgTAP 21; e-mail ao admin sem provedor (a tela mostra os links); falta medir 2.000 fotos reais | pgTAP 21, `data-export/*.spec.ts` (no PR) |
| US-33 | faltando | Nenhum e-mail de contato LGPD exibido; texto da política não está no repositório [HIPÓTESE: busca por texto] | sem teste |

## Requisitos transversais

| Requisito | Status | Observação | Teste |
|---|---|---|---|
| RLS + pgTAP por tabela tocada | na main para as 41 tabelas da main [FATO]; PRs trazem os próprios arquivos (17, 19, 20, 21) | Tabelas dos PRs #12, #17-#21 ainda sem merge | pgTAP 01 (sentinela), 05 (matriz) |
| pt-BR, BRL, dd/mm/aaaa, America/Sao_Paulo | parcial [HIPÓTESE] | Sem teste dedicado de formatação | sem teste |
| Auditoria automática | na main (`audit_logs`, `integrity_ledger`) | Sem tela de leitura por obra (ver US-21) | pgTAP 03, 04 |
| Sem exclusão física de evidência | na main (imutabilidade, `prevent_change`) | TRUNCATE de `project_updates` só bloqueado no PR #19 | pgTAP 03, 13, 18 |
| Acessibilidade (portal WCAG 2.1 AA) | na main (portal) | Telas internas só no PR #18 | E2E `portal-cliente` (axe) |
| E2E no CI | em PR #16 | Sem o #16, E2E roda só local; #15 e #20 corrigem flakiness | — |

## O que falta para fechar o MVP

Ordem: mais bloqueante primeiro. Tamanho: P (até 1 dia), M (2-4 dias), G (mais de 4).

1. **Merge ordenado dos PRs prontos** (#12, depois #21, #17, #19, #22 e as correções #15, #16, #20, #23). Cadeia de dependências: #21 sobre #12; #19 sobre #17; #22 só lista as tabelas de #12 e #21 depois deles. Tamanho M. Depende de revisão cruzada G-03.
2. **US-22 completo: RDO com equipamentos, materiais, visitas, ocorrências, pendências, plano do dia seguinte e fotos.** Hoje só efetivo. Tamanho G. Depende de Renan (engenharia): campos e obrigatoriedade do RDO.
3. **US-21: linha do tempo interna de auditoria por obra** (tela + RPC de leitura com RLS). Tamanho M. Depende de Renan (produto): quais eventos mostrar e para quais papéis; revisão LGPD (logs sem dado pessoal).
4. **US-33: canal LGPD** (e-mail exibido na política de privacidade) e publicação da política. Tamanho P. Depende do advogado (texto, controlador/operador) e de Renan (e-mail do canal).
5. **US-18: e-mail "nova atualização"** (provedor de e-mail, corpo só com nome da obra) e correção do relógio no "publicar agora" (limite de 5 min do #19). Tamanho M. Depende de Renan (escolha do provedor, custo; ADR).
6. **Decisões legais e de produto que travam uso com dados reais:** base legal e prazo de IP e user-agent na ciência (#21, ADR); DPA/suboperador/transferência internacional da Cloudflare para PDF (#12); exportação sem `phone`, `ip`, `user_agent` (#22). Tamanho P cada (ADR). Depende do advogado.
7. **Validar "percentual validado" no PDF** (pendência da etapa 3 e do #21). Tamanho P. Depende de Renan (engenharia/RT).
8. **US-27: botão "enviar para inspeção" e regra `revalidate_on_change`** [HIPÓTESE: confirmar no código]. Tamanho P-M. Depende de Renan (regra pós-aprovação).
9. **Implantação:** agendar `pg_cron` do snapshot semanal e limpezas (PDF de obra, exportações), configurar segredos Cloudflare, `PROJECT_PDF_ALLOWED_ORIGIN`, `DATA_EXPORT_ALLOWED_ORIGIN` e testar render real do PDF. Tamanho M. Sem decisão externa.
10. **Lacunas técnicas menores:** eTag no `finalize` do #21; rate limit por IP para token inválido; engenheiro ler trilha de ciência; teste de UI dos alertas de ART/alvará; teste de formatação pt-BR/BRL; sentinela com `FORCE ROW LEVEL SECURITY` (opcional do C-01). Tamanho M no conjunto.

## Pendências

- Esta análise usou busca por texto em `origin/main` e nos PRs; itens marcados [HIPÓTESE] pedem leitura do código antes de virar decisão.
- O PR #22 está em rascunho e o pgTAP 21 ainda não rodou; #21 e #17 também aguardam merge de dependências.
- Não foram conferidos o selo "Sugestão — validar com o RT" (US-25) e os campos de capa/previsão (US-19).
- Contagem por status não inclui #15, #16, #18, #20, #23 (correções e testes, sem história própria).

## Próximo passo

Fechar a cadeia de merge #12 → #21 e #17 → #19 → #22, rodando pgTAP, lint, type-check, Vitest e E2E no CI (#16). Em paralelo, Renan define os campos restantes do RDO (item 2) e o advogado responde os itens do item 6.
