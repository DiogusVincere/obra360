# Brief G-02 — Portal do cliente (design e implementação)

**Responsável:** Gemini · **Branches:** `design/g-02-portal` (fase A) e `feat/g-02-portal-cliente` (fase B) · **Fatia:** 0.1a

## Objetivo
Portal simples, claro e profissional para o cliente acompanhar a obra no celular. **Não é** uma versão reduzida do painel (prompt §8.3).
Somente leitura; a ciência é componente do brief C-03.

## Leia antes
`AGENTS.md`; prompt mestre §3.4 (proposta de valor ao cliente), §8.3, §21, §22; modelo de domínio (regra 5 de visibilidade); backlog E7 (US-18 a US-21).

## Fase A — design (pode começar agora, sem banco)
Entregar em `docs/design/portal/`:
1. Fluxo de telas: login por link mágico/convite → lista de obras → detalhes → etapas (EAP) → galeria (filtro "serviços ocultos") → linha do tempo → documentos/relatórios.
2. Protótipo navegável (HTML/Vue estático em `prototypes/portal/`, fora de `src/`) com dados **DEMONSTRATIVOS** identificados.
3. Guia visual: tipografia, cores com contraste WCAG 2.1 AA, tema derivado de `organizations.brand_color` + logotipo (testar com cor clara e escura), componentes de status em linguagem simples (ex.: "Concluído", "Em execução", "Validado pelo engenheiro").
4. Glossário de textos ao cliente: troca de jargão por linguagem simples, sem prometer conformidade ou garantia.
5. Orçamento de desempenho: 1ª tela < 3 s em 4G com Android de entrada; imagens só `thumb` em listas.

## Fase B — implementação (após módulos 2, 3 e 4 mergeados)
- `src/features/client-portal/` (exceto componente de ciência), rotas lazy, sem acesso a qualquer dado não publicado.
- Consome apenas views/RPCs de leitura do portal; se faltar alguma, **propor** a migração no PR (não editar migrações existentes).
- Progresso exibido = último `progress_snapshots` com `published = true`, nunca o cálculo ao vivo.
- Fotos via URL assinada curta, variante `display` (sem GPS).
- Estados vazios e de erro amigáveis; funciona sem JavaScript pesado em celular simples.

## Fora do escopo
Painel administrativo, modo de campo, ciência, PDFs, notificações push.

## Pronto quando
- Fase A: revisada e aprovada pelo dono do projeto (e pelo subagente `revisor-engenharia-civil` quanto aos textos).
- Fase B: Playwright — cliente A1 não acessa obra A2 por URL direta (resposta "não encontrado", sem revelar existência); itens não publicados não aparecem; `@axe-core/playwright` sem violações sérias/críticas; navegação por teclado; Lighthouse mobile com desempenho ≥ 80; lint, type-check, testes verdes, saída no PR.
