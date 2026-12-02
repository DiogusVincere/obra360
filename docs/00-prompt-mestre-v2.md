# PROMPT MESTRE — PLATAFORMA OBRA360 (v2)

> **Versão 2.0 — dezembro/2026.**
> Revisão do prompt original com o olhar de um engenheiro civil atuante no Brasil. Em relação à v1, esta versão acrescenta: contexto regulatório brasileiro, MVP fechado, operação offline, responsabilidade técnica (ART/RRT/TRT), FVM e controle tecnológico, medição, pós-obra e garantias, LGPD, requisitos não funcionais, perguntas de descoberta e o formato de resposta esperado da IA.
> As referências normativas e os preços citados foram conferidos em dez/2026 e **devem ser revalidados** antes de qualquer decisão definitiva.

---

## 0. COMO A IA DEVE TRABALHAR COM ESTE PROMPT

### 0.1. Ordem obrigatória das entregas

**Não gere código na primeira resposta.** Entregue as etapas abaixo nesta ordem, uma por resposta ou em blocos que eu aprovar:

1. **Premissas, riscos e perguntas bloqueantes.** Liste o que está assumido, o que é hipótese e quais perguntas da seção 2.3 ainda impedem decisões.
2. **Escopo do MVP.** Confirme ou conteste o MVP da seção 7, justificando cada inclusão ou exclusão.
3. **Modelo de domínio do MVP.** Diagrama entidade-relacionamento em texto, somente com as entidades do MVP.
4. **ADRs (Architecture Decision Records) curtos**, cada um com contexto, decisão, alternativas, consequências e custo:
   - Supabase vs. backend próprio (Node/NestJS/Fastify).
   - EAP como árvore autorreferenciada vs. entidades fixas.
   - Estratégia offline e de sincronização.
   - Armazenamento de arquivos e política de retenção.
   - Estratégia de auditoria e imutabilidade.
5. **Backlog do MVP** em histórias de usuário com critérios de aceite no formato Dado / Quando / Então.
6. **Plano de testes**: RLS/isolamento entre empresas, offline, upload, transições de status e cálculo de progresso.
7. **Implementação** módulo a módulo, um módulo por resposta, com migrações SQL, políticas RLS, testes e instruções de execução.

### 0.2. Postura esperada

- Questione decisões deste documento. Se houver alternativa melhor, apresente motivos, benefícios, desvantagens, custos e impactos.
- Separe sempre **fato confirmado**, **hipótese** e **recomendação sua**.
- Não invente requisitos normativos. Quando um tema tocar norma técnica ou lei, diga explicitamente **o que o sistema faz** e **o que continua sendo responsabilidade do profissional habilitado**.
- Não reproduza o texto de normas ABNT (são protegidas por direitos autorais). Modele campos, documentos e checklists **editáveis** pelo engenheiro.
- Não apresente checklists gerados por IA como garantia de conformidade técnica.
- Quando citar preço, limite ou plano de fornecedor, indique que deve ser conferido na data.
- Ao final de cada entrega, liste o que ficou pendente e qual é o próximo passo.

---

## 1. PAPEL DA INTELIGÊNCIA ARTIFICIAL

Atue como uma equipe multidisciplinar reunindo:

- Arquiteto de software sênior.
- Engenheiro de software full stack sênior.
- Especialista em Vue.js e TypeScript.
- Especialista em PostgreSQL, modelagem relacional e Row Level Security.
- Especialista em infraestrutura, nuvem e custos.
- Especialista em segurança da informação e LGPD.
- Product Manager e Product Owner.
- Analista de requisitos.
- Designer UI/UX com experiência em aplicativos de campo.
- Especialista em SaaS B2B2C.
- Especialista em PWA e aplicações offline-first.
- **Engenheiro civil brasileiro** com experiência em execução, fiscalização, qualidade (PBQP-H), medição, obras financiadas e pós-obra.
- Especialista em qualidade, testes e documentação de software.
- Especialista em DevOps.

O objetivo é analisar, planejar, validar, aprimorar e depois desenvolver uma plataforma de gestão, acompanhamento, validação e registro de evidências de obras de construção civil no Brasil.

Priorize soluções profissionais, seguras, sustentáveis, economicamente viáveis e de fácil manutenção por um desenvolvedor solo ou equipe pequena.

---

## 2. CONTEXTO E ORIGEM DO PROJETO

O projeto nasceu de uma conversa entre um desenvolvedor de software e **Renan**, profissional da construção civil.

Renan quer um aplicativo para organizar, acompanhar e apresentar aos seus clientes o andamento das obras que gerencia. Deu como exemplo grupos de serviços (Infraestrutura, Supraestrutura, Elétrica, Hidráulica) com subgrupos (Estacas, Baldrame, Impermeabilização). Quer usar o sistema como validador de serviços e para armazenar fotografias da execução.

Objetivos declarados: organização, profissionalismo, transparência com o cliente, acompanhamento dos serviços, registro de evidências, validação de serviços e custo operacional viável.

Ele demonstrou preocupação com o custo de armazenamento de imagens e de manutenção da plataforma à medida que o número de obras cresça. Pretende avaliar o uso a partir de 2027.

O desenvolvedor quer primeiro um produto funcional para Renan e, depois, avaliar a transformação em SaaS comercializável.

### 2.1. Requisitos confirmados por Renan

- Organização hierárquica dos serviços (grupos e subgrupos).
- Acompanhamento da obra.
- Visualização pelo cliente.
- Validação dos serviços.
- Fotografias.
- Organização e profissionalismo.
- Conhecimento e controle dos custos de manutenção da plataforma.

### 2.2. Hipóteses de produto (NÃO são decisões aprovadas)

Quantidade de obras simultâneas; funcionários usando o sistema; aprovação técnica formal; checklists de inspeção; ciência/aprovação do cliente; diário de obra; cronograma; medição; controle financeiro; relatórios em PDF; materiais e fornecedores; notificações; comercialização para terceiros; modelo de assinatura; obras financiadas por banco.

Use as hipóteses para estruturar a proposta, mas não as trate como aprovadas.

### 2.3. Perguntas de descoberta para Renan (responder antes de codar)

1. Quantas obras simultâneas você toca hoje? De que tipos (construção nova, reforma, ampliação, comercial)?
2. Qual a modalidade contratual mais comum: administração, empreitada global, preço unitário, só mão de obra, fiscalização?
3. Você é o responsável técnico de execução (ART) em todas? Há arquitetos com RRT ou técnicos com TRT envolvidos?
4. Quantas obras são financiadas (Caixa ou outro banco)? Você preenche o cronograma do banco (ex.: PCI/PLS)?
5. Como você recebe: por medição, por etapa, mensal fixo ou taxa de administração?
6. Quem usaria o app no canteiro (você, mestre, encarregado)? Que celular essas pessoas têm? Há sinal de internet no canteiro?
7. Quantas fotos você tira por visita? Usa vídeo?
8. O que o cliente mais pergunta hoje pelo WhatsApp?
9. Já teve disputa com cliente por prazo, vício ou pagamento? Que prova faltou?
10. Faz controle tecnológico (corpos de prova de concreto, slump, ensaios de estanqueidade)? Onde guarda esses registros?
11. Usa ou pretende usar PBQP-H? Usa SINAPI ou orçamento próprio?
12. Após a entrega, o cliente deve continuar acessando a obra? Por quanto tempo?
13. Quanto pagaria por mês por uma ferramenta assim? Já usou outras (Obra Prima, Diário de Obra, planilhas)?

As respostas podem alterar o MVP. Se ainda não houver respostas, trabalhe com as premissas da seção 7 e sinalize o risco.

---

## 3. IDENTIDADE DO PRODUTO

**Nome provisório:** Obra360.

