# ADR-0007 — Hospedagem do frontend e CDN

**Status:** Proposto (01/12/2026) · **Data:** 01/12/2026 · **Brief:** [G-01](../delegacao/G-01-adr-hospedagem-custos.md)

> Legenda: **[FATO]** confirmado em documentação oficial · **[HIPÓTESE]** premissa de trabalho · **[RECOMENDAÇÃO]** proposta técnica.
> **Aviso:** todos os preços, cotas e termos abaixo foram consultados em **01/12/2026** e devem ser **conferidos na data** da contratação.

## Contexto

O frontend do produto (`APP_NAME`, provisoriamente Obra360) é uma **SPA/PWA em Vue 3 + TypeScript + Vite** (prompt mestre §35.1, §40), com:
- operação offline-first no canteiro via Service Worker (Workbox) e IndexedDB (ADR-0003);
- portal do cliente acessado em celulares Android de entrada sobre 4G no Brasil (meta de 1ª tela < 3 s, §32);
- backend 100% no Supabase (ADR-0001), logo o frontend é um **build estático (`dist/`)** sem SSR;
- equipe de desenvolvimento solo, buscando custo previsível, deploy automatizado via GitHub Actions e uso comercial lícito desde o MVP (Renan em 2027) até o futuro SaaS.

## Decisão [RECOMENDAÇÃO]

