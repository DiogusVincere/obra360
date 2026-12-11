# 02 — Guia visual, acessibilidade (WCAG 2.1 AA) e tema da empresa

**Data:** 01/12/2026 · **Base:** Prompt mestre §22, §32; Brief G-02 (Fase A); `AGENTS.md` §6.

> Todos os contrastes abaixo foram calculados matematicamente segundo a fórmula de luminância relativa da **WCAG 2.1** (mínimo **4,5:1** para texto normal, **3,0:1** para texto grande ≥ 18 pt / 14 pt bold e componentes gráficos/bordas).

---

## 1. Princípios visuais do Portal do Cliente

1. **Calma e clareza:** fundo predominantemente claro (`#F8FAFC`) e cartões brancos (`#FFFFFF`) com espaçamento generoso — a foto da obra e o avanço são os protagonistas, não tabelas densas.
2. **Identidade do engenheiro/construtora em primeiro plano:** cor da marca (`organizations.brand_color`) e logotipo (`organizations.logo_path`) dão aparência profissional sem jamais comprometer legibilidade ou contraste.
3. **Nunca depender apenas de cor:** todo selo de status combina **ícone SVG + rótulo textual explícito + contraste AA**.
4. **Conforto no celular com uma mão:** alvos de toque mínimos de **44×44 px** (ideal 48 px na navegação inferior), tipografia legível sob luz externa (mínimo 16 px no corpo) e foco visível de alto contraste para teclado.
5. **Nome da plataforma configurável:** referências à plataforma usam exclusivamente `APP_NAME` (variável `VITE_APP_NAME`), nunca fixo no código (`AGENTS.md` §6).

---

## 2. Tipografia e escala

- **Família [FATO, PERF-02b]:** stack nativa do sistema (`system-ui, -apple-system, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif`) — zero custo de download em 4G e excelente legibilidade no Android de entrada (ver [04-orcamento-desempenho.md](04-orcamento-desempenho.md)).
  - Implementado: as fontes Barlow e Barlow Condensed (telas da equipe) ficam em `src/shared/ui/fonts.css`, importado pelo `main.ts` só fora das rotas `/portal/*`. No portal não há `@font-face` de Barlow; títulos e textos que antes herdavam Barlow de `base.css` agora caem no fallback do sistema (`system-ui`). Muda o desenho das letras e a largura dos títulos (Barlow Condensed é mais estreita, então algum título pode quebrar linha antes). Tamanhos, pesos, cores e espaçamentos não mudaram. Antes e depois no PR do PERF-02b.
- **Números tabulares:** aplicar `font-variant-numeric: tabular-nums` em percentuais (`44%`), datas (`dd/mm/aaaa`) e contadores para evitar deslocamento horizontal.

| Papel tipográfico | Tamanho | Peso | Altura de linha | Uso |
|---|---|---|---|---|
| Título da obra (`h1`) | `1,5rem` (24 px) | 700 | 1,25 | Cabeçalho da lista e detalhes da obra |
| Título de seção (`h2`) | `1,125rem` (18 px) | 700 | 1,3 | Títulos de blocos e grupos da EAP |
| Título de cartão (`h3`) | `1rem` (16 px) | 600 | 1,35 | Nome de serviço, atualização, documento |
| Corpo padrão | `1rem` (16 px) | 400 | 1,5 | Textos de atualizações e explicações |
| Metadado / legenda | `0,875rem` (14 px) | 500 | 1,4 | Datas, local na obra, autor |
| Selo / badge | `0,8125rem` (13 px) | 600 | 1,2 | Rótulos de status (sempre com ícone) |
| Percentual destaque | `2rem` (32 px) | 800 | 1,1 | Avanço físico publicado no cartão principal |

---

## 3. Paleta neutra e semântica (WCAG 2.1 AA verificado)

### 3.1. Neutros

| Token | Hex | Uso | Contraste verificado |
|---|---|---|---|
| `--surface-page` | `#F8FAFC` | Fundo geral da página | Base |
| `--surface-card` | `#FFFFFF` | Cartões, cabeçalho, modais | Base |
| `--text-primary` | `#111827` | Títulos e texto principal | **17,74:1** sobre `#FFFFFF` (AAA) |
| `--text-secondary` | `#4B5563` | Subtítulos, datas, metadados | **7,56:1** sobre `#FFFFFF` · **7,22:1** sobre `#F8FAFC` (AAA) |
| `--border-subtle` | `#E2E8F0` | Divisórias decorativas de cartão | Decorativo |
| `--border-strong` | `#64748B` | Bordas de inputs, chips e botões secundários | **4,76:1** sobre `#FFFFFF` (AA componentes ≥ 3:1) |
| `--focus-ring` | `#1D4ED8` | Anel de foco de teclado (`outline: 3px solid`, `offset: 2px`) | Alta visibilidade em fundos claros |