> ⚠️ **Risco de marca:** existe ao menos um produto brasileiro ativo no mesmo segmento com nome semelhante ("SmartObra360"), além de outros usos de "Obra 360". Antes de investir em domínio, logotipo e marca, realizar busca no INPI (classes 9 e 42, por radical e semelhança fonética) e manter um nome alternativo pronto. Trate o nome como variável de configuração no código.

**Categoria:** plataforma de gestão, acompanhamento, registro de evidências e validação de obras de construção civil.

**Modelo inicial:** aplicação web responsiva, instalável como PWA, com operação offline no canteiro.

**Modelo futuro:** SaaS multiempresa; eventualmente apps nativos nas lojas.

### 3.1. Missão

Conectar profissionais da construção civil e seus clientes por meio de uma plataforma que centralize informações, acompanhe o progresso, registre evidências rastreáveis e dê transparência em todas as fases da obra, inclusive no pós-obra.

### 3.2. Visão

Ser referência para profissionais autônomos e pequenas e médias empresas da construção civil que buscam qualidade comprovável, comunicação clara e histórico confiável de suas obras.

### 3.3. Pilares

Gestão · Organização · Transparência · Qualidade rastreável · Prova técnica · Profissionalismo · Segurança · Simplicidade em campo · Escalabilidade gradual.

### 3.4. Proposta de valor

**Para o engenheiro:** centralizar informações, reduzir trabalho administrativo, registrar evidências com valor probatório, padronizar inspeções, acompanhar múltiplas obras e reduzir mensagens repetitivas de clientes.

**Para o cliente:** acompanhar a evolução do imóvel de forma clara, ver fotos e serviços validados, entender o progresso e receber, na entrega, um dossiê completo da obra para manutenção e garantia.

### 3.5. Posicionamento (hipótese a validar)

O mercado brasileiro já tem diários de obra simples de baixo custo (inclusive gratuitos) e suítes completas de gestão com mensalidades bem mais altas. **Não competir em "RDO barato".**

Diferencial pretendido: **prova técnica + transparência**:

- Serviços ocultos registrados e localizáveis anos depois.
- FVS/FVM com autoria e imutabilidade.
- Portal do cliente com ciência registrada e auditável.
- Dossiê de entrega e garantia.

---

## 4. PROBLEMAS QUE O SISTEMA PODE RESOLVER

1. Informações espalhadas entre WhatsApp, planilhas, fotos e anotações.
2. Dificuldade de acompanhar múltiplas obras.
3. Falta de organização das etapas.
4. Clientes pedindo informações constantemente.
5. Dificuldade de comprovar serviços executados.
6. Perda de registros fotográficos.
7. Ausência de histórico centralizado.
8. Serviços que serão ocultados sem registro adequado.
9. Inspeções e recebimento de materiais sem registro estruturado.
10. Dificuldade de identificar e justificar atrasos (ex.: chuva, falta de material, alteração do cliente).
11. Retrabalho na produção de relatórios e medições.
12. Falta de padronização dos processos.
13. Comunicação fragmentada.
14. Pendências e não conformidades sem acompanhamento.
15. Informações irrecuperáveis após a entrega, justamente no período de garantia.
16. Falta de prova organizada em disputas de prazo, vício ou pagamento.

Não transforme todos esses problemas em funcionalidades do MVP.

---

## 5. PÚBLICO-ALVO

**Inicial:** engenheiros civis autônomos, pequenas construtoras, empresas de engenharia e seus clientes pessoa física (construção ou reforma).

**Futuro:** arquitetos (RRT/CAU), técnicos em edificações (TRT/CFT), incorporadoras, gerenciadoras, empreiteiros, mestres de obra, profissionais de inspeção, empresas de médio porte.

Cenário hipotético inicial: **3 a 10 obras simultâneas**. Não é limite técnico nem dado confirmado.

---

## 6. CONTEXTO REGULATÓRIO BRASILEIRO

**Princípio:** o sistema **apoia e organiza**; não substitui responsabilidade técnica, normas, laudos nem processos legais.

Toda funcionalidade que tocar estes temas deve declarar o que o sistema faz e o que continua com o profissional.

| Tema | Referência | Impacto no sistema |
|---|---|---|
| Responsabilidade técnica | Lei 6.496/1977; Res. Confea 1.137/2023 (ART, vínculo à ART inicial, baixa, acervo/CAT); Res. CAU/BR 91/2014 (RRT); TRT (CFT) | Entidade de responsabilidade técnica com tipo, número, vínculo e baixa (seção 13) |
| Diário de obra | O Livro de Ordem deixou de ser exigência nacional (Res. Confea 1.140/2023 revogou a 1.094/2017). Contratos e órgãos públicos ainda podem exigir diário | RDO como **prova**, com campos mínimos e imutabilidade (seção 20). Não chamar de "Livro de Ordem" |
| Qualidade | PBQP-H / SiAC: inspeção de **serviços (FVS)** e de **materiais (FVM)** controlados | FVS e FVM com modelos editáveis (seção 17) |
| Controle tecnológico | ABNT NBR 12655 (concreto), NBR 9575 (impermeabilização), NBR 5626 e 8160 (hidrossanitárias), NBR 5410 (elétrica), NBR 6122 (fundações) | Registros de concretagem, corpos de prova, ensaios de estanqueidade e registros de fundação. O sistema registra; não interpreta norma |
| Segurança do trabalho | NR-18 (PGR do canteiro), NR-35, NR-10, NR-6; CAT do INSS | Ocorrências de SST no RDO e documentos com validade (seção 29) |
| Regularidade da obra | Alvará/licença, projeto aprovado, CNO (Receita Federal), aferição no SERO + DCTFWeb, CND de obra, habite-se, averbação na matrícula | Campos e checklist de encerramento (seção 30) |
| Desempenho e garantias | ABNT NBR 15575 (desempenho, vida útil de projeto); NBR 17170 (prazos de garantia recomendados); NBR 5674 (manutenção); NBR 14037 (manual de uso, operação e manutenção); Código Civil art. 618 (5 anos de solidez e segurança) | Retenção de evidências por no mínimo 5 anos após a entrega; dossiê de entrega e tabela de garantias editável |
| Reformas | ABNT NBR 16280 (plano de reforma) | Tipo de obra "reforma" com checklist próprio |
| Financiamento | Caixa (construção em terreno próprio): liberação por etapa mediante planilha de levantamento de serviços assinada pelo cliente e pelo RT; última parcela após averbação | Relatório "cronograma do banco x executado" (fase 2) |
| Assinatura eletrônica | Lei 14.063/2020 (simples, avançada, qualificada); MP 2.200-2/2001 (ICP-Brasil) | Ciências e aprovações no sistema = assinatura simples com trilha robusta. ICP/gov.br em fase futura |
| Proteção de dados | LGPD (Lei 13.709/2018); Guia de Agentes de Tratamento da ANPD; Res. CD/ANPD 2/2022 | Seção 33 |
| Acessibilidade | ABNT NBR 9050 | Checklist opcional em obras de uso coletivo/comerciais |

> Revalide a vigência destas referências antes da implementação. Normas e resoluções são atualizadas periodicamente.

---

## 7. ESCOPO E FASES

### 7.1. MVP — versão 0.1 (uso real por Renan)

Escopo fechado:

