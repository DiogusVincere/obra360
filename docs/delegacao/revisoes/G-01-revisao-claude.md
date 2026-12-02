# Revisão do brief G-01 (ADR-0007, ADR-0008, custos 3/10/30 obras)

**Revisor:** Claude · **Data:** 01/12/2026 · **Veredito:** APROVAR COM AJUSTES. Os ADRs continuam como **Proposto** até os ajustes serem feitos.

Aritmética interna confere; ADRs aceitos (0001–0005) não foram alterados; a recomendação de custo (~US$ 25,60/mês para 3 obras) se mantém.
O que precisa mudar são premissas sem fonte, dois preços errados e a plataforma recomendada.

## Bloqueante
1. **Peso do original de 3,0 MB foi inventado** (`0008:72`, `custos-3-10-30-obras.md:42`). Ele contradiz o ADR-0004, que prevê cerca de 20% de originais, ~0,6 MB/foto em média e ~60 GB em 5 anos. Refazer as tabelas usando a premissa do ADR-0004 como caso base e manter os 3 MB apenas como sensibilidade, marcados [HIPÓTESE]. Remover o rótulo "[FATO matemático]".
2. **Cloudflare pago não custa US$ 20/mês** (`0007:36`, `0007:69`). O Workers Paid tem mínimo de **US$ 5/mês** (developers.cloudflare.com/workers/platform/pricing/).

## Importante
3. **Recomendação de plataforma desatualizada** (`0007:18`, `0007:27`). A própria Cloudflare indica **Workers (Static Assets)** para sites novos em vez de Pages. Reescrever a decisão ou justificar o uso de Pages, e conferir os limites citados (500 builds, 20.000 arquivos, 100 regras de `_headers`), que são do Pages.
4. **Sentry Team custa US$ 29 no mensal** (`0008:60`, `custos:29`); os US$ 26 valem só no anual. O limite de "5.000 erros/mês" do plano Developer não foi confirmado: marcar [HIPÓTESE].
5. **Dump semanal no R2 Free** (`custos:61,120`, `0008:27`). A gratuidade só vale no Ano 1; o tamanho do dump (0,2 / 0,65 / 1,95 GB) não tem derivação. Na 30 obras, Ano 5, o dump passa de 10 GB. Os 10 GB gratuitos também foram descontados duas vezes (dump e break-even das fotos). Derivar o tamanho e corrigir.
6. **Gatilho de migração para R2 contradiz a própria tabela** (`0008:37` vs `custos:144,158`). A economia é de US$ 2–4/mês com 500 GB, e o custo de desenvolver o adaptador não foi considerado. O gatilho real deve ser vídeo ou egress do portal. Corrigir também `0008:35`: US$ 10 ÷ 0,0113 ≈ **885 GB**.
7. **Fonte errada para a restrição do Vercel Hobby** (`0007:47,76`). Usar vercel.com/docs/plans/hobby e vercel.com/terms; a página de preços não trata disso.
8. **Netlify**: falta o consumo de 15 créditos por deploy. "Uso comercial permitido" no plano Free (Netlify e Cloudflare Pages) não tem fonte: mudar para [HIPÓTESE].
9. **PoPs/IX.br, gru1 US$ 0,22/GB, CloudFront/S3 e "Free Tier permanente 1 TB"** (`0007:39`): sem fonte verificável. Rebaixar para [HIPÓTESE] ou incluir link específico.
10. **Registro.br R$ 40/ano**: não foi confirmado em fonte oficial e o link citado não abre. Marcar [HIPÓTESE].
11. **Homologação em projeto Free** contradiz o ADR-0001 (o plano Free pausa e não tem backup). Registrar isso explicitamente na seção "Impacto em ADR-0001".

## Sugestão
12. Supabase Medium custa ~US$ 60, não US$ 30 (`custos:19`).
13. O fator ×3 do cenário pessimista foi aplicado a todo o egress, mas o brief fala só em acessos ao portal. Explicitar isso.
14. Sinal da tabela 5.1: "−US$ 0,46" representa economia; renomear a coluna.
15. Spend Cap ligado bloqueia uso acima da cota, inclusive storage. Incluir na tabela de riscos.
16. "Evita US$ 55–85/mês" (`custos:169`) não tem derivação: derivar ou remover.
17. Backup off-site das **fotos**, que têm retenção de 5 anos: registrar como risco no 0008 (o dump cobre só o banco).

## Fontes usadas na revisão
supabase.com/pricing · supabase.com/docs/guides/platform/billing-on-supabase · supabase.com/docs/guides/platform/manage-your-usage/compute ·
developers.cloudflare.com/pages/ · developers.cloudflare.com/pages/platform/limits/ · developers.cloudflare.com/r2/pricing/ ·
developers.cloudflare.com/workers/platform/pricing/ · vercel.com/docs/plans/hobby · vercel.com/terms · netlify.com/pricing ·
resend.com/pricing · aws.amazon.com/ses/pricing/ · sentry.io/pricing/

Não verificado: Registro.br, CloudFront/S3, Brevo, GlitchTip, PTAX de 01/12/2026.
