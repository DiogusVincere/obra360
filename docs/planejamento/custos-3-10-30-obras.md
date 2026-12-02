# Planilha de custos mensais — 3, 10 e 30 obras simultâneas

**Data de consulta e cálculo:** 01/12/2026 · **ADR relacionado:** [ADR-0008](../adr/0008-custos-mensais.md) · **Brief:** [G-01](../delegacao/G-01-adr-hospedagem-custos.md)

> Legenda: **[FATO]** preço/cota oficial com link específico · **[HIPÓTESE]** premissa de volume/uso ou dado não confirmado · **[RECOMENDAÇÃO]** escolha sugerida.
> **Aviso obrigatório (AGENTS.md §3):** todos os preços, cotas e câmbio devem ser **conferidos na data** da contratação.

---

## 1. Parâmetros cambiais e tabela de preços (01/12/2026)

- **Câmbio de referência [HIPÓTESE]:** R$ 5,5686 / US$ 1,00 (PTAX venda de 01/12/2026 informada no brief; **não verificada** nesta revisão; [BCB](https://www.bcb.gov.br/estabilidadefinanceira/fechamentodolar)). Todas as conversões usam esse valor.
- **IOF/spread [HIPÓTESE]:** pagamento em USD com cartão brasileiro soma ~4% a 7%; as tabelas usam o câmbio puro e a Seção 6 mostra o acréscimo.
- **Unidade:** 1 GB = 1.000 MB.

| Fornecedor / Item | Preço / Cota (01/12/2026) **[conferir na data]** | Fonte |
|---|---|---|
| **Supabase Pro** | **US$ 25/mês por organização** [FATO]; 100 GB de Storage, 250 GB de egress e 250 GB de cached egress, 8 GB de disco por projeto; backups diários por 7 dias [FATO]. "100.000 MAU" [HIPÓTESE: não reconfirmado] | [supabase.com/pricing](https://supabase.com/pricing), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase) |
| **Supabase: compute** | Micro ~US$ 10, Small ~US$ 15, **Medium ~US$ 60**/mês [FATO]. Crédito de US$ 10/mês **uma vez por organização** (2º projeto Micro = +US$ 10; Small na produção = +US$ 5 líquidos) [FATO] | [compute](https://supabase.com/docs/guides/platform/manage-your-usage/compute) |
| **Supabase: excedentes Pro** | Storage **US$ 0,0213/GB/mês** (> 100 GB); egress **US$ 0,09/GB** (> 250 GB); cached egress **US$ 0,03/GB** (> 250 GB); disco **US$ 0,125/GB/mês** (> 8 GB) [FATO; a página de billing arredonda storage para US$ 0,021] | [pricing](https://supabase.com/pricing), [billing](https://supabase.com/docs/guides/platform/billing-on-supabase) |
| **Supabase Spend Cap** | Ligado: uso acima da cota de Storage/Disco/Egress é **bloqueado** até o próximo ciclo (sem excedente cobrado); Compute não é coberto [FATO] | [cost-control](https://supabase.com/docs/guides/platform/cost-control) |
| **Supabase Free (homologação)** | US$ 0: 2 projetos, 500 MB de banco, 1 GB de storage, 5 GB de egress, **pausa após 1 semana sem atividade, sem backup automático** [FATO] | [supabase.com/pricing](https://supabase.com/pricing) |
| **Frontend: Cloudflare Workers Static Assets (Free)** | **US$ 0**; requests estáticos grátis e ilimitados; 20.000 arquivos/versão, 25 MiB/arquivo [FATO]. Plano pago: **mínimo US$ 5/mês** [FATO]. Uso comercial no Free [HIPÓTESE] | [pricing](https://developers.cloudflare.com/workers/platform/pricing/), [limits](https://developers.cloudflare.com/workers/platform/limits/) |
| **Cloudflare R2** | Free: 10 GB-mês, 1M ops classe A, 10M ops classe B, egress grátis (só Standard). Standard US$ 0,015/GB-mês; Infrequent Access US$ 0,01/GB-mês + US$ 0,01/GB de leitura, mínimo 30 dias [FATO] | [R2 pricing](https://developers.cloudflare.com/r2/pricing/) |
| **AWS S3 (`sa-east-1`)** | ~US$ 0,0405/GB/mês [HIPÓTESE: não verificado] | n/d |
| **Resend** | Free: 3.000/mês, máx. 100/dia, 3 domínios; Pro US$ 20/mês (50.000) [FATO]. "Sem logo de terceiro" [HIPÓTESE] | [resend.com/pricing](https://resend.com/pricing) |
| **Brevo** | 300/dia, logo no Free, Starter ~US$ 9 [HIPÓTESE: não verificado] | n/d |
| **Amazon SES** | à la carte **US$ 0,10/1.000**; Essentials US$ 0,16/1.000; sem cota gratuita de e-mails (novos clientes: até US$ 200 em créditos AWS) [FATO] | [aws.amazon.com/ses/pricing](https://aws.amazon.com/ses/pricing/) |
| **Registro.br (`.com.br`)** | **R$ 40,00/ano** = R$ 3,33/mês ≈ US$ 0,60/mês [HIPÓTESE: não confirmado em fonte oficial; link anterior não abre] | n/d |
| **Sentry** | Developer: US$ 0, 1 usuário, **5k erros/mês**, 30 dias [FATO]. Team: **US$ 29/mês (mensal) / US$ 26/mês (anual)**, 50k erros [FATO] | [sentry.io/pricing](https://sentry.io/pricing/) |

---

## 2. Premissas de volume

### 2.1. Armazenamento de fotos (caso base do ADR-0004)

Base: ADR-0004 (P5): 10 obras × 150 fotos/mês × ~0,5 MB ≈ 9–10 GB/ano, +~20% de originais (só ocultos/FVS/NC) → ~60 GB em 5 anos. Isso equivale a **média ≈ 0,6 MB/foto** (display + thumb + originais) **[HIPÓTESE do ADR-0004]**. A média é usada como valor único, sem decompor por variante.

| Item | Realista | Pessimista (2× fotos) | Classe |
|---|---|---|---|
| Fotos / obra / mês | 150 | 300 | [HIPÓTESE] |
| Peso médio por foto armazenada | 0,6 MB | 0,6 MB | [HIPÓTESE] (ADR-0004) |
| Storage novo / obra / mês | 150 × 0,6 = **90 MB** | 300 × 0,6 = **180 MB** | derivado |
| Storage novo / obra / ano | **1,08 GB** | **2,16 GB** | derivado |
| Acumulado em 5 anos / obra | **5,40 GB** | **10,80 GB** | derivado |

Conferência com o ADR-0004: 10 obras = 10 × 1,08 = **10,8 GB/ano** (ADR: ~9–10 GB + 20% ≈ 10,8) e 54 GB em 5 anos (ADR: ~60 GB). O total de 5 anos assume carteira constante de *N* obras sem apagar nenhuma (retenção ≥ 5 anos, ADR-0004), pior caso estacionário.

### 2.2. Banco de dados e dump externo

- **Banco [HIPÓTESE]:** ~50 MB/obra/ano (metadados, EAP, RDO, FVS, `audit_logs`, `progress_snapshots`). Acumulado = obras × 0,05 GB × anos. Em 30 obras × 5 anos = 7,5 GB (< 8 GB incluídos).
- **Dump [HIPÓTESE]:** 13 cópias semanais (90 dias) × tamanho do banco × fator de compressão **0,3** (a medir; sem compressão seria 1,0).
  Fórmula: `dump = 13 × banco × 0,3 = 3,9 × banco`.

| Carteira | Banco Ano 1 | Dump Ano 1 | Banco Ano 5 | Dump Ano 5 | Custo R2 Ano 5 (`max(0, GB − 10) × US$ 0,015`) |
|---|---:|---:|---:|---:|---:|
| 3 obras | 0,15 GB | 0,59 GB | 0,75 GB | 2,93 GB | US$ 0,00 |
| 10 obras | 0,50 GB | 1,95 GB | 2,50 GB | 9,75 GB | US$ 0,00 (no limite) |
| 30 obras | 1,50 GB | 5,85 GB | 7,50 GB | **29,25 GB** | **US$ 0,29** (19,25 × 0,015 = 0,28875) |

A gratuidade de 10 GB do R2 **só cobre o dump até ~10 obras**; em 30 obras no Ano 5 ele passa de 10 GB. Esses 10 GB são **por conta e usados uma única vez**: o backup opcional de fotos (Seção 4) é calculado **sem** novo desconto.

### 2.3. Egress e e-mails por obra/mês [HIPÓTESE]

- **Portal do cliente:** 2 clientes × 2 acessos/semana × 4,33 ≈ 18 sessões/obra/mês × 6,50 MB (30 thumbs × 0,04 + 10 displays × 0,50 + 0,30 de API) = **117 MB**.
- **Equipe:** 30 sessões × 5,00 MB = **150 MB**.
- **PDFs/documentos:** **33 MB**.
- **Egress/obra/mês:** realista `117 + 150 + 33 = 300 MB (0,30 GB)`, tratado como 100% *uncached*. **Pessimista:** 3× todos os componentes = **0,90 GB**. O brief fala em 3× só nos **acessos ao portal**; aplicar ×3 só ao portal daria `351 + 150 + 33 = 534 MB (0,534 GB)`. Mantém-se ×3 em tudo (mais conservador); o custo não muda, pois o egress fica ≪ 250 GB.
- **E-mails:** ~12/obra/mês realista; 36 pessimista.

### 2.4. Resumo de volumes e sensibilidade

| Carteira | Storage Ano 1 (R) | Storage Ano 5 (R) | Storage Ano 1 (P) | Storage Ano 5 (P) | Egress/mês (R / P) | E-mails/mês (R / P) |
|---|---:|---:|---:|---:|---:|---:|
| **3 obras** | 3,24 GB | 16,20 GB | 6,48 GB | 32,40 GB | 0,90 / 2,70 GB | 36 / 108 |
| **10 obras** | 10,80 GB | 54,00 GB | 21,60 GB | **108,00 GB** | 3,00 / 9,00 GB | 120 / 360 |
| **30 obras** | 32,40 GB | **162,00 GB** | 64,80 GB | **324,00 GB** | 9,00 / 27,00 GB | 360 / 1.080 |

*Negrito ultrapassa os 100 GB do Supabase Pro (excedente US$ 0,0213/GB/mês). Egress sempre ≪ 250 GB/mês.*

**Sensibilidade [HIPÓTESE]: "original de 3 MB"** (display 0,5 + thumb 0,04 + 20% × 3,0 = 1,14 MB/foto), **não é o caso base** e contradiz o ADR-0004:

| Carteira | Storage Ano 5 (R) | Excedente | Total Ano 5 (R) | Storage Ano 5 (P) | Excedente | Total Ano 5 (P, dev solo) |
|---|---:|---:|---:|---:|---:|---:|
| 3 obras | 30,78 GB | US$ 0,00 | US$ 25,60 (R$ 142,55) | 61,56 GB | US$ 0,00 | US$ 25,60 (R$ 142,55) |
| 10 obras | 102,60 GB | US$ 0,06 | US$ 35,65 (R$ 198,54) | 205,20 GB | US$ 2,24 | US$ 37,84 (R$ 210,71) |
| 30 obras | 307,80 GB | US$ 4,43 | US$ 45,31 (R$ 252,33) | 615,60 GB | US$ 10,98 | US$ 51,87 (R$ 288,84) |

(Totais = fixos da Seção 3.1 + excedente + dump R2 do Ano 5; ex.: 30 obras R: 40,60 + 4,43 + 0,29.)

---

## 3. Custo mensal: cenário Realista (caso base ADR-0004)

### 3.1. Ano 1

| Item | 3 obras US$ | 3 obras R$ | 10 obras US$ | 10 obras R$ | 30 obras US$ | 30 obras R$ |
|---|---:|---:|---:|---:|---:|---:|
| Supabase Pro (base + 1× Micro prod) | 25,00 | 139,22 | 25,00 | 139,22 | 25,00 | 139,22 |
| Upgrade compute prod (Small em 30 obras) | 0,00 | 0,00 | 0,00 | 0,00 | 5,00 | 27,84 |
| Homologação (Free em 3 obras; Micro pago em 10/30) | 0,00 | 0,00 | 10,00 | 55,69 | 10,00 | 55,69 |
| Excedentes Supabase (disco, storage, egress) | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| Frontend: Cloudflare Workers Static Assets (Free) | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| E-mail: Resend (Free) | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| Dump semanal: R2 (Free, ≤ 10 GB) | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| Domínio `.com.br` (R$ 40/ano ÷ 12) [HIPÓTESE] | 0,60 | 3,33 | 0,60 | 3,33 | 0,60 | 3,33 |
| Sentry Developer (Free, 1 dev) | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 | 0,00 |
| **TOTAL MENSAL (Ano 1)** | **25,60** | **142,55** | **35,60** | **198,23** | **40,60** | **226,08** |
| **Custo por obra (R$)** | | **47,52** | | **19,82** | | **7,54** |

*Arredondamento: R$ calculado sobre o USD exato × 5,5686 + R$ 3,33; pode diferir R$ 0,01 da soma das células.*

### 3.2. Ano 5 (retenção acumulada)

| Item | 3 obras (16,20 GB) | 10 obras (54,00 GB) | 30 obras (162,00 GB) |
|---|---:|---:|---:|
| Fixos da Tabela 3.1 | US$ 25,60 / R$ 142,55 | US$ 35,60 / R$ 198,23 | US$ 40,60 / R$ 226,08 |
| Excedente Storage (`max(0, GB − 100) × 0,0213`) | 0,00 | 0,00 | US$ 1,32 / R$ 7,35 (62 GB) |
| Dump R2 acima de 10 GB (§2.2) | 0,00 | 0,00 | US$ 0,29 / R$ 1,61 |
| **TOTAL MENSAL (Ano 5 realista)** | **US$ 25,60 / R$ 142,55** | **US$ 35,60 / R$ 198,23** | **US$ 42,21 / R$ 235,04** |
| **Custo por obra (R$)** | R$ 47,52 | R$ 19,82 | R$ 7,83 |

---

## 4. Custo mensal: cenário Pessimista (2× fotos, 3× acessos), Ano 5

| Item | 3 obras (32,40 GB) | 10 obras (108,00 GB) | 30 obras (324,00 GB), dev solo | 30 obras, Sentry Team (mensal) |
|---|---:|---:|---:|---:|
| Supabase Pro + compute + homologação | US$ 25,00 / R$ 139,22 | US$ 35,00 / R$ 194,90 | US$ 40,00 / R$ 222,74 | US$ 40,00 / R$ 222,74 |
| Excedente Storage | 0,00 | US$ 0,17 / R$ 0,95 (8 GB) | US$ 4,77 / R$ 26,57 (224 GB) | US$ 4,77 / R$ 26,57 |
| Excedente Egress | 0,00 | 0,00 | 0,00 | 0,00 |
| Dump R2 acima de 10 GB | 0,00 | 0,00 | US$ 0,29 / R$ 1,61 | US$ 0,29 / R$ 1,61 |
| Frontend / E-mail (≤ 1.080/mês no Resend Free) | 0,00 | 0,00 | 0,00 | 0,00 |
| Domínio [HIPÓTESE] | US$ 0,60 / R$ 3,33 | US$ 0,60 / R$ 3,33 | US$ 0,60 / R$ 3,33 | US$ 0,60 / R$ 3,33 |
| Sentry | 0,00 | 0,00 | 0,00 | US$ 29,00 / R$ 161,49 |
| **TOTAL MENSAL** | **US$ 25,60 / R$ 142,55** | **US$ 35,77 / R$ 199,18** | **US$ 45,66 / R$ 254,25** | **US$ 74,66 / R$ 415,74** |
| **Custo por obra (R$)** | R$ 47,52 | R$ 19,92 | R$ 8,48 | R$ 13,86 |

*Sentry Team no anual seria US$ 26 (R$ 144,78).* *Resend Free: 1.080 e-mails/mês em 30 obras respeita 3.000/mês, mas 100/dia exige atenção.*

> **Backup off-site opcional de fotos no R2:** `Storage_GB × US$ 0,015/mês`, **sem desconto de free tier** (os 10 GB já são usados pelo dump). Ex.: 10 obras Ano 1 (10,8 GB) = +US$ 0,16/mês; 30 obras Ano 5 realista (162 GB) = +US$ 2,43/mês (R$ 13,53). Hoje as fotos **não** têm cópia fora do Supabase (risco registrado no ADR-0008).

---

## 5. Ponto de equilíbrio: migrar fotos antigas para o R2

Só a parte acima dos 100 GB incluídos (excedente *E*) é substituível. Fórmulas: Supabase `E × 0,0213`; R2 Standard `E × 0,015` (economia `E × 0,0063`); R2 IA `E × 0,010` (economia `E × 0,0113`, antes de leitura de US$ 0,01/GB e mínimo de 30 dias). **Não se desconta free tier do R2** (já usado pelo dump).

### 5.1. Armazenamento puro (sem excedente de egress)

| Storage total | Excedente E | Supabase | R2 Standard (custo) | **Economia** Standard | R2 IA (custo) | **Economia** IA | Compensa para dev solo? |
|---:|---:|---:|---:|---:|---:|---:|---|
| 150 GB | 50 | US$ 1,07 | US$ 0,75 | US$ 0,32 (R$ 1,75) | US$ 0,50 | US$ 0,57 (R$ 3,15) | **Não** |
| 324 GB *(30 obras Ano 5 pess.)* | 224 | US$ 4,77 | US$ 3,36 | US$ 1,41 (R$ 7,86) | US$ 2,24 | US$ 2,53 (R$ 14,10) | **Não** |
| 500 GB | 400 | US$ 8,52 | US$ 6,00 | US$ 2,52 (R$ 14,03) | US$ 4,00 | US$ 4,52 (R$ 25,17) | **Não** (< US$ 5/mês) |
| 1.000 GB | 900 | US$ 19,17 | US$ 13,50 | US$ 5,67 (R$ 31,58) | US$ 9,00 | US$ 10,17 (R$ 56,64) | **Marginal** (só IA; ver custo do adaptador) |
| 1.500 GB | 1.400 | US$ 29,82 | US$ 21,00 | US$ 8,82 (R$ 49,12) | US$ 14,00 | US$ 15,82 (R$ 88,10) | **Sim** |
| 2.000 GB | 1.900 | US$ 40,47 | US$ 28,50 | US$ 11,97 (R$ 66,66) | US$ 19,00 | US$ 21,47 (R$ 119,56) | **Sim** |

Economia de **US$ 10/mês** exige E ≈ **885 GB** com IA (10 ÷ 0,0113 = 884,96 → ≈ 985 GB totais) ou E ≈ **1.587 GB** com Standard (10 ÷ 0,0063 → ≈ 1.687 GB totais). O **custo de desenvolver e manter o adaptador** `StorageProvider` não foi estimado **[HIPÓTESE]**; a economia mensal acima precisa pagá-lo.

### 5.2. Egress

- Acima de **250 GB/mês** de egress o Supabase cobra **US$ 0,09/GB**; o R2 cobra US$ 0 [FATO]. Cada 100 GB extras = US$ 9,00 (R$ 50,12) vs. US$ 0.
- Com 0,30 GB/obra/mês (realista) o teto seria atingido com **~833 obras** (250 ÷ 0,30); com 0,90 GB (pessimista), **~277 obras** (250 ÷ 0,90): ou muito antes com **vídeo** ou compartilhamento público sem cache.

### 5.3. Regra prática [RECOMENDAÇÃO]

**Não migrar para o R2 no MVP nem até 30 obras.** O gatilho de armazenamento isolado (500 GB) foi retirado: a tabela mostra economia de US$ 2–4/mês nesse volume. Implementar o adaptador quando ocorrer o primeiro de: (1) **entrada de vídeo**; (2) **egress mensal > 200 GB** (80% da cota); (3) **storage total > ~1 TB**.

---

## 6. Recomendação executiva para o MVP (3 obras)

- **Custo mensal do MVP (3 obras): US$ 25,60/mês ≈ R$ 142,55/mês** (câmbio de referência R$ 5,5686 [HIPÓTESE]). Vale para Ano 1 e Ano 5, realista e pessimista.
- **Com IOF + spread (~6% [HIPÓTESE]): ≈ R$ 151/mês** (≈ R$ 50/obra/mês em 3 obras; ≈ R$ 20 em 10; ≈ R$ 8–10 em 30).
- **Custo evitado por não contratar planos pagos equivalentes:** Resend Pro (US$ 20) + Sentry Team mensal (US$ 29) + homologação Micro (US$ 10) = **US$ 59/mês (R$ 328,55)**; incluindo Vercel Pro para frontend comercial (+US$ 20) = **US$ 79/mês (R$ 439,92)**. Derivado dos preços da Seção 1; não é economia garantida, pois dependem de os planos Free atenderem (ver riscos no ADR-0008).

## Pendências

- Revalidar tarifas e câmbio na contratação (prevista para 2027, F5); confirmar R$ 40/ano do Registro.br e a PTAX.
- Atualizar §2 com peso real das fotos e sessões do portal após as 8 semanas de piloto.
- Medir o fator de compressão do dump e o tamanho real do banco.
- Decidir backup off-site das fotos.

## Próximo passo

Aprovação de [ADR-0007](../adr/0007-hospedagem-frontend.md) e [ADR-0008](../adr/0008-custos-mensais.md) para encerrar o brief G-01.

## Revisão 01/12/2026

Ajustes da [revisão G-01](../delegacao/revisoes/G-01-revisao-claude.md):
- **Item 1:** tabelas refeitas com o caso base do ADR-0004 (0,6 MB/foto; 10 obras = 10,8 GB/ano; 54 GB em 5 anos); original de 3 MB mantido só como sensibilidade [HIPÓTESE] (§2.4); rótulo "[FATO matemático]" removido; somas, R$/US$, custo por obra, excedentes e break-even recalculados (ex.: 30 obras Ano 5 realista US$ 42,21 e pessimista US$ 45,66).
- **Item 2:** frontend: plano pago da Cloudflare é US$ 5/mês; plataforma agora Workers Static Assets (ver ADR-0007).
- **Item 4:** Sentry Team US$ 29 mensal / US$ 26 anual; 5k erros do Developer confirmado.
- **Item 5:** tamanho do dump derivado (§2.2); passa de 10 GB em 30 obras/Ano 5 (+US$ 0,29); free tier do R2 não é descontado duas vezes (§5).
- **Item 6:** gatilho de migração reescrito (vídeo, egress, ~1 TB); US$ 10 ÷ 0,0113 ≈ 885 GB; custo do adaptador registrado.
- **Itens 8–10:** Brevo, S3, Registro.br, "sem logo" do Resend e uso comercial rebaixados para [HIPÓTESE]; SES sem cota gratuita (créditos de até US$ 200).
- **Item 12:** Supabase Medium corrigido para ~US$ 60.
- **Item 13:** fator ×3 do egress explicitado e alternativa (só portal) calculada.
- **Item 14:** colunas de §5.1 renomeadas para "Economia" com valores positivos.
- **Item 15:** Spend Cap descrito na Seção 1 (e em riscos do ADR-0008).
- **Item 16:** "evita US$ 55–85" substituído por derivação (US$ 59–79).
- **Item 17:** backup off-site das fotos registrado (§4 e pendências).
- Itens 3, 7, 11: tratados em ADR-0007/0008. PTAX permanece [HIPÓTESE].