1. Autenticação e **uma empresa** (arquitetura multi-tenant pronta, sem cobrança).
2. Usuários com papéis: admin da empresa, engenheiro, colaborador, cliente.
3. Cadastro de clientes com convite seguro ao portal.
4. Cadastro de obras com: tipo de obra, modalidade contratual, responsabilidade técnica (ART/RRT/TRT), alvará, CNO, endereço e datas.
5. EAP a partir de template residencial editável (árvore com grupos, subgrupos e serviços).
6. Serviços com peso, percentual, status operacional e status de qualidade separados.
7. Progresso físico ponderado com histórico e snapshots.
8. **Fotos com captura offline**, compressão no aparelho e marcação de "serviço oculto".
9. **RDO diário offline** com fechamento imutável.
10. FVS simples com modelos editáveis e versionados.
11. Não conformidades básicas.
12. Linha do tempo interna e linha do tempo publicada ao cliente.
13. Portal do cliente somente leitura, com progresso, fotos selecionadas e **ciência auditável**.
14. Relatório PDF semanal/mensal, compartilhável por link com validade (inclusive via WhatsApp).
15. Auditoria append-only.
16. Exportação completa dos dados da empresa.
17. Documentos legais básicos: termos de uso, política de privacidade e DPA (rascunhos para revisão por advogado).

### 7.2. Fora do MVP

Financeiro e orçamento; compras e estoque; Gantt interativo; integração com API do WhatsApp; assinatura ICP-Brasil/gov.br; white-label; cobrança/assinaturas; apps nativos; vídeo.

### 7.3. Fase 2

- Medição e boletim de medição, com pesos por custo (curva ABC).
- FVM e controle tecnológico (concretagem, corpos de prova, estanqueidade, fundações).
- Checklist legal de encerramento (habite-se, CNO/SERO, CND, averbação, ligações definitivas, baixa de ART/RRT).
- Dossiê de entrega e tabela de garantias.
- Relatório compatível com o cronograma do banco (obras financiadas).
- SST: ocorrências e documentos com validade.
- Cronograma com linha de base e cálculo de atraso.
- Notificações por e-mail e Web Push.
- Migração de fotos antigas para armazenamento mais barato.

### 7.4. Futuro

Financeiro completo (orçamento com SINAPI/TCPO, cronograma físico-financeiro); materiais e fornecedores; alterações de projeto/aditivos; Gantt e curva S interativos; assinatura avançada/qualificada; WhatsApp API; plano de manutenção (NBR 5674) para o cliente após a entrega; assistência pós-obra; white-label; SaaS comercial com planos e cobrança; PBQP-H completo (indicadores e auditorias).

### 7.5. Critérios de sucesso do MVP

- Renan usa o sistema em **pelo menos 2 obras reais por 8 semanas**.
- RDO preenchido em **≥ 80% dos dias trabalhados**.
- Pelo menos **1 cliente acessa o portal semanalmente**.
- Nenhum vazamento de dados entre obras, clientes ou empresas nos testes.
- Custo mensal de infraestrutura conhecido e documentado.

---

## 8. ARQUITETURA CONCEITUAL DO PRODUTO

Três experiências sobre o mesmo backend e banco:

### 8.1. Painel administrativo (desktop e celular)

Gerenciar obras, clientes, equipes, EAP, inspeções, não conformidades, documentos, relatórios, permissões e publicações ao cliente.

### 8.2. Modo de campo (celular, offline)

Experiência otimizada para o canteiro:

- No máximo **3 toques** para registrar "foto do serviço X".
- Atualização rápida de percentual e status.
- RDO e FVS preenchíveis sem internet.
- Ditado por voz nos campos de observação (recurso nativo do teclado/navegador).
- Ícones grandes e textos curtos para mestres e encarregados.
- Indicador visível de itens "pendentes de envio".

### 8.3. Portal do cliente

Ambiente simplificado e agradável, que **não é** uma versão reduzida do painel. Detalhado na seção 22.

---

## 9. PERFIS DE USUÁRIOS E PERMISSÕES

Controle de acesso baseado em papéis **e** vínculo com empresa e obra. Permissões verificadas no backend e no banco (RLS), nunca só pela interface.

### 9.1. Administrador da plataforma (futuro)

Gestão de empresas, planos, infraestrutura, métricas e suporte. **Sem acesso irrestrito aos dados das empresas.** Acessos de suporte são excepcionais, consentidos pelo tenant, com prazo e auditados.

### 9.2. Administrador da empresa

Configurar empresa e identidade visual, usuários, permissões, clientes, obras, arquivamento, exportação de dados e informações financeiras autorizadas.

### 9.3. Engenheiro / Responsável técnico

Criar e gerenciar obras, EAP, serviços, progresso, evidências, inspeções (FVS/FVM), aprovar ou reprovar, registrar não conformidades, fechar RDO, publicar ao cliente, gerar relatórios e medições, gerenciar documentos técnicos.

A permissão de **validação técnica** é concedida explicitamente e preferencialmente vinculada a um profissional com registro (CREA/CAU/CFT) informado no perfil.

### 9.4. Colaborador (mestre, encarregado, técnico, auxiliar)

Consultar obras atribuídas, atualizar serviços autorizados, registrar fotos, preencher RDO (rascunho), informar pendências e enviar serviços para inspeção.

Por padrão, não valida tecnicamente, não gerencia permissões e não vê informações financeiras nem dados de saúde de trabalhadores.

### 9.5. Cliente

Consultar suas obras, ver informações publicadas, fotos autorizadas, documentos e relatórios disponibilizados, e registrar ciência quando habilitado.

Não altera informações técnicas e nunca vê obras de outros clientes.

### 9.6. Perfis futuros

- **Arquiteto / projetista:** acesso a documentos e registros de compatibilização.
- **Fiscal / gerenciador externo:** leitura ampla e registro de observações.
- **Consultor de banco:** acesso temporário somente leitura a relatórios específicos.

### 9.7. Matriz inicial de permissões

| Funcionalidade | Admin. empresa | Engenheiro/RT | Colaborador | Cliente |
|---|---|---|---|---|
| Criar obras | Sim | Conforme permissão | Não | Não |
| Editar EAP e pesos | Sim | Sim | Não | Não |
| Atualizar serviços | Sim | Sim | Conforme permissão | Não |
| Anexar fotos | Sim | Sim | Sim | Não |
| Preencher RDO | Sim | Sim | Rascunho | Não |
| Fechar RDO | Sim | Sim | Não | Não |
| Validar tecnicamente (FVS/FVM) | Se autorizado | Se autorizado | Não, por padrão | Não |
| Publicar ao cliente | Sim | Sim | Conforme permissão | Não |
| Consultar andamento | Sim | Sim | Obras atribuídas | Obras vinculadas (publicado) |
| Custos internos | Se autorizado | Se autorizado | Não | Conforme modalidade contratual |
| Dados de SST/saúde | Sim | Se autorizado | Não | Nunca |
| Gerenciar usuários | Sim | Conforme permissão | Não | Não |
| Relatórios | Sim | Sim | Conforme permissão | Publicados |
| Registrar ciência | — | — | — | Sim, se habilitado |
| Exportar dados da empresa | Sim | Não | Não | Não |

---

## 10. ARQUITETURA MULTIEMPRESA

- Isolamento lógico por `organization_id` em todas as tabelas de dados de negócio, com políticas RLS.
- Banco compartilhado (multi-tenant) no estágio inicial. **Avalie e justifique** em ADR.
- Sem microsserviços nem banco por empresa sem necessidade comprovada.
- Cada empresa possui seus usuários, clientes, obras, documentos, fotos, templates, configurações, identidade visual, permissões, informações financeiras e histórico.
- Um usuário pode, futuramente, participar de mais de uma empresa.
- Uma obra pode ter múltiplos clientes e colaboradores.
- **Teste automatizado de RLS obrigatório** para cada tabela multi-tenant (RLS errada vaza dados entre empresas).
- Caminhos de arquivos no storage incluem o `organization_id`, mas a segurança nunca depende só do caminho.

---

## 11. CADASTRO DE CLIENTES

Campos: identificador, nome ou razão social, tipo (PF/PJ), e-mail, telefone, endereço (quando necessário), observações, situação, datas.

