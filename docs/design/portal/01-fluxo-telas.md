# 01 — Fluxo de telas do Portal do Cliente

**Data:** 01/12/2026 · **Histórias cobertas:** US-05 (revogação), US-18 (publicações), US-19 (obras e isolamento), US-20 (etapas e galeria com serviços ocultos) · **Referência:** Prompt mestre §21, §22; Modelo de domínio §3 (regra 5).

## 1. Mapa de navegação (arquitetura da informação)

```mermaid
flowchart TD
    A["E-mail de convite ou Link mágico"] --> B{"Token válido e acesso ativo?"}
    L["Link compartilhado (token, §22.8)"] --> L1{"Token existe, não expirou e não foi revogado?"}
    L1 -- "Sim" --> L2["Tela 0b: Conteúdo compartilhado (somente leitura, mínimo de dados)"]
    L1 -- "Não (expirado, revogado ou inexistente)" --> L3["Tela 0b: Link indisponível (mensagem neutra única)"]
    B -- "Não (expirado, usado ou revogado)" --> B1["Tela: Link indisponível + pedir novo acesso"]
    B -- "Sim" --> C["Tela 1: Minhas Obras (Lista)"]

    C -->|"Seleciona obra"| D["Tela 2: Resumo da Obra (Detalhes)"]
    C -->|"Sem obras vinculadas"| C1["Estado vazio: Nenhuma obra disponível"]

    D --> E["Aba/Tela 3: Etapas da Obra (EAP simplificada)"]
    D --> F["Aba/Tela 4: Galeria de Fotos"]
    D --> G["Aba/Tela 5: Linha do Tempo"]
    D --> H["Aba/Tela 6: Documentos e Relatórios"]

    F -->|"Filtro: Serviços ocultos"| F1["Grade filtrada + explicação do selo"]
    F -->|"Toque na miniatura"| F2["Lightbox (variante display, sem GPS)"]

    E -->|"Toque em serviço com fotos"| F
    G -->|"Toque em fotos da atualização"| F2

    D -. "URL de obra não vinculada (obra A2)" .-> X["Tela: Obra não encontrada (404 neutro)"]
```

### Estrutura de navegação no celular (mobile-first)

- **Topo fixo enxuto (56 px):** logotipo/nome da empresa contratada (derivado de `organizations`), botão "Voltar" nas subtelas e menu compacto de conta ("Sair").
- **Dentro de uma obra:** barra de navegação inferior fixa (*bottom nav* — 4 a 5 itens com ícone + rótulo visível, alvo de toque ≥ 48×48 px) ou abas roláveis no topo no desktop:
  1. **Resumo** (Detalhes da obra)
  2. **Etapas** (EAP em linguagem simples)
  3. **Fotos** (Galeria + filtro "Serviços ocultos")
  4. **Atualizações** (Linha do tempo publicada)
  5. **Documentos** (Documentos e relatórios autorizados)
- **Por que 5 itens fixos dentro da obra?** Reduz profundidade de cliques (no máximo 2 toques da lista de obras até qualquer foto de serviço oculto ou documento) e evita menus hambúrguer escondidos para clientes não técnicos.

---

## 2. Especificação tela a tela

### Tela 0 — Acesso por link mágico / convite (`portal/entrar` e `portal/convite`)

- **Objetivo:** permitir entrada segura sem exigir que o cliente memorize senha complexa (prompt mestre §11, US-02, US-05).
- **Elementos:**
  - Logotipo da empresa da obra (quando vem do convite) ou marca configurável da plataforma (`APP_NAME`).
  - **Fluxo de convite (1º acesso):** mensagem de boas-vindas ("Você foi convidado por **[Nome da Empresa]** para acompanhar sua obra"), botão único de confirmação/entrada (ou definição opcional de senha pelo próprio cliente). Link de uso único e com expiração.
  - **Fluxo de retorno (link mágico):** campo único de e-mail → botão "Enviar link de acesso" → confirmação neutra ("Se o seu e-mail estiver vinculado a uma obra, você receberá um link de acesso válido por alguns minutos. Verifique também a caixa de spam.") — **nunca** revelar se o e-mail existe no cadastro.
- **Estados de erro (US-02, US-05):**
  - Link expirado, já utilizado ou revogado → tela clara e **igual para os três casos** (e para token inexistente): **"Este link de acesso não está mais disponível."** + orientação para solicitar novo link ou contatar o responsável pela obra.
  - Acesso revogado pelo engenheiro enquanto havia sessão antiga → revogação imediata (US-05); nenhuma obra listada e sessão encerrada.

---

### Tela 0b — Link compartilhado (`portal/compartilhado/:token` — §22.8)

