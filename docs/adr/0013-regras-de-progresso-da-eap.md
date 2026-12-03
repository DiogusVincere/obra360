# ADR-0013 — Regras de cálculo e de alteração do progresso da EAP

**Status:** Aceito (02/12/2026) · **Data:** 02/12/2026

## Contexto

O módulo 3 calcula o progresso físico e o validado da obra a partir da EAP (ADR-0002). As regras estavam espalhadas entre o modelo de domínio (§3), o backlog e a migração `20261206000100_m03_eap_progresso.sql`. Algumas regras foram decididas durante a implementação: validado tudo ou nada, peso zero, desfazer N/A e cancelado. A revisão do PR #2 apontou que essas decisões não tinham registro próprio.

O percentual aparece ao cliente e pode embasar medição e relatório. Mudar uma regra sem registro altera números já mostrados.

## Decisão

**Cálculo.** A fonte da verdade é uma única função SQL, `app.compute_wbs_progress`. Ela é lida pela tela interna (`get_project_progress`) e pelas fotografias (`app.snapshot_project`). O frontend só exibe o resultado e não recalcula.

1. **Serviço.** O físico vem do percentual informado ou de `executado ÷ planejado`, com limite de 100%, quando a medição é por quantidade.
2. **Validado.** É tudo ou nada: o serviço conta 100% se estiver concluído e 0% em qualquer outro caso. Concluído = `op_status = finished` ∧ (sem inspeção exigida ∨ `quality_status = approved`) **[FATO] decidido em 02/12/2026**. Não há validado parcial.
3. **Grupo e obra.** O valor é a média ponderada dos filhos que contam: Σ(peso × progresso) ÷ Σ(peso). Os pesos são relativos entre irmãos e não precisam somar 100. Assim o pai não duplica o peso dos filhos.
4. **Ficam fora do cálculo:** itens inativos, serviços cancelados, serviços "não se aplica" e grupos sem nenhum filho que conte, que ficam com progresso nulo e não zero. A participação exibida entre irmãos segue a mesma regra.
5. **Peso zero.** Se todos os irmãos que contam têm peso 0, o nível usa média simples e é sinalizado como "pesos não definidos" (`weights_defaulted`) **[FATO] decidido em 02/12/2026**.
6. **Medição por marcos.** O enum `milestones` fica reservado e não é oferecido na tela, porque não há cálculo próprio para marcos no MVP.

**Alteração.** Toda mudança que afeta o cálculo passa por RPC, deixa histórico append-only e exige motivo quando reduz ou corrige:

- **Lançamento de progresso** (`progress_entries`): reduzir exige justificativa. O lançamento é idempotente por `client_entry_id`. A origem `admin` é só de admin e engenheiro. O primeiro avanço maior que zero inicia o serviço.
- **Status operacional:** segue a máquina de estados do backlog (05). Concluir um serviço por quantidade exige que o executado alcance o planejado. Reabrir um serviço que exige inspeção invalida a aprovação anterior.
- **Desfazer N/A ou cancelado:** o serviço volta para "não iniciado", ou para "em andamento" se já houver execução. Só admin e engenheiro desfazem, sempre com justificativa **[FATO] decidido em 02/12/2026**.
- **Peso** (`weight_changes`), **quantidade planejada** e **exigência de inspeção** (`status_history`): mudam com motivo. Depois de registrada execução, só por RPC. Em serviço concluído, o planejado não pode subir acima do executado sem reabrir o serviço antes.
- **Obra arquivada ou cancelada:** não recebe escrita. A checagem trava a linha da obra para não competir com o arquivamento.

**Leitura do cliente.** O cliente vê só a última fotografia publicada. Nela, entram apenas os itens que estavam visíveis, ativos e fora de cancelado ou N/A na fotografia e que continuam visíveis e ativos hoje: desmarcar a visibilidade retira o item na hora. Hierarquia e ordem são as da fotografia. O sistema tira uma fotografia por semana (domingo, 23h, horário de Brasília) e manualmente quando pedido. A publicação é decidida por uma pessoa, e uma fotografia mais antiga não é publicada por cima de uma mais nova.

## O que o sistema faz e o que continua com o profissional

O sistema calcula e registra o percentual com regras fixas e rastreáveis. Os pesos, o planejado e a decisão de concluir, cancelar ou aplicar N/A continuam com o engenheiro. O percentual não substitui boletim de medição contratual nem laudo. A aprovação da inspeção vem da FVS (módulo de inspeção), feita por usuário com `can_validate`.

## Alternativas consideradas

- **Validado proporcional ao percentual executado:** recusado. Misturaria "executado" com "aceito" e permitiria um validado alto sem nenhuma inspeção concluída.
- **Pesos que somam 100 em cada nível:** recusado. Obriga a reequilibrar todos os irmãos a cada inclusão. Pesos relativos dão o mesmo resultado sem essa manutenção.
- **Peso zero tratado como "não conta":** recusado. Uma EAP recém-criada, ainda sem pesos, mostraria progresso nulo. A média simples sinalizada é mais útil e fica explícita.
- **Cálculo no frontend:** recusado (ADR-0002). Duas implementações divergiriam. O offline (módulo 4) mostrará estimativa marcada como provisória.
- **Cliente vendo o cálculo ao vivo:** recusado. Números em revisão chegariam ao cliente. A fotografia publicada dá controle e trilha.

## Consequências

- Os números são reproduzíveis: a mesma árvore sempre dá o mesmo resultado, e as fotografias guardam o que foi mostrado.
- Mudar qualquer regra acima exige um novo ADR e uma nova migração. As fotografias antigas continuam com o cálculo da época.
- Serviço que exige inspeção fica com validado 0 até o módulo de FVS registrar a aprovação.
- Pendências: indicador "pesos não revisados"; decidir se o total exibido ao cliente é a obra toda ou só os itens visíveis; fotografia automática na conclusão da obra; regra de conflito para lançamentos offline fora de ordem (módulo 4).

## Custo

Sem custo de infraestrutura novo. O cálculo roda no Postgres existente e percorre a EAP uma vez por consulta, o que é suficiente para o tamanho de EAP de obra do MVP (centenas de nós). A rotina semanal usa pg_cron, incluído no Supabase (conferir na data). Sem pg_cron, a implantação precisa agendar a rotina por fora.
