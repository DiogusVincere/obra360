# Cobertura do backlog do MVP

> A ordem de merge está em [ordem-de-merge.md](ordem-de-merge.md).

**Data:** 23/12/2026 (referências de PR e de testes atualizadas em 24/12/2026 para a main `f9894007`) · **Base:** `origin/main` em `39210da` · Backlog de referência: [05-backlog-mvp.md](05-backlog-mvp.md).

Conferido de novo, história por história e critério por critério, no código e nos testes dessa versão (a lista antiga não foi aceita como está). Onde um arquivo citado não existe mais, a linha foi corrigida; nenhum arquivo citado faltou.

**Legenda do status**
- **feito e testado** — está na main e cada critério de aceite tem teste (unitário, pgTAP ou E2E) ou o que falta de teste está dito na coluna.
- **feito sem teste** — está na main, mas nenhum teste cobre o critério citado.
- **parcial** — parte na main; a coluna diz o que falta.
- **fora do MVP** — saiu do MVP por decisão registrada (data e motivo na coluna).
Marcações: **[FATO]** conferido em arquivo; **[HIPÓTESE]** inferido por busca de texto, sem leitura completa do código.
Testes: pgTAP em `supabase/tests/NN_*.sql`; Vitest `*.spec.ts`; Deno/Vitest de função `*_test.ts`; E2E em `e2e/*.spec.ts`. Onde só consta o arquivo pgTAP, não há E2E da história.
PRs abertos estão na tabela própria; o que só existe neles **não** conta como pronto.

Resumo (33 histórias): **29 feitas** (todas com teste na main; cada linha cita o arquivo) e **4 parciais** (US-14, US-18, US-28 e US-33). Nenhuma história sem código; **nenhum critério sem código; os atendidos em parte e os sem teste estão nas tabelas** (o texto do alerta da US-07 difere do literal do backlog, mas cumpre o critério: ver a linha).

## O que falta para ir ao ar

**Código** (merge só com o OK do usuário):
1. Já entraram na main as pontas que esta conferência apontou: #188 (testes dos critérios que estavam sem teste), #172 (nome acessível dos botões repetidos de visibilidade e de original) e #181 (a tela avisa o que o banco recusa).
2. `revalidate_on_change` existe nas configurações e nenhuma regra a usa (depende de R3). Tamanho P-M.
3. Menores: paginação da trilha de ciência por cursor; limite por IP para token de link inválido. Os testes que faltavam (3 toques do progresso, selo do modelo de exemplo, aviso de NC oculta, formato do link e texto da ciência) entraram com o #188.
4. Para a implantação, já entraram #162 (implantação em um comando, com ensaio local) e #182 (primeiros passos de uma empresa nova contra o banco real).

**Depende do usuário** (roteiro em [../implantacao/roteiro.md](../implantacao/roteiro.md)):
- contas e projetos (Supabase e Cloudflare), plano, região e os tokens (um para PDF, outro para publicar);
- domínio com DNS na Cloudflare; SMTP próprio para os links de login (e, se for o caso, Resend e subdomínio de envio);
- caixa de privacidade monitorada e o e-mail do canal LGPD (R12);
- textos de termos, privacidade e DPA revisados por advogado, e os contratos com os fornecedores;
- dizer quem é o administrador da plataforma e cadastrar o segundo fator no próprio celular;
- cadastrar os segredos, ligar `pg_cron` e `pg_net`, criar os agendamentos e o backup externo das fotos (R15);
- ligar o e-mail de nova atualização (US-18) depois do ADR-0015, do domínio e do passo 4b do roteiro;
- **testar em aparelho real**: app instalado, uso sem rede, câmera e geolocalização em iPhone e Android; segundo fator com aplicativo autenticador; publicação num projeto hospedado; PDF real pelo Browser Rendering; e-mail por provedor real; exportação com volume real (2.000 fotos), backup e restauração. Tudo foi testado só em Supabase local, no CI e em navegador emulado.
- respostas externas (advogado ou RT): IP e user-agent na ciência (A2 a A4); Cloudflare e provedor de e-mail como suboperadores, DPA e transferência internacional (A1, A9, A10); canal do titular, termos e política (A7, A12); aviso legal dos PDFs de RDO e relatório.

