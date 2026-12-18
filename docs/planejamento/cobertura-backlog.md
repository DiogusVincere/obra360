# Cobertura do backlog do MVP

> A ordem de merge está em [ordem-de-merge.md](ordem-de-merge.md).

**Data:** 12/12/2026 · **Base:** `origin/main` em `be8052c` · Backlog de referência: [05-backlog-mvp.md](05-backlog-mvp.md).

Entraram na main desde a versão anterior: #12, #15, #17 a #22, #24, #26 a #30, #35, #37, #40 a #43, #45 a #47, #51, #54 a
#61 e #64. Seguem abertos, entre os que tocam o MVP: #23, #36, #39, #48, #52 e a pilha de desempenho (#25, #32, #33, #34,
#38, #44).

Legenda: **na main** = código e teste achados em `origin/main`; **em PR #N** = só no PR; **parcial** = parte na main ou no PR, com lacuna descrita; **faltando** = nada encontrado.
Marcações: **[FATO]** conferido em arquivo; **[HIPÓTESE]** inferido por busca de texto, sem leitura completa do código.
Testes citados: pgTAP em `supabase/tests/NN_*.sql`; Vitest `*.spec.ts`; E2E em `e2e/*.spec.ts`. Onde só consta o arquivo pgTAP, não há E2E da história.

Resumo (33 histórias): 29 na main, 3 parciais (US-14, US-18, US-22), 1 faltando (US-33). Nenhuma história depende só de PR aberto.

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
| US-07 | na main | — (alertas em `ProjectAlerts.vue`, texto do conselho na tela) | pgTAP 07; `projects/rules.spec.ts` e `ProjectAlerts.spec.ts` |
| US-08 | na main | — | pgTAP 07; `ProjectAlerts.spec.ts` (alertas na tela) |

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
| US-14 | parcial | "Domingo 23h" depende do `pg_cron` existir no projeto (segunda 02:00 UTC = domingo 23:00 BRT); senão é pendência de implantação | pgTAP 25 (pula sem `pg_cron`) |

## E6. Fotos

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-15 | na main | — | E2E `fotos`; pgTAP 12 |
| US-16 | na main | — | E2E `fotos` (oculto); pgTAP 12 |
| US-17 | na main | — | `photos/exif.spec.ts`; E2E `fotos`; pgTAP 12, 16 |

## E7. Linha do tempo e portal

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-18 | parcial | Avisos, agendamento e publicação com a hora do servidor na main. E-mail "nova atualização" pronto e desligado (fila, função `email-dispatch`, pgTAP 30); ligar depende do aceite do ADR-0015 e do domínio (R12) | `ProjectUpdatesView.spec.ts`; pgTAP 18, 20; E2E `avisos` |
| US-19 | na main | — (capa e previsão de entrega em `PortalProjectSummaryView.vue`) | E2E `portal-cliente` (isolamento A/B); pgTAP 16 |
| US-20 | na main | — (filtro "Serviços ocultos" em `PortalStagesView`) | E2E `portal-cliente`; `client-portal/*.spec.ts` |
| US-21 | na main | — (inclui respostas de FVS; textos livres nunca saem) | pgTAP 23; `project-audit/rules.spec.ts`; E2E `auditoria-obra` |