### 3.2. Componentes de status em linguagem simples

| Status no portal | Texto (Hex) | Fundo (Hex) | Contraste | Ícone sugerido |
|---|---|---|---|---|
| **Validado pelo engenheiro** | `#1E40AF` | `#EFF6FF` | **8,01:1** (AAA) | Escudo com check (`shield-check`) |
| **Concluído** | `#065F46` | `#ECFDF5` | **7,29:1** (AAA) | Círculo com check (`check-circle`) |
| **Em execução** | `#92400E` | `#FFFBEB` | **6,84:1** (AA+) | Relógio / atividade (`clock`) |
| **Aguardando conferência** | `#5B21B6` | `#F5F3FF` | **8,19:1** (AAA) | Prancheta / lupa (`clipboard-check`) |
| **Não iniciado** | `#374151` | `#F3F4F6` | **9,37:1** (AAA) | Círculo tracejado (`circle`) |
| **Em correção** | `#991B1B` | `#FEF2F2` | **7,60:1** (AAA) | Triângulo de atenção (`alert-triangle`) |
| **Pausado** | `#374151` | `#F3F4F6` | **9,37:1** (AAA) | Ícone pausa (`pause-circle`) |
| **Serviço oculto** *(selo informativo)* | `#0F766E` | `#F0FDFA` | **5,25:1** (AA) | Camadas (`layers`) |

---

## 4. Tema derivado de `organizations.brand_color` + logotipo

Como cada empresa cliente (tenant) configura livremente `organizations.brand_color` (inclusive cores muito claras como amarelo, bege ou azul-claro), o portal **nunca** deve aplicar `brand_color` diretamente como cor de texto sobre branco ou assumir texto branco sobre `brand_color`.

### 4.1. Algoritmo determinístico de geração de tokens (CSS/TS)

Dada qualquer cor hexadecimal `brand_color` (com fallback seguro `#1B4332` se ausente ou inválida):

1. Calcular a **luminância relativa** $L$ conforme WCAG 2.1.
2. **`--brand-primary`:** a cor escolhida pela empresa (usada em fundos de botão primário, faixa de destaque no topo e barra de progresso).
3. **`--brand-on-primary` (texto sobre botão/fundo da marca):**
   - Comparar contraste de `#FFFFFF` vs. `#111827` sobre `--brand-primary`; escolher a de maior contraste (garante sempre **≥ 4,5:1**, na prática **> 7:1** para qualquer cor do espectro RGB).
4. **`--brand-ink` (cor da marca usada como texto/link/ícone sobre fundo branco `#FFFFFF`):**
   - Se `contraste(brand_color, #FFFFFF) ≥ 4,5:1` → usa `brand_color` diretamente.
   - Caso contrário (cor clara!) → escurece iterativamente os canais RGB (multiplicador `0,92` por passo) até atingir **contraste ≥ 4,6:1** sobre `#FFFFFF`.
5. **`--brand-soft`:** tinta suave da marca (mistura ~8% da marca com `#FFFFFF`, usada apenas em superfícies de destaque com texto `--text-primary` ou `--brand-ink`).
6. **Barra de progresso:** se `contraste(brand_color, #E2E8F0) < 3,0:1` (cor muito clara contra a trilha cinza), usar `--brand-ink` no preenchimento da barra para cumprir WCAG 1.4.11 (contraste não textual ≥ 3:1).

### 4.2. Validação obrigatória — Cor escura vs. Cor clara