- **Objetivo:** permitir enviar um relatório ou página da obra por WhatsApp sem exigir login, com **token, validade e revogação**. Nunca se usa link aberto e permanente para arquivo com dados pessoais.
- **Estado válido:** faixa "Link compartilhado, somente leitura. Válido até dd/mm/aaaa. O responsável pela obra pode desativá-lo a qualquer momento.", seguida apenas do conteúdo escolhido pelo engenheiro (ex.: título e data do relatório, avanço físico publicado e o botão de abrir o PDF por URL assinada curta). **Sem** endereço, nome do cliente, fotos com localização nem lista de outras obras.
- **Estados expirado, revogado e inexistente:** **uma única tela e um único texto**: **"Este link não está disponível. Ele pode ter expirado, ter sido desativado ou não existir. Se você precisa acessar este conteúdo, peça um novo link ao responsável pela obra."** Não revelar o motivo, a obra nem a empresa (mesma lógica da tela "Obra não encontrada", US-19). A resposta do servidor também deve ser indistinguível (mesmo status e corpo).
- **Regras de implementação [RECOMENDAÇÃO]:** token opaco e aleatório, guardado apenas como hash; validade curta por padrão; revogação imediata pelo engenheiro; `noindex` e `Referrer-Policy: no-referrer`; limite de tentativas por IP; acesso registrado em `audit_logs` sem dado pessoal desnecessário.
- **Protótipo:** botões "Link compartilhado (válido / expirado / revogado)" na faixa demonstrativa.

---

### Tela 1 — Lista de obras (`portal/obras` — US-19)

- **Objetivo:** dar ao cliente visão imediata de todas as obras vinculadas a ele.
- **Cabeçalho:** saudação com primeiro nome do cliente ("Olá, **[Nome]**") e breve subtítulo ("Acompanhe o andamento publicado das suas obras").
- **Card de cada obra:**
  - Foto de capa (`thumb`/`display` leve com `aspect-ratio: 16/9`, fallback visual limpo se sem capa).
  - Selo de situação em linguagem simples (ex.: `Em andamento`, `Obra entregue`, `Concluída`, `Aguardando início`, `Pausada`).
  - Nome da obra e endereço resumido (bairro/cidade — sem expor documentos pessoais).
  - **Barra de avanço físico publicado** (`progress_snapshots` com `published = true`), ex.: **44% concluído** + data da última publicação ("Atualizado em 28/11/2026").
  - Previsão de entrega (`dd/mm/aaaa`) quando informada.
  - Preview da última atualização publicada (título e data).
- **Caso pós-entrega ("Obra entregue"):** exibir **"Obra entregue em dd/mm/aaaa — histórico disponível para consulta"** (acesso somente leitura por no mínimo 5 anos após a entrega, §22.7). Esse acesso **não é prazo de garantia**. Somente quando a empresa informar o campo `warranty_until`, exibir em linha separada **"Prazo de garantia informado pela empresa: dd/mm/aaaa"**; sem o campo, nada sobre garantia aparece.
- **Estado vazio:** ilustração simples + "Ainda não há obras disponíveis na sua conta. Caso acredite que isso é um engano, fale com o responsável pela obra."
- **Regra de atalho [HIPÓTESE]:** mesmo quando o cliente tem apenas 1 obra, manter a lista acessível pelo botão "Minhas obras" no topo, mas permitir abrir diretamente o resumo da única obra se desejado na Fase B (a confirmar com o dono do projeto).

---

### Tela 2 — Resumo / Detalhes da obra (`portal/obras/:id` — US-19)

- **Objetivo:** responder em 5 segundos às perguntas que o cliente mais faz hoje no WhatsApp ("quanto já andou?", "o que está sendo feito?", "tem foto nova?", "qual a previsão?").
- **Blocos em ordem de prioridade:**
  1. **Hero da obra:** foto de capa, nome, situação, endereço resumido, responsável técnico (nome + registro profissional quando informado) e aviso sutil da data do último retrato publicado.
  2. **Cartão de progresso publicado:**
     - **Avanço físico publicado** (ex.: `44%`), barra de progresso acessível (`role="progressbar"`, `aria-valuenow`, `aria-valuemin="0"`, `aria-valuemax="100"`), e **Serviços conferidos pelo engenheiro** exibido separadamente (ex.: `8 de 18 serviços validados` ou percentual validado quando definido na pendência da etapa 3 §3) — **nunca** misturar execução física com validação técnica.
     - Legenda clara: *"Percentual referente à atualização publicada em dd/mm/aaaa."*
  3. **Datas principais:** início (`dd/mm/aaaa`) e previsão de entrega (`dd/mm/aaaa`), ou data de entrega quando concluída. O prazo de garantia só aparece, em item separado, se a empresa o informou (`warranty_until`); ele nunca é derivado do prazo de acesso ao histórico.
  4. **Resumo rápido das grandes etapas:** 3 a 5 grupos principais com barra mini e link "Ver todas as etapas →".
  5. **Última atualização publicada:** card resumido da publicação mais recente + link "Ver linha do tempo →".
  6. **Fotos recentes:** faixa horizontal/grade de até 4 miniaturas (`thumb`) com selo quando for "Serviço oculto" + link "Abrir galeria →".
  7. **Rodapé informativo:** divisão clara entre o que o sistema organiza e a responsabilidade do profissional habilitado ([03-glossario-textos-cliente.md](03-glossario-textos-cliente.md)).
