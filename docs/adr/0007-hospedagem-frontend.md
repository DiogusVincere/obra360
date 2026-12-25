# ADR-0007 — Hospedagem do frontend e CDN

**Status:** Proposto (01/12/2026) · **Data:** 01/12/2026 · **Brief:** [G-01](../delegacao/G-01-adr-hospedagem-custos.md)

> Legenda: **[FATO]** confirmado em documentação oficial (link específico) · **[HIPÓTESE]** premissa de trabalho / não confirmada em fonte oficial · **[RECOMENDAÇÃO]** proposta técnica.
> **Aviso:** todos os preços, cotas e termos abaixo foram consultados em **01/12/2026** e devem ser **conferidos na data** da contratação.

## Contexto

O frontend do produto (`APP_NAME`, provisoriamente Obra360) é uma **SPA/PWA em Vue 3 + TypeScript + Vite** (prompt mestre §35.1, §40), com:
- operação offline-first no canteiro via Service Worker (Workbox) e IndexedDB (ADR-0003);
- portal do cliente acessado em celulares Android de entrada sobre 4G no Brasil (meta de 1ª tela < 3 s, §32);
- backend 100% no Supabase (ADR-0001), logo o frontend é um **build estático (`dist/`)** sem SSR;
- equipe de desenvolvimento solo, buscando custo previsível, deploy automatizado via GitHub Actions e uso comercial lícito desde o MVP (Renan em 2027) até o futuro SaaS.

## Decisão [RECOMENDAÇÃO]

Adotar **Cloudflare Workers com Static Assets (plano Free)** para hospedar a SPA/PWA no MVP e nas fases de 10 e 30 obras, **em vez de Cloudflare Pages**.

