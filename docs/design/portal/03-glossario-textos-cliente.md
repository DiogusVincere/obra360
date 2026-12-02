# 03 — Glossário de textos ao cliente e limites normativos

**Data:** 01/12/2026 · **Base:** `AGENTS.md` §4, Prompt mestre §6, §21, §22, §23 e critérios de `.claude/agents/revisor-engenharia-civil.md`.

> **Princípio de linguagem:** o cliente pessoa física quer **clareza e confiança**, não jargão de obra nem juridiquês. Ao mesmo tempo, o portal **nunca** pode prometer conformidade normativa, garantia emitida pela plataforma ou equivalência a laudo técnico / assinatura qualificada.

---

## 1. Tabela de tradução — jargão interno → linguagem do portal

| Termo interno / técnico | Texto exibido ao cliente | Explicação curta (ajuda / tooltip no portal) |
|---|---|---|
| `EAP` / `wbs_nodes` | **Etapas da obra** | Organização da obra em grandes fases (como estrutura e instalações) e seus serviços. |
| `progress_snapshots (published)` | **Avanço publicado** | Percentual calculado pelo responsável pela obra e publicado em `dd/mm/aaaa`. |
| `op_status = not_started` | **Não iniciado** | Serviço previsto no plano da obra, ainda sem início de execução. |
| `op_status = in_progress` | **Em execução** | Serviço em andamento no canteiro. |
| `op_status = finished` (sem inspeção) | **Concluído** | Execução do serviço finalizada conforme registro da equipe técnica. |
| `op_status = finished` + `quality_status = awaiting_inspection` | **Aguardando conferência** | Execução finalizada; aguardando vistoria técnica do engenheiro responsável. |
| `op_status = finished` + `quality_status = approved` (FVS aprovada) | **Validado pelo engenheiro** | Serviço conferido e aprovado internamente pelo responsável técnico da obra. *(Não é laudo nem certificado normativo.)* |
| `quality_status = rejected` / `in_correction` / `awaiting_reinspection` | **Em correção** | A equipe identificou um ponto a corrigir antes da nova conferência pelo engenheiro. |
| `op_status = suspended` | **Pausado** | Execução temporariamente interrompida (ex.: aguardando definição ou fornecedor). |
| `is_hidden_work = true` | **Serviço oculto** | Etapa que ficará dentro das paredes, pisos ou estrutura (como ferragens, tubulações e impermeabilização). As fotos ficam guardadas para manutenção futura. |
| `FVS` (Ficha de Verificação de Serviço) | **Conferência técnica** *(ou oculto se interno)* | Lista de verificação definida e preenchida pelo profissional responsável pela obra. |
| `NC` (Não conformidade, quando visível) | **Em correção** *(termo único para serviço ou pendência; não usar "Em ajuste", "Em ajuste técnico" nem "Pendência em correção")* | Item identificado durante o acompanhamento que está em tratamento pela equipe técnica. |
| `RDO` (Relatório Diário de Obra) | **Diário de obra** *(nunca "Livro de Ordem")* | Registro diário das atividades e condições da obra mantido pela equipe técnica. |
| `ART / RRT / TRT` | **Registro de responsabilidade técnica (ART/RRT/TRT)** | Documento emitido pelo profissional no conselho de classe (CREA, CAU ou CFT). O portal exibe apenas a cópia para consulta. |
| `customer_acknowledgments` *(entra no brief C-03)* | **Confirmação de leitura (ciência)** | Registra que você visualizou esta atualização ou relatório. **Não é aprovação técnica nem aceite da obra.** |
| obra entregue (`handover_date`) | **Obra entregue em dd/mm/aaaa — histórico disponível para consulta** | Acesso somente leitura ao histórico e às fotos de serviços ocultos por no mínimo 5 anos após a entrega (prompt mestre §22.7). **Não é prazo de garantia.** |
| `warranty_until` *(somente se existir)* | **Prazo de garantia informado pela empresa: dd/mm/aaaa** | Prazo definido pela empresa executora, em linha separada do histórico. Sem o campo, nenhuma menção a garantia. A garantia é da empresa, não da plataforma. |
| link compartilhado inválido | **Este link não está disponível** | Mensagem única para expirado, revogado e inexistente; não revela obra, empresa nem motivo (§22.8). |
| publicação do snapshot | **Publicado pelo engenheiro em dd/mm/aaaa** | Evitar "publicação oficial". |
| contagem de serviços validados | **Serviços conferidos pelo engenheiro** | Evitar "Validação técnica (separada da execução)" como título de cartão. |

