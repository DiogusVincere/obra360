# Cobertura do backlog do MVP

> A ordem de merge está em [ordem-de-merge.md](ordem-de-merge.md).

**Data:** 18/12/2026 · **Base:** `origin/main` em `6a57355` · Backlog de referência: [05-backlog-mvp.md](05-backlog-mvp.md).

Entraram na main desde a versão anterior (`be8052c`): #23, #32, #36, #48, #66 a #77, #79, #89, #90 e #93 (entre outros).
PRs abertos estão na tabela própria; o que só existe neles **não** conta como pronto.

Legenda: **na main** = código e teste achados em `origin/main`; **em PR #N** = só no PR; **parcial** = parte na main ou no PR, com lacuna descrita; **faltando** = nada encontrado.
Marcações: **[FATO]** conferido em arquivo; **[HIPÓTESE]** inferido por busca de texto, sem leitura completa do código.
Testes citados: pgTAP em `supabase/tests/NN_*.sql`; Vitest `*.spec.ts`; E2E em `e2e/*.spec.ts`. Onde só consta o arquivo pgTAP, não há E2E da história.

Resumo (33 histórias): **29 na main**, **2 parciais** (US-14 e US-33) e **2 em PR** (US-18 no #95, US-22 no #94). Nenhuma
história sem código algum.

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
| US-12 | na main | — (redução sem justificativa é bloqueada no banco) | E2E `offline-progresso`; pgTAP 09, 11; `offline/sync.spec.ts` |
| US-13 | na main | — (44% do §16.3 testado) | pgTAP 09; `wbs/progress.spec.ts` |
| US-14 | parcial | "Domingo 23h" depende do `pg_cron` existir no projeto (segunda 02:00 UTC = domingo 23:00 BRT); senão é pendência de implantação | pgTAP 25 (pula sem `pg_cron`) |

## E6. Fotos

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-15 | na main | — (20 fotos offline e envio interrompido cobertos) | E2E `fotos`; pgTAP 12 |
| US-16 | na main | — | E2E `fotos` (oculto); pgTAP 12 |
| US-17 | na main | — | `photos/exif.spec.ts`; E2E `fotos`; pgTAP 12, 16 |

## E7. Linha do tempo e portal

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-18 | em PR #95 | Na main: avisos, agendamento e hora do servidor. O e-mail "nova atualização" não está na main (nenhuma fila nem função de envio); no #95 está pronto e desligado, e ligar depende do ADR-0015 (proposto) e do domínio (R12) | `ProjectUpdatesView.spec.ts`; pgTAP 18, 20; E2E `avisos` |
| US-19 | na main | — (capa e previsão de entrega em `PortalProjectSummaryView.vue`) | E2E `portal-cliente` (isolamento A/B); pgTAP 16 |
| US-20 | na main | — (filtro "Serviços ocultos" em `PortalStagesView`) | E2E `portal-cliente`; `client-portal/*.spec.ts` |
| US-21 | na main | — (inclui respostas de FVS; textos livres nunca saem) | pgTAP 23; `project-audit/rules.spec.ts`; E2E `auditoria-obra` |

## E8. RDO

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-22 | em PR #94 | Na main: clima, efetivo, equipamentos, materiais, visitas, ocorrências, pendências e plano do dia seguinte. Serviços da EAP e fotos do dia **não** estão na main (só no #94). Escolhas de produto em R18 | pgTAP 13, 24; E2E `rdo-equipamentos`, `offline-rdo` |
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
| US-28 | na main | Reinspeção e FVS aprovada movem a NC (I5); o aviso de alta/crítica oculta está em `QualityView.vue`, sem teste; regras abertas ao RT em R22–R27, R29, R30 | pgTAP 14, 27; E2E `qualidade` |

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
| US-33 | parcial | A tela mostra o canal no aceite, no perfil e no portal (`PrivacyContact.vue`, #93), mas o e-mail ainda não foi decidido (R12): sem `VITE_PRIVACY_CONTACT_EMAIL`, aparece só um texto neutro | E2E `canal-titular`; `PrivacyContact.spec.ts`, `contactEmail.spec.ts` |

## PRs abertos (18/12/2026)

| PR | Assunto | Cobre | Situação |
|---|---|---|---|
| #94 | Serviços da EAP e fotos do dia no RDO | US-22 | em PR |
| #95 | E-mail de nova atualização, desligado por padrão | US-18 | em PR |
| #98 | Chaves novas do Supabase nas Edge Functions | Implantação | em PR |
| #38, #44 | Modo campo em rede ruim; cópia do aparelho na hora | Requisitos não funcionais | em PR; o #44 recebeu revisão com um defeito na EAP a corrigir |
| #39 | App instalável que abre sem rede (depende do aceite do ADR-0016) | ADR-0003 | em PR |
| #52 | Cópia do aparelho só para leitura com login vencido | ADR-0003 | em PR |
| #97, #99, #101 | Telas sem rede e limite de tempo da fila | ADR-0003 | em PR |
| #100, #78 | Guias do primeiro dia; plano OFFLINE-03 | Documentação | em PR |
| #33, #34 | Desempenho do portal | Requisitos não funcionais | em PR |

## Requisitos transversais

| Requisito | Status | Observação | Teste |
|---|---|---|---|
| RLS + pgTAP por tabela tocada | na main para as 42 tabelas do schema public [FATO] | O pgTAP 01 e o 90 acusam tabela nova sem RLS | pgTAP 01 e 90 (sentinelas), 05 (matriz) |
| pt-BR, BRL, dd/mm/aaaa, America/Sao_Paulo | na main | — | `shared/lib/format.spec.ts` |
| Auditoria automática | na main (`audit_logs`, `integrity_ledger`) | Leitura por obra em "Histórico interno" (US-21) | pgTAP 03, 04, 23 |
| Sem exclusão física de evidência | na main (imutabilidade, `prevent_change`) | TRUNCATE de `project_updates` bloqueado desde o #19 | pgTAP 03, 13, 18, 20 |
| Acessibilidade (portal WCAG 2.1 AA) | na main (portal e telas internas de campo) | Telas internas testadas no celular com as regras até WCAG 2.2 AA: obras, obra, EAP, fotos, RDO, qualidade e membros. O axe não substitui a conferência manual | E2E `portal-cliente` e `a11y-interno` (axe) |
| E2E no CI | na main | Job `e2e`, com o teste de cabeçalhos e CSP (#45, #51). O teste do PDF do RDO aparece como pulado sem credenciais da Cloudflare | — |

## O que falta para o piloto

**Código** (depois do OK do usuário para mesclar):
1. Mesclar #94 (US-22) e #95 (US-18); corrigir e mesclar a pilha do modo campo (#38, #44).
2. #98 (chaves novas) antes do fim das chaves antigas, no começo de 2027 (conferir na data).
3. Linha de efetivo ou equipamento incompleta se perde na troca de conta na mesma aba. Tamanho P.
4. `revalidate_on_change` existe nas configurações e nenhuma regra a usa. Tamanho P-M (depende de R3).
5. Menores: teste do aviso de NC alta ou crítica oculta; paginação da trilha de ciência por cursor; limite por IP para
   token de link inválido.

**Decisão do usuário:**
- e-mail do canal LGPD, domínio de envio e DNS (R12); resumo ou um por atualização, e remetente (R13, ADR-0015);
- serviços, fotos, equipamentos e anotações no RDO (R18, para aceitar o #94); app instalável (ADR-0016, #39);
- regras de engenharia com o RT: percentual validado (R1), serviço alterado após aprovação (R3), NC (R22 a R30);
- backup externo das fotos antes do uso real (R15);
- **implantar** ([roteiro](../implantacao/roteiro.md)): projeto Supabase e Cloudflare, segredos, `pg_cron` do snapshot
  semanal (US-14) e das limpezas, **rotina externa de limpeza das exportações**, teste do PDF real e dos cabeçalhos.

**Resposta externa** (advogado ou RT):
- IP e user-agent na ciência: controlador, base legal e prazo (A2 a A4);
- Cloudflare e provedor de e-mail como suboperadores, DPA e transferência internacional (A1, A9, A10);
- canal do titular, termos e política de privacidade (A7, A12);
- revisão do aviso legal dos PDFs de RDO e relatório.

## Pendências

- [FATO] Situação conferida por busca e leitura no código de `6a57355`, sem executar testes aqui (eles rodam no CI).
- [HIPÓTESE] Critérios marcados com "—" foram conferidos pela existência do código e do teste citado, não por revisão linha a
  linha de cada um.

## Próximo passo

Levar as perguntas ao advogado e ao RT, decidir R12 e R13 e ensaiar o roteiro de implantação numa homologação.
