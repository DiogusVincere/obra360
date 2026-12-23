# Cobertura do backlog do MVP

> A ordem de merge está em [ordem-de-merge.md](ordem-de-merge.md).

**Data:** 20/12/2026 · **Base:** `origin/main` em `cc2a8b8` · Backlog de referência: [05-backlog-mvp.md](05-backlog-mvp.md).

Entraram na main desde a versão anterior (`be8052c`): #23, #32 a #34, #36, #38, #48, #66 a #77, #79, #89, #90, #93 a #95, #97 a #101, #104, #105, #107 a #113, #115, #116, #118 a #126, #128 a #134 e #52 (entre outros). Fechados sem merge: #78 (o plano entrou pelo #120) #127 (substituído pelo #129) e #106 (substituído pelo #133).
PRs abertos estão na tabela própria; o que só existe neles **não** conta como pronto.

Legenda: **na main** = código e teste achados em `origin/main`; **em PR #N** = só no PR; **parcial** = parte na main ou no PR, com lacuna descrita; **faltando** = nada encontrado.
Marcações: **[FATO]** conferido em arquivo; **[HIPÓTESE]** inferido por busca de texto, sem leitura completa do código.
Testes citados: pgTAP em `supabase/tests/NN_*.sql`; Vitest `*.spec.ts`; E2E em `e2e/*.spec.ts`. Onde só consta o arquivo pgTAP, não há E2E da história.

Resumo (33 histórias): **29 na main** e **4 parciais** (US-14, US-18, US-28 e US-33). Nenhuma história sem código algum.

## E1. Acesso e empresa

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-01 | na main | — (aceite grava versão, hash, IP e user-agent [FATO]) | pgTAP 02, 03 |
| US-02 | na main | — (limite de 10 convites/h; versão atual em `20261221000100_membros_permissoes`) | pgTAP 03, 04, 05, 08, 32 |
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
| US-18 | parcial | E-mail "nova atualização" pronto e **desligado** (`updates_enabled = false`); ligar depende do ADR-0015 (proposto), do domínio (R12) e do passo 4b do roteiro. Fotos dentro da atualização: **fora do MVP** (decisão de 18/12/2026, conforme o modelo de domínio); o cliente vê as fotos liberadas na galeria da obra | `ProjectUpdatesView.spec.ts`; `email-dispatch_test.ts`; pgTAP 18, 20, 30; E2E `avisos` |
| US-19 | na main | — (capa e previsão de entrega em `PortalProjectSummaryView.vue`) | E2E `portal-cliente` (isolamento A/B); pgTAP 16 |
| US-20 | na main | — (filtro "Serviços ocultos" em `PortalStagesView`) | E2E `portal-cliente`; `client-portal/*.spec.ts` |
| US-21 | na main | — (inclui respostas de FVS; textos livres nunca saem) | pgTAP 23; `project-audit/rules.spec.ts`; E2E `auditoria-obra` |

## E8. RDO