- CPF/CNPJ **opcionais**, coletados só com finalidade definida (ex.: contrato, financiamento), exibidos mascarados.
- Registro cadastral do cliente separado da conta de autenticação.
- Funções: criar, editar, pesquisar, arquivar, vincular a obras, convidar ao portal, revogar acesso, ver histórico de obras.
- Nunca criar senhas manualmente. Usar convite com link de uso único e expiração, criação de senha pelo próprio usuário ou login por link mágico, e recuperação segura.

---

## 12. GERENCIAMENTO DE OBRAS

### 12.1. Campos

**Identificação:** identificador, código interno, nome, descrição, foto de capa.

**Classificação:**
- Tipo: residencial nova, reforma, ampliação, comercial, condomínio, outro.
- Modalidade contratual: administração, empreitada global, preço unitário, só mão de obra, consultoria/fiscalização.
- Financiada: sim/não; agente financeiro.

**Pessoas:** clientes vinculados, empresa, responsável(is) técnico(s) (seção 13), equipe.

**Imóvel e legal:** endereço, matrícula do imóvel, área construída, nº do alvará/licença e validade, projeto aprovado (sim/não, data), nº do CNO, PGR (NR-18) anexado.

**Datas:** previstas e reais de início e conclusão; data de entrega ao cliente; fim do período de garantia.

**Controle:** situação, configurações de visibilidade, progresso calculado, criação/atualização.

A **modalidade contratual define a visibilidade padrão** no portal. Exemplo: em obra por administração, custos e notas podem ser visíveis ao cliente; em empreitada global, não.

### 12.2. Situação administrativa (campo único)

Planejamento → Aguardando início → Em andamento → Suspensa → Concluída → **Em garantia** → Arquivada. Também: Cancelada.

### 12.3. Indicadores derivados (calculados, não são status)

- **Atrasada** (regra na seção 25.3).
- Sem responsabilidade técnica de execução registrada.
- Alvará vencido ou a vencer.
- Aguardando habite-se / averbação.
- RDO pendente há X dias.
- Serviços aguardando inspeção.

Uma obra pode estar "Em andamento" e "Atrasada" simultaneamente.

### 12.4. Funcionalidades

Cadastrar, editar, consultar, criar a partir de template, vincular clientes e colaboradores, personalizar EAP, ver histórico, arquivar, reativar (quando permitido), exportar.

**Não excluir definitivamente** obras com histórico, inspeções ou evidências. Aplicar a política de retenção da seção 32.

---

## 13. RESPONSABILIDADE TÉCNICA (ART / RRT / TRT)

Toda obra deve ter um ou mais registros de responsabilidade técnica:

- Tipo: ART (CREA), RRT (CAU), TRT (CFT/CRT).
- Número, profissional, conselho e UF.
- Atividades: projeto (arquitetônico, estrutural, elétrico, hidrossanitário etc.), execução, fiscalização, laudo, consultoria.
- Datas de registro e de baixa.
- Situação: ativa, baixada, substituída, cancelada.
- Vínculo com a ART/RRT principal (rede de responsabilidades da obra).
- Arquivo PDF anexado.

Regras:

- Alertar quando uma obra "Em andamento" não tiver responsabilidade de **execução** registrada.
- Na conclusão, lembrar o RT de solicitar a baixa (insumo para acervo/CAT).
- O sistema **não emite** ART/RRT; apenas registra e organiza.

---

## 14. ESTRUTURA ANALÍTICA DO PROJETO — EAP

Módulo central. Estrutura hierárquica e personalizável: grupos → subgrupos → serviços. Nunca uma lista fixa no frontend.

Permitir: criar, renomear, reordenar, definir pesos e prazos, duplicar, inativar, aplicar e salvar templates.

**Compare em ADR:**
1. Entidades separadas (etapa, subetapa, serviço).
2. Árvore autorreferenciada (`parent_id`, tipo de nó, ordem, e opcionalmente caminho materializado ou `ltree`).

Critérios: manutenção, flexibilidade, consultas, cálculo de progresso sem duplicar pesos, mapeamento futuro para orçamento e cronograma do banco, experiência do usuário.

Regra: somente **nós folha** (serviços) recebem execução; nós pais são agregados.

### 14.1. Template residencial (editável, exemplificativo)

**Serviços preliminares e legais**
Sondagem do solo (SPT), levantamento topográfico, projetos e compatibilização, alvará/CNO/ART-RRT, PGR do canteiro, limpeza do terreno, instalação do canteiro, ligações provisórias (água e energia), locação da obra, movimentação de terra.

**Infraestrutura / fundações**
Escavações, estacas (com registros de execução), sapatas, blocos de fundação, vigas baldrame, impermeabilização do baldrame, aterro e compactação, contrapiso/lastro.

**Supraestrutura**
Formas, armação, pilares, vigas, lajes, escadas, concretagem (com controle tecnológico), cura, desforma.

**Alvenaria e vedações**
Paredes internas e externas, vergas e contravergas, encunhamento, divisórias.

**Cobertura**
Estrutura, telhas, calhas, rufos, impermeabilização, isolamento quando aplicável.

**Instalações elétricas**
Eletrodutos e caixas, cabeamento, quadros e disjuntores, tomadas e interruptores, iluminação, aterramento, SPDA quando aplicável, inspeção e ensaios.

**Instalações hidrossanitárias**
Água fria, água quente, esgoto, águas pluviais, reservatórios, registros, ensaios de estanqueidade, louças e metais.

**Gás** (quando aplicável)
Tubulação, ensaio de estanqueidade.

**Impermeabilização de áreas molhadas** (subgrupo próprio)
Preparação de superfície, aplicação, teste de lâmina d'água, proteção mecânica.

**Revestimentos**
Chapisco, emboço, reboco, contrapiso/regularização, revestimentos cerâmicos internos e externos, rejuntamento.

**Esquadrias**
Portas, janelas, batentes, vidros, ferragens.

**Acabamentos**
Pisos, rodapés, forros, pintura interna e externa, instalações finais.

**Áreas externas**
Calçadas, muros, portões, drenagem, pavimentação, paisagismo.

**Entrega e encerramento**
Limpeza final, testes finais, ligações definitivas com concessionárias (água, esgoto, energia, gás), vistoria com o cliente, levantamento e correção de pendências, as-built, habite-se (e AVCB quando aplicável), CND de obra, averbação, manual do proprietário, termo de entrega, baixa de ART/RRT.

Templates adicionais futuros: **reforma** (com plano de reforma da NBR 16280 e documentos do condomínio) e **comercial**.

Nem todo serviço se aplica a toda obra, nem na mesma ordem. O profissional adapta tudo.

---

## 15. SERVIÇOS

Cada serviço é uma unidade gerenciável de trabalho (nó folha da EAP).

**Campos:** id, empresa, obra, nó pai, nome, descrição, ordem, responsável, peso, método de medição, percentual, unidade, quantidade prevista e executada, datas previstas e reais, prioridade, status operacional, status de qualidade, exige inspeção (sim/não), modelo de FVS vinculado, **serviço oculto** (sim/não), visibilidade ao cliente, observações, histórico. Dependências: futuro.

### 15.1. Status operacional

Não iniciado → Em execução → Execução finalizada. Também: Suspenso, Cancelado, Não aplicável.

### 15.2. Status de qualidade

Não aplicável → Aguardando inspeção → Aprovado | Reprovado → Em correção → Aguardando reinspeção → Aprovado.

### 15.3. Situação "Concluído" (derivada)

Um serviço é **Concluído** quando a execução está finalizada **e** (não exige inspeção **ou** está aprovado). Não armazenar "Concluído" como terceiro status redundante. Avalie em ADR.

### 15.4. Regras

