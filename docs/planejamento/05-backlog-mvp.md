# Etapa 5 — Backlog do MVP

**Estado:** Aprovado (01/12/2026) · **Data:** 01/12/2026 · Fatias conforme etapa 2. Ordem = prioridade dentro da fatia.
Papéis: **Admin**, **Eng** (engenheiro/RT), **Col** (colaborador), **Cli** (cliente).

## Máquinas de estado (referência para critérios)

**Serviço — status operacional**
| De → Para | Papel | Obrigatório |
|---|---|---|
| not_started → in_progress | Eng, Col(c/ permissão) | — |
| in_progress → finished | Eng, Col(c/ permissão) | percent = 100 (ajuste automático registrado) |
| qualquer ativo → suspended / cancelled / not_applicable | Eng | justificativa |
| suspended → in_progress | Eng | — |
| finished → in_progress | Eng | justificativa (reabertura) |
| cancelled / not_applicable → not_started (ou in_progress, se já houver execução) | Eng | justificativa (desfazer; **[FATO] decidido em 02/12/2026**) |

**Serviço — status de qualidade** (só se `requires_inspection`)
| De → Para | Gatilho | Obrigatório |
|---|---|---|
| not_applicable → awaiting_inspection | op_status vira finished, ou "enviar para inspeção" | — |
| awaiting_inspection → approved / rejected | FVS concluída por usuário com `can_validate` | rejeição: justificativa; foto preferencial |
| rejected → in_correction | Eng/Col | — |
| in_correction → awaiting_reinspection | Eng/Col | — |
| awaiting_reinspection → approved / rejected | nova FVS (attempt+1) | idem |
| approved → awaiting_inspection | alteração relevante pós-aprovação, se `settings.revalidate_on_change` | motivo |

**Não conformidade:** open → analysis → correcting → awaiting_reinspection → resolved → closed (Eng fecha).
**RDO:** draft → closed (Eng, online). Pós-fechamento: só adendo.

---

## Fatia 0.1a — Acompanhar e mostrar

### E1. Acesso e empresa
**US-01** Como Admin, quero criar a conta da empresa e aceitar termos, para começar a usar.
- Dado um primeiro acesso, Quando confirmo e-mail e preencho dados da empresa, Então a organização é criada e sou Admin.
- Dado termos na versão N, Quando aceito, Então fica registrado versão, hash, hora do servidor, IP e user-agent.

**US-02** Como Admin, quero convidar usuários com papel definido.
- Dado um convite enviado, Quando o link é aberto após a expiração ou pela 2ª vez, Então o acesso é negado com mensagem clara.
- Dado um convite revogado, Quando aberto, Então é negado.
- Dado 10 convites em 1 hora pelo mesmo admin, Quando tento o 11º, Então sou bloqueado temporariamente (rate limit).

**US-03** Como Admin, quero conceder `can_validate` só a quem tem registro profissional informado.
- Dado um perfil sem conselho/número, Quando tento conceder validação, Então o sistema alerta (não bloqueia) e registra na auditoria.

### E2. Clientes
**US-04** Como Eng, quero cadastrar clientes PF/PJ com CPF/CNPJ opcional.
- Dado um CPF informado, Quando a lista é exibida, Então aparece mascarado (`***.456.789-**`).
- Dado um cliente com obras, Quando arquivo, Então some das listas ativas e o histórico continua acessível.

**US-05** Como Eng, quero convidar o cliente ao portal e revogar acesso.
- Dado acesso revogado, Quando o cliente tenta entrar, Então não vê nenhuma obra, imediatamente.

### E3. Obras e responsabilidade técnica
**US-06** Como Eng, quero cadastrar obra com tipo, modalidade, financiamento, endereço, alvará, CNO e datas.
- Dado modalidade "empreitada global", Quando a obra é criada, Então custos ficam ocultos ao cliente por padrão.
- Dado obra com histórico, Quando tento excluir, Então só posso arquivar.

**US-07** Como Eng, quero registrar ART/RRT/TRT com PDF anexo.
- Dado obra "Em andamento" sem responsabilidade de execução ativa, Quando abro o painel, Então vejo o alerta "Sem ART/RRT de execução".
- Dado obra concluída com ART ativa, Quando abro a obra, Então vejo lembrete de solicitar a baixa.
- A tela informa: "O sistema registra; a emissão e baixa são feitas no conselho".

**US-08** Como Eng, quero alertas de alvará vencido ou a vencer em 30 dias (indicador derivado).

### E4. EAP e serviços
**US-09** Como Eng, quero criar a EAP a partir do template residencial e editá-la.
- Dado o template DEMONSTRATIVO, Quando aplico à obra, Então a árvore é copiada e alterações não afetam o template.
- Dado um grupo, Quando tento lançar % nele, Então não é permitido (só serviços).
- Dado um serviço, Quando tento criar filho, Então o sistema oferece convertê-lo em grupo (somente se sem execução registrada).

**US-10** Como Eng, quero reordenar, renomear, duplicar e inativar nós; e definir pesos.
- Dado mudança de peso, Quando salvo, Então `weight_changes` registra antes/depois/motivo e o progresso é recalculado.
- A UI mostra a participação normalizada de cada irmão (%).

**US-11** Como Eng, quero salvar uma EAP como template da empresa.

### E5. Progresso
**US-12** Como Col/Eng, quero atualizar % ou quantidade do serviço em até 3 toques no modo campo, inclusive offline.
- Dado sem sinal, Quando atualizo para 60%, Então vejo "salvo no aparelho" e, ao voltar o sinal, "enviado".
- Dado redução de 60% para 40%, Quando salvo sem justificativa, Então é bloqueado.