| US | Status | Critério não atendido | Teste |
|---|---|---|---|
| US-22 | na main | — (serviços da EAP e fotos do dia são opcionais para fechar [HIPÓTESE] R7; escolhas de produto em R18) | pgTAP 13, 24, 29; E2E `rdo-equipamentos`, `offline-rdo`, `rdo-servicos-fotos` |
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
| US-28 | parcial | "Fotos antes/depois" **atendido em parte** (decisão de 18/12/2026): no piloto é um grupo só, e cada foto mostra a data (#122, `EvidencePhotos.vue`); separação explícita só se pedirem no piloto. O aviso de alta/crítica oculta existe, sem teste; regras abertas ao RT em R22–R27, R29, R30 | pgTAP 14, 27; E2E `qualidade` |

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

## Ainda aberto (20/12/2026)

| Item | Assunto | Situação |
|---|---|---|
| #82 | `vue-router` 4 para 5 | depois do piloto |

## Limites registrados (aceitos para depois do piloto)

- Duas pessoas editando ao mesmo tempo, a última gravação desfaz a da outra em: cliente, aviso em rascunho ou agendado,
  responsável técnico e modelo de FVS (além da EAP, já aceito).
- NC: entre reler e gravar ainda cabe, por instantes, a gravação de outra pessoa.
- O que for digitado ou escolhido nos segundos de um envio pode se perder em convites, documentos, plataforma e login.
- Nome e quantidade do próximo item da EAP digitados durante a inclusão do anterior (`WbsView.vue`).
- NC: se a ação corretiva é gravada, a mudança de status falha e a pessoa desfaz o texto e sai, o texto desfeito continua
  gravado, sem aviso.
- Modelo de FVS: se a lista não recarregar depois de salvar, o salvar seguinte é recusado com aviso falso; e a mudança de outra
  pessoa feita entre salvar e publicar sai na versão publicada, sem aviso.
- Recusa do servidor com outro serviço aberto: o erro diz qual é o serviço, mas valor e motivo precisam ser digitados de novo.
- RDO: enquanto o envio anterior não termina, o texto novo fica só na tela; se o celular encerrar o app nesse intervalo, ele se perde.
- Adendo com resposta perdida, seguido de saída da conta antes de reenviar: pode ficar registrado duas vezes.
- RDO: trocar de conta com um envio de outra aba na fila perde o texto ainda não salvo desta aba.
- RDO, fila offline: a foto tirada pelo RDO só fica ligada ao dia no formulário até salvar; se o app fechar antes, o vínculo
  se perde (a foto continua na galeria do serviço) (#147).
- RDO, fila offline: item antigo da fila, sem `confirmedBase`, vira erro e pede recuperar à mão; só afeta aparelho com fila
  anterior à atualização (#134, registrado no #147).
- ART/RRT/TRT: se a gravação do registro falha e o número muda, o documento enviado com o título antigo fica sem registro
  (interno, só arquivável) e ainda aparece em "Usar PDF já enviado" (#137).
- Adendo: apagar o texto à mão não remove o que estava guardado; ele volta ao reabrir (#136).
- Inspeção (FVS) aberta em duas abas: a gravidade da NC fica fora do que se compara; se outra aba reprovou com outra gravidade,
  a tela não percebe (#135).
- Foto no portal: a URL assinada vale 5 minutos; depois disso o link da imagem deixa de abrir (`project-photo`, módulo de fotos).
- Endereço da obra no portal: a função `app.portal_address_summary` mostra o texto livre do endereço quando ele existe e só cai
  para bairro, cidade e UF quando o texto está vazio. O cadastro da obra grava só o texto, então bairro e cidade ficam sempre
  vazios, e o cliente vê o que foi digitado (portal, #13). Corrigido na branch do portal (migração nova que devolve só bairro
  e cidade, nunca o texto livre), ainda não enviada: até lá, o portal mostra o texto livre.
- E-mail "nova atualização": a chave de idempotência leva destinatário, remetente, nome e endereço do site; renomear a obra depois
  de uma recusa que o provedor tenha guardado conta como enviado sem ter saído. Antes de atualizar a função com o e-mail ligado,
  conferir que `app.email_outbox` não tem item em `sending`, ou ele pode sair duas vezes (#148).
- E-mail em SMTP (só teste local): sem chave de idempotência; a mensagem pode sair duas vezes se a função cair entre o servidor
  aceitar e o banco marcar "enviado" (#148).
- FVS aprovada por engano: a tela não oferece desfazer nem refazer uma aprovação ("Pedir reinspeção" só existe com o serviço reprovado, depois de "Iniciar correção"). O guia manda avisar o administrador e registrar uma NC. Desfazer uma aprovação mexe em registro técnico e precisa de regra própria: **pendência de produto**, fora do MVP (#146).

## Requisitos transversais

| Requisito | Status | Observação | Teste |
|---|---|---|---|
| Segundo fator do administrador da plataforma (ADR-0009) | na main | Exigido no banco (AAL2) e no `/dev` | pgTAP 06; `MfaGate.spec.ts`; E2E `mfa-plataforma` |
| RLS + pgTAP por tabela tocada | na main para as 44 tabelas do schema public [FATO] | O pgTAP 01 e o 90 acusam tabela nova sem RLS | pgTAP 01 e 90 (sentinelas), 05 (matriz) |
| pt-BR, BRL, dd/mm/aaaa, America/Sao_Paulo | na main | — | `shared/lib/format.spec.ts` |
| Auditoria automática | na main (`audit_logs`, `integrity_ledger`) | Leitura por obra em "Histórico interno" (US-21) | pgTAP 03, 04, 23 |
| Sem exclusão física de evidência | na main (imutabilidade, `prevent_change`) | TRUNCATE de `project_updates` bloqueado desde o #19 | pgTAP 03, 13, 18, 20 |
| Acessibilidade (portal WCAG 2.1 AA) | na main (portal e telas internas de campo) | Telas internas testadas no celular com as regras até WCAG 2.2 AA: obras, obra, EAP, fotos, RDO, qualidade e membros. O axe não substitui a conferência manual | E2E `portal-cliente` e `a11y-interno` (axe) |
| E2E no CI | na main | Job `e2e`, com o teste de cabeçalhos e CSP (#45, #51). O teste do PDF do RDO aparece como pulado sem credenciais da Cloudflare | — |

## O que falta para o piloto

**Código** (merge só com o OK do usuário):
1. Linha de efetivo ou equipamento incompleta se perde na troca de conta na mesma aba. Tamanho P.
2. `revalidate_on_change` existe nas configurações e nenhuma regra a usa. Tamanho P-M (depende de R3).
3. Menores: teste do aviso de NC alta ou crítica oculta; paginação da trilha de ciência por cursor; limite por IP para
   token de link inválido.

**Só o usuário pode fazer, para publicar** ([roteiro](../implantacao/roteiro.md)):
- criar as contas e projetos (Supabase e Cloudflare), escolher plano e região, e os tokens (um para PDF, outro para publicar);
- domínio com DNS na Cloudflare; SMTP próprio para os links de login (e, se for o caso, Resend e subdomínio de envio);
- caixa de privacidade monitorada e o e-mail do canal LGPD (R12);
- textos de termos, privacidade e DPA revisados por advogado, e os contratos com os fornecedores;
- dizer quem é o administrador da plataforma e cadastrar o segundo fator no próprio celular;
- cadastrar os segredos, ligar `pg_cron` e `pg_net`, criar os agendamentos e o backup externo das fotos (R15);
- decidir: nome definitivo do produto; resumo ou um e-mail por atualização (R13); regras com o RT (R1, R3, R22 a R30);
  serviços, fotos, equipamentos e anotações no RDO (R18); confirmar no piloto se falta separar fotos antes e depois (US-28).

**Resposta externa** (advogado ou RT):
- IP e user-agent na ciência: controlador, base legal e prazo (A2 a A4);
- Cloudflare e provedor de e-mail como suboperadores, DPA e transferência internacional (A1, A9, A10);
- canal do titular, termos e política de privacidade (A7, A12);
- revisão do aviso legal dos PDFs de RDO e relatório.

## Nunca testado em aparelho ou servidor real

Tudo foi testado em Supabase local, no CI e em navegador emulado. **Nunca** foi testado:
- publicação num projeto Supabase hospedado (35 migrações, GRANTs, gatilhos em `auth`, `pg_cron`, `pg_net`, Vault, segredos);
- publicação na Cloudflare (reescritas, `/auth/callback`, cabeçalhos, inclusive no 404);
- PDF real de RDO e de relatório pelo Browser Rendering;
- envio de e-mail por provedor real (login, convite e aviso);
- app instalado, uso sem rede, câmera e geolocalização em **celular real** (iPhone e Android);
- segundo fator com aplicativo autenticador real;
- exportação com volume real (2.000 fotos), backup e restauração;
- desempenho em aparelho e rede de obra.

## Pendências

- [FATO] Situação conferida por leitura e busca no código de `cc2a8b8`, sem executar testes aqui (eles rodam no CI).
- [HIPÓTESE] US-05, 11, 16, 17, 20, 21, 27, 29, 30 e 31 foram conferidas pela existência do código e do teste, ou em parte, não
  linha a linha. US-12 "em até 3 toques" no progresso não tem teste que conte os toques.

## Próximo passo

Ensaiar a publicação numa homologação, pelo roteiro, e, em paralelo, levar as perguntas ao advogado e ao RT.
