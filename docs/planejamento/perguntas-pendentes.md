# Perguntas pendentes ao Renan e ao advogado

**Data:** 10/12/2026

Como usar: responda cada pergunta em uma linha (pode ser só a letra da opção). A resposta vira ADR ou atualização do
documento citado. "Hoje o sistema faz" é o padrão conservador atual; sem resposta, ele continua valendo. Marcações:
**[FATO]** conferido em arquivo, **[HIPÓTESE]** inferido. Preços e limites de fornecedores: conferir na data.

---

## Renan (produto e engenharia)

Ordem: o que trava merge de PR ou história do MVP primeiro; depois o que só formaliza.

### R1. O que é "percentual validado" e o que o PDF do relatório mostra?
- **Pergunta:** o percentual validado conta só serviços com FVS aprovada, ou também serviços concluídos sem exigência de inspeção?
- Opções: (a) só FVS aprovada; (b) aprovada + concluída sem inspeção exigida; (c) outra regra.
- **Hoje o sistema faz:** o PDF do C-03 usa a regra provisória do código; a definição está marcada como [HIPÓTESE] em `docs/delegacao/C-03-execucao.md` (branch `feat/c-03-relatorios-ciencia`).
- **Trava:** PR #21 (C-03); `05-backlog-mvp.md` e `docs/planejamento/README.md` (pendência 3, etapa 3).

### R2. Colaborador (mestre/encarregado) preenche FVS?
- **Pergunta:** o colaborador pode iniciar e responder a FVS, ou só o engenheiro com `can_validate` e o colaborador apenas envia o serviço para inspeção?
- Opções: (a) só engenheiro/admin com `can_validate` (hoje); (b) colaborador preenche e o engenheiro conclui; (c) colaborador preenche e conclui.
- **Hoje o sistema faz:** só admin ou engenheiro com `can_validate` inicia, responde e conclui a FVS; colaborador não aprova nem reprova [FATO: `supabase/migrations/20261211000100_m07a_fvs_nc.sql`, funções `app.can_validate_quality` e RPCs `start_inspection`/`conclude_inspection`; `20261202000100_m01_fix_revisao_g03.sql` L166 zera `can_validate` do colaborador]. O colaborador só aparece como responsável de NC.
- **Trava:** US-26 e US-27 (papel colaborador, premissa P3 da etapa 1).

### R3. Serviço aprovado volta (reabre) quando alterado depois da aprovação?
- **Pergunta:** alterar um serviço já aprovado (percentual, datas, reabrir) invalida a aprovação e exige nova FVS?
- Opções: (a) sempre invalida; (b) só se o engenheiro mandar; (c) nunca (nova FVS só por decisão manual).
- **Hoje o sistema faz:** reabrir um serviço concluído que exige inspeção zera o status de qualidade e, ao concluir de novo, volta a "aguardando inspeção" [FATO: `20261206000100_m03_eap_progresso.sql` L654]. Aumentar o planejado acima do executado em serviço concluído exige reabrir antes [FATO: mesma migração, L955]. A configuração `settings.revalidate_on_change` existe (padrão `false`) mas nenhuma regra a lê [FATO: `20261201000200_m01_identidade.sql` L18; busca em `src` e `supabase` sem outro uso].
- **Trava:** US-27 (`cobertura-backlog.md`, item 8 da lista de próximos passos).

### R4. A NC aparece no portal do cliente? Com quais campos?
- **Pergunta:** o cliente vê não conformidades? Se sim, quais campos (título, gravidade, status, fotos, prazo) e só depois de resolvida?
- Opções: (a) nunca; (b) só resumo (título, status, "resolvida"); (c) resumo + fotos antes/depois; (d) por NC, o engenheiro marca.
- **Hoje o sistema faz:** o portal não lê NC. A leitura é só da equipe interna e o cliente "não lê nada daqui" [FATO: `20261211000100_m07a_fvs_nc.sql`, cabeçalho L16; o portal G-02 `20261213000100_g02_portal_cliente.sql` não referencia `nonconformities`]. A coluna `visible_to_client` (padrão `false`) já existe na NC e a tela alerta se NC alta ou crítica fica oculta (dever de informar) [FATO: L186-187].
- **Trava:** US-28 e módulo M7b (fotos na NC); decide o que o portal exibe.