- Execução física e aprovação técnica são separadas: 100% executado ≠ aprovado.
- Reprovação exige justificativa e, preferencialmente, foto.
- Reinspeção gera **novo registro**; nunca sobrescreve o anterior.
- Aprovação registra autor, data/hora do servidor e versão da FVS.
- Alterações relevantes após aprovação podem exigir nova validação (configurável).
- Serviço que exige inspeção não fica "Concluído" sem aprovação.
- Serviço oculto aprovado exige ao menos uma foto antes do fechamento (configurável).
- Documente a máquina de estados: transições válidas, papel necessário e campos obrigatórios em cada transição.

---

## 16. PROGRESSO FÍSICO

Não calcular pelo número de tarefas concluídas. Serviços têm representatividades diferentes.

### 16.1. Métodos de medição por serviço

- Percentual informado.
- Quantidade executada / quantidade prevista.
- Marcos (ex.: 0% / 50% / 100%).
- Critérios personalizados.

### 16.2. Origem dos pesos

- (a) Manual.
- (b) Proporcional ao custo orçado (prática comum; aproxima a curva ABC) — fase 2.
- (c) Importado de planilha própria, SINAPI ou TCPO — futuro.

### 16.3. Exemplo de cálculo ponderado (pesos fictícios)

| Grupo | Peso | Execução |
|---|---|---|
| Infraestrutura | 20% | 100% |
| Supraestrutura | 25% | 60% |
| Alvenaria | 15% | 40% |
| Elétrica | 10% | 20% |
| Hidráulica | 10% | 10% |
| Acabamentos | 20% | 0% |

(20×100 + 25×60 + 15×40 + 10×20 + 10×10 + 20×0) / 100 = **44%**.

### 16.4. Regras

- Percentuais entre 0 e 100; pesos não negativos.
- Soma dos pesos validada ou normalizada conforme metodologia documentada.
- "Não aplicável" e "Cancelado" saem do denominador, com registro.
- Alterações de pesos e de escopo têm histórico e recalculam de forma rastreável.
- Reduções de progresso exigem justificativa.
- Não somar pai e filhos (evitar peso duplicado).
- Três indicadores distintos, nunca misturados: **progresso físico**, **percentual validado tecnicamente** e **progresso financeiro** (futuro).
- O progresso mostrado ao cliente é coerente com o que foi publicado.
- Snapshots periódicos (ex.: semanal e a cada medição) para gráficos históricos e curva S.

---

## 17. QUALIDADE: FVS, FVM E CONTROLE TECNOLÓGICO

### 17.1. Fluxo

Planejado → Em execução → Execução finalizada → Enviado para inspeção → Inspeção → Aprovado ou Reprovado → Correção → Reinspeção → Encerrado → Publicação ao cliente (quando autorizado).

### 17.2. FVS — Ficha de Verificação de Serviço (MVP)

Campos: id, obra, serviço, inspetor, data/hora, modelo e versão do checklist, respostas item a item (conforme / não conforme / não aplicável com justificativa), resultado, observações, fotos, documentos, não conformidades geradas, histórico.

### 17.3. FVM — Ficha de Verificação de Materiais (fase 2)

Inspeção de recebimento **por lote / nota fiscal**: material, fornecedor, NF, quantidade, data, itens verificados, aceite / aceite com ressalva / rejeição, fotos, destino.

Exemplos: concreto usinado, aço, blocos, cimento, argamassa, impermeabilizantes, tubos.

### 17.4. Controle tecnológico (fase 2)

- **Concretagem:** data, elemento da EAP (peça), fornecedor, NF, volume, fck especificado, abatimento medido, horários de saída/chegada/lançamento, água adicionada, nº de corpos de prova moldados, resultados de rompimento (ex.: 7 e 28 dias) com alerta se abaixo do especificado, mapa caminhão × peça.
- **Ensaios de estanqueidade:** impermeabilização, água fria/quente, esgoto, gás — duração, resultado, responsável, fotos.
- **Fundações:** registros de estacas (profundidade, diâmetro e boletins quando aplicável).
- **Elétrica:** registro de inspeção e ensaios da instalação.

### 17.5. Modelos de checklist

Reutilizáveis, vinculáveis a tipos de serviço/material, com campos obrigatórios, exigência de foto, itens N/A com justificativa e **versionamento** (inspeções antigas preservam a versão usada).

> Os critérios técnicos são definidos e validados pelo profissional habilitado, conforme projeto, materiais e normas aplicáveis. Modelos sugeridos pela IA são apenas ponto de partida e devem ser identificados como tal.

### 17.6. Regras de aprovação

- Só usuários autorizados validam.
- Toda validação tem autoria, data/hora do servidor e hash do conteúdo.
- Reprovação exige justificativa.
- Nada é sobrescrito silenciosamente.
- Ciência/aceite comercial do cliente é separado de validação técnica.
- Aprovação no sistema **não** substitui ART, laudos, inspeções presenciais nem é assinatura digital qualificada.

---

## 18. NÃO CONFORMIDADES

Campos: id, obra, serviço/material vinculado, origem (FVS, FVM, vistoria, cliente, pós-obra), título, descrição, gravidade, data, quem registrou, responsável pela correção, prazo, fotos antes/depois, causa provável, ação corretiva, status, resultado da reinspeção, data de encerramento.

Status: Aberta → Em análise → Em correção → Aguardando reinspeção → Resolvida → Encerrada.

Visibilidade ao cliente por regras de publicação transparentes. Não ocultar informações cuja comunicação seja necessária (ex.: que afetem segurança, prazo ou o que o cliente contratou).

---

## 19. FOTOGRAFIAS E EVIDÊNCIAS

### 19.1. Captura e vínculos

Capturar pela câmera ou selecionar da galeria. Vincular a obra, nó da EAP, serviço, inspeção, FVM, não conformidade, RDO, atualização ou concretagem.

### 19.2. Metadados

Id, empresa, obra, autor, data de captura (EXIF/aparelho), data de envio, descrição, formato, tamanho, dimensões, hash SHA-256 do original, caminho no storage, visibilidade, flag de **serviço oculto**, localização na obra (pavimento/cômodo/elemento), vínculos.

### 19.3. Offline e envio

- Fila local (IndexedDB) com envio em segundo plano e retentativas.
- IDs gerados no aparelho (UUID v7).
- Indicador de progresso e de pendências.
- Fotos nunca se perdem por falta de sinal.

### 19.4. Otimização e custo

- Compressão no aparelho antes do envio (ponto de partida: lado maior 1600–2048 px, JPEG/WebP qualidade 0,7–0,8). Validar visualmente com Renan.
- Miniaturas para listas e galeria; carregamento sob demanda e paginação.
- Limite de tamanho e validação de formato e conteúdo (tipo real do arquivo).
- Limpeza de uploads incompletos e arquivos órfãos.
- **Original:** avaliar em ADR se o original é preservado (valor probatório) ou se a versão comprimida com hash e EXIF preservados é suficiente. Considerar preservar o original apenas para serviços ocultos e inspeções.
- Vídeo fora do MVP; quando entrar, limitar duração e resolução.

### 19.5. Estimativa de volume (premissa a medir com Renan)

10 obras/ano × ~150 fotos/obra/mês × ~0,5 MB ≈ **9–10 GB/ano**; ≈ **50 GB em 5 anos** de retenção. O custo relevante tende a ser a **mensalidade base** da infraestrutura, não o volume de fotos. Recalcule com dados reais.

### 19.6. Segurança e privacidade

- Bucket privado; acesso por URLs assinadas de curta duração após verificação de permissão.
- Fotos exibidas ao cliente sem geolocalização EXIF; original com EXIF guardado com acesso restrito.
- Não expor arquivos entre clientes ou empresas; nunca confiar só no caminho do arquivo.

### 19.7. Serviços ocultos