- **Isolamento de URL direta (US-19 / teste Playwright da Fase B):**
  - Se o Cliente A1 abrir `/portal/obras/<id-obra-A2>` (ou qualquer ID inexistente/arquivado sem vínculo), o sistema exibe **exatamente a mesma tela neutra**: **"Obra não encontrada"** com botão "Voltar para minhas obras", sem nunca dizer "Acesso negado" ou confirmar que o ID existe.

---

### Tela 3 — Etapas da obra / EAP (`portal/obras/:id/etapas` — US-20)

- **Objetivo:** apresentar a árvore hierárquica da obra (grupos → subgrupos → serviços) em linguagem simples, sem expor pesos internos nem rascunhos não publicados.
- **Comportamento:**
  - Filtro rápido no topo: `Todas`, `Em execução`, `Concluídas`, `Validadas`, `Serviços ocultos`.
  - Cada **grupo** (ex.: *Infraestrutura*, *Supraestrutura*, *Alvenaria*) aparece como acordeão acessível (`<button aria-expanded>`) mostrando:
    - Nome do grupo, barra e percentual publicado do grupo (ex.: `100%`, `65%`).
    - Contagem resumida ("3 de 3 itens concluídos").
  - Ao expandir, lista subgrupos e **serviços visíveis ao cliente** (`visible_to_client = true`):
    - Nome do serviço + badge de status em linguagem simples (ver [02-guia-visual.md](02-guia-visual.md)):
      - `Validado pelo engenheiro` (quando finalizado e com FVS aprovada)
      - `Concluído` (quando finalizado e não exige inspeção)
      - `Em execução` (com percentual publicado do serviço, ex.: `60%`)
      - `Aguardando conferência` (quando execução finalizada e aguardando inspeção do engenheiro)
      - `Em correção` (quando reprovado/em correção e visível ao cliente)
      - `Não iniciado` · `Pausado`
    - Selo **`Serviço oculto`** (ícone de camadas/olho) quando `is_hidden_work = true`, com botão de ajuda rápida explicando o significado.
    - Atalho "Ver fotos (N)" quando houver fotos visíveis vinculadas àquele serviço.
  - Itens com `op_status` igual a `cancelled` ou `not_applicable` ou `visible_to_client = false` **não aparecem** (ou não confundem o cliente).

---

### Tela 4 — Galeria de fotos (`portal/obras/:id/fotos` — US-20)

- **Objetivo:** centralizar as fotos autorizadas da obra, com destaque de primeira classe para **serviços ocultos** (armaduras, fundações, tubulações embutidas, impermeabilizações — §19.7, §22.4).
- **Filtros (mobile-friendly, chips com scroll horizontal + select de etapa):**
  - **Chip em destaque:** **`Serviços ocultos`** (toggle liga/desliga com contador, ex.: `Serviços ocultos (6)`). Quando ativo, exibe faixa explicativa curta: *"Registros fotográficos de etapas que ficam dentro das paredes, pisos ou estrutura (como ferragens, tubulações e impermeabilização), preservados para consulta futura e manutenção."*
  - Filtro por **Etapa / Grupo** (ex.: Todas, Infraestrutura, Supraestrutura, Instalações hidrossanitárias…).
  - Filtro por **Período** (Mais recentes primeiro, agrupadas por mês/ano ou data de captura).
- **Grade de fotos:**
  - 2 colunas no celular, 3–4 colunas no tablet/desktop.
  - Carrega **exclusivamente variante `thumb`** (`loading="lazy"`, proporção fixa `4/3` para evitar salto de layout).
  - Cada item mostra legenda curta (ou nome do serviço), data de captura (`dd/mm/aaaa`) e selo "Serviço oculto" quando aplicável.
  - `alt` descritivo obrigatório (descrição da foto + serviço + local na obra — etapa 6 §7).
- **Lightbox / Visualizador detalhado:**
  - Carrega variante **`display`** (1920 px, **sem GPS no EXIF**) sob demanda via URL assinada curta.
  - Exibe: descrição, etapa/serviço vinculado, **local na obra** (pavimento/cômodo/elemento), data de captura (`dd/mm/aaaa HH:mm` em `America/Sao_Paulo`), selo "Serviço oculto" (se aplicável) e botão **"Baixar foto"** (baixa apenas a variante `display` sem GPS).
  - Navegação anterior/próxima por teclado (`ArrowLeft`, `ArrowRight`, `Escape` fecha, foco preso no modal (Tab e Shift+Tab circulam só dentro dele; o restante da página fica inerte) e devolvido ao botão de origem ao fechar). O mesmo vale para o diálogo "O que é serviço oculto?".

