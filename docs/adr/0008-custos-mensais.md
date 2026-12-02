# ADR-0008 — Modelo de custos mensais de infraestrutura (3, 10 e 30 obras)

**Status:** Proposto (01/12/2026) · **Data:** 01/12/2026 · **Brief:** [G-01](../delegacao/G-01-adr-hospedagem-custos.md)

> Legenda: **[FATO]** confirmado em fonte oficial · **[HIPÓTESE]** premissa de uso a medir em campo · **[RECOMENDAÇÃO]** decisão proposta.
> **Aviso:** preços, cotas e câmbio foram consultados em **01/12/2026** e devem ser **conferidos na data** da contratação.
> Detalhamento completo de volumes, fórmulas e tabelas: [docs/planejamento/custos-3-10-30-obras.md](../planejamento/custos-3-10-30-obras.md).

## Contexto

Um dos critérios de sucesso do MVP (§7.5) e preocupação explícita de Renan (§2, F4) é ter o **custo mensal de infraestrutura conhecido, previsível e documentado** para 3, 10 e 30 obras simultâneas (§32, §40), incluindo:
- retenção mínima de 5 anos após a entrega (Código Civil art. 618; ADR-0004);
- backups automáticos + dump externo semanal retido por 90 dias (§32);
- hospedagem do frontend (ADR-0007), e-mail transacional, domínio `.com.br` e monitoramento de erros;
- avaliação do ponto de equilíbrio (*break-even*) para migrar fotos antigas do Supabase Storage para Cloudflare R2.

## Decisão [RECOMENDAÇÃO]

Adotar a pilha de custo mínimo previsível abaixo para o MVP (3 obras) e sua evolução escalonada até 30 obras:

| Componente | Escolha recomendada | Plano no MVP (3 obras) | Plano em 10–30 obras |
|---|---|---|---|
| **Backend / Banco / Auth / Storage** | Supabase (ADR-0001) | **Pro (US$ 25/mês)** com 1 projeto produção (Micro coberto pelo crédito de US$ 10) + Spend Cap ligado | Pro + 2º projeto Micro para homologação (+US$ 10/mês); em 30 obras, avaliar compute **Small** (+US$ 5/mês líquidos) |
| **Homologação (staging)** | Supabase | Projeto em organização **Free** separada (US$ 0, aceitando pausa após 7 dias sem uso) | 2º projeto **Micro** na org Pro (+US$ 10/mês) para CI contínuo sem pausas |
| **Hospedagem do frontend** | Cloudflare Pages (ADR-0007) | **Free (US$ 0/mês)** | **Free (US$ 0/mês)** |
| **E-mail transacional** | **Resend** | **Free (US$ 0/mês)** — até 3.000/mês (100/dia), sem marca de terceiro | Free até 3.000/mês; acima disso, migrar para **Amazon SES** (US$ 0,10/1.000 e-mails) em vez de Resend Pro (US$ 20/mês) |
| **Dump externo semanal (90 dias)** | **Cloudflare R2** | **Free (US$ 0/mês)** — 10 GB permanentes, US$ 0 de egress | **Free (US$ 0/mês)** — ~1,95 GB de dumps em 30 obras |
| **Domínio `.com.br`** | Registro.br | **R$ 40,00/ano** (R$ 3,33/mês ≈ US$ 0,60/mês) | R$ 40,00/ano (R$ 3,33/mês) |
| **Monitoramento de erros** | **Sentry** | **Developer Free (US$ 0/mês)** — 1 dev, 5.000 erros/mês | Developer Free enquanto dev solo; **Team (US$ 26/mês)** apenas se entrar 2º dev ou > 5.000 erros/mês |

### Política de Spend Cap e migração para Cloudflare R2

1. **Manter o Spend Cap do Supabase Pro ativado no MVP** durante testes iniciais e definir alertas de consumo em 70% e 85% das cotas (Storage 100 GB, Egress 250 GB); ao entrar em produção com obras ativas reais, desligar o Spend Cap com monitoramento ativo para não interromper envios do canteiro.
2. **Adiar a migração de fotos antigas para Cloudflare R2 até o ponto de gatilho real:**
   - Por **armazenamento puro** (sem excedente de egress), a economia do R2 sobre o excedente do Supabase (US$ 0,0213/GB vs. US$ 0,015/GB Standard ou US$ 0,01/GB IA) é de apenas US$ 0,0063 a US$ 0,0113/GB/mês — só supera US$ 10/mês acima de **~1.000 a 1.700 GB** acumulados.
   - Por **egress**, o gatilho é muito mais forte: acima de **250 GB/mês** de uncached egress, o Supabase cobra **US$ 0,09/GB** (US$ 9,00 a cada 100 GB extras), enquanto o R2 cobra **US$ 0,00/GB**.
   - **Gatilho recomendado:** acionar a implementação do `StorageProvider` em R2 quando ocorrer primeiro: (a) **storage total > 500 GB** com tendência de crescimento contínuo, **ou** (b) **egress mensal > 200 GB** (80% da cota), **ou** (c) entrada de **vídeo** na fase futura.