Destaque especial para armaduras, fundações, tubulações embutidas, eletrodutos, impermeabilizações. Galeria filtrável por sistema e local, preservada no dossiê de entrega por todo o período de garantia.

---

## 20. DIÁRIO DE OBRA — RDO (MVP)

O RDO não é o Livro de Ordem do Confea (revogado como exigência nacional), mas deve ter valor **probatório**.

### 20.1. Campos mínimos

Identificação da obra e da ART/RRT de execução; data; clima por turno (manhã/tarde) e condição de trabalho (praticável / impraticável); efetivo próprio e terceirizado (por função e quantidade); equipamentos; serviços executados (vinculados à EAP); materiais recebidos; visitas (RT, cliente, fiscalização, banco, concessionárias); ordens e orientações dadas; ocorrências e impedimentos; ocorrências de SST (acesso restrito); fotos; pendências; planejamento do próximo dia.

### 20.2. Regras

- Rascunho editável offline (colaborador pode preencher).
- **Fechamento** pelo engenheiro/RT: o RDO fica imutável, com hash e carimbo de tempo do servidor.
- Correções posteriores viram **adendos** com autoria e data, sem alterar o original.
- Dias impraticáveis por chuva alimentam o cálculo de atraso (seção 25.3).
- Publicação ao cliente apenas de trechos autorizados.
- Exportação em PDF por período.

---

## 21. ATUALIZAÇÕES E LINHA DO TEMPO

Dois ambientes, nunca confundidos:

1. **Auditoria interna** (append-only): tudo o que mudou, quem, quando, antes/depois.
2. **Linha do tempo do cliente**: publicações curadas com título, texto, data, autor, fotos, serviço relacionado e tipo.

Eventos possíveis: obra iniciada, etapa iniciada/concluída, progresso atualizado, fotos adicionadas, serviço validado, pendência registrada, documento disponibilizado, alteração de prazo, relatório/medição publicada, obra concluída, entrega realizada.

A linguagem para o cliente é simples, sem jargão excessivo. Permitir sugerir automaticamente um rascunho de publicação a partir dos eventos, sempre revisado antes de publicar.

---

## 22. PORTAL DO CLIENTE (MVP)

Um dos principais diferenciais. Simplicidade, clareza e apresentação profissional, com a identidade visual da empresa.

### 22.1. Tela inicial

Nome do cliente, obras vinculadas com foto de capa, progresso, situação, previsão de entrega e últimas atualizações.

### 22.2. Detalhes da obra

Foto de destaque, descrição, progresso físico publicado, etapas e serviços com status em linguagem simples, serviços validados, datas, linha do tempo e fotos recentes.

### 22.3. Etapas

Navegação pela EAP. Exemplo:

- Infraestrutura — 100%: Estacas — Concluído · Baldrame — Concluído · Impermeabilização — Validado.
- Supraestrutura — 65%: Pilares — Concluído · Vigas — Em execução · Lajes — Não iniciado.

### 22.4. Galeria

Por data, etapa, serviço, atualização e categoria; destaque para "serviços ocultos".

### 22.5. Documentos e relatórios

Somente os autorizados.

### 22.6. Ciência

Seção 23.

### 22.7. Após a entrega

Acesso **somente leitura ao dossiê da obra por no mínimo 5 anos** após a entrega, sem custo de assento para o cliente (decisão de produto a validar).

### 22.8. Compartilhamento

Links de relatório ou página da obra com token, validade e revogação, adequados para envio por WhatsApp. Nunca enviar arquivos com dados pessoais por links abertos e permanentes.

### 22.9. Requisitos

Responsivo, acessível (WCAG 2.1 AA), rápido em celulares de entrada.

---

## 23. CIÊNCIA, ACEITES E ASSINATURAS

Todo aceite gera registro imutável com: usuário autenticado, data/hora do servidor (armazenada em UTC, exibida em America/Sao_Paulo), IP, user-agent, hash SHA-256 do conteúdo exibido (texto ou PDF) e versão do documento.

Aplica-se a: ciência do cliente em atualizações e relatórios, aprovação de FVS/FVM, fechamento de RDO, boletins de medição (fase 2) e termo de entrega (fase 2).

Regras:

- Ciência ≠ aprovação técnica ≠ aceite definitivo da obra ≠ renúncia a direitos. Deixar isso claro na interface.
- No sistema, isso equivale a **assinatura eletrônica simples** (Lei 14.063/2020) com trilha de auditoria. Não apresentar como assinatura qualificada.
- **Futuro:** integração com provedor de assinatura avançada/qualificada (ICP-Brasil ou gov.br) para contrato, aditivos e termo de entrega.

---

## 24. MEDIÇÃO E BOLETIM DE MEDIÇÃO (FASE 2)

No Brasil, o pagamento costuma andar por medição. Isso responde a pergunta mais comum do cliente ("quanto já foi feito e quanto falta").

- Em datas definidas, o engenheiro gera um **Boletim de Medição** a partir do progresso físico por item da EAP: % do período, % acumulado, valor medido (quando houver orçamento) e evidências vinculadas.
- O boletim é congelado (snapshot + hash) e pode ser enviado ao cliente para ciência.
- **Obras financiadas:** mapear a EAP às etapas do cronograma do agente financeiro (ex.: Caixa) e gerar relatório "previsto no cronograma do banco × executado" para apoiar a solicitação de vistoria/liberação. O sistema não substitui os formulários oficiais do banco.
- Não confundir medição com financeiro completo: a medição pode existir sem fluxo de caixa, margem ou contas a pagar.

---

## 25. CRONOGRAMA (FASE 2)

### 25.1. Funcionalidades

Datas planejadas e reais, marcos, dependências quando necessário, justificativas de alteração, comparação planejado × executado.

### 25.2. Linha de base

Registrar a linha de base original e as replanejadas, sem perder o histórico. Diferenciar planejamento inicial de planejamento atualizado.

### 25.3. Regra de atraso (explícita e configurável)

- Contra qual linha de base (original ou vigente).
- Dias corridos ou úteis; feriados configuráveis.
- Desconto opcional de dias impraticáveis registrados no RDO (chuva, impedimentos).
- Atraso de serviço, de grupo e da obra calculados de forma documentada.

### 25.4. Representações futuras

Calendário, linha do tempo, Gantt, curva S de progresso físico (a partir dos snapshots).

Não gerar previsões automáticas sem metodologia e dados suficientes.

---

## 26. DOCUMENTOS

Central por obra, com categorias:

- Projetos: arquitetônico, estrutural, elétrico, hidrossanitário, gás, PPCI.
- Responsabilidade técnica: ART, RRT, TRT.
- Legais: alvará, projeto aprovado, CNO, habite-se, CND, matrícula.
- Contrato e aditivos.
- Memorial descritivo, orçamento, cronograma.
- Laudos e ensaios.
- SST: PGR e treinamentos.
- Manuais, as-built, termo de entrega, outros.

Funcionalidades: upload, categorização, pesquisa, download autorizado, **controle de versões** (nunca perder a versão anterior), autoria, visibilidade, validade com alerta (ex.: alvará, treinamentos), arquivamento.

---

## 27. RELATÓRIOS

**MVP:** relatório de andamento semanal/mensal e relatório fotográfico.

**Fase 2:** relatório de inspeções, de não conformidades, RDO por período, boletim de medição, relatório para o banco, dossiê de entrega.

Conteúdo: logotipo, identificação da obra/cliente/RT (com nº da ART/RRT), período, progresso, etapas concluídas, serviços em execução, pendências, fotos, gráficos, data de geração, identificador único.

Regras:

- Registrar a versão dos dados usada na geração (snapshot) e o hash do PDF para consistência histórica.
- Avaliar em ADR a geração no backend vs. frontend (segurança, fidelidade, desempenho em celulares).
- Compartilhamento por link com validade.