### R5. O PDF e o link compartilhável mostram o nome de todos os clientes da obra?
- **Pergunta:** omitir os nomes, mostrar todos ou deixar o gestor escolher por relatório?
- Opções: (a) omitir; (b) mostrar todos (hoje); (c) gestor escolhe.
- **Hoje o sistema faz:** mostra os nomes de todos os clientes da obra [FATO: PR #21 e `C-03-execucao.md`].
- **Trava:** PR #21 (C-03).

### R6. Rótulos "Etapa validada" e "Obra entregue" no portal
- **Pergunta:** o cliente pode entender "Etapa validada" (selo verde) como aceite formal ou laudo? Qual texto usar?
- Opções: (a) manter; (b) trocar por "Etapa concluída" e "Entrega da obra"; (c) manter e exibir a ressalva também no portal.
- **Hoje o sistema faz:** a ressalva aparece só para quem escreve o aviso; o portal mostra só o rótulo [FATO: comentário do PR #17]. Pergunta também ao advogado (A11).
- **Trava:** PR #17 (G-02) e PR #19 (empilhado sobre ele).

### R7. Campos e obrigatoriedade do RDO completo
- **Pergunta:** quais seções entram no RDO além do efetivo (equipamentos, materiais, visitas, ocorrências, pendências, plano do dia seguinte, fotos) e quais são obrigatórias para fechar?
- **Hoje o sistema faz:** só efetivo (`type = 'workforce'`) e pré-preenchimento do dia anterior [FATO: `cobertura-backlog.md`, US-22 parcial; `C-02-execucao.md`].
- **Trava:** US-22 completo (tamanho G).

### R8. Aviso impresso no PDF do RDO
- **Pergunta:** a frase "O fechamento do RDO no sistema é assinatura eletrônica simples" e o restante do aviso estão corretos para o RT?
- **Hoje o sistema faz:** imprime o aviso do ADR-0006 no PDF; validação do RT e do jurídico pendente [FATO: `docs/delegacao/C-02-pdf.md`, pendências da revisão do PR #12]. Pergunta também ao advogado (A6).
- **Trava:** PR #12 (C-02), uso com dados reais.

### R9. Download de PDF já finalizado em obra cancelada ou arquivada
- **Pergunta:** o PDF finalizado deve continuar baixável depois que a obra é cancelada ou arquivada?
- Opções: (a) sim, sempre (evidência, ADR-0004); (b) só admin; (c) não (hoje).
- **Hoje o sistema faz:** obra cancelada ou arquivada recusa preparar, finalizar e liberar, inclusive baixar PDF já pronto [FATO: `C-02-pdf.md`, pendência M7].
- **Trava:** PR #12 (decisão pode virar ADR; contraria a retenção de 5 anos do ADR-0004 se mantida).

### R10. O engenheiro lê a trilha de ciência do cliente?
- **Resolvido pelo usuário em 12/12/2026:** administrador e engenheiro leem a trilha (sem IP e user-agent); colaborador não. A migração `20261225000100_trilha_ciencia_papeis` aplica a regra no banco.

### R11. Linha do tempo de auditoria por obra (US-21)
- **Pergunta:** quais eventos aparecem e para quais papéis (admin, engenheiro, colaborador)?
- **Hoje o sistema faz:** nada para a equipe; `audit_logs` só é lido na plataforma [HIPÓTESE: `cobertura-backlog.md`, busca por texto].
- **Trava:** US-21 (tamanho M; exige revisão LGPD).

### R12. E-mail: domínio de envio, DNS e e-mail do canal LGPD
- **Pergunta:** qual domínio será usado para envio (ex.: `avisos.<domínio>`), quem administra o DNS e qual e-mail é o canal do titular LGPD?
- **Hoje o sistema faz:** não envia e-mail transacional; nenhum e-mail LGPD é exibido [FATO: `cobertura-backlog.md` US-18 e US-33; ADR-0015 proposto, perguntas 1].
- **Trava:** US-18 (e-mail de nova atualização), US-33, ADR-0015.

### R13. E-mail: um por atualização ou resumo diário? Remetente? Quem recebe o aviso de exportação?
- **Pergunta:** (a) um e-mail por atualização ou resumo diário; (b) remetente: nome do produto ou da construtora; (c) aviso de exportação pronta: só quem pediu ou todos os admins?
- **Hoje o sistema faz:** nenhum e-mail; a tela de exportação mostra o estado e os links [FATO: PR #22]. ADR-0015 recomenda Resend, fila no banco e corpo só com nome da obra [Proposto].
- **Trava:** ADR-0015, US-18, aviso do C-04 (PR #22).

### R14. Empresa suspensa pela plataforma exporta seus dados?
- **Pergunta:** a empresa suspensa pode pedir a exportação (portabilidade, LGPD art. 18)? Perguntar também ao advogado (A13).
- **Hoje o sistema faz:** empresa suspensa não exporta (`app.has_role` a exclui; pgTAP cobre) [FATO: `C-04-execucao.md`].
- **Trava:** PR #22 (C-04).

### R15. Backup externo das fotos antes do go-live
- **Pergunta:** espelhar as fotos no R2 (custo cerca de US$ 0,015 por GB por mês) ou aceitar só o Supabase Storage?
- **Hoje o sistema faz:** o dump semanal cobre só o banco; fotos dependem só do Supabase Storage [FATO: ADR-0008, tabela de riscos; necessidade em [HIPÓTESE]].
- **Trava:** go-live (nada no código hoje).

### R16. Respostas às perguntas bloqueantes da etapa 1
- **Pergunta:** responder as perguntas 3 (RT de execução em todas as obras? RRT/TRT), 6 (quem usa no canteiro, celular, sinal), 2 (modalidade contratual), 7 (fotos por visita, vídeo), 8 (o que o cliente mais pergunta) e 9 (disputa já ocorrida e prova que faltou).
- **Hoje o sistema faz:** segue as premissas P2 a P8 da etapa 1; resposta contrária reabre a etapa afetada [FATO: `docs/planejamento/README.md`, linha 3 e pendência 1].
- **Trava:** nada, só formaliza (reabre etapas se contrariar as premissas).

### R17. PDF/A pode ficar para a fase 2?
- **Pergunta:** confirmar que PDF comum basta no MVP.
- **Hoje o sistema faz:** gera PDF comum, sem PDF/A [FATO: ADR-0006 pendência 1].
- **Trava:** nada, só formaliza.

### R18. Equipamentos e anotações do RDO (US-22, PR #29)
- **Pergunta:** confirme as cinco escolhas abaixo (responda com as letras).
- Opções:
  1. Quantidade 0 de equipamento: (a) permitida, equipamento parado; (b) mínimo 1.
  2. Unidade: (a) só unidades; (b) também horas de uso, em outro recorte.
  3. Lista sugerida de nomes: (a) manter os 6; (b) incluir serra circular, vibrador, martelete e guincho; (c) tirar a lista.
  4. "Pendências": (a) texto livre; (b) renomear para "Pendências e impedimentos" ou "Pendências da obra". E "Plano do dia seguinte" vira "Previsão para o dia seguinte"?
  5. Pré-preenchimento: (a) só da véspera; (b) último RDO fechado dentro de 7 dias (cobre fim de semana e feriado).
- **Hoje o sistema faz:** (a) em todas; campos opcionais; textos revisados pela revisão de engenharia (commit 02c20c2).
- **Trava:** nada no #29; ajustes depois.

### R19. Publicação ao cliente sem conferência do RT
- **Pergunta:** admin ou engenheiro sem "Pode validar serviços" pode publicar ao cliente (avisos, progresso, relatório) sem conferência do RT?
- Opções: (a) pode, a conferência é regra do processo da empresa; (b) exigir aprovação de quem pode validar antes de publicar.
- **Hoje o sistema faz:** (a); o guia do piloto trata a conferência pelo RT como regra do piloto, não como garantia do sistema [FATO: guia #37].
- **Trava:** nada no MVP; muda o fluxo de publicação se (b).

### R20. Colaborador sem celular compatível
- **Pergunta:** no piloto, quem não consegue instalar ou usar o app registra em papel e o RDO é lançado no escritório?
- Opções: (a) sim, papel e lançamento no escritório; (b) aparelho da empresa por equipe; (c) outra.
- **Hoje o sistema faz:** nada específico; o roteiro do piloto sugere (a) e pede registro no feedback [FATO: guia #37].
- **Trava:** roteiro do piloto.

### R21. Medição e FVM fora do piloto
- **Pergunta:** confirma que boletim de medição e FVM (verificação de materiais) ficam fora do piloto?
- **Hoje o sistema faz:** não tem esses recursos; o guia diz que ficam fora do piloto [FATO: guia #37].
- **Trava:** nada, só formaliza a expectativa do cliente piloto.

### R22. Quem encerra a NC resolvida
- **Pergunta:** Depois que a FVS de reinspeção aprovada marca a NC como resolvida, quem passa de "Resolvida" para "Encerrada"?
- Opções: (a) só engenheiro ou admin, com motivo, como hoje; (b) encerramento automático N dias após a resolução, com aviso; (c) a reinspeção aprovada já encerra.
- **Hoje o sistema faz:** a passagem para Encerrada é manual, feita por engenheiro ou admin, com motivo. [FATO: análise I5 do ensaio #31, revisão de engenharia civil]
- **Trava:** nada; a sincronização I5 para em "Resolvida".

### R23. NC que não é de FVS bloqueia a validação?
- **Pergunta:** NC aberta por visita, pelo cliente ou outra origem, no mesmo serviço, impede aprovar a FVS ou validar o serviço?
- Opções: (a) não bloqueia, como hoje; (b) bloqueia até ser resolvida ou encerrada; (c) bloqueia só com gravidade alta ou crítica.
- **Hoje o sistema faz:** só NC de origem FVS bloqueia a aprovação. [FATO: análise I5 do ensaio #31, revisão de engenharia civil]
- **Trava:** regra de aprovação da FVS.

### R24. Reprovação na reinspeção
- **Pergunta:** Quando a FVS de reinspeção é reprovada, o que acontece com a NC que estava aguardando reinspeção?
- Opções: (a) volta para "Em correção" e a nova FVS fica ligada a ela, o que exige ADR porque a NC tem um único `inspection_id`; (b) a NC antiga é encerrada com motivo e nasce uma NC nova; (c) as duas ficam abertas e o RT decide.
- **Hoje o sistema faz:** cria NC nova e a antiga fica "Aguardando reinspeção", órfã. [FATO: análise I5 do ensaio #31, revisão de engenharia civil]
- **Trava:** nada no piloto; gera NC duplicada.

### R25. A aprovação da FVS resolve a NC?
- **Pergunta:** A aprovação da FVS de reinspeção por quem pode validar basta para dar a NC como resolvida, ou a resolução continua sendo decisão separada do engenheiro?
- Opções: (a) basta, como na sincronização I5; (b) a NC fica "Aguardando reinspeção" até o engenheiro resolver.
- **Hoje o sistema faz:** depois do PR I5, a aprovação resolve a NC sozinha, desde que a ação corretiva esteja preenchida e fique registrada na trilha. [FATO: análise I5 do ensaio #31, revisão de engenharia civil]
- **Trava:** se (b), reverter a regra 2 do I5.

### R26. Ação corretiva ao pedir reinspeção
- **Pergunta:** A ação corretiva deve ser obrigatória antes de pedir reinspeção? Foto ou áudio podem substituir o texto?
- Opções: (a) texto curto obrigatório, como no I5; (b) opcional; (c) texto ou foto do serviço corrigido.
- **Hoje o sistema faz:** depois do I5, pedir reinspeção falha se a NC em correção não tiver ação corretiva. [FATO: análise I5 do ensaio #31, revisão de engenharia civil]
- **Trava:** tela do modo campo (pedir a ação no mesmo toque).

### R27. Serviço reaberto com NC aguardando reinspeção
- **Pergunta:** Se o serviço volta a "em execução" enquanto a NC aguarda reinspeção, a NC volta sozinha para "Em correção"?
- Opções: (a) sim, automaticamente; (b) não, o RT decide.
- **Hoje o sistema faz:** nada acontece com a NC. [FATO: análise I5 do ensaio #31, revisão de engenharia civil]
- **Trava:** nada no piloto.

### R28. Percentual do grupo no portal com serviços não publicados
- **Pergunta:** no portal, o percentual de um grupo (etapa) deve considerar os serviços que o cliente não vê (ocultos ou ainda não publicados)?
- Opções: (a) manter a média de todos os serviços ativos, com o aviso "Inclui serviços ainda não publicados"; (b) calcular só sobre os serviços visíveis ao cliente; (c) mostrar os dois, "x% publicado de y% total".
- **Hoje o sistema faz:** (a) desde o #40. O retrato congelado faz a média ponderada de todos os serviços ativos, e o portal filtra depois os nós visíveis. Por isso o serviço não visível entra como 0%, enquanto "1 de 1 concluído" conta só os visíveis [FATO: achado I7 do ensaio #31].
- **Trava:** nada; o aviso evita a leitura errada.

### R29. Análise de causa da NC antes da correção
- **Pergunta:** a análise de causa deve ser obrigatória antes de iniciar a correção, ou pode ser feita em paralelo ou depois? Registrar "análise não registrada" no histórico é aceitável?
- Opções: (a) a correção pode começar e a análise fica pendente, sinalizada para o engenheiro; (b) só o engenheiro libera a correção de NC em "Aberta"; (c) isso só vale para gravidade alta ou crítica.
- **Hoje o sistema faz:** desde o #42, "Iniciar correção" leva a NC de FVS de Aberta para Em análise e depois Em correção. O histórico registra "Análise não registrada: correção iniciada pelo serviço (etapa automática)" [FATO: #42, revisão de engenharia civil de 11/12/2026].
- **Trava:** nada no piloto; muda quem pode iniciar a correção se (b) ou (c).

### R30. Causa provável obrigatória
- **Pergunta:** a causa provável da NC deve ser obrigatória para pedir reinspeção ou para resolver a NC?
- Opções: (a) obrigatória ao pedir reinspeção; (b) obrigatória só para encerrar; (c) opcional, com aviso no relatório quando estiver vazia.
- **Hoje o sistema faz:** exige só a ação corretiva ao pedir reinspeção; a causa provável é opcional [FATO: #42, revisão de engenharia civil de 11/12/2026].
- **Trava:** nada no piloto.

---

## Advogado (LGPD e contratos)

### A1. Cloudflare como suboperador na geração de PDF
- **Pergunta:** a Cloudflare (Browser Rendering) entra como suboperador de processamento efêmero? Basta o DPA e as cláusulas-padrão para a transferência internacional (Resolução CD/ANPD nº 19/2024)?
- **Hoje o sistema faz:** envia à Cloudflare o HTML com nome da obra, autores e textos do RDO e dos adendos (C-02) e dos relatórios (C-03); a renderização real ainda não foi testada, e os segredos não estão configurados [FATO: PR #12, `C-02-pdf.md`, ADR-0006 pendência 1].
- **Trava:** PR #12 e PR #21 em uso com dados reais; ADR-0006 (Aceito, pendência aberta).

### A2. IP e user-agent: quem é controlador e qual a base legal?
- **Pergunta:** a construtora é controladora e o Obra360 operador desses dados? Para `terms_acceptances` o Obra360 é controlador dos seus próprios termos? Qual base legal: art. 7º, V, VI ou IX? É preciso LIA?
- **Hoje o sistema faz:** grava IP e user-agent no aceite de termos, no fechamento do RDO e na ciência do cliente, sem finalidade escrita [FATO: ADR-0014 proposto, contexto, branch `feat/c-03-relatorios-ciencia`; ADR-0014 perguntas 1 e 2].
- **Trava:** PR #21 (ADR-0014 está Proposto); uso com dados reais.

### A3. IP e user-agent: prazo de retenção
- **Pergunta:** 5 anos após a entrega da obra serve para ciência e RDO (art. 618 do Código Civil, prescrição)? Deve ser maior? Qual prazo para `terms_acceptances` depois de encerrar a conta?
- **Hoje o sistema faz:** guarda indefinidamente; só `report_link_failures` apaga em 1 hora [FATO: ADR-0014, perguntas 3 e 4].
- **Trava:** PR #21 (ADR-0014).

- **Também:** revisão LGPD do guia do piloto (#37) pede informar esse prazo ao cliente na ciência.

### A4. Anonimizar em registro imutável; truncar o IP
- **Pergunta:** trocar IP e user-agent por nulo num registro imutável, mantendo hash e trilha, atende à eliminação do art. 16? O titular pode pedir eliminação antes do prazo? Truncar o IP (/24 e /48) é preferível, mesmo perdendo valor de prova?
- **Hoje o sistema faz:** IP completo, sem anonimização; imutabilidade por trigger (ADR-0005) [FATO: ADR-0014 perguntas 5 e 6].
- **Trava:** PR #21 (implementação da rotina de anonimização depende desta resposta).

### A5. Aviso ao titular e hash do endereço de link inválido
- **Pergunta:** o texto `ACK_NOTICE` da ciência basta como informação ao titular, ou precisa de consentimento ou link da política? Guardar por 1 hora o hash do endereço de quem erra o link exige aviso na política?
- **Hoje o sistema faz:** mostra `ACK_NOTICE` no portal; o RDO e os termos não têm aviso equivalente [FATO: ADR-0014 seção 6 e perguntas 7 e 8].
- **Trava:** PR #21.

### A6. Assinatura eletrônica simples: trilha atual basta?
- **Pergunta:** usuário autenticado + carimbo do servidor + hash SHA-256 + IP + user-agent + encadeamento caracterizam assinatura eletrônica simples (Lei 14.063/2020) com valor de prova? O aviso impresso no PDF do RDO está correto?
- **Hoje o sistema faz:** é a trilha descrita; apresentada sempre como assinatura eletrônica simples, nunca qualificada (AGENTS.md §4) [FATO: ADR-0014 pergunta 9; `C-02-pdf.md`].
- **Trava:** PR #12 e PR #21 (texto ao cliente).

### A7. Pedido do titular (art. 18) e canal próprio
- **Pergunta:** o pedido de acesso pode ser atendido pela exportação do admin da construtora, ou o Obra360 precisa de canal próprio?
- **Hoje o sistema faz:** não há canal; a extração de IP e user-agent só por pedido formal, manual, com `service_role` [FATO: ADR-0014 pergunta 10 e seção 5].
- **Trava:** US-33 (canal LGPD e política).

- **Também:** revisão LGPD do guia do piloto (#37): o administrador é quem recebe pedidos de titulares no piloto.

### A8. Exportação sem `phone`, `ip` e `user_agent`
- **Pergunta:** a exportação completa pode omitir telefone do perfil, IP e user-agent do aceite de termos? Os e-mails antigos em `audit_logs` podem sair? Fotos originais com EXIF/GPS saem para o admin?
- **Hoje o sistema faz:** omite `profiles.phone`, IP e user-agent; inclui e-mails antigos de `audit_logs` e originais com EXIF, com aviso na tela [FATO: `C-04-execucao.md`, "Decisões a validar"].
- **Trava:** PR #22 (C-04).

### A9. E-mail transacional: provedor como suboperador e base legal do aviso
- **Pergunta:** o provedor de e-mail (Resend, EUA) entra como suboperador no contrato com os tenants? Bastam DPA e cláusulas-padrão, ou é preciso provedor no Brasil? Base legal do aviso ao cliente: contrato ou consentimento (muda o opt-out)?
- **Hoje o sistema faz:** não envia e-mail [FATO: ADR-0015 Proposto, perguntas 1 e 2 ao advogado].
- **Trava:** US-18 e aviso do C-04 (ADR-0015).

### A10. E-mail: retenção do registro de envio e rodapé
- **Pergunta:** por quanto tempo guardar destinatário, data e estado do envio? O rodapé precisa identificar a construtora como controladora e o Obra360 como operador?
- **Hoje o sistema faz:** nada [FATO: ADR-0015 perguntas 3 e 4].
- **Trava:** ADR-0015.

### A11. Rótulos "Etapa validada" e "Obra entregue"
- **Pergunta:** podem ser lidos pelo cliente como aceite formal ou laudo? Manter, trocar ou exibir a ressalva no portal? (Ver R6.)
- **Hoje o sistema faz:** mantém os rótulos; ressalva só para a equipe [FATO: comentário do PR #17].
- **Trava:** PR #17.

### A12. Termos de uso, política de privacidade e DPA
- **Pergunta:** revisar os termos, a política (incluindo IP/user-agent, finalidade e prazo) e o DPA do operador com os tenants. Confirmar controlador/operador/suboperador.
- **Hoje o sistema faz:** o aceite de termos grava versão e hash do documento; o texto da política não está no repositório [HIPÓTESE: `cobertura-backlog.md`, US-33].
- **Trava:** US-33; `docs/planejamento/README.md` pendência 6; uso comercial com dados reais.

### A13. Portabilidade de empresa suspensa
- **Pergunta:** empresa suspensa pela plataforma mantém direito à exportação (art. 18, V)? Perguntar também ao Renan (R14).
- **Hoje o sistema faz:** bloqueia (ver R14) [FATO: `C-04-execucao.md`].
- **Trava:** PR #22.

### A14. Cache offline no aparelho
- **Pergunta:** cache de leitura por 30 dias e apagado ao sair, fila de fotos e originais com EXIF no aparelho: prazos e avisos adequados?
- **Hoje o sistema faz:** aplica o prazo de 30 dias e a limpeza ao sair, marcados como [RECOMENDAÇÃO, validar com advogado] [FATO: ADR-0003 e ADR-0004].
- **Trava:** nada, só formaliza.

### A15. Busca de marca no INPI
- **Pergunta:** (se o advogado cuidar) fazer a busca de marca antes do domínio `.com.br` definitivo; `APP_NAME` é configuração.
- **Hoje o sistema faz:** nome configurável, sem registro [FATO: ADR-0007 pendências; README pendência 5].
- **Trava:** nada, só formaliza (risco R7).

### A16. Fila offline de outro usuário no mesmo aparelho (pergunta também ao Renan)
- **Pergunta:** quando um usuário sai com pendências e outro entra no mesmo aparelho, o que o sistema deve fazer?
- Opções: (a) manter como está, com o aviso no "Sair"; (b) oferecer "descartar pendências e sair"; (c) cifrar a fila por usuário; (d) bloquear outro login enquanto houver pendências de outro usuário.
- **Hoje o sistema faz:** (a). "Sair" não apaga a fila offline (ADR-0003): o rascunho do RDO do engenheiro fica em claro no IndexedDB do aparelho, e um cliente que entre depois no mesmo aparelho o teria no armazenamento local [FATO: achado da C-01B].
- **Trava:** uso em aparelho compartilhado (Renan decide o produto; o advogado, se (a) é aceitável sob a LGPD).

### A17. Guarda do arquivo exportado (C-04)
- **Pergunta:** quem baixa a exportação (admin) responde pela guarda do arquivo? Que prazo e orientação dar (local restrito, sem WhatsApp, apagar a cópia)?
- **Hoje o sistema faz:** links de 10 min, ZIP removido em 24 h; a tela e o guia orientam guarda restrita e apagar a cópia [FATO: #22 e guia #37].
- **Trava:** texto definitivo do aviso da exportação.

### A18. Base legal da foto original com localização (serviço oculto)
- **Pergunta:** qual a base legal e a finalidade para guardar o original com GPS como prova técnica, e o cliente deve ser informado?
- **Hoje o sistema faz:** guarda o original só em serviço oculto, acesso restrito a admin e engenheiro; o guia do cliente avisa que o original pode existir [FATO: ADR-0004, guia #37].
- **Trava:** texto ao cliente e política de privacidade.

### A19. Aceite definitivo e previsão de entrega no portal
- **Pergunta:** os textos "o aceite definitivo da obra é um ato contratual entre as partes e não é feito por este portal" e "previsão de entrega informada pela empresa; pode mudar" bastam?
- **Hoje o sistema faz:** usa esses textos no guia do cliente; a ciência é assinatura eletrônica simples [FATO: guia #37].
- **Trava:** texto do portal e do guia do cliente.

---

## Fontes consultadas

- ADR-0014 (proposto, commit `2480677`, branch `feat/c-03-relatorios-ciencia`); ADR-0015 (`docs/adr/0015-email-transacional.md`).
- ADRs em `origin/main`: 0003, 0004, 0005, 0006, 0007, 0008 (seções Pendências/Riscos).
- PRs #12, #17, #19, #21, #22 (descrição e comentários).
- Branches: `docs/delegacao/C-02-pdf.md` (`feat/c-02-rdo-pdf`), `C-03-execucao.md` (`feat/c-03-relatorios-ciencia`), `C-04-execucao.md` e `docs/planejamento/cobertura-backlog.md` (`feat/c-04-exportacao`).
- `docs/planejamento/README.md`, `01-premissas-riscos-perguntas.md`, `05-backlog-mvp.md` (`origin/main`).
- Migrações em `origin/main`: `20261211000100_m07a_fvs_nc.sql`, `20261206000100_m03_eap_progresso.sql`, `20261201000200_m01_identidade.sql`, `20261202000100_m01_fix_revisao_g03.sql`, `20261213000100_g02_portal_cliente.sql`.