---

## 2. Separação obrigatória dos quatro conceitos (`revisor-engenharia-civil`)

O portal nunca pode fundir estes quatro estados em um único rótulo ambíguo:

| Conceito | Quem realiza | O que significa no portal |
|---|---|---|
| **1. Execução física** | Equipe de campo / engenheiro | Quanto do serviço foi fisicamente executado (`Avanço físico publicado`). 100% executado ≠ validado. |
| **2. Validação técnica** | Profissional habilitado com `can_validate` | Conferência técnica interna do serviço pelo RT (`Validado pelo engenheiro`). |
| **3. Ciência do cliente** *(brief C-03)* | Cliente autenticado | Confirmação de leitura de atualização/relatório (assinatura eletrônica simples — Lei 14.063/2020). |
| **4. Aceite definitivo da obra** | Cliente + construtora/RT fora da plataforma (ou fase futura) | Ato contratual formal de recebimento do imóvel. **O portal do MVP não realiza aceite definitivo.** |

---

## 3. O que o sistema faz × O que continua com o profissional habilitado (AGENTS.md §4)

Texto obrigatório de transparência acessível no rodapé/seção "Sobre este portal":

| O que este portal faz | O que continua sob responsabilidade do profissional habilitado |
|---|---|
| Organiza e exibe o avanço, as fotos selecionadas, as atualizações e os documentos publicados pela empresa/engenheiro responsável. | Execução, fiscalização presencial, critérios técnicos, atendimento a projetos e normas aplicáveis (ABNT/legislação). |
| Preserva a data de envio e a integridade digital das fotos e registros publicados para consulta futura (inclusive serviços ocultos). | Emissão, manutenção e baixa de ART/RRT/TRT nos conselhos (CREA, CAU, CFT), laudos técnicos e garantias contratuais/legais da obra. |
| Disponibiliza o registro de ciência (fase 0.1b) como assinatura eletrônica simples com data e hora do servidor. | Contratos, aditivos, aceite definitivo da obra e eventuais assinaturas digitais qualificadas exigidas por lei ou banco. |

---

## 4. Redação proibida × Redação recomendada

| Evitar (risco jurídico/técnico) | Usar no portal | Motivo |
|---|---|---|
| ❌ *"Serviço conforme NBR XXXX / 100% dentro das normas"* | ✅ *"Validado pelo engenheiro responsável em dd/mm/aaaa"* | O sistema não audita nem certifica conformidade com normas ABNT (AGENTS.md §4). |
| ❌ *"Garantia certificada pelo Obra360"* | ✅ *"Obra entregue em dd/mm/aaaa — histórico disponível para consulta"* e, só se a empresa informar, *"Prazo de garantia informado pela empresa: dd/mm/aaaa"* | A garantia é legal/contratual do executor/construtor, não da plataforma. |
| ❌ *"Livro de Ordem da obra"* | ✅ *"Diário de obra"* | Livro de Ordem do Confea foi revogado como exigência nacional (Res. Confea 1.140/2023; AGENTS.md §4). |
| ❌ *"Assine para aprovar a etapa / dar aceite"* | ✅ *"Confirmar leitura (ciência) — indica que você viu este conteúdo; não é aprovação técnica nem aceite da obra."* | Separa ciência (assinatura simples) de aprovação técnica e aceite definitivo (US-31). |
| ❌ *"Progresso em tempo real da obra"* | ✅ *"Avanço publicado em dd/mm/aaaa"* | O portal exibe apenas o último snapshot publicado (`published = true`), nunca dados ao vivo de campo. |
| ❌ *"Acesso negado à obra #123"* | ✅ *"Obra não encontrada"* | Evita enumerar ou confirmar a existência de obras de outros clientes (US-19). |
| ❌ *"Obra360" fixo no texto do cliente* | ✅ Variável configurável `APP_NAME` + foco no nome da empresa da obra | Mitiga risco de marca (§3 / AGENTS.md §6) e valoriza a marca do engenheiro. |