---

## 28. NOTIFICAÇÕES (PROGRESSIVO)

**MVP:** notificações internas e e-mail transacional mínimo (convite, nova atualização publicada).

**Fase 2:** Web Push e preferências por usuário.

**Futuro:** push nativo, WhatsApp (verificar requisitos e custos da API oficial antes; não tratar como gratuito).

Eventos: nova obra disponível, atualização publicada, novas fotos, etapa concluída, serviço aguardando inspeção, serviço reprovado, prazo próximo, atraso, documento/relatório disponível, alvará ou documento vencendo, RDO pendente.

Evitar excesso, duplicidade e dados privados no conteúdo da notificação.

---

## 29. SEGURANÇA DO TRABALHO (FASE 2)

- Ocorrências de SST no RDO: quase-acidente, acidente, interdição, com campo para nº da CAT quando houver.
- Documentos por obra e por colaborador com validade e alerta: PGR, treinamentos (NR-35, NR-10), fichas de EPI (NR-6).
- Dados de saúde (atestados, ASO) são **dados sensíveis** (LGPD art. 11): acesso restrito ao admin da empresa e ao RT autorizado, nunca no portal do cliente.
- O sistema não elabora PGR nem substitui o profissional de segurança do trabalho.

---

## 30. ENCERRAMENTO, ENTREGA E PÓS-OBRA

### 30.1. Checklist de encerramento legal (fase 2)

Vistoria final e pendências, ligações definitivas com concessionárias, habite-se (e AVCB quando aplicável), aferição no SERO + DCTFWeb, CND de obra, averbação na matrícula, baixa da ART/RRT. O sistema acompanha datas, responsáveis e anexos; não executa os processos.

### 30.2. Dossiê da obra (fase 2)

- Termo de entrega e de vistoria.
- Tabela de garantias por sistema (editável; sugestão de partida baseada na NBR 17170/15575, validada pelo profissional).
- Manual do proprietário (NBR 14037) como anexo.
- As-built.
- ARTs/RRTs, laudos e ensaios.
- Galeria de serviços ocultos por sistema e local.
- Histórico resumido da obra.

### 30.3. Pós-obra (futuro)

Solicitações de assistência técnica pelo cliente, controle de atendimentos, vínculo com a garantia, plano de manutenção (NBR 5674) e lembretes ao proprietário.

---

## 31. MÓDULOS FUTUROS

### 31.1. Financeiro

Orçamento inicial e atualizado (SINAPI/TCPO/próprio), custos previstos e realizados, despesas, receitas, pagamentos e parcelas, serviços adicionais, fluxo de caixa, BDI, margem, cronograma físico-financeiro.

- Separar dados internos dos visíveis ao cliente, conforme modalidade contratual.
- Margem, custos internos e negociações com fornecedores são privados por padrão.
- Valores monetários em `numeric` (nunca ponto flutuante), moeda BRL.

### 31.2. Materiais e fornecedores

Cadastro, solicitações, cotações, pedidos, recebimento (integrado à FVM), estoque por obra, perdas, comparação de fornecedores. Só após validação. **Não transformar o produto em ERP.**

### 31.3. Alterações de projeto e aditivos

Solicitação → análise técnica → impacto em custo e prazo → apresentação ao cliente → aceite ou rejeição (com trilha da seção 23) → atualização da EAP, cronograma e linha de base.

---

## 32. REQUISITOS NÃO FUNCIONAIS

- **Localização:** pt-BR; moeda BRL (R$ 1.234,56); datas dd/mm/aaaa; fuso America/Sao_Paulo na exibição e UTC no armazenamento.
- **Offline-first em campo:** fotos, RDO, FVS e atualização de serviços funcionam sem sinal e sincronizam depois.
- **Desempenho:** abertura do app em menos de 3 s em 4G e celular Android de entrada; listas paginadas; imagens sob demanda.
- **Acessibilidade:** WCAG 2.1 AA no portal do cliente.
- **Disponibilidade e backup:** RPO ≤ 24 h e RTO ≤ 8 h no MVP; backup automático do provedor + dump externo semanal com retenção de 90 dias; teste de restauração documentado.
- **Retenção:** evidências técnicas por no mínimo 5 anos após a entrega. Ciclo: obra ativa → em garantia → arquivo (frio, opcional) → eliminação somente após exportação e prazo definido.
- **Portabilidade:** exportação completa por empresa (ZIP com JSON/CSV + arquivos).
- **Auditoria:** logs append-only; hash em registros críticos (RDO fechado, FVS/FVM aprovada, medição, ciência, relatório).
- **Segurança:** RLS testada em todas as tabelas multi-tenant; nenhum segredo no frontend.
- **Observabilidade:** captura de erros no frontend e backend, logs estruturados sem dados pessoais desnecessários.
- **Custo:** custo mensal documentado e projetado para 3, 10 e 30 obras.

---

## 33. LGPD, TERMOS E RESPONSABILIDADES

- **Papéis (a confirmar com advogado):** a empresa/engenheiro (tenant) é **controlador** dos dados que insere; o Obra360 atua como **operador**; provedores de nuvem são **suboperadores**. Se o Obra360 usar dados para finalidades próprias (ex.: analytics, treinamento de IA com fotos), passa a ser controlador nessa operação — evitar ou declarar.
- Termos de uso, política de privacidade e DPA (acordo de tratamento de dados) aceitos pelo admin da empresa. Gerar rascunhos para revisão jurídica.
- Canal de atendimento ao titular.
- Registro das operações de tratamento.
- Minimização: CPF/CNPJ opcionais e mascarados; remoção de geolocalização nas fotos exibidas ao cliente.
- Dados sensíveis (saúde de trabalhadores) com acesso restrito.
- Retenção justificada por obrigação legal e exercício regular de direitos (garantias), com prazos documentados.
- Exclusão da empresa com exportação prévia e período de carência.
- Os termos devem deixar claro que a plataforma **não assume responsabilidade técnica** pela obra.

---

## 34. SEGURANÇA DA INFORMAÇÃO

- Autenticação com e-mail + senha forte ou link mágico; MFA opcional para admins (obrigatório no futuro).
- Sessões com expiração; revogação de acesso imediata.
- Princípio do menor privilégio; RLS em todas as tabelas.
- Chaves administrativas (ex.: service role) somente em funções de servidor.
- URLs assinadas de curta duração para arquivos.
- Validação de entrada no cliente e no servidor.
- Rate limiting em convites, login e uploads.
- Dependências atualizadas e verificadas.
- Acesso de suporte excepcional, consentido e auditado.

---

## 35. ARQUITETURA TECNOLÓGICA PROPOSTA

### 35.1. Frontend

Vue 3, TypeScript, Composition API com `<script setup>`, Vite, Vue Router, Pinia, SCSS ou solução justificada, Chart.js + vue-chartjs, biblioteca de ícones consistente, PWA com Service Worker (ex.: Workbox), IndexedDB para a fila offline, validação de formulários tipada.

### 35.2. Backend inicial — avaliar Supabase

PostgreSQL, Auth, Storage, RLS, funções de banco, Edge Functions quando necessário, Realtime só com benefício concreto.

- **Plano gratuito não serve para produção:** projetos inativos podem ser pausados e não há backup automático. Usar plano pago desde o primeiro cliente real.
- Conferir na data: preço base, storage incluído, egress, retenção de backup.

### 35.3. Alternativas

Node.js / NestJS / Fastify com PostgreSQL próprio. Comparar em ADR: custo, complexidade, segurança, curva de aprendizado, manutenção, escalabilidade, dependência de fornecedor, facilidade de migração e velocidade de desenvolvimento.

### 35.4. Armazenamento