| Caso de teste | `brand_color` | `--brand-on-primary` (botão/badge) | `--brand-ink` (texto sobre `#FFFFFF`) | Resultado WCAG 2.1 AA |
|---|---|---|---|---|
| **Cor escura** *(ex.: Construtora Modelo, fictícia)* | `#1B4332` (Verde Engenharia) | `#FFFFFF` → **11,08:1** | `#1B4332` → **11,08:1** | **APROVADO (AAA)** |
| **Cor clara** *(ex.: Atelier Solar)* | `#F2C94C` (Amarelo Obra) | `#111827` → **11,18:1** *(texto branco falharia: 1,59:1!)* | `#87702A` (auto-escurecido) → **4,79:1** *(amarelo puro falharia: 1,59:1!)* | **APROVADO (AA/AAA)** |
| **Cor clara fria** *(teste extra)* | `#7ED6DF` (Ciano Claro) | `#111827` → **10,62:1** | `#46777C` (auto-escurecido) → **5,01:1** | **APROVADO (AA/AAA)** |

### 4.2.1. Botão primário com cor de marca clara

Cor de marca clara (ex.: `#F2C94C` sobre fundo branco = 1,59:1) falha o contraste de componente (WCAG 1.4.11, mínimo 3:1). O botão primário tem **borda de 2 px em `--brand-ink`** (sempre ≥ 4,5:1 sobre branco), de modo que o limite do botão fique perceptível mesmo com preenchimento claro.

### 4.2.2. Leitura de contraste do seletor de tema (protótipo)

O texto de contraste da faixa demonstrativa é **calculado** com a fórmula de luminância relativa da WCAG 2.1 a cada troca de cor (texto do botão, texto da marca sobre branco, barra sobre a trilha, borda do botão) e mostra ✓ ou ✗ conforme o mínimo (4,5:1 texto, 3:1 componente). A região usa `aria-live="off"` e a atualização tem debounce de 150 ms, para não sobrecarregar leitores de tela ao arrastar o seletor de cor.

### 4.3. Regras para o logotipo (`organizations.logo_path`)

- **Cabeçalho sempre sobre superfície branca (`#FFFFFF`)** com uma **faixa superior de 4 px** em `--brand-primary` (ou `--brand-ink` se muito clara).
- **Por quê?** A maioria dos logotipos de construtoras e engenheiros brasileiros tem traço escuro ou fundo transparente desenhado para papel branco; colocá-los sobre fundo colorido costuma destruir o contraste ou exigir versão negativa que o cliente não possui.
- **Dimensões:** altura máxima `36 px`, largura máxima `160 px`, `object-fit: contain`, `alt="Logotipo de {nomeDaEmpresa}"`.
- **Fallback sem logotipo:** monograma quadrado `36×36 px` com fundo `--brand-primary`, texto `--brand-on-primary` (2 iniciais da empresa) ao lado do nome da organização.

---

## 5. Diretrizes de acessibilidade adicionais (WCAG 2.1 AA)

- **Skip link:** primeiro elemento focável da página (`Pular para o conteúdo principal`).
- **Landmarks semânticos:** `<header>`, `<nav aria-label="...">`, `<main>`, `<footer>`, hierarquia única de `<h1>` → `<h2>` → `<h3>`.
- **Acordeões da EAP:** implementados com `<button type="button" aria-expanded="..." aria-controls="...">`.
- **Lightbox da galeria e demais diálogos:** `role="dialog" aria-modal="true"`, foco inicial no botão "Fechar", **foco preso** (Tab/Shift+Tab circulam dentro do diálogo e o fundo recebe `inert`), `Escape` fecha, setas navegam, foco retorna ao botão que abriu o modal (WCAG 2.4.3).
- **Tamanhos mínimos:** texto de interface a partir de 14 px (selos de status 13 px, sempre com ícone) e alvos de toque a partir de 44 px, inclusive na faixa demonstrativa.
- **Atributo `hidden`:** o CSS inclui `[hidden] { display: none !important; }` para que elementos ocultos nunca reapareçam por causa de `display` definido em classes.
- **Fase B (Vue):** exibir texto sempre com interpolação `{{ }}`; nunca usar `v-html` com conteúdo vindo do banco.
- **Movimento reduzido:** respeitar `@media (prefers-reduced-motion: reduce)` desativando transições.
- **Testes automatizados na Fase B:** `@axe-core/playwright` em todas as telas + teste com cor clara e cor escura + navegação completa apenas por teclado.

## Pendências

- Validar com o dono do projeto o layout visual no protótipo navegável (`prototypes/portal/index.html`) testando o alternador de tema (cor escura, cor clara e seletor livre).

## Próximo passo

Abrir e revisar o protótipo em `prototypes/portal/index.html` e colher validação de `revisor-engenharia-civil` nos textos.
