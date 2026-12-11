# 04 — Orçamento de desempenho do Portal do Cliente

**Data:** 01/12/2026 · **Base:** Prompt mestre §22.9, §32; Brief G-02 (Fase A e Fase B); ADR-0004; ADR-0007.

## 1. Metas objetivas (definição de pronto da Fase B)

| Métrica | Meta | Cenário de medição |
|---|---|---|
| **1ª tela útil (LCP — Largest Contentful Paint)** | **< 3,0 s** (ideal ≤ 2,5 s) | Android de entrada (CPU 4× throttle), **4G** (1,6 Mbps down / 750 Kbps up / 150 ms RTT — perfil Lighthouse Mobile) |
| **FCP (First Contentful Paint)** | **≤ 1,8 s** | Idem |
| **CLS (Cumulative Layout Shift)** | **≤ 0,05** (meta WCAG/CWV < 0,1) | Dimensões fixas (`aspect-ratio` / `width` + `height`) em todas as capas e miniaturas |
| **INP (Interaction to Next Paint)** | **≤ 200 ms** | Expansão de etapas, troca de filtros e abertura do lightbox |
| **Lighthouse Mobile — Performance** | **≥ 80** (meta interna ≥ 90) | Medido em CI / Playwright contra build de produção |
| **Lighthouse Mobile — Accessibility / axe-core** | **≥ 95** e **0 violações sérias/críticas** | `@axe-core/playwright` em todas as rotas do portal |

---

## 2. Orçamento de payload por rota (transferência comprimida Brotli/Gzip)

| Recurso | Orçamento máximo (comprimido) | Estratégia técnica |
|---|---:|---|
| HTML inicial (`/index.html`) | **≤ 5 KB** | SPA mínima, sem scripts bloqueantes de terceiros |
| JS inicial do portal (chunk `client-portal` + Vue core + Supabase client mínimo) | **≤ 95 KB** | **Rotas lazy** em `src/features/client-portal/`; o cliente **nunca** carrega Dexie/fila offline de campo, bibliotecas de PDF, Chart.js nem código do painel admin |
| CSS do portal | **≤ 15 KB** | CSS modular / utilitários enxutos sem frameworks pesados; variáveis CSS nativas para `brand_color` |
| Fontes externas (webfonts) | **0 KB** [FATO, PERF-02b] | Stack nativa do sistema (`system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif`) elimina 100–250 ms de RTT e evita FOIT/FOUT em 4G. Barlow só nas telas da equipe (`src/shared/ui/fonts.css`, carregada fora de `/portal/*`); antes do PERF-02b o portal baixava 3 arquivos Barlow (~67 KB) |
| Ícones | **≤ 6 KB** | SVGs inline mínimos (apenas os ~15 ícones usados no portal), zero icon-font |
| Dados JSON iniciais (view/RPC de resumo da obra) | **≤ 15 KB** | Uma única consulta agregada por tela (views/RPCs específicas do portal, sem N+1) |
| Imagem principal (capa da obra — LCP) | **≤ 90 KB** | Variante otimizada WebP/JPEG, `fetchpriority="high"`, `decoding="async"`, `aspect-ratio: 16/9` |
| **Total 1ª tela (Lista ou Resumo da obra)** | **≤ 226 KB** | Em 4G de 1,6 Mbps (~200 KB/s úteis), transfere em **~1,1 s** + ~0,6 s TLS/TTFB + ~0,5 s parse/render = **~2,2 s** (margem segura abaixo de 3,0 s) |

---

## 3. Regras obrigatórias de imagens e mídia (ADR-0004 + G-02)

1. **Listas, resumo e grade da galeria usam exclusivamente `thumb` (~320 px, ~25–45 KB):**
   - Nunca carregar `display` (1920 px, ~500 KB) dentro de cards ou grades de galeria.
   - Em uma grade com 24 fotos, `thumb` consome ~0,8 MB total vs. ~12 MB com `display` (**economia de ~93% de dados móveis do cliente e de egress do Supabase**).
2. **Carregamento preguiçoso e proteção contra CLS:**
   - Todas as imagens fora da primeira dobra usam `loading="lazy"` e `decoding="async"`.
   - Todo container de imagem declara `aspect-ratio` (`16/9` para capa, `4/3` para grade da galeria) e fundo placeholder neutro, garantindo CLS ≈ 0.
3. **Variante `display` (sem GPS) somente sob demanda no Lightbox:**
   - A URL assinada curta (ex.: 5 min, ADR-0004) da variante `display` só é requisitada quando o cliente toca na foto.
   - Pré-carregamento opcional de no máximo **1 foto adjacente** no lightbox após a foto atual carregar.
   - A variante `original` **nunca** é exposta nem referenciada no portal do cliente.
4. **Paginação obrigatória:**
   - Galeria: **24 fotos por página** ("Carregar mais fotos").
   - Linha do tempo: **15 atualizações por página**.
   - Documentos: **20 itens por página**.

---

## 4. Isolamento de bundle e cache (integração com ADR-0007)

- **Code splitting estrito no Vite:**
  - `src/features/client-portal/` é carregado via importação dinâmica (`() => import('@/features/client-portal/routes')`).
  - Nenhuma dependência do modo campo (Dexie, compressor de imagem, gerador de UUID/SHA-256 de câmera) ou do painel admin (gráficos, editores de EAP/FVS) pode ser importada no chunk do portal.
- **Headers HTTP (Cloudflare Pages `_headers`, ADR-0007):**
  - `/assets/*`: `Cache-Control: public, max-age=31536000, immutable` (revisitas quase instantâneas).
  - `/index.html` e `/sw.js`: `Cache-Control: no-cache, must-revalidate`.
  - Compressão Brotli automática na CDN Cloudflare (PoPs em SP/RJ/regiões do Brasil).
- **Resiliência em celulares simples:**
  - Sem animações pesadas (`box-shadow` animadas, `backdrop-filter: blur()` em listas longas ou parallax) — apenas transições CSS leves em `transform`/`opacity` respeitando `@media (prefers-reduced-motion: reduce)`.
  - DOM enxuto: grupos da EAP iniciam recolhidos (exceto o grupo em andamento) para reduzir o número de nós renderizados simultaneamente.

---

## 5. Protocolo de verificação na Fase B

Antes de declarar a Fase B concluída (critério de pronto de G-02):
1. Verificar tamanho dos chunks do portal no output de `npm run build` (garantir JS inicial do portal ≤ 95 KB gzip/brotli).
2. Executar **Lighthouse CLI** em modo mobile (throttling padrão 4G + CPU 4×) sobre o build de produção: exigir **Performance ≥ 80**, **Accessibility ≥ 95**, **LCP < 3,0 s**.
3. Executar suite **Playwright** em perfil mobile Android (360×800) validando:
   - nenhuma requisição para variante `display` ou `original` durante o carregamento inicial da galeria (somente `thumb`);
   - `@axe-core/playwright` sem violações `serious` ou `critical`;
   - navegação completa por teclado (`Tab`, `Enter`, `Escape`, setas no lightbox).

## Pendências

- Definir na Fase B (junto aos módulos 2, 3 e 4) o contrato exato das views/RPCs de leitura do portal para garantir payload ≤ 15 KB por tela sem consultas N+1.

## Próximo passo

Finalizar [02-guia-visual.md](02-guia-visual.md) com os contrastes WCAG verificados e construir o protótipo navegável em `prototypes/portal/`.