Adotar **Cloudflare Pages (plano Free)** para hospedagem da SPA/PWA no MVP e na fase inicial de crescimento, com:
1. **Deploy via GitHub Actions** (`cloudflare/wrangler-action` / `wrangler pages deploy dist`), mantendo o pipeline único de CI (lint → type-check → Vitest → pgTAP → Playwright → build → deploy) e sem consumir a cota de builds da Cloudflare.
2. **Domínio próprio `.com.br` + HTTPS automático** (Universal SSL / TLS 1.3 via DNS Cloudflare, gratuito).
3. **Fallback de SPA** nativo do Cloudflare Pages (rotas não encontradas servem `/index.html` com status 200 quando não há `404.html` na raiz) e previews por branch/PR para validação.
4. **Arquivo `public/_headers`** versionado no repositório definindo:
   - **Headers de segurança e CSP:** `Content-Security-Policy` restritiva (permitindo apenas `'self'` e o domínio específico do projeto Supabase em `connect-src` e `img-src`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (liberando `camera=(self)` apenas para o modo campo).
   - **Política de cache para PWA/Service Worker:**
     - `/sw.js`, `/registerSW.js`, `/manifest.webmanifest` e `/index.html`: `Cache-Control: no-cache, must-revalidate` (evita Service Worker preso em versão antiga no canteiro).
     - `/assets/*` (arquivos gerados pelo Vite com hash de conteúdo): `Cache-Control: public, max-age=31536000, immutable`.
5. **Caminho de evolução (Cloudflare Workers Static Assets):** **[FATO]** a própria Cloudflare passou a recomendar *Workers Static Assets* como plataforma principal para novos projetos com lógica de borda, mantendo o Cloudflare Pages plenamente suportado ([Cloudflare Docs — Pages](https://developers.cloudflare.com/pages/), consultado em 01/12/2026). Como o artefato do projeto é estático (`dist/`), a migração futura de Pages para Workers Static Assets (caso surja necessidade de headers dinâmicos ou lógica edge) exige apenas um arquivo `wrangler.jsonc` e troca do comando para `wrangler deploy`, sem reescrever o frontend.

## Alternativas (comparativo técnico e comercial)

Todos os dados abaixo foram consultados nas fontes oficiais em **01/12/2026** **[conferir na data]**.

| Critério | **Cloudflare Pages** (recomendado) | Vercel | Netlify | AWS S3 + CloudFront (próprio) | Supabase Storage (estático) |
|---|---|---|---|---|---|
| **Preço plano gratuito** | **US$ 0/mês** [FATO] | US$ 0/mês (Hobby) [FATO] | US$ 0/mês (Free) [FATO] | Free Tier permanente: 1 TB egress + 10M reqs/mês (CloudFront); S3 pago por GB/req (~centavos) [FATO] | Incluído no plano Pro (US$ 25/mês do backend), mas compartilha cota [FATO] |
| **Preço plano pago** | US$ 20/mês (Workers Paid/Pro para mais builds/arquivos) [FATO] | **US$ 20/usuário/mês** (Pro) [FATO] | US$ 9/mês (Personal, 1.000 créditos) ou US$ 20/mês (Pro, 3.000 créditos) [FATO] | Acima de 1 TB: ~US$ 0,25–0,26/GB na América do Sul + S3 `sa-east-1` (~US$ 0,0405/GB) [FATO] | Excedente: US$ 0,09/GB uncached ou US$ 0,03/GB cached [FATO] |
| **Uso comercial no gratuito** | **Permitido** [FATO] | **Proibido** nos Termos (Hobby só uso pessoal/não comercial) [FATO] | **Permitido** [FATO] | **Permitido** [FATO] | Permitido (plano pago do backend) [FATO] |
| **Limites do gratuito** | Banda e requisições estáticas **ilimitadas**; 500 builds/mês (CI nativo), 1 concorrente; 20.000 arquivos/site; 25 MiB/arquivo [FATO] | 100 GB Fast Data Transfer/mês; pausa rígida ao exceder; sem uso comercial [FATO] | **300 créditos/mês** (banda = 20 créditos/GB → máx. ~15 GB/mês se não houver outros consumos); pausa rígida ao atingir limite [FATO] | 1 TB/mês egress + 10M reqs/mês (CloudFront); S3 cobra armazenamento/GETs mínimos [FATO] | Compartilha 250 GB uncached / 250 GB cached do backend [FATO] |
| **CDN no Brasil** | **Excelente** — PoPs em SP (`IX.br`), RJ e dezenas de cidades via parceria com ISPs locais [FATO] | **Boa** — PoP em São Paulo (`gru1`); tráfego excedente em `gru1` custa US$ 0,22/GB [FATO] | **Boa** — PoP em São Paulo via rede CDN parceira [HIPÓTESE/FATO] | **Boa** — Edge locations em SP, RJ e Fortaleza [FATO] | CDN gerenciada para objetos de storage, não otimizada para roteamento SPA [FATO] |
| **Headers de segurança / CSP** | Arquivo `_headers` (até 100 regras, 2.000 chars/linha) [FATO] | `vercel.json` completo e flexível [FATO] | `_headers` ou `netlify.toml` (apenas arquivos estáticos) [FATO] | CloudFront Response Headers Policy (configuração manual/IaC) [FATO] | **Não suporta** headers CSP customizados por rota de forma nativa [FATO] |
| **Cache do Service Worker** | Controle fino por caminho em `_headers` (`no-cache` em `/sw.js` e `immutable` em `/assets/*`) [FATO] | Controle fino em `vercel.json` [FATO] | Controle fino em `_headers` / `netlify.toml` [FATO] | Requer Behaviors distintos por path + invalidação no CI [FATO] | **Inadequado** — sem controle fino de revalidação e fallback SPA [FATO] |
| **Deploy via GitHub Actions** | Nativo via `cloudflare/wrangler-action` [FATO] | Nativo via Vercel CLI / Action [FATO] | Nativo via Netlify CLI / Action [FATO] | `aws s3 sync` + `aws cloudfront create-invalidation` [FATO] | Script customizado de upload, sem preview por PR [FATO] |
| **Domínio próprio + HTTPS** | Sim, gratuito e automático [FATO] | Sim, gratuito e automático [FATO] | Sim, gratuito e automático [FATO] | Sim (ACM gratuito + Route 53 pago US$ 0,50/zona/mês ou DNS externo) [FATO] | Complexo (requer proxy reverso para domínio raiz e SPA fallback) [FATO] |

### Por que as alternativas foram descartadas no MVP

- **Vercel:** o plano Hobby **proíbe uso comercial** ([Vercel Fair Use / Plan Terms](https://vercel.com/pricing), consultado em 01/12/2026). Para usar legalmente com Renan ou clientes pagantes seria obrigatório o plano Pro (**US$ 20/mês**, ~R$ 111/mês) só para servir arquivos estáticos, quase dobrando o custo mensal do MVP sem ganho técnico para uma SPA Vue sem SSR.
- **Netlify:** permite uso comercial no Free, mas o modelo de **300 créditos/mês** (~15 GB/mês de banda somando deploys de produção) aplica **pausa rígida** do site ao esgotar os créditos ([Netlify Pricing](https://www.netlify.com/pricing/), consultado em 01/12/2026) — risco operacional inaceitável para obras em campo caso haja muitos deploys ou acessos no mês.
- **AWS S3 + CloudFront:** economicamente atrativo até 1 TB/mês, mas exige configurar e manter IAM, bucket OAC, CloudFront Function (para fallback SPA), Response Headers Policy, certificado ACM em `us-east-1` e invalidações no CI — sobrecarga operacional desnecessária para um dev solo.
- **Supabase Storage:** não foi desenhado como host de SPA/PWA; carece de rewrite SPA (`/* → /index.html`), política CSP granular e deploy atômico com rollback/preview, além de consumir a cota de egress reservada às fotos e à API.

## Consequências

- **(+)** Custo **US$ 0/mês** no MVP e nas fases de 10 e 30 obras, com uso comercial explicitamente permitido e banda estática ilimitada.
- **(+)** Excelente latência no Brasil pela capilaridade dos PoPs da Cloudflare conectados ao IX.br, ajudando diretamente a meta de carregamento < 3 s em 4G (§32).
- **(+)** Zero lock-in de código: como o build é um `dist/` padrão do Vite, migrar para Workers Static Assets, S3+CloudFront ou Netlify leva menos de 1 dia.
- **(+)** Mesma conta Cloudflare poderá abrigar o bucket **Cloudflare R2** do dump externo semanal (ADR-0008) e futura migração de fotos frias (ADR-0004).
- **(−)** Limite de 100 regras e 2.000 caracteres por linha em `_headers`: suficiente para a SPA, mas exige manter a diretiva `Content-Security-Policy` enxuta (se crescer além de 2.000 chars, usar uma Pages Function ou Workers Static Assets).
- **(−)** Dependência do DNS/proxy da Cloudflare para extrair o melhor de TLS e cache; mitigável mantendo o registro do domínio diretamente no Registro.br (nunca preso a revendedor).

## Impacto em ADR-0001 e ADR-0004

- **ADR-0001 (Supabase):** nenhum conflito. Reforça a separação entre backend (Supabase) e frontend estático (Cloudflare Pages), preservando 100% da cota de egress do Supabase para API e fotos assinadas.
- **ADR-0004 (Armazenamento):** sinergia direta — abrir conta na Cloudflare já no MVP para Pages + DNS facilita usar o free tier permanente de 10 GB do Cloudflare R2 para os dumps semanais (§32) sem adicionar mais um fornecedor.

## Custo [conferir na data]

- **MVP (3 obras), 10 obras e 30 obras:** **US$ 0,00/mês** no plano Free do Cloudflare Pages (estático ilimitado, uso comercial permitido, deploy via GitHub Actions).
- **Gatilho de revisão para plano pago (US$ 20/mês):** somente se o projeto ultrapassar 20.000 arquivos por deploy, exigir mais de 500 builds/mês no CI nativo da Cloudflare ou adicionar Pages Functions/Workers com mais de 100.000 requisições/dia.

## Fontes oficiais consultadas em 01/12/2026

- Cloudflare Pages — Limites e `_headers`: https://developers.cloudflare.com/pages/platform/limits/ e https://developers.cloudflare.com/pages/configuration/headers/
- Cloudflare Workers Static Assets (comparativo e limites): https://developers.cloudflare.com/workers/static-assets/
- Cloudflare Network (presença no Brasil): https://www.cloudflare.com/network/
- Vercel Pricing e política de uso comercial (Hobby vs. Pro, região `gru1`): https://vercel.com/pricing e https://vercel.com/docs/pricing/regional-pricing
- Netlify Pricing e Custom Headers: https://www.netlify.com/pricing/ e https://docs.netlify.com/routing/headers/
- AWS CloudFront e S3 Pricing: https://aws.amazon.com/cloudfront/pricing/ e https://aws.amazon.com/s3/pricing/

## Pendências

- Validar busca de marca no INPI antes de registrar o domínio definitivo `.com.br` no Registro.br (risco R7).
- Definir o arquivo `public/_headers` definitivo com a URL real do projeto Supabase de produção e homologação durante o setup de CI/CD.

## Próximo passo

Aprovação deste ADR pelo dono do projeto e revisão conjunta com o [ADR-0008 (Custos mensais)](0008-custos-mensais.md) e a [planilha de custos para 3, 10 e 30 obras](../planejamento/custos-3-10-30-obras.md).