**Justificativa (revisão 01/12/2026):** a documentação oficial da Cloudflare diz que, para novos sites estáticos e aplicações full-stack, deve-se começar com Workers ([developers.cloudflare.com/pages](https://developers.cloudflare.com/pages/)) **[FATO]**. A mesma documentação não anuncia descontinuação do Pages ([guia de migração](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)), mas Workers recebe os recursos novos (deploys graduais, rotas fora da raiz, logs) que o Pages não tem **[FATO]**. Requisições a assets estáticos são gratuitas e ilimitadas em Workers ([pricing](https://developers.cloudflare.com/workers/platform/pricing/) e [billing-and-limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)) **[FATO]**, o que preserva a vantagem de custo US$ 0 do Pages. Como o projeto ainda não existe, não há custo de migração; começar em Pages geraria uma migração futura sem benefício.

Configuração:
1. **[PENDENTE: não existe; hoje o deploy é `scripts/deploy.mjs` ou `wrangler deploy` à mão, ver `docs/implantacao/roteiro.md`]** **Deploy via GitHub Actions** com `wrangler deploy` (mantendo o pipeline único: lint → type-check → Vitest → pgTAP → Playwright → build → deploy), sem depender do CI nativo (Workers Builds) **[RECOMENDAÇÃO]**. O guia de migração confirma `wrangler deploy` no lugar de `wrangler pages deploy` **[FATO]**; o uso da action `cloudflare/wrangler-action` neste fluxo **[HIPÓTESE]** (conferir na implementação).
2. **`wrangler.jsonc`** com `assets.directory = "./dist"` e `assets.not_found_handling = "single-page-application"`: rotas sem arquivo correspondente devolvem `index.html` com status 200 ([static-assets](https://developers.cloudflare.com/workers/static-assets/)) **[FATO]**. Sem Worker próprio (`main`) e sem `run_worker_first`, para que todo request estático continue gratuito.
3. **Domínio próprio `.com.br` + HTTPS** via DNS Cloudflare **[HIPÓTESE]** (domínio custom em Workers e emissão de certificado não foram reconfirmados nesta revisão; Pages permite domínio fora de zona Cloudflare e Workers não: ver tabela do [guia de migração](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/) **[FATO]** — portanto o DNS do domínio precisa estar na Cloudflare).
4. **Previews por branch/PR:** em Workers exigem `preview_urls`/`previews` no config e Workers Builds com builds de preview habilitados ([migração](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)) **[FATO]**. Se o CI for só GitHub Actions, previews por PR ficam como **[HIPÓTESE]** a validar (ou usar `wrangler versions upload`, não verificado).
5. **Arquivo `public/_headers`** versionado (lido por Workers e Pages, [migração](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/) **[FATO]**), com:
   - **Segurança/CSP:** `Content-Security-Policy` restritiva (apenas `'self'` e o domínio do projeto Supabase em `connect-src` e `img-src`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (`camera=(self)` só no modo campo).
   - **Cache PWA:** `/sw.js`, `/registerSW.js`, `/manifest.webmanifest` e `/index.html` com `Cache-Control: no-cache, must-revalidate`; `/assets/*` (hash de conteúdo) com `public, max-age=86400` (sem `immutable`: o 404 de um chunk ausente herda o cache da rota no Cloudflare).
   - Limites: até **100 regras** e **2.000 caracteres por linha** ([headers](https://developers.cloudflare.com/workers/static-assets/headers/)) **[FATO]**.
6. **Limitação conhecida:** requisições com cabeçalho `Range` a assets estáticos recebem `200` com o arquivo inteiro, não `206` ([billing-and-limitations](https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/)) **[FATO]**. Irrelevante para SPA/PWA; se algum dia houver vídeo/PDF grande servido pelo frontend, usar R2 ou Worker.

**Plano B:** Cloudflare Pages (Free) continua válido e equivalente em custo; migrar de um para outro exige só `wrangler.jsonc` e troca de comando.

## Alternativas (comparativo técnico e comercial)

Dados consultados em **01/12/2026** **[conferir na data]**. Linhas sem link específico estão marcadas **[HIPÓTESE]**.

| Critério | **Cloudflare Workers Static Assets** (recomendado) | Cloudflare Pages | Vercel | Netlify | AWS S3 + CloudFront | Supabase Storage (estático) |
|---|---|---|---|---|---|---|
| **Preço gratuito** | US$ 0; requests estáticos grátis e ilimitados [FATO: [pricing](https://developers.cloudflare.com/workers/platform/pricing/)] | US$ 0; estáticos ilimitados [FATO: [migração](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)] | US$ 0 (Hobby), **só uso pessoal/não comercial** [FATO: [Termos §4](https://vercel.com/legal/terms)] | US$ 0 (Free), 300 créditos [FATO: [pricing](https://www.netlify.com/pricing/)] | Free Tier de 1 TB/mês egress [HIPÓTESE; não verificado] | Compartilha cota do projeto Supabase [HIPÓTESE] |
| **Plano pago** | **Workers Paid: mínimo US$ 5/mês por conta** [FATO: [pricing](https://developers.cloudflare.com/workers/platform/pricing/)] | Mesmo plano Workers Paid (US$ 5/mês) [HIPÓTESE: página de limites do Pages remete à cota Workers] | Pro: **US$ 20 por usuário/mês** [FATO: [hobby](https://vercel.com/docs/plans/hobby)] | Personal US$ 9 (1.000 créditos); Pro US$ 20 (3.000 créditos) [FATO: [pricing](https://www.netlify.com/pricing/)] | Pago por uso [HIPÓTESE] | Excedente de egress do Supabase: US$ 0,09/GB [FATO: [billing](https://supabase.com/docs/guides/platform/billing-on-supabase)] |
| **Uso comercial no gratuito** | [HIPÓTESE] (conferir Termos self-serve da Cloudflare) | [HIPÓTESE] | **Proibido** [FATO: [Termos §4](https://vercel.com/legal/terms): "personal or non-commercial use"] | [HIPÓTESE] (página de preços não trata) | Permitido [HIPÓTESE] | Permitido no plano pago do backend [HIPÓTESE] |
| **Limites do gratuito** | **20.000 arquivos/versão; 25 MiB/arquivo** (Paid: 100.000) [FATO: [limits](https://developers.cloudflare.com/workers/platform/limits/)]; 100.000 req/dia só para invocações de Worker (não estáticos) [FATO: [pricing](https://developers.cloudflare.com/workers/platform/pricing/)] | 500 builds/mês, 1 build por vez, 20.000 arquivos, 25 MiB/arquivo [FATO: [limits](https://developers.cloudflare.com/pages/platform/limits/)] | 100 GB Fast Data Transfer; ao exceder, aguardar 30 dias [FATO: [hobby](https://vercel.com/docs/plans/hobby)] | 300 créditos/mês; **15 créditos por deploy de produção e 20 créditos/GB de banda** [FATO: [pricing](https://www.netlify.com/pricing/)]. Ex.: 10 deploys (150) + 7,5 GB (150) esgotam o plano. Comportamento ao esgotar: [HIPÓTESE] | [HIPÓTESE] | [HIPÓTESE] |
| **CDN no Brasil** | PoPs em SP/RJ e parceria com IX.br [HIPÓTESE; não verificado] | idem [HIPÓTESE] | Região `gru1` existe, mas tarifas regionais valem só para Pro: **US$ 0,22/GB** de Fast Data Transfer [FATO: [gru1](https://vercel.com/docs/pricing/regional-pricing/gru1)] | [HIPÓTESE] | Edge locations em SP/RJ/Fortaleza [HIPÓTESE] | [HIPÓTESE] |
| **Headers / CSP** | `_headers` (100 regras, 2.000 chars/linha) [FATO: [headers](https://developers.cloudflare.com/workers/static-assets/headers/)] | `_headers` (mesmos limites) [FATO: [limits](https://developers.cloudflare.com/pages/platform/limits/)] | `vercel.json` [HIPÓTESE] | `_headers`/`netlify.toml` [HIPÓTESE] | Response Headers Policy [HIPÓTESE] | Sem CSP por rota [HIPÓTESE] |
| **Cache do Service Worker** | Controle por caminho via `_headers` [FATO: mesma fonte] | idem | [HIPÓTESE] | [HIPÓTESE] | Behaviors + invalidação no CI [HIPÓTESE] | Inadequado [HIPÓTESE] |
| **Deploy via GitHub Actions** | `wrangler deploy` [FATO: [migração](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)] | `wrangler pages deploy` [FATO: idem] | CLI/Action [HIPÓTESE] | CLI/Action [HIPÓTESE] | `aws s3 sync` + invalidação [HIPÓTESE] | Script próprio [HIPÓTESE] |

### Por que as alternativas foram descartadas no MVP

- **Cloudflare Pages:** não é descartado por custo; é preterido porque a Cloudflare orienta Workers para projetos novos ([docs Pages](https://developers.cloudflare.com/pages/)) **[FATO]**.
- **Vercel:** o plano Hobby é restrito a uso pessoal ou não comercial ([Termos §4](https://vercel.com/legal/terms)) **[FATO]**. Uso com Renan/clientes exigiria Pro (US$ 20/usuário/mês ≈ R$ 111,37 na PTAX de referência de R$ 5,5686 **[HIPÓTESE: PTAX não verificada]**) só para servir arquivos estáticos.
- **Netlify:** o Free usa créditos (300/mês); cada deploy de produção consome 15 e cada GB de banda 20 ([pricing](https://www.netlify.com/pricing/)) **[FATO]**. O que acontece ao esgotar não foi confirmado **[HIPÓTESE: possível pausa do site]**. Risco operacional sem ganho técnico.
- **AWS S3 + CloudFront:** exige IAM, bucket OAC, CloudFront Function para fallback SPA, Response Headers Policy, certificado ACM e invalidações **[HIPÓTESE: avaliação de esforço, sem fonte]**; sobrecarga para dev solo.
- **Supabase Storage:** não foi desenhado como host de SPA (sem rewrite SPA/CSP por rota) **[HIPÓTESE]** e consumiria a cota de egress das fotos.

## Consequências

- **(+)** Custo **US$ 0/mês** no MVP e em 10 e 30 obras, enquanto o projeto tiver ≤ 20.000 arquivos e usar só assets estáticos **[FATO** para limites, **HIPÓTESE** para a permissão de uso comercial no Free**]**.
- **(+)** Latência no Brasil provavelmente boa pela rede da Cloudflare **[HIPÓTESE]**; medir contra a meta < 3 s em 4G (§32).
- **(+)** Sem lock-in de código: `dist/` padrão do Vite; migrar para Pages, Netlify ou S3+CloudFront é questão de horas **[HIPÓTESE]**.
- **(+)** A mesma conta Cloudflare pode abrigar o R2 do dump semanal (ADR-0008) e futura migração de fotos frias (ADR-0004).
- **(−)** `_headers` limitado a 100 regras e 2.000 caracteres por linha: manter a CSP enxuta ou usar um Worker para injetar headers **[FATO]**.
- **(−)** Previews por PR em Workers dependem de Workers Builds/`previews` ([migração](https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/)) **[FATO]**.
- **(−)** Domínio custom em Workers só em zona Cloudflare **[FATO]**; manter o registro no Registro.br e apontar os nameservers (ou aceitar DNS na Cloudflare).

## Impacto em ADR-0001 e ADR-0004

- **ADR-0001 (Supabase):** nenhum conflito. Backend (Supabase) e frontend estático (Cloudflare) ficam separados, preservando a cota de egress do Supabase para API e fotos assinadas.
- **ADR-0004 (Armazenamento):** sinergia: a conta Cloudflare do frontend pode abrigar o R2 para dumps (ADR-0008). Cota gratuita do R2 conforme [pricing do R2](https://developers.cloudflare.com/r2/pricing/) **[FATO]**: 10 GB-mês/mês (Standard), 1M ops classe A, 10M classe B, egress gratuito.

## Custo [conferir na data]

- **MVP (3 obras), 10 e 30 obras:** **US$ 0,00/mês** no Workers Free com Static Assets.
- **Gatilho de revisão para Workers Paid (US$ 5/mês):** passar de 20.000 arquivos por versão (Paid: 100.000), ou adicionar Worker com mais de 100.000 invocações/dia, ou precisar de mais de 3.000 minutos/mês de Workers Builds ([build limits](https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/); Paid 6.000 min) **[FATO]**.

## Fontes oficiais consultadas em 01/12/2026

- Cloudflare Workers pricing: https://developers.cloudflare.com/workers/platform/pricing/
- Cloudflare Workers limits (static assets): https://developers.cloudflare.com/workers/platform/limits/
- Static Assets: https://developers.cloudflare.com/workers/static-assets/ · billing: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ · headers: https://developers.cloudflare.com/workers/static-assets/headers/
- Migração Pages → Workers: https://developers.cloudflare.com/workers/static-assets/migration-guides/migrate-from-pages/
- Workers Builds: https://developers.cloudflare.com/workers/ci-cd/builds/limits-and-pricing/
- Cloudflare Pages: https://developers.cloudflare.com/pages/ e https://developers.cloudflare.com/pages/platform/limits/
- Vercel: https://vercel.com/docs/plans/hobby · https://vercel.com/legal/terms · https://vercel.com/docs/pricing/regional-pricing/gru1
- Netlify: https://www.netlify.com/pricing/
- Supabase billing: https://supabase.com/docs/guides/platform/billing-on-supabase

**Não verificado:** presença de PoPs/IX.br da Cloudflare, CloudFront/S3 Free Tier, uso comercial no Free (Cloudflare e Netlify), Termos da Cloudflare.

## Pendências

- Validar busca de marca no INPI antes de registrar o domínio definitivo `.com.br` (risco R7).
- Definir `public/_headers` com a URL real do Supabase de produção e homologação no setup de CI/CD.
- Conferir nos Termos da Cloudflare o uso comercial no plano Free e o fluxo de previews por PR via GitHub Actions.

## Próximo passo

Aprovação deste ADR pelo dono do projeto e revisão conjunta com o [ADR-0008 (Custos mensais)](0008-custos-mensais.md) e a [planilha de custos](../planejamento/custos-3-10-30-obras.md).

## Revisão 01/12/2026

Ajustes da [revisão G-01](../delegacao/revisoes/G-01-revisao.md):
- **Item 2:** plano pago da Cloudflare corrigido de US$ 20 para **mínimo US$ 5/mês** (Workers Paid); gatilho de revisão reescrito.
- **Item 3:** recomendação trocada de Pages para **Workers Static Assets**, com justificativa oficial; limites de Pages (500 builds, 20.000 arquivos, 100 regras) mantidos só como referência do Pages; limites de Workers com link específico (20.000 arquivos/25 MiB; `_headers` 100 regras/2.000 chars).
- **Item 7:** fonte da restrição do Vercel Hobby trocada para vercel.com/docs/plans/hobby e vercel.com/legal/terms (§4).
- **Item 8:** Netlify com consumo de 15 créditos/deploy e 20 créditos/GB; "uso comercial permitido" no Free (Netlify e Cloudflare) virou [HIPÓTESE]; comportamento ao esgotar créditos virou [HIPÓTESE].
- **Item 9:** PoPs/IX.br, CloudFront/S3 e "Free Tier 1 TB" rebaixados para [HIPÓTESE]; `gru1` US$ 0,22/GB confirmado com link, mas só vale para Pro.
- Itens 12–17 não se aplicam a este arquivo. Status mantido como **Proposto**.