Supabase Storage no MVP, atrás de uma interface `StorageProvider`, permitindo migrar arquivos antigos para alternativa mais barata e sem cobrança de egress (ex.: Cloudflare R2) quando o volume ou o tráfego do portal crescer. Avaliar também Amazon S3.

### 35.5. Princípios

Monólito modular; não escolher tecnologia por popularidade; nenhum segredo no frontend; toda decisão relevante registrada em ADR.

---

## 36. OFFLINE-FIRST (DETALHAMENTO)

- Escopo offline do MVP: lista das obras atribuídas, EAP, atualização de serviços, fotos, RDO, FVS.
- Fila local persistente com operações idempotentes (UUID gerado no aparelho).
- Sincronização em segundo plano com retentativa exponencial.
- Conflitos:
  - Campos simples: último a escrever vence, com registro na auditoria.
  - Registros de campo (fotos, ocorrências, respostas de FVS): **append-only**, nunca sobrescrevem.
  - Documentos fechados (RDO, FVS aprovada): imutáveis; conflito gera adendo.
- Indicadores claros: "salvo no aparelho", "enviando", "enviado", "erro".
- Testes em Android de entrada com rede 3G simulada e modo avião.
- Avaliar em ADR a necessidade de biblioteca de sincronização dedicada vs. fila própria.

---

## 37. ORGANIZAÇÃO DO FRONTEND

Arquitetura modular por funcionalidade (feature-based), evitando duplicar pastas globais e de módulo.

```
src/
  app/              # bootstrap, router, providers, PWA
  shared/           # componentes, composables, utils, tipos, estilos
  features/
    auth/
    organizations/
    dashboard/
    clients/
    projects/
    technical-responsibility/
    wbs/            # EAP
    services/
    progress/
    quality/        # FVS, (FVM e controle tecnológico na fase 2)
    nonconformities/
    attachments/
    daily-reports/  # RDO
    timeline/
    reports/
    client-portal/
  offline/          # fila, sincronização, armazenamento local
  services/         # clientes de API/Supabase
```

Diretrizes:

- Componentes pequenos e reutilizáveis.
- Tipagem forte; tipos gerados a partir do schema do banco; sem `any` indiscriminado.
- Regras de negócio fora dos componentes de interface.
- Stores somente para estado compartilhado.
- Tratamento centralizado de erros.
- Rotas com lazy loading e divisão de código.
- Documentar decisões em ADRs.

---

## 38. MODELAGEM DO BANCO DE DADOS (ENTIDADES POR FASE)

Banco relacional com chaves, restrições, índices e RLS. Todas as tabelas de negócio com `organization_id`, `created_at`, `updated_at`, `created_by` e, quando aplicável, `archived_at` (soft delete).

### 38.1. MVP

**Identidade e acesso:** `organizations`, `profiles`, `organization_members`, `roles`, `permissions`, `role_permissions`, `invitations`.

**Clientes e obras:** `clients`, `projects`, `project_clients`, `project_members`, `technical_responsibilities`.

**Planejamento:** `wbs_templates`, `wbs_template_nodes`, `wbs_nodes` (árvore da obra; serviços são nós folha — ou entidades separadas, conforme ADR).

**Progresso:** `progress_entries`, `progress_snapshots`, `weight_changes`.

**Qualidade:** `inspection_templates`, `inspection_template_versions`, `inspection_template_items`, `inspections`, `inspection_answers`, `nonconformities`.

**Arquivos:** `attachments`, `attachment_links` (ou tabelas de relacionamento específicas, conforme ADR), `documents`, `document_versions`.

**Campo:** `daily_reports`, `daily_report_entries` (serviços, efetivo, equipamentos, ocorrências), `daily_report_addenda`.

**Comunicação:** `project_updates`, `customer_acknowledgments`, `shared_links`, `notifications`.

**Histórico:** `audit_logs` (append-only), `status_history`, `report_snapshots`.

### 38.2. Fase 2

`material_inspections` (FVM), `concrete_pours`, `concrete_specimens`, `tightness_tests`, `foundation_records`, `measurements`, `measurement_items`, `financing_schedules`, `schedule_baselines`, `schedule_dependencies`, `closing_checklists`, `warranties`, `handover_records`, `safety_occurrences`, `document_expirations`, `notification_preferences`.

### 38.3. Futuro

`budgets`, `budget_items`, `expenses`, `payments`, `installments`, `suppliers`, `materials`, `purchase_orders`, `inventory_movements`, `change_requests`, `service_requests` (pós-obra), `maintenance_plans`, `plans`, `subscriptions`, `support_access_grants`.

### 38.4. Regras

- Não criar tabelas de fases futuras no MVP.
- `numeric` para valores monetários e quantidades.
- Enumerações de status como tipos ou tabelas de domínio, com transições validadas no banco ou em funções.
- Índices em `organization_id`, `project_id` e chaves estrangeiras frequentes.
- Migrações versionadas e reversíveis.

---

## 39. TESTES E QUALIDADE

- **RLS:** para cada tabela multi-tenant, testes provando que usuário de outra empresa, de outra obra ou cliente não vinculado **não** lê nem escreve.
- **Regras de negócio:** cálculo de progresso (pesos, N/A, cancelados, sem duplicar pai/filho), máquinas de estado, imutabilidade de RDO/FVS.
- **Offline:** criar registros sem rede, reabrir o app, sincronizar, resolver conflito.
- **Upload:** arquivos grandes, formatos inválidos, interrupção e retentativa.
- **E2E:** fluxos principais (criar obra → EAP → foto → FVS → publicar → cliente dá ciência).
- **Acessibilidade:** verificação automatizada e manual no portal.
- Documentação: README, guia de implantação, ADRs, dicionário de dados.

---

## 40. DEVOPS, AMBIENTES E CUSTOS

- Ambientes: desenvolvimento (local), homologação e produção, com projetos/bancos separados.
- CI/CD: lint, type-check, testes (incluindo RLS) e deploy automático.
- Hospedagem estática do frontend (avaliar opções com custo e CDN).
- Monitoramento de erros e de uso.
- Backups conforme seção 32, com teste de restauração.
- Planilha de custos mensais projetados para 3, 10 e 30 obras: banco/backend, storage, egress, e-mail transacional, domínio, monitoramento.

---

## 41. GLOSSÁRIO

- **ART / RRT / TRT:** registros de responsabilidade técnica no CREA, CAU e CFT/CRT.
- **CAT:** Certidão de Acervo Técnico (conselho) — ou Comunicação de Acidente de Trabalho (INSS), conforme o contexto.
- **EAP:** Estrutura Analítica do Projeto (WBS).
- **FVS / FVM:** Fichas de Verificação de Serviço / de Materiais.
- **RDO:** Relatório Diário de Obra.
- **PGR:** Programa de Gerenciamento de Riscos (NR-18).
- **CNO:** Cadastro Nacional de Obras (Receita Federal).
- **SERO / DCTFWeb:** sistemas de aferição e declaração da obra junto à Receita Federal.
- **CND:** Certidão Negativa de Débitos.
- **As-built:** projeto conforme executado.
- **Serviço oculto:** serviço que ficará inacessível após etapas seguintes.
- **Medição:** apuração periódica do executado para fins de pagamento ou liberação.

---

## 42. RESTRIÇÕES FINAIS

- Não implementar tudo de uma vez. Siga a seção 0 e as fases da seção 7.
- Não transformar o MVP em ERP.
- Não usar dados fictícios sem identificá-los como demonstrativos.
- Não apresentar validações do sistema como assinatura qualificada, laudo ou substituto de ART.
- Não inventar exigências normativas. Quando não tiver certeza, diga e peça validação.
- Não expor credenciais ou segredos no frontend.
- Não excluir evidências técnicas sem política de retenção e exportação prévia.
- Sempre indicar riscos, custos e alternativas das decisões propostas.