## Alternativas (comparativo de serviços de apoio)

### E-mail transacional (fontes oficiais consultadas em 01/12/2026 **[conferir na data]**)

| Provedor | Camada gratuita | Plano pago seguinte | Prós | Contras |
|---|---|---|---|---|
| **Resend** (recomendado no MVP) | **3.000 e-mails/mês** (limite 100/dia), 3 domínios, sem logo de terceiro [FATO] | Pro: US$ 20/mês (50.000/mês) [FATO] | API simples em Edge Functions; sem branding de terceiro no portal do cliente; cobre 3, 10 e 30 obras (36 a 1.080 e-mails/mês) no gratuito. | Salto caro do Free (US$ 0) para o Pro (US$ 20/mês); trava rígida de 100/dia no Free. |
| **Brevo** | 300 e-mails/dia (~9.000/mês), sem prazo [FATO] | Starter: US$ 9/mês (5.000/mês) + taxa extra para remover logo [FATO] | Limite diário maior (300/dia). | **Rodapé "Sent with Brevo" obrigatório no Free** (prejudica imagem profissional do portal); mistura cota de marketing e transacional. |
| **Amazon SES** (recomendado em escala) | Sem free tier permanente para contas novas (apenas créditos iniciais AWS) [FATO] | **US$ 0,10/1.000 e-mails** (à la carte) ou US$ 0,16/1.000 (Essentials) [FATO] | Custo quase zero mesmo em dezenas de milhares de e-mails/mês. | Exige saída de sandbox, configuração de SPF/DKIM/DMARC e tratamento manual de bounces/reclamações. |

### Dump externo semanal (retenção 90 dias)

| Provedor | Custo mensal estimado (3–30 obras, < 2 GB) | Prós | Contras |
|---|---|---|---|
| **Cloudflare R2** (recomendado) | **US$ 0,00/mês** (10 GB grátis permanentes + US$ 0 egress) [FATO] | Compatível com API S3 (`aws s3 cp` / `rclone`), sem custo de restauração/egress, mesma conta do Pages. | Exige cartão cadastrado na Cloudflare para ativar o R2 (mesmo no free tier). |
| **AWS S3 (`sa-east-1`)** | ~US$ 0,01–0,10/mês (US$ 0,0405/GB + requests + egress US$ 0,15/GB na restauração) [FATO] | Padrão de mercado; opção de Object Lock (WORM). | Cobra egress nos testes trimestrais de restauração e adiciona mais um fornecedor/fatura. |

### Monitoramento de erros

| Provedor | Camada gratuita | Plano pago seguinte | Prós | Contras |
|---|---|---|---|---|
| **Sentry** (recomendado) | **Developer: US$ 0/mês** (1 usuário, 5.000 erros/mês, 30 dias retenção) [FATO] | Team: **US$ 26/mês** (usuários ilimitados, 50.000 erros/mês, 90 dias) [FATO] | SDK oficial Vue 3 + source maps no Vite; captura erros offline/sync com contexto; 1 usuário atende dev solo. | No Free, erros acima de 5.000/mês são descartados; 2º desenvolvedor exige plano Team. |
| **GlitchTip** (alternativa futura) | 1.000 eventos/mês (SaaS) ou self-hosted [HIPÓTESE] | A partir de ~US$ 15/mês (SaaS) [HIPÓTESE] | Compatível com SDK do Sentry; mais barato se crescer a equipe sem precisar dos extras do Sentry. | Menos recursos de tracing/replay; self-hosted exige VPS própria (não compensa para dev solo). |

## Consequências

- **(+)** Custo do MVP (3 obras) previsível em **US$ 25,60/mês (R$ 142,55/mês)** na PTAX de 01/12/2026 — dominado pela mensalidade fixa do Supabase Pro, não pelo volume de fotos.
- **(+)** Excelente alavancagem operacional: ao passar de 3 para 30 obras (10× mais obras), o custo por obra cai de **R$ 47,52/obra/mês** para **R$ 7,54/obra/mês** (Ano 1 realista) ou **R$ 9,57/obra/mês** (Ano 5 pessimista com dev solo).
- **(−)** Exposição cambial ao dólar americano (~98% do custo é em USD); compras com cartão brasileiro incorrem em IOF e spread bancário adicionais (~4–7% **[HIPÓTESE]**), documentados na planilha.
- **(−)** Resend Free tem trava rígida de 100 e-mails/dia: se 30 obras publicarem atualizações no mesmo dia para 2 clientes cada (60 e-mails) + convites, chega perto do limite diário — mitigado por fila simples ou troca antecipada para Amazon SES.

## Impacto em ADR-0001 e ADR-0004 (sem alterar os ADRs aceitos)