---

### Tela 5 — Linha do tempo (`portal/obras/:id/atualizacoes` — US-18, US-19)

- **Objetivo:** narrativa cronológica curada pelo engenheiro (`project_updates` com `published_at IS NOT NULL`), substituindo mensagens soltas no WhatsApp.
- **Filtros por tipo (chips simples):** `Todas`, `Avanço`, `Fotos`, `Conferências`, `Documentos`, `Prazos`, `Atenção`.
- **Card de atualização:**
  - Badge de categoria (ex.: "Etapa validada", "Avanço da obra", "Novas fotos", "Documento disponível", "Aviso de prazo").
  - Data de publicação (`dd/mm/aaaa`, fuso `America/Sao_Paulo`) e autor (ex.: "Publicado por Eng. Responsável (DEMONSTRATIVO)"; no protótipo, dados fictícios sem nome de pessoa real).
  - Título claro e texto em linguagem acessível.
  - Vínculo clicável à etapa/serviço relacionado (quando existir).
  - Grade compacta de até 3 miniaturas (`thumb`) com "+N fotos" abrindo o lightbox.
  - **Espaço reservado para Fase 0.1b (Brief C-03 — fora do escopo de G-02):** rodapé discreto reservado para o futuro componente de **ciência do cliente** (na Fase 0.1a não aparece botão funcional; no protótipo da Fase A é apenas indicado como área reservada C-03 para alinhar o layout).

---

### Tela 6 — Documentos e relatórios (`portal/obras/:id/documentos` — §22.5)

- **Objetivo:** disponibilizar somente os documentos autorizados (`documents.visible_to_client = true`) e relatórios publicados (`report_snapshots`).
- **Seções:**
  1. **Relatórios de andamento:** lista cronológica (ex.: "Relatório semanal — 22/11 a 28/11/2026") com data de emissão e botão "Abrir / Baixar PDF" (URL assinada curta).
  2. **Documentos da obra:** agrupados ou filtráveis por categoria em linguagem simples:
     - *Responsabilidade técnica (ART/RRT/TRT)* — com nota obrigatória: *"Cópia para consulta. A emissão e a baixa oficiais são realizadas pelo profissional no conselho de classe (CREA/CAU/CFT)."*
     - *Projetos* · *Licenças e alvará* · *Contrato e memorial* · *Manuais e garantias*.
  - Cada item exibe: título, categoria, número da versão (ex.: `v2`), data de disponibilização (`dd/mm/aaaa`) e ação "Visualizar PDF" (sempre somente a versão autorizada, nunca excluindo histórico).
- **Estado vazio:** "Nenhum documento foi disponibilizado nesta obra até o momento."

---

## 3. Estados transversais obrigatórios

| Estado | Comportamento esperado |
|---|---|
| **Carregamento** | *Skeletons* leves com dimensões fixas (zero CLS), sem spinners bloqueantes de tela cheia. |
| **Sem conexão / erro de rede** | Banner amigável: "Não foi possível carregar as informações agora. Verifique sua internet e tente novamente." + botão "Tentar novamente". |
| **URL assinada expirada (> 5 min)** | Renovação silenciosa de URL ao abrir foto/documento ou botão "Recarregar imagem" se a sessão expirou. |
| **Obra não encontrada / sem acesso** | Tela única e neutra **"Obra não encontrada"** (mesmo conteúdo para ID inválido e obra de outro cliente), com botão "Voltar para minhas obras". |
| **Obra entregue** | Banner no topo: "Obra entregue em dd/mm/aaaa — histórico disponível para consulta" (somente leitura). Se a empresa informou, linha separada: "Prazo de garantia informado pela empresa: dd/mm/aaaa". |
| **Link compartilhado inválido** | Tela neutra única "Este link não está disponível", igual para expirado, revogado e inexistente (ver Tela 0b). |

## Pendências

- Confirmar com o dono do projeto se cliente com apenas 1 obra deve cair direto no Resumo da obra ou sempre passar pela tela "Minhas obras".
- Confirmar como o "percentual validado" será resumido no cartão da obra (percentual ponderado vs. contagem "X de Y serviços validados" — ligado à pendência da etapa 3 §3).

## Próximo passo

Aplicar o guia visual ([02-guia-visual.md](02-guia-visual.md)) e o glossário ([03-glossario-textos-cliente.md](03-glossario-textos-cliente.md)) no protótipo navegável (`prototypes/portal/`).