---

## 5. Microcopy pronta para implementação (Fase B)

- **Saudação inicial:** `Olá, {primeiroNome}. Acompanhe o andamento publicado das suas obras.`
- **Aviso do cartão de progresso:** `Os percentuais exibidos refletem a última publicação feita pelo responsável técnico em {dataPublicacao}.`
- **Banner do filtro "Serviços ocultos":** `Aqui estão reunidas as fotos de etapas que ficam dentro da estrutura, paredes ou pisos (como fundações, ferragens, tubulações e impermeabilização). Esse registro ajuda você em futuras reformas e manutenções.`
- **Aviso de foto no lightbox:** `Por privacidade, as fotos exibidas e baixadas neste portal não contêm dados de localização (GPS).`
- **Aviso na seção de ART/RRT/TRT:** `O sistema apenas organiza a cópia do documento para sua consulta. A emissão e a baixa são feitas pelo profissional no respectivo conselho (CREA, CAU ou CFT).`
- **Tela neutra de obra não vinculada / inexistente:** `Obra não encontrada. Ela pode ter sido removida ou não estar vinculada à sua conta.` + botão `Voltar para minhas obras`.
- **Link compartilhado inválido (expirado, revogado ou inexistente):** `Este link não está disponível. Ele pode ter expirado, ter sido desativado ou não existir. Se você precisa acessar este conteúdo, peça um novo link ao responsável pela obra.`
- **Link mágico / convite inválido:** `Este link de acesso expirou, já foi utilizado ou foi revogado. Solicite um novo link abaixo ou fale com o responsável pela obra.`

---

## 6. Autoavaliação contra critérios do subagente `revisor-engenharia-civil`

| Critério (`.claude/agents/revisor-engenharia-civil.md`) | Situação neste documento |
|---|---|
| 1. Termos corretos (EAP, FVS, RDO, ART/RRT/TRT, serviço oculto); RDO nunca chamado de "Livro de Ordem" | Atendido — ver Seções 1 e 4. |
| 2. Nenhum requisito normativo inventado; nenhuma transcrição de ABNT | Atendido — nenhuma norma transcrita; apenas menção genérica ao papel do profissional. |
| 3. Declara o que o sistema faz vs. responsabilidade do profissional habilitado | Atendido — tabela explícita na Seção 3 e rodapé do protótipo. |
| 4. Separação entre execução física, aprovação técnica, ciência e aceite definitivo | Atendido — Seção 2 e cartões separados no resumo da obra. |
| 5. Regras de progresso coerentes (sem misturar indicadores) | Atendido — avanço físico publicado separado de serviços validados pelo engenheiro. |
| 6. Linguagem simples ao cliente sem prometer garantia/conformidade | Atendido — Seções 1, 4 e 5. |

> **Nota [RECOMENDAÇÃO]:** submeter este documento e o protótipo à revisão formal do subagente `revisor-engenharia-civil` antes de aprovar a Fase A (critério de pronto do brief G-02).

## Pendências

- Revisão formal pelo subagente `revisor-engenharia-civil` e aprovação pelo dono do projeto.
- Validação dos termos com o dono do projeto (pergunta 8 da etapa 1: o que os clientes mais perguntam hoje no WhatsApp).

## Próximo passo

Consolidar o orçamento de desempenho em [04-orcamento-desempenho.md](04-orcamento-desempenho.md) e refletir todas estas microcopies no protótipo `prototypes/portal/`.