**US-13** Como Eng, quero ver progresso físico e percentual validado da obra e de cada grupo, separados.
- Dado o exemplo do prompt §16.3 (pesos 20/25/15/10/10/20), Quando calculado, Então a obra mostra 44%.
- Dado serviço N/A, Quando calculado, Então sai do denominador e a mudança fica no histórico.

**US-14** Como sistema, quero gerar snapshot semanal de progresso (domingo 23h America/Sao_Paulo).

### E6. Fotos
**US-15** Como Col/Eng, quero fotografar e vincular a um serviço em até 3 toques, offline.
- Dado modo avião, Quando tiro 20 fotos e fecho o app, Então ao reabrir as 20 estão na fila; com sinal, todas sobem.
- Dado envio interrompido, Quando o sinal volta, Então retoma sem duplicar (mesmo `id`).
- Dado foto enviada, Então `sha256_original`, hora de captura e hora do servidor estão registrados.

**US-16** Como Eng, quero marcar foto como "serviço oculto" e informar local (pavimento/cômodo/elemento).
- Dado foto de serviço oculto, Então o original é preservado com acesso restrito.

**US-17** Como Eng, quero escolher quais fotos ficam visíveis ao cliente.
- Dado foto visível, Quando o cliente baixa, Então ela não contém GPS no EXIF.

### E7. Linha do tempo e portal (leitura)
**US-18** Como Eng, quero publicar uma atualização ao cliente (título, texto, fotos, serviço).
- Dado rascunho, Quando não publicado, Então o cliente não vê.
- E-mail "nova atualização" enviado aos clientes vinculados, sem dados pessoais no corpo além do nome da obra.

**US-19** Como Cli, quero ver minhas obras com capa, progresso publicado, situação, previsão e últimas atualizações.
- Dado cliente da obra A, Quando tenta abrir URL da obra B, Então recebe "não encontrado" (sem revelar existência).

**US-20** Como Cli, quero navegar etapas e galeria em linguagem simples, com filtro "serviços ocultos".

**US-21** Como Admin, quero ver a linha do tempo interna (auditoria) por obra.

---

## Fatia 0.1b — Provar

### E8. RDO
**US-22** Como Col, quero preencher o rascunho do RDO offline (clima por turno, praticável, efetivo, equipamentos, serviços da EAP, materiais, visitas, ocorrências, pendências, plano do dia seguinte, fotos).
- Dado RDO de ontem, Quando crio o de hoje, Então efetivo e equipamentos vêm pré-preenchidos para confirmar.

**US-23** Como Eng, quero fechar o RDO (online).
- Dado RDO fechado, Quando qualquer usuário tenta editar, Então é bloqueado (banco) e oferecido "adicionar adendo".
- Dado fechamento, Então hash e hora do servidor ficam registrados e visíveis no PDF.

**US-24** Como Eng, quero exportar RDOs de um período em PDF.

### E9. FVS e qualidade
**US-25** Como Eng, quero criar modelos de FVS com itens, exigência de foto e versão.
- Dado modelo publicado v1 usado numa inspeção, Quando edito, Então nasce v2 e a inspeção antiga continua mostrando v1.
- Modelos-exemplo exibem selo "Sugestão — validar com o RT".

**US-26** Como Eng com `can_validate`, quero inspecionar um serviço com a FVS e aprovar/reprovar.
- Dado item N/A sem justificativa, Quando concluo, Então é bloqueado.
- Dado item que exige foto sem foto, Quando concluo, Então é bloqueado.
- Dado reprovação, Então nasce NC vinculada (sugerida, editável) e status de qualidade = rejected.
- Dado reinspeção, Então nova FVS com attempt+1; a anterior permanece intacta.
- Dado serviço oculto sem foto, Quando aprovo, Então é bloqueado (se `settings.require_photo_hidden_work`).

**US-27** Como Col, quero enviar um serviço finalizado para inspeção.

### E10. Não conformidades
**US-28** Como Eng, quero registrar e acompanhar NC (gravidade, responsável, prazo, fotos antes/depois, ação corretiva).
- Dado NC de gravidade alta ou crítica marcada como oculta ao cliente, Quando salvo, Então o sistema alerta sobre dever de informar.

### E11. Ciência e relatórios
**US-29** Como Eng, quero gerar relatório de andamento semanal/mensal e fotográfico em PDF.
- Dado geração, Então `report_snapshots` guarda dados, hash do PDF e identificador único impresso no rodapé.

**US-30** Como Eng, quero compartilhar o relatório por link com validade, para enviar por WhatsApp.
- Dado link expirado ou revogado, Quando aberto, Então é negado.
- A URL não contém nome, CPF nem e-mail.

**US-31** Como Cli, quero registrar ciência de uma atualização ou relatório.
- A tela diz: "Ciência indica que você viu este conteúdo. Não é aprovação técnica nem aceite da obra."
- Dado ciência, Então ficam usuário, hora do servidor, IP, user-agent, hash e versão; registro imutável.

### E12. Dados e conformidade
**US-32** Como Admin, quero exportar todos os dados da empresa (ZIP com JSON/CSV + arquivos) por link assinado temporário.
**US-33** Como titular de dados, quero um canal de contato para solicitações LGPD (e-mail exibido na política de privacidade).

---

## Requisitos transversais (aceite de toda história)
- RLS + teste pgTAP para cada tabela tocada.
- pt-BR, BRL, dd/mm/aaaa; hora exibida em America/Sao_Paulo.
- Auditoria automática; nenhuma exclusão física de evidência.

## Pendências
- Estimativa por história (após aprovação do escopo).
- Regra do percentual validado (etapa 3, pendência).

## Próximo passo
Etapa 6 — plano de testes.
