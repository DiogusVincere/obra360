# Design do Portal do Cliente — Fase A (G-02)

**Data:** 01/12/2026 · **Brief:** [G-02 — Portal do cliente](../../delegacao/G-02-portal-cliente.md) · **Fatia:** 0.1a · **Status:** Proposto (aguardando revisão e aprovação do dono do projeto e do subagente `revisor-engenharia-civil`)

## Visão geral

O Portal do Cliente é um ambiente **somente leitura**, pensado primeiro para **celular em 4G**, que apresenta o andamento da obra de forma clara, visual e confiável — **não** uma versão reduzida do painel administrativo nem do modo de campo (prompt mestre §8.3, §22).

> **Escopo da Fase A:** especificação de fluxos, guia visual acessível (WCAG 2.1 AA), glossário de linguagem simples, orçamento de desempenho e protótipo navegável estático com dados **DEMONSTRATIVOS** fora de `src/`.
> **Fora do escopo deste pacote:** painel administrativo, modo de campo, componente de ciência do cliente (brief C-03), geração de PDFs (C-03), notificações push e integração com banco de dados (Fase B, após merge dos módulos 2, 3 e 4).

## Documentos desta entrega

| Arquivo | Conteúdo |
|---|---|
| [01-fluxo-telas.md](01-fluxo-telas.md) | Mapa de telas, jornada completa (link mágico/convite ou link compartilhado → lista de obras → detalhes → etapas → galeria com filtro "serviços ocultos" → linha do tempo → documentos/relatórios) e estados vazios/erro/isolamento. |
| [02-guia-visual.md](02-guia-visual.md) | Tipografia, paleta neutra/semântica com contrastes WCAG 2.1 AA verificados, regra de tema dinâmico via `organizations.brand_color` + logotipo (testada com cor escura e cor clara) e componentes de status. |
| [03-glossario-textos-cliente.md](03-glossario-textos-cliente.md) | Tradução de jargões de engenharia para linguagem simples, limites normativos/legais (AGENTS.md §4), separação entre execução/validação/ciência/aceite e microcopy pronta. |
| [04-orcamento-desempenho.md](04-orcamento-desempenho.md) | Orçamento de carregamento (< 3 s em 4G com Android de entrada), política de imagens (`thumb` em listas, `display` sem GPS no detalhe), roteamento lazy e critérios de teste da Fase B. |
| [Protótipo navegável](../../../prototypes/portal/index.html) | Protótipo HTML/CSS/JS estático navegável (fora de `src/`), com dados **DEMONSTRATIVOS**, alternador de tema (cor escura vs. cor clara), tela de link compartilhado (válido/expirado/revogado) e todas as telas da Fase A. **Como abrir:** dê duplo clique em `prototypes/portal/index.html` (funciona via `file://`, sem servidor nem build; o script é clássico com `defer`). |

## Regra central de visibilidade (Modelo de domínio §3, regra 5)

Em **todas** as telas do portal, o cliente **somente** visualiza:
1. Obras vinculadas a ele em `project_clients` (tentativa de acessar URL de outra obra retorna **"Obra não encontrada"**, sem revelar se o ID existe — US-19).
2. Progresso físico e por etapa proveniente exclusivamente do **último `progress_snapshots` com `published = true`** (nunca o cálculo ao vivo do canteiro).
3. Nós da EAP (`wbs_nodes`), fotos (`attachments`) e não conformidades (`nonconformities`) explicitamente marcados com `visible_to_client = true`.
4. Publicações da linha do tempo (`project_updates`) com `published_at IS NOT NULL`.
5. Documentos (`documents`) com `visible_to_client = true` e relatórios (`report_snapshots`) publicados.
6. Fotos sempre na variante `thumb` (listas) ou `display` (visualização/download), **sem geolocalização EXIF** e via URL assinada de curta duração. Nunca expor `original_key`, `audit_logs`, `progress_entries` nem `inspections` em rascunho.

## Pendências

- Aprovação desta Fase A pelo dono do projeto e revisão dos textos pelo subagente `revisor-engenharia-civil`.
- Merge dos Módulos 2 (C-01), 3 (EAP + progresso) e 4 (Fotos + offline) para liberar a **Fase B** (`src/features/client-portal/`).

## Próximo passo

Abrir o protótipo em `prototypes/portal/index.html` para validação visual (testando tema escuro, tema claro, filtro "Serviços ocultos" e estados de erro/vazio) e revisar o glossário de textos antes da implementação da Fase B.
