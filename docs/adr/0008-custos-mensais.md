# ADR-0008 — Modelo de custos mensais de infraestrutura (3, 10 e 30 obras)

**Status:** Proposto (01/12/2026) · **Data:** 01/12/2026 · **Brief:** [G-01](../delegacao/G-01-adr-hospedagem-custos.md)

> Legenda: **[FATO]** confirmado em fonte oficial (link específico) · **[HIPÓTESE]** premissa de uso a medir ou dado não confirmado · **[RECOMENDAÇÃO]** decisão proposta.
> **Aviso:** preços, cotas e câmbio foram consultados em **01/12/2026** e devem ser **conferidos na data** da contratação.
> Detalhamento de volumes, fórmulas e tabelas: [docs/planejamento/custos-3-10-30-obras.md](../planejamento/custos-3-10-30-obras.md).

## Contexto

Um dos critérios de sucesso do MVP (§7.5) e preocupação explícita de Renan (§2, F4) é ter o **custo mensal de infraestrutura conhecido, previsível e documentado** para 3, 10 e 30 obras simultâneas (§32, §40), incluindo:
- retenção mínima de 5 anos após a entrega (Código Civil art. 618; ADR-0004);
- backups automáticos + dump externo semanal retido por 90 dias (§32);
- hospedagem do frontend (ADR-0007), e-mail transacional, domínio `.com.br` e monitoramento de erros;
- avaliação do ponto de equilíbrio (*break-even*) para migrar fotos antigas do Supabase Storage para Cloudflare R2.

## Decisão [RECOMENDAÇÃO]

| Componente | Escolha recomendada | Plano no MVP (3 obras) | Plano em 10–30 obras |
|---|---|---|---|
| **Backend / Banco / Auth / Storage** | Supabase (ADR-0001) | **Pro (US$ 25/mês)** com 1 projeto produção (Micro coberto pelo crédito de US$ 10/org) + Spend Cap ligado só em testes (ver riscos) | Pro + 2º projeto Micro para homologação (+US$ 10/mês); em 30 obras, compute **Small** na produção (+US$ 5/mês líquidos) |
| **Homologação (staging)** | Supabase | Projeto em organização **Free** separada (US$ 0; pausa após 1 semana sem atividade e sem backup automático) | 2º projeto **Micro** na org Pro (+US$ 10/mês) |
| **Hospedagem do frontend** | Cloudflare Workers Static Assets (ADR-0007) | **Free (US$ 0/mês)** | **Free (US$ 0/mês)** |
| **E-mail transacional** | **Resend** | **Free (US$ 0/mês)**: 3.000/mês, máx. 100/dia | Free; acima do limite, migrar para **Amazon SES** (US$ 0,10/1.000 e-mails) em vez de Resend Pro (US$ 20/mês) |
| **Dump externo semanal (90 dias)** | **Cloudflare R2** | **Free** (≤ 10 GB-mês) | Free em 3 e 10 obras; em 30 obras no Ano 5 o dump passa de 10 GB (≈ 29 GB, ver planilha §2.2): +US$ 0,29/mês |
| **Domínio `.com.br`** | Registro.br | **R$ 40,00/ano** [HIPÓTESE: valor não confirmado em fonte oficial] | idem |
| **Monitoramento de erros** | **Sentry** | **Developer Free (US$ 0/mês)**: 1 usuário, 5k erros/mês, 30 dias | Developer enquanto dev solo; **Team (US$ 29/mês mensal; US$ 26/mês no anual)** se entrar 2º dev ou > 5k erros/mês |

### Política de Spend Cap e migração para Cloudflare R2