## E8. RDO

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-22 | PR aberto (rascunho) | Na main: clima, efetivo, equipamentos, materiais, visitas, ocorrências, pendências e plano do dia seguinte. No PR: serviços da EAP e fotos do dia ligados ao RDO (opcionais para fechar [HIPÓTESE] R7). Escolhas de produto em R18 | pgTAP 13, 24, 29; E2E `rdo-equipamentos`, `offline-rdo`, `rdo-servicos-fotos` |
| US-23 | na main | — (hash e hora do servidor na tela e no PDF) | pgTAP 13; `DailyReportView.spec.ts`; E2E `offline-rdo` |
| US-24 | na main | — (até 31 dias; template v2 desde o #55). Render real na Cloudflare não testado; aviso legal do PDF sem revisão de advogado ou RT | pgTAP 17, `pdf.spec.ts`, `RdoPdfExport.spec.ts`; E2E `rdo-pdf-link-vencido` |

## E9. FVS e qualidade

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-25 | na main | — (selo "Sugestão — validar com o RT" em `InspectionTemplatesView.vue`) | pgTAP 14 (versionamento) |
| US-26 | na main | — (N/A, foto, NC, attempt+1, serviço oculto) | pgTAP 14, 15; E2E `qualidade`; `quality/rules.spec.ts` |
| US-27 | na main | — ("Finalizar execução e enviar para inspeção") | `wbs/labels.spec.ts`; E2E `us27-enviar-inspecao` |

## E10. Não conformidades

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-28 | na main | Reinspeção e FVS aprovada movem a NC (I5); aviso de alta/crítica oculta sem teste; regras abertas ao RT em R22–R27, R29, R30 | pgTAP 14, 27; E2E `qualidade` |

## E11. Ciência e relatórios

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-29 | na main | — (`report_snapshots`, hash do PDF e identificador no rodapé). Render real na Cloudflare não testado; aviso legal do PDF sem revisão de advogado ou RT | pgTAP 19, `report-pdf_test.ts`; sem E2E do PDF real |
| US-30 | na main | — (1 a 30 dias, revogação, 30 acessos por minuto por link). A URL assinada antes da revogação vale até 30 s; sem limite por IP para token inválido | pgTAP 19 |
| US-31 | na main | — (usuário, hora do servidor, IP, user-agent, hash e versão; administrador e engenheiro leem a trilha em "Ciência do cliente"; colaborador não). Base legal e prazo de IP e user-agent: perguntas A2 a A4 ao advogado | pgTAP 19, 28; `ProjectAcknowledgments.spec.ts`; E2E `portal-cliente` |

## E12. Dados e conformidade

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-32 | na main | E-mail ao admin sem provedor (a tela mostra os links); falta medir 2.000 fotos reais; limpeza dos ZIPs depende de agendador externo | pgTAP 21, `data-export/*.spec.ts` |
| US-33 | faltando | O app grava o aceite da política de privacidade, mas nenhuma tela mostra o e-mail do canal LGPD | sem teste |

## PRs abertos que tocam o MVP (12/12/2026)

| PR | Assunto | Cobre |
|---|---|---|
| #23 | Aviso de gravação do RDO só depois da releitura | US-22, US-23 |
| #36 | Limpar o cache de leitura quando a sessão vence | ADR-0003 (retenção no aparelho) |
| #39 | PWA-01: app instalável que abre sem rede (rascunho; ADR-0016 aceito em 12/12/2026; espera a pilha de desempenho e a conferência no navegador) | Prompt mestre §2, ADR-0003, plano de testes §4.1 |
| #48 | Tela de falha na abertura do app | Requisitos não funcionais |
| #52 | Cópia do aparelho só para leitura com login vencido (rascunho, sobre o #36) | ADR-0003 |
| #25, #32, #33, #34, #38, #44 | Desempenho do portal e do modo campo; cópia do aparelho sem rede | Requisitos não funcionais (rascunhos) |

## Requisitos transversais

| Requisito | Status | Observação | Teste |
|---|---|---|---|
| RLS + pgTAP por tabela tocada | na main para as 42 tabelas do schema public [FATO] | O pgTAP 01 e o 90 acusam tabela nova sem RLS | pgTAP 01 e 90 (sentinelas), 05 (matriz) |
| pt-BR, BRL, dd/mm/aaaa, America/Sao_Paulo | na main | — | `shared/lib/format.spec.ts` |
| Auditoria automática | na main (`audit_logs`, `integrity_ledger`) | Leitura por obra em "Histórico interno" (US-21) | pgTAP 03, 04, 23 |
| Sem exclusão física de evidência | na main (imutabilidade, `prevent_change`) | TRUNCATE de `project_updates` bloqueado desde o #19 | pgTAP 03, 13, 18, 20 |
| Acessibilidade (portal WCAG 2.1 AA) | na main (portal e telas internas de campo) | Telas internas testadas no celular com as regras até WCAG 2.2 AA: obras, obra, EAP, fotos, RDO, qualidade e membros. O axe não substitui a conferência manual | E2E `portal-cliente` e `a11y-interno` (axe) |
| E2E no CI | na main | Job `e2e`, com o teste de cabeçalhos e CSP (#45, #51). O teste do PDF do RDO aparece como pulado sem credenciais da Cloudflare | — |

## O que falta para fechar o MVP

Ordem: mais bloqueante primeiro. Tamanho: P (até 1 dia), M (2-4 dias), G (mais de 4).

1. **Decisões legais que travam o uso com dados reais.** Tamanho P cada. Depende do advogado:
   - base legal e prazo de IP e user-agent na ciência (A2 a A4);
   - DPA e transferência internacional da Cloudflare para os PDFs;
   - **revisão do aviso legal do PDF** (RDO e relatórios) por advogado ou RT.
2. **US-33: canal LGPD.** E-mail exibido na política de privacidade e publicação da política. Tamanho P. Depende do
   advogado (texto) e de Renan (e-mail do canal).
3. **Implantação** ([roteiro](../implantacao/roteiro.md)). Tamanho M:
   - `pg_cron` do snapshot semanal e das limpezas;
   - **rotina externa de limpeza das exportações** (obrigatória);
   - segredos da Cloudflare e teste do PDF real;
   - **conferir por `curl` os cabeçalhos da resposta 404** na primeira publicação.
4. **US-22: serviços da EAP e fotos no RDO.** Tamanho M. Depende de Renan (engenharia): se entram no MVP e como.
5. **US-18: e-mail "nova atualização".** Tamanho M. Depende do aceite do ADR-0015 e da escolha do provedor.
6. **Linha incompleta do RDO na troca de conta.** Com o #36, ainda aberto, uma linha de efetivo ou equipamento sem nome ou
   quantidade se perde quando a conta muda na mesma aba. Tamanho P.
7. **`revalidate_on_change`.** A opção existe nas configurações da empresa, mas nenhuma regra a usa. Tamanho P-M. Depende de
   Renan (o que acontece quando um serviço aprovado muda).
8. **Validar o "percentual validado" no PDF.** Tamanho P. Depende de Renan (engenharia/RT).
9. **Lacunas técnicas menores.** Tamanho M no conjunto:
   - **janela de até 30 s do link revogado** (US-30): aceita hoje, porque o Storage não assina a URL dentro da transação;
   - **paginação da trilha de ciência** (#47): usa `offset`, então uma ciência nova durante a leitura pode deslocar a página
     seguinte. Trocar por cursor, como no "Histórico interno";
   - limite de tentativas por IP para token de link inválido;
   - teste do aviso de NC alta ou crítica oculta.

## Pendências

- Status conferidos por leitura e busca no código de `be8052c`; os testes citados rodam no CI, e nada foi executado localmente.
- Itens marcados [HIPÓTESE] pedem leitura do código antes de virar decisão.

## Próximo passo

Levar os itens 1 e 2 ao advogado e refazer o roteiro de implantação numa homologação (item 3). Em paralelo, Renan decide os
itens 4, 7 e 8.