**Decisões pendentes do piloto** (#149, marcadas **[DECIDIR]** no roteiro do piloto, ainda sem valor): duração e quantas obras; quem usa e por quanto tempo; suporte e acompanhamento; aviso de "app em teste"; como os dados saem no fim (hoje, "Exportar dados" do administrador e os PDFs dos RDOs); quem responde a pedidos sobre dados pessoais; o que medir e a meta de cada item; gatilhos para parar ou pausar. Também por decidir, fora do #149: nome definitivo do produto; resumo ou um e-mail por atualização (R13); regras com o RT (R1, R3, R22 a R30); serviços, fotos, equipamentos e anotações do RDO (R18); se falta separar fotos antes e depois (US-28).

Entraram na main desde a versão anterior (`cc2a8b8`): #135 a #137, #139, #142 a #148, #150 a #161, #163 a #171, #173 a #180 (inclui #177) e #102. Dos que mudam o que a história cumpre: #144 (formulários travados durante o envio), #145 (progresso recusado guardado), #148 (e-mail de atualização), #151 e #175 (PDF), #153 e #165 (exportação), #158 (avisos e clientes sem duplicar), #160, #171 e #174 (ART/RRT/TRT), #161 e #166 (endereço no portal e na ficha), #164 e #173 (convites e login), #176 (aviso agendado), #177 (criar empresa) e as passadas de acessibilidade (#147, #150, #152, #155, #156, #157, #159, #167, #169, #170).

## E1. Acesso e empresa

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-01 | feito e testado | — (aceite grava versão, hash, IP e user-agent [FATO]). IP e user-agent do aceite: pgTAP `03_rpcs_imutabilidade.sql` (IP e user-agent gravados no aceite) | pgTAP 02, 03 |
| US-02 | feito e testado | — (limite de 10 convites/h; versão atual em `20261221000100_membros_permissoes`). Estados do convite (expirado, cancelado, usado): pgTAP `03_rpcs_imutabilidade.sql` e `AcceptInvitationView.spec.ts` ("convite %s: a tela mostra a mensagem certa") | pgTAP 03, 04, 05, 08, 32 |
| US-03 | feito e testado | — (alerta em `MembersView`, não bloqueia). Aviso na tela: `MembersView.spec.ts` ("US-03: dar \"pode validar\" a quem não tem registro profissional grava e só então mostra o aviso, sem bloquear") | `organizations/api.spec.ts`, pgTAP 05, 26 |

## E2. Clientes

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-04 | feito e testado | — | pgTAP 07, 08 (sem Vitest da máscara) |
| US-05 | feito e testado | Revogação do acesso do cliente: pgTAP `16_g02_portal.sql` e `19_c03_relatorios_ciencia.sql` (o cliente deixa de listar e de abrir o que via) | pgTAP 07, 16; E2E `portal-cliente` |

## E3. Obras e responsabilidade técnica

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-06 | feito e testado | — (custos ocultos por padrão em empreitada global, `c01`) | pgTAP 07, 08 |
| US-07 | feito e testado | — O alerta existe e diz "Nenhuma ART/RRT/TRT de execução ativa registrada. Confirme com o responsável técnico…" (não o literal "Sem ART/RRT de execução" do backlog) e o lembrete de baixa diz "solicitar a baixa… no conselho" [FATO, `projects/rules.ts`]; o critério é cumprido, o texto é deliberado (não sugere obrigação legal). A tela informa que a emissão e a baixa são feitas no conselho. Texto e alertas: `ProjectView.spec.ts` ("US-07: ao abrir a obra, a ficha passa os indicadores dela aos alertas") e `TechnicalResponsibilitiesView.spec.ts` ("US-07: a tela diz que o sistema só registra…") | pgTAP 07; `projects/rules.spec.ts` e `ProjectAlerts.spec.ts` |
| US-08 | feito e testado | — | pgTAP 07; `ProjectAlerts.spec.ts` (alertas na tela) |

## E4. EAP e serviços

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-09 | feito e testado | — | pgTAP 09, 10; `wbs/tree.spec.ts` |
| US-10 | feito e testado | — (`weight_changes` na migração m03) | pgTAP 09; `wbs/progress.spec.ts` |
| US-11 | feito e testado | — | pgTAP 10 |

## E5. Progresso

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-12 | feito e testado | "Em até 3 toques" tem teste que conta os toques: abrir o serviço, digitar e salvar são 3 (#188). Redução sem justificativa é bloqueada no banco, e "salvo no aparelho" e "enviado" estão no E2E | E2E `offline-progresso`; pgTAP 09, 11; `offline/sync.spec.ts`; `wbs/WbsView.spec.ts` (3 toques, #188) |
| US-13 | feito e testado | — (44% do §16.3 testado) | pgTAP 09; `wbs/progress.spec.ts` |
| US-14 | parcial | "Domingo 23h" depende do `pg_cron` existir no projeto (segunda 02:00 UTC = domingo 23:00 BRT); senão é pendência de implantação | pgTAP 25 (pula sem `pg_cron`) |

## E6. Fotos

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-15 | feito e testado | — (20 fotos offline e envio interrompido cobertos) | E2E `fotos`; pgTAP 12 |
| US-16 | feito e testado | — | E2E `fotos` (oculto); pgTAP 12 |
| US-17 | feito e testado | — | `photos/exif.spec.ts`; E2E `fotos`; pgTAP 12, 16 |

## E7. Linha do tempo e portal

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-18 | parcial | E-mail "nova atualização" pronto e **desligado** (`updates_enabled = false`); ligar depende do ADR-0015 (proposto), do domínio (R12) e do passo 4b do roteiro. Fotos dentro da atualização: **fora do MVP** (decisão de 18/12/2026, conforme o modelo de domínio); o cliente vê as fotos liberadas na galeria da obra | `ProjectUpdatesView.spec.ts`; `email-dispatch_test.ts`; pgTAP 18, 20, 30; E2E `avisos` |
| US-19 | feito e testado | — (capa e previsão de entrega em `PortalProjectSummaryView.vue`) | E2E `portal-cliente` (isolamento A/B); pgTAP 16 |
| US-20 | feito e testado | — (filtro "Serviços ocultos" em `PortalStagesView`) | E2E `portal-cliente`; `client-portal/*.spec.ts` |
| US-21 | feito e testado | — (inclui respostas de FVS; textos livres nunca saem) | pgTAP 23; `project-audit/rules.spec.ts`; E2E `auditoria-obra` |

## E8. RDO

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-22 | feito e testado | — (serviços da EAP e fotos do dia são opcionais para fechar [HIPÓTESE] R7; escolhas de produto em R18) | pgTAP 13, 24, 29; E2E `rdo-equipamentos`, `offline-rdo`, `rdo-servicos-fotos` |
| US-23 | feito e testado | — (hash e hora do servidor na tela e no PDF) | pgTAP 13; `DailyReportView.spec.ts`; E2E `offline-rdo` |
| US-24 | feito e testado | — (até 31 dias; template v2 desde o #55). Render real na Cloudflare não testado; aviso legal do PDF sem revisão de advogado ou RT | pgTAP 17, `pdf.spec.ts`, `RdoPdfExport.spec.ts`; E2E `rdo-pdf-link-vencido` |

## E9. FVS e qualidade

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-25 | feito e testado | O selo "Sugestão — validar com o RT" (`InspectionTemplatesView.vue`) aparece só no modelo de exemplo, com teste (#188); versionamento v1/v2 coberto. Não há modelo-exemplo cadastrado; o escopo diz "no máximo 3", então cumpre. Incluir ou não é decisão do piloto, com o RT | pgTAP 14 (versionamento); `InspectionTemplatesView.spec.ts` (selo, #188) |
| US-26 | feito e testado | — (N/A, foto, NC, attempt+1, serviço oculto). Configuração desligada: pgTAP `15_m07b_fvs_fotos.sql` (concluir sem foto quando a exigência está desligada) | pgTAP 14, 15; E2E `qualidade`; `quality/rules.spec.ts` |
| US-27 | feito e testado | — ("Finalizar execução e enviar para inspeção") | `wbs/labels.spec.ts`; E2E `us27-enviar-inspecao` |

## E10. Não conformidades

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-28 | parcial | "Fotos antes/depois" **atendido em parte** (decisão de 18/12/2026): no piloto é um grupo só, e cada foto mostra a data (#122, `EvidencePhotos.vue`); separação explícita só se pedirem no piloto. O aviso de alta/crítica oculta existe e agora tem teste (#188: alta e crítica ocultas avisam; alta visível, média e baixa não); regras abertas ao RT em R22–R27, R29, R30. O aviso é uma etiqueta na lista depois de salvar; decidido que basta | pgTAP 14, 27; E2E `qualidade`; `QualityView.spec.ts` (aviso, #188) |

## E11. Ciência e relatórios

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-29 | feito e testado | — (`report_snapshots`, hash do PDF e identificador no rodapé). Render real na Cloudflare não testado; aviso legal do PDF sem revisão de advogado ou RT. Relatórios mensal e fotográfico: `report-pdf_test.ts` ("US-29: mensal e fotográfico têm título próprio…") e pgTAP `19_c03_relatorios_ciencia.sql` (limites de 31 dias e 60 fotos) | pgTAP 19, `report-pdf_test.ts`; sem E2E do PDF real |
| US-30 | feito e testado | "A URL não contém nome, CPF nem e-mail": o link gerado é `origem/relatorio#<64 hexadecimais>` e nada mais [FATO], com teste (#188), mesmo que o servidor devolva nome e e-mail — (1 a 30 dias, revogação, 30 acessos por minuto por link). A URL assinada antes da revogação vale até 30 s; sem limite por IP para token inválido | pgTAP 19; `ReportsView.spec.ts` (formato da URL, #188) |
| US-31 | feito e testado | O texto "Ciência indica que você viu este conteúdo. Não é aprovação técnica nem aceite da obra." tem teste (#188); o resto do critério (usuário, hora, IP, user-agent, hash e versão, imutável) tem pgTAP — (usuário, hora do servidor, IP, user-agent, hash e versão; administrador e engenheiro leem a trilha em "Ciência do cliente"; colaborador não). Base legal e prazo de IP e user-agent: perguntas A2 a A4 ao advogado | pgTAP 19, 28; `ProjectAcknowledgments.spec.ts`; `PortalAcknowledgment.spec.ts` (texto, #188); E2E `portal-cliente` |

## E12. Dados e conformidade

| US | Status | Critérios parciais, sem teste ou fora do MVP | Teste |
|---|---|---|---|
| US-32 | feito e testado | Desde o #153 a leitura é por chave (sem linha omitida ou repetida) e o limite de tamanho do armazenamento avisa; desde o #165 os PDFs dos relatórios entram. E-mail ao admin sem provedor (a tela mostra os links); falta medir 2.000 fotos reais; limpeza dos ZIPs depende de agendador externo. Link de 120 s: `data-export/limits_test.ts` ("link assinado da parte vale no máximo 120 s e nunca passa do vencimento do ZIP"); de ponta a ponta: `e2e/exportacao.spec.ts` | pgTAP 21, `data-export/*.spec.ts` |
| US-33 | parcial | A tela mostra o canal no aceite, no perfil e no portal (`PrivacyContact.vue`, #93), mas o e-mail ainda não foi decidido (R12): sem `VITE_PRIVACY_CONTACT_EMAIL`, aparece só um texto neutro. Canal no aceite: `LegalAcceptance.spec.ts` ("US-33: a tela de aceite mostra o canal do titular de dados…") | E2E `canal-titular`; `PrivacyContact.spec.ts`, `contactEmail.spec.ts` |

## Ainda aberto (23/12/2026)

PRs abertos em 24/12/2026 (nada aqui conta como pronto):

| PR | Assunto | Situação |
|---|---|---|
| #149 | roteiro do piloto: combinado com a construtora e como medir | rascunho com decisões do dono |
| #209 | gravou e a releitura falhou: o aviso diz que gravou (documentos da obra, clientes, vínculos) | rascunho |
| #182 | primeiros passos de uma empresa nova contra o banco real | rascunho |
| #183, #184 | acabamentos das revisões; guias conferidos com as telas atuais | rascunho |
| #140 | `typescript` 6 para 7 | dependência, depois do piloto |
| #31 | ensaio de integração | não mergear |

O `vue-router` 5.7.6 entrou (#163); sai a linha do #82 da versão anterior.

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
- Adendo com resposta perdida e saída da conta: o texto e o identificador voltam juntos e o reenvio não duplica (#136). Sobra: uma aba aberta numa versão anterior mostra o JSON cru no campo, só durante a troca de versão.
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
- Endereço da obra no portal: o portal mostra só bairro e cidade/UF, nunca o texto livre (#161), e a ficha da obra já grava os três
  campos (#166). Obra cadastrada antes só tem o texto livre: não mostra endereço no portal até alguém preencher bairro, cidade e UF
  (o sistema não tenta extrair do texto antigo).
- E-mail "nova atualização": a chave de idempotência leva destinatário, remetente, nome e endereço do site; renomear a obra depois
  de uma recusa que o provedor tenha guardado conta como enviado sem ter saído. Antes de atualizar a função com o e-mail ligado,
  conferir que `app.email_outbox` não tem item em `sending`, ou ele pode sair duas vezes (#148).
- E-mail em SMTP (só teste local): sem chave de idempotência; a mensagem pode sair duas vezes se a função cair entre o servidor
  aceitar e o banco marcar "enviado" (#148).
- FVS aprovada por engano: a tela não oferece desfazer nem refazer uma aprovação ("Pedir reinspeção" só existe com o serviço reprovado, depois de "Iniciar correção"). O guia manda avisar o administrador e registrar uma NC. Desfazer uma aprovação mexe em registro técnico e precisa de regra própria: **pendência de produto**, fora do MVP (#146).
- Fuso por obra: "hoje" é sempre o de Brasília; em obras de AM, AC, MT, MS, RO e RR, o RDO feito à noite (23h em Manaus, 22h no Acre) cai no dia seguinte. Piloto suposto no fuso de Brasília.

## Requisitos transversais

| Requisito | Status | Observação | Teste |
|---|---|---|---|
| Segundo fator do administrador da plataforma (ADR-0009) | feito e testado | Exigido no banco (AAL2) e no `/dev` | pgTAP 06; `MfaGate.spec.ts`; E2E `mfa-plataforma` |
| RLS + pgTAP por tabela tocada | na main para as 44 tabelas do schema public [FATO] | O pgTAP 01 e o 90 acusam tabela nova sem RLS | pgTAP 01 e 90 (sentinelas), 05 (matriz) |
| pt-BR, BRL, dd/mm/aaaa, America/Sao_Paulo | feito e testado | — | `shared/lib/format.spec.ts` |
| Auditoria automática | na main (`audit_logs`, `integrity_ledger`) | Leitura por obra em "Histórico interno" (US-21) | pgTAP 03, 04, 23 |
| Sem exclusão física de evidência | na main (imutabilidade, `prevent_change`) | TRUNCATE de `project_updates` bloqueado desde o #19 | pgTAP 03, 13, 18, 20 |
| Acessibilidade (portal WCAG 2.1 AA) | na main (portal e telas internas de campo) | Telas internas testadas no celular com as regras até WCAG 2.2 AA: obras, obra, EAP, fotos, RDO, qualidade e membros. O axe não substitui a conferência manual | E2E `portal-cliente` e `a11y-interno` (axe) |
| E2E no CI | feito e testado | Job `e2e`, com o teste de cabeçalhos e CSP (#45, #51). O teste do PDF do RDO aparece como pulado sem credenciais da Cloudflare | — |

## Pendências

- [FATO] Situação conferida por leitura e busca no código de `39210da`, sem executar testes aqui (eles rodam no CI). Cada arquivo de teste e
  componente citado foi conferido por script (existe na main); cada critério de aceite foi procurado por trecho no código e nos testes.
- [HIPÓTESE] Para as histórias cujo teste existe, conferi que o teste trata do assunto do critério, não que cada asserção cobre cada
  palavra do critério. US-05, 11, 16, 17, 20, 21, 27, 29, 30 e 31 em especial.
- Critérios que estavam sem teste nesta conferência (US-12, 25, 28, 30 e 31) ganharam teste no #188; nenhum mostrou critério não cumprido.

## Próximo passo

Ensaiar a publicação numa homologação, pelo roteiro (#162 e #182 preparam o ensaio), e, em paralelo, levar as perguntas ao advogado e ao RT e decidir os pontos do piloto (#149).