1. **Spend Cap do Supabase Pro:** com o cap ligado, ao exceder a cota de um item coberto (Storage Size, Disk Size, Egress, MAU etc.) o uso desse item é **bloqueado até o próximo ciclo**, sem cobrança de excedente; Compute não é coberto ([Cost Control](https://supabase.com/docs/guides/platform/cost-control)) **[FATO]**. Portanto, ligado em produção ele **interrompe uploads de fotos no canteiro** ao passar de 100 GB. Recomendação: ligar apenas em testes; em produção, **desligar** e usar alertas de consumo (70% e 85%).
2. **Adiar a migração de fotos para R2.** Economia por armazenamento puro ([R2](https://developers.cloudflare.com/r2/pricing/) e [Supabase](https://supabase.com/pricing)) **[FATO]**: Supabase US$ 0,0213/GB vs. R2 Standard US$ 0,015/GB (economia US$ 0,0063/GB) ou R2 Infrequent Access US$ 0,010/GB (economia US$ 0,0113/GB; IA cobra US$ 0,01/GB de leitura e tem mínimo de 30 dias). Só a parte **acima de 100 GB** é substituível. Economia de **US$ 10/mês** exige **≈ 885 GB** excedentes com IA (US$ 10 ÷ 0,0113), ou seja ≈ 985 GB totais; com R2 Standard, ≈ 1.587 GB excedentes (≈ 1.687 GB totais). Com 500 GB totais a economia é de **US$ 2,52 (Standard) a US$ 4,52 (IA) por mês**, que **não paga** o desenvolvimento e a manutenção do adaptador (custo do adaptador não estimado) **[HIPÓTESE]**.
3. **Gatilho recomendado (revisado):** implementar o `StorageProvider` em R2 quando ocorrer primeiro: (a) entrada de **vídeo** (storage e egress crescem em ordem de grandeza); (b) **egress mensal > 200 GB** (80% da cota de 250 GB; excedente custa US$ 0,09/GB no Supabase vs. US$ 0 no R2) **[FATO** para os preços**]**; (c) **storage total > ~1 TB**. O gatilho de 500 GB da versão anterior foi **removido**: a própria planilha mostra economia de apenas US$ 2–4/mês nesse volume.

## Alternativas (comparativo de serviços de apoio)

### E-mail transacional (consultado em 01/12/2026 **[conferir na data]**)

| Provedor | Camada gratuita | Plano pago seguinte | Prós | Contras |
|---|---|---|---|---|
| **Resend** (recomendado no MVP) | **3.000 e-mails/mês, máx. 100/dia, 3 domínios** [FATO: [resend.com/pricing](https://resend.com/pricing)]; "sem logo de terceiro" [HIPÓTESE] | Pro: US$ 20/mês (50.000/mês, sem limite diário) [FATO: mesma fonte] | API simples em Edge Functions; cobre 3, 10 e 30 obras (36 a 360 e-mails/mês no realista; 108 a 1.080 no pessimista). | Salto de US$ 0 para US$ 20/mês; limite de 100/dia no Free. |
| **Brevo** | 300 e-mails/dia [HIPÓTESE: não verificado nesta revisão] | Starter ~US$ 9/mês [HIPÓTESE] | Limite diário maior. | Rodapé "Sent with Brevo" no Free [HIPÓTESE]. |
| **Amazon SES** (recomendado em escala) | Sem cota gratuita de e-mails; novos clientes recebem até US$ 200 em créditos AWS [FATO: [SES pricing](https://aws.amazon.com/ses/pricing/)] | **US$ 0,10/1.000 e-mails** (à la carte) ou US$ 0,16/1.000 (Essentials) [FATO: mesma fonte] | Custo quase zero em volume. | Saída de sandbox, SPF/DKIM/DMARC e tratamento de bounces manuais [HIPÓTESE]. |

### Dump externo semanal (retenção 90 dias)

| Provedor | Custo mensal | Prós | Contras |
|---|---|---|---|
| **Cloudflare R2** (recomendado) | US$ 0 até 10 GB-mês; excedente US$ 0,015/GB-mês; egress gratuito [FATO: [R2 pricing](https://developers.cloudflare.com/r2/pricing/)] | API S3-compatível; sem custo de restauração/egress; mesma conta do frontend. | Exige cartão na Cloudflare para ativar o R2 [HIPÓTESE]. |
| **AWS S3 (`sa-east-1`)** | ~US$ 0,0405/GB-mês + egress [HIPÓTESE: não verificado] | Object Lock (WORM) [HIPÓTESE]. | Mais um fornecedor/fatura. |

Tamanho do dump: derivado na planilha (§2.2) a partir de 50 MB de banco/obra/ano **[HIPÓTESE]**, 13 cópias retidas e fator de compressão 0,3 **[HIPÓTESE]**: 0,59 / 1,95 / 5,85 GB no Ano 1 e 2,93 / 9,75 / 29,25 GB no Ano 5 (3 / 10 / 30 obras). O gratuito de 10 GB **não é permanente para o dump**: 30 obras no Ano 5 excedem (≈ 19,25 GB × US$ 0,015 = US$ 0,29/mês).

### Monitoramento de erros

| Provedor | Camada gratuita | Plano pago seguinte | Prós | Contras |
|---|---|---|---|---|
| **Sentry** (recomendado) | **Developer: US$ 0**, 1 usuário, 5k erros/mês, 30 dias [FATO: [sentry.io/pricing](https://sentry.io/pricing/)] | **Team: US$ 29/mês (mensal) ou US$ 26/mês (anual)**, 50k erros [FATO: mesma fonte] | SDK Vue 3 + source maps. | 2º desenvolvedor exige Team; comportamento acima de 5k erros [HIPÓTESE]. |
| **GlitchTip** | 1.000 eventos/mês [HIPÓTESE] | ~US$ 15/mês [HIPÓTESE] | Compatível com SDK Sentry. | Menos recursos. |

## Riscos

| Risco | Efeito | Mitigação |
|---|---|---|
| **Spend Cap ligado** ([Cost Control](https://supabase.com/docs/guides/platform/cost-control) **[FATO]**) | Ao passar de 100 GB de Storage, 8 GB de disco ou 250 GB de egress, o item é bloqueado até o próximo ciclo: uploads do canteiro podem falhar | Desligar em produção; alertas em 70% e 85%; fila offline do app absorve falhas temporárias |
| **Backup off-site das fotos ausente** | O dump semanal cobre só o banco (`pg_dump`); fotos têm retenção de 5 anos (ADR-0004) e dependem só do Supabase Storage | Decidir antes do go-live: espelhar fotos no R2 (custo ≈ GB × US$ 0,015/mês; ex.: 10,8 GB = US$ 0,16; 162 GB = US$ 2,43) **[HIPÓTESE** sobre a necessidade**]** |
| **Câmbio e IOF** | ~98% do custo em USD; IOF e spread ≈ 4–7% **[HIPÓTESE]** | Reserva de 6% no orçamento |
| **Resend 100/dia** | 30 obras com 2 clientes e convites chegam perto do limite diário | Fila simples ou migrar para SES |
| **Homologação Free pausa** | Staging pausado e sem backup | Ver Impacto em ADR-0001 |

## Consequências

- **(+)** Custo do MVP (3 obras) previsível em **US$ 25,60/mês (R$ 142,55/mês)** na PTAX de referência R$ 5,5686 **[HIPÓTESE: PTAX de 01/12/2026 não verificada]** — dominado pela assinatura fixa do Supabase Pro, não pelo volume de fotos.
- **(+)** Alavancagem: de 3 para 30 obras o custo por obra cai de **R$ 47,52** para **R$ 7,54** (Ano 1) ou **R$ 8,48** (Ano 5 pessimista, dev solo).
- **(−)** Exposição cambial (~98% em USD); IOF e spread de ~4–7% **[HIPÓTESE]**.
- **(−)** Resend Free: trava de 100 e-mails/dia.

## Impacto em ADR-0001 e ADR-0004 (sem alterar os ADRs aceitos)

1. **Volume (ADR-0004):** esta revisão **adota o caso base do ADR-0004**: ~20% das fotos com original, **média ≈ 0,6 MB/foto** (display + thumb + originais), 150 fotos/obra/mês → 10 obras ≈ **10,8 GB/ano** (ADR-0004: ~9–10 GB/ano + ~20%) e **54 GB em 5 anos** (ADR-0004: ~60 GB). Dentro dos 100 GB do Supabase Pro sem excedente. A versão anterior usava original de 3,0 MB (1,14 MB/foto, 102,6 GB em 5 anos), que contradizia o ADR-0004; foi mantida **apenas como sensibilidade [HIPÓTESE]** na planilha (§2.4). Recomendação: medir o peso real nas 8 primeiras semanas (já previsto no ADR-0004).
2. **Homologação (ADR-0001):** o ADR-0001 classifica o plano gratuito como **inadequado** (pausa por inatividade, sem backup) e ao mesmo tempo admite homologação gratuita "aceitando pausa". Esta proposta usa Free na homologação do MVP **apesar** dessa ressalva: o staging **pausa após 1 semana sem atividade e não tem backup automático** ([Supabase pricing](https://supabase.com/pricing) **[FATO]**). Aceitável só se o staging for descartável (recriado por migrações + seed). O crédito de US$ 10 de compute vale **uma vez por organização** ([compute](https://supabase.com/docs/guides/platform/manage-your-usage/compute) **[FATO]**): 2º projeto na org Pro = +US$ 10/mês. Promover a homologação para a org Pro a partir de ~10 obras ou do SaaS.

## Custo resumido (PTAX de referência R$ 5,5686 **[HIPÓTESE: não verificada]**) [conferir na data]

Caso base do ADR-0004 (0,6 MB/foto). Detalhe e fórmulas na planilha.

| Cenário | Storage acumulado | Egress/mês | Total mensal (US$) | Total mensal (R$) | Custo/obra (R$) |
|---|---:|---:|---:|---:|---:|
| **3 obras: Ano 1 realista** | 3,24 GB | 0,90 GB | **US$ 25,60** | **R$ 142,55** | R$ 47,52 |
| **3 obras: Ano 5 pessimista** | 32,40 GB | 2,70 GB | **US$ 25,60** | **R$ 142,55** | R$ 47,52 |
| **10 obras: Ano 1 realista (staging Pro)** | 10,80 GB | 3,00 GB | **US$ 35,60** | **R$ 198,23** | R$ 19,82 |
| **10 obras: Ano 5 realista** | 54,00 GB | 3,00 GB | **US$ 35,60** | **R$ 198,23** | R$ 19,82 |
| **10 obras: Ano 5 pessimista** | 108,00 GB | 9,00 GB | **US$ 35,77** | **R$ 199,18** | R$ 19,92 |
| **30 obras: Ano 1 realista (Small + staging)** | 32,40 GB | 9,00 GB | **US$ 40,60** | **R$ 226,08** | R$ 7,54 |
| **30 obras: Ano 5 realista** | 162,00 GB | 9,00 GB | **US$ 42,21** | **R$ 235,04** | R$ 7,83 |
| **30 obras: Ano 5 pessimista (dev solo)** | 324,00 GB | 27,00 GB | **US$ 45,66** | **R$ 254,25** | R$ 8,48 |
| **30 obras: Ano 5 pessimista (Sentry Team mensal)** | 324,00 GB | 27,00 GB | **US$ 74,66** | **R$ 415,74** | R$ 13,86 |

O fator ×3 do pessimista foi aplicado a **todo** o egress (portal, equipe e PDFs); o brief fala só em acessos ao portal. Aplicando ×3 só ao portal o egress seria 0,534 GB/obra/mês (30 obras: 16,0 GB/mês); em qualquer leitura o egress fica ≪ 250 GB e o custo não muda.

Sensibilidade [HIPÓTESE] com original de 3 MB (1,14 MB/foto): 10 obras Ano 5 realista 102,6 GB (US$ 35,65); 30 obras Ano 5 pessimista dev solo 615,6 GB (US$ 51,87 / R$ 288,84). Ver planilha §2.4.

## Fontes oficiais consultadas em 01/12/2026

- Supabase: https://supabase.com/pricing · https://supabase.com/docs/guides/platform/billing-on-supabase · https://supabase.com/docs/guides/platform/manage-your-usage/compute · https://supabase.com/docs/guides/platform/cost-control
- Cloudflare R2: https://developers.cloudflare.com/r2/pricing/ · Workers: https://developers.cloudflare.com/workers/platform/pricing/
- Resend: https://resend.com/pricing · Amazon SES: https://aws.amazon.com/ses/pricing/ · Sentry: https://sentry.io/pricing/

**Não verificado nesta revisão:** Registro.br (valor anual), Brevo, GlitchTip, AWS S3/CloudFront, PTAX de 01/12/2026.

## Pendências

- Medir tamanho real das fotos e acessos do portal no piloto de 8 semanas (§7.5) e recalibrar a planilha.
- Decidir sobre backup off-site das **fotos** (hoje só o banco tem dump).
- Confirmar valor do `.com.br` no Registro.br, PTAX e IOF/spread do meio de pagamento.

## Próximo passo

Revisão e aprovação dos ADRs 0007 e 0008 pelo dono do projeto; após o piloto, substituir as [HIPÓTESE] por dados medidos.

## Revisão 01/12/2026

Ajustes da [revisão G-01](../delegacao/revisoes/G-01-revisao-claude.md):
- **Item 1:** volumes e custos refeitos com o caso base do ADR-0004 (0,6 MB/foto; 10 obras = 10,8 GB/ano, 54 GB em 5 anos); original de 3 MB virou sensibilidade [HIPÓTESE]; rótulo "[FATO matemático]" removido; todas as somas, R$/US$ e custo por obra recalculados.
- **Item 2:** (frontend) custo pago da Cloudflare é US$ 5/mês, não US$ 20; ver ADR-0007.
- **Item 4:** Sentry Team US$ 29 mensal / US$ 26 anual; 5k erros do Developer confirmado na página de preços; comportamento acima do limite [HIPÓTESE].
- **Item 5:** dump derivado (50 MB/obra/ano, 13 cópias, compressão 0,3, tudo [HIPÓTESE]); passa de 10 GB em 30 obras no Ano 5 (+US$ 0,29/mês); free tier do R2 não é descontado duas vezes.
- **Item 6:** gatilho de R2 reescrito (vídeo, egress > 200 GB/mês ou ~1 TB); break-even corrigido para ≈ 885 GB excedentes (≈ 985 GB totais com IA); custo do adaptador registrado como não estimado.
- **Itens 8–10:** Resend "sem logo" e Brevo/GlitchTip/S3/Registro.br rebaixados para [HIPÓTESE]; SES: sem cota gratuita, créditos de até US$ 200.
- **Item 11:** impacto em ADR-0001 registrado (Free pausa e não tem backup).
- **Item 13:** fator ×3 do egress explicitado.
- **Item 15:** Spend Cap incluído na tabela de riscos.
- **Item 17:** backup off-site das fotos registrado como risco.
- Itens 3, 7, 12, 14, 16: tratados em ADR-0007 e na planilha. Status mantido como **Proposto**.