1. **Refinamento de volume do ADR-0004 [FATO matemático]:** o ADR-0004 estimou para 10 obras/ano `~9–10 GB/ano (+~20% de originais) → ~60 GB em 5 anos`. No entanto, se **20% das fotos** mantiverem o arquivo `original` de câmera (~3,0 MB cada **[HIPÓTESE]**) em vez de somar +20% sobre o peso comprimido, o volume real de 10 obras/ano passa a ser **20,52 GB/ano** (`9,72 GB` de `display`+`thumb` + `10,80 GB` de originais), totalizando **~102,6 GB em 5 anos** (estourando marginalmente os 100 GB do Supabase Pro apenas no final do 5º ano — excedente de US$ 0,06/mês). **Recomendação ao dono do projeto:** manter a decisão do ADR-0004 intacta no MVP, mas **medir o tamanho médio real dos originais nas primeiras 8 semanas com Renan** (conforme já previsto no ADR-0004) e, se o original passar de 3 MB em média (ex.: câmeras de 48 MP), avaliar reencodar/limitar a resolução do original ou preservar o original estritamente em serviços ocultos críticos.
2. **Impacto em ADR-0001 (homologação):** no plano Pro do Supabase, o crédito de US$ 10/mês de compute vale **uma vez por organização**, cobrindo 1 instância Micro. Criar um 2º projeto (homologação) dentro da **mesma organização Pro** soma **+US$ 10/mês** fixos. Para manter o MVP em US$ 25,60/mês, **recomendação:** manter homologação em uma **organização Free separada** durante o MVP (aceitando pausa após 7 dias de inatividade), promovendo-a para a organização Pro (+US$ 10/mês) a partir de ~10 obras ou início do SaaS.

## Custo resumido (câmbio PTAX venda BCB 01/12/2026: R$ 5,5686) [conferir na data]

| Cenário | Storage acumulado | Egress/mês | Total mensal (US$) | Total mensal (R$) | Custo/obra (R$) |
|---|---:|---:|---:|---:|---:|
| **3 obras — MVP realista (Ano 1)** | 6,16 GB | 0,90 GB | **US$ 25,60** | **R$ 142,55** | R$ 47,52 |
| **3 obras — MVP pessimista (Ano 5 acum.)** | 61,56 GB | 2,70 GB | **US$ 25,60** | **R$ 142,55** | R$ 47,52 |
| **10 obras — Realista (Ano 1, c/ staging Pro)** | 20,52 GB | 3,00 GB | **US$ 35,60** | **R$ 198,23** | R$ 19,82 |
| **10 obras — Realista (Ano 5 acum.)** | 102,60 GB | 3,00 GB | **US$ 35,65** | **R$ 198,54** | R$ 19,85 |
| **10 obras — Pessimista (Ano 5 acum.)** | 205,20 GB | 9,00 GB | **US$ 37,84** | **R$ 210,71** | R$ 21,07 |
| **30 obras — Realista (Ano 1, Small + staging)** | 61,56 GB | 9,00 GB | **US$ 40,60** | **R$ 226,08** | R$ 7,54 |
| **30 obras — Realista (Ano 5 acum.)** | 307,80 GB | 9,00 GB | **US$ 45,02** | **R$ 250,72** | R$ 8,36 |
| **30 obras — Pessimista (Ano 5, dev solo / Sentry Free)** | 615,60 GB | 27,00 GB | **US$ 51,58** | **R$ 287,23** | R$ 9,57 |
| **30 obras — Pessimista (Ano 5, equipe / Sentry Team)** | 615,60 GB | 27,00 GB | **US$ 77,58** | **R$ 432,02** | R$ 14,40 |

*Planilha completa por item, cenários intermediários e tabela de break-even do R2 em [docs/planejamento/custos-3-10-30-obras.md](../planejamento/custos-3-10-30-obras.md).*

## Fontes oficiais consultadas em 01/12/2026

- Supabase Pricing, Compute e Overages: https://supabase.com/pricing e https://supabase.com/docs/guides/platform/billing-on-supabase
- Cloudflare Pages & R2 Pricing: https://developers.cloudflare.com/pages/platform/limits/ e https://developers.cloudflare.com/r2/pricing/
- Resend Pricing: https://resend.com/pricing
- Brevo Pricing: https://www.brevo.com/pricing/
- Amazon SES Pricing: https://aws.amazon.com/ses/pricing/
- Registro.br Tabela de Valores: https://registro.br/dominio/preco/
- Sentry Pricing: https://sentry.io/pricing/
- Banco Central do Brasil — PTAX fechamento 01/12/2026 (venda R$ 5,5686): https://www.bcb.gov.br/estabilidadefinanceira/fechamentodolar

## Pendências

- Medir tamanho real das fotos (`display`, `thumb` e `original`) e frequência real de acesso dos clientes durante o piloto de 8 semanas com Renan (§7.5) e recalibrar a planilha.
- Confirmar se o backup externo semanal cobrirá apenas o banco (`pg_dump`, já incluído em §32) ou também espelhamento off-site dos anexos (impacto documentado na planilha).
- Conferir IOF e spread do meio de pagamento escolhido (cartão corporativo/conta global) antes da contratação.

## Próximo passo

Revisão e aprovação dos ADRs 0007 e 0008 pelo dono do projeto; após o piloto de 8 semanas, substituir as premissas marcadas como **[HIPÓTESE]** pelos dados medidos em produção.
