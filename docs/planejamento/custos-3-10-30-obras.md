# Planilha de custos mensais — 3, 10 e 30 obras simultâneas

**Data de consulta e cálculo:** 01/12/2026 · **ADR relacionado:** [ADR-0008](../adr/0008-custos-mensais.md) · **Brief:** [G-01](../delegacao/G-01-adr-hospedagem-custos.md)

> Legenda: **[FATO]** preço/cota oficial · **[HIPÓTESE]** premissa de volume/uso · **[RECOMENDAÇÃO]** escolha sugerida.
> **Aviso obrigatório (§0.2 / AGENTS.md §3):** todos os preços, cotas e câmbio devem ser **conferidos na data** da contratação.

---

## 1. Parâmetros cambiais e tabela de preços oficiais (01/12/2026)

- **Câmbio de referência [FATO]:** PTAX venda do Banco Central do Brasil em **01/12/2026** = **R$ 5,5686 / US$ 1,00** ([BCB](https://www.bcb.gov.br/estabilidadefinanceira/fechamentodolar)).
- **Nota fiscal/financeira [HIPÓTESE]:** pagamentos em USD com cartão de crédito brasileiro sofrem acréscimo de IOF + spread bancário (ordem de **+4% a +7%**); para manter rastreabilidade exata, as tabelas abaixo usam a PTAX oficial pura, e a Seção 6 indica o acréscimo estimado com cartão/IOF.
- **Unidade de armazenamento:** 1 GB = 1.000 MB (padrão decimal de faturamento de nuvem).

| Fornecedor / Item | Preço / Cota oficial (01/12/2026) **[conferir na data]** | Fonte oficial |
|---|---|---|
| **Supabase Pro** | **US$ 25,00/mês/org** — inclui 1 projeto com US$ 10 de crédito de compute (cobre 1× Micro), 8 GB DB/projeto, 100 GB File Storage (org), 250 GB Uncached Egress + 250 GB Cached Egress (org), 100.000 MAU, backups diários (7 dias) **[FATO]** | [supabase.com/pricing](https://supabase.com/pricing) |
| **Supabase — Compute adicional** | Micro: US$ 10,00/mês; Small: US$ 15,00/mês; Medium: US$ 30,00/mês. O crédito de US$ 10/mês aplica-se **uma vez por organização** (2º projeto Micro = +US$ 10/mês; upgrade de 1º projeto para Small = +US$ 5/mês líquidos) **[FATO]** | [supabase.com/docs/guides/platform/manage-your-usage/compute](https://supabase.com/docs/guides/platform/manage-your-usage/compute) |
| **Supabase — Excedentes Pro** | DB Disk: **US$ 0,125/GB/mês** (> 8 GB); File Storage: **US$ 0,0213/GB/mês** (> 100 GB); Uncached Egress: **US$ 0,09/GB** (> 250 GB); Cached Egress: **US$ 0,03/GB** (> 250 GB) **[FATO]** | [supabase.com/docs/guides/platform/billing-on-supabase](https://supabase.com/docs/guides/platform/billing-on-supabase) |
| **Supabase Free (homologação)** | **US$ 0,00/mês** (org separada): até 2 projetos, 500 MB DB, 1 GB Storage, 5 GB Egress, pausa após 7 dias sem atividade **[FATO]** | [supabase.com/pricing](https://supabase.com/pricing) |
| **Cloudflare Pages (Free)** | **US$ 0,00/mês** — banda e requisições estáticas ilimitadas, uso comercial permitido, 500 builds/mês (CI nativo), 20.000 arquivos/site **[FATO]** | [developers.cloudflare.com/pages/platform/limits](https://developers.cloudflare.com/pages/platform/limits/) |
| **Cloudflare R2** | **Free permanente:** 10 GB/mês Standard, 1M ops Classe A, 10M ops Classe B, **US$ 0,00 de egress**. Excedente: **US$ 0,015/GB/mês** (Standard) ou **US$ 0,010/GB/mês** (Infrequent Access + US$ 0,01/GB leitura) **[FATO]** | [developers.cloudflare.com/r2/pricing](https://developers.cloudflare.com/r2/pricing/) |
| **AWS S3 (`sa-east-1`)** | Standard: ~US$ 0,0405/GB/mês; egress América do Sul acima de free tier alto **[FATO]** | [aws.amazon.com/s3/pricing](https://aws.amazon.com/s3/pricing/) |
| **Resend (e-mail)** | **Free: US$ 0,00/mês** (3.000/mês, máx. 100/dia, sem logo). Pro: US$ 20,00/mês (50.000/mês) **[FATO]** | [resend.com/pricing](https://resend.com/pricing) |
| **Brevo (e-mail)** | Free: US$ 0,00/mês (300/dia, **com logo "Sent with Brevo"**). Starter: US$ 9,00/mês (5.000/mês) **[FATO]** | [brevo.com/pricing](https://www.brevo.com/pricing/) |
| **Amazon SES (e-mail)** | Sem free tier permanente para novas contas; **US$ 0,10 / 1.000 e-mails** (à la carte) ou US$ 0,16 / 1.000 (Essentials) **[FATO]** | [aws.amazon.com/ses/pricing](https://aws.amazon.com/ses/pricing/) |
| **Registro.br (`.com.br`)** | **R$ 40,00/ano** (1 ano) = **R$ 3,33/mês** (≈ **US$ 0,60/mês** na PTAX) **[FATO]** | [registro.br/dominio/preco](https://registro.br/dominio/preco/) |
| **Sentry (erros)** | **Developer Free: US$ 0,00/mês** (1 usuário, 5.000 erros/mês, 30d). **Team: US$ 26,00/mês** (usuários ilimitados, 50.000 erros/mês, 90d) **[FATO]** | [sentry.io/pricing](https://sentry.io/pricing/) |

---

## 2. Premissas de volume (realista vs. pessimista)

### 2.1. Armazenamento de fotos por obra/mês (base ADR-0004)

| Componente | Cenário Realista (Base) | Cenário Pessimista (2× fotos, 3× acessos) | Classificação |
|---|---|---|---|
| Fotos enviadas / obra / mês | **150 fotos** | **300 fotos** | [HIPÓTESE] (P5 / ADR-0004) |
| Variante `display` (1920 px, WebP/JPEG q≈0,75) | 0,50 MB/foto | 0,50 MB/foto | [HIPÓTESE] (ADR-0004) |
| Variante `thumb` (~320 px) | 0,04 MB/foto (40 KB) | 0,04 MB/foto (40 KB) | [HIPÓTESE] |
| Variante `original` (só 20% das fotos: ocultos/FVS/NC, ~3,0 MB cada) | 0,20 × 3,00 = **0,60 MB/foto** (média) | 0,20 × 3,00 = **0,60 MB/foto** (média) | [HIPÓTESE] |
| **Peso médio armazenado por foto** | **1,14 MB/foto** | **1,14 MB/foto** | Derivado |
| **Storage novo / obra / mês** | `150 × 1,14 =` **171 MB (0,171 GB)** | `300 × 1,14 =` **342 MB (0,342 GB)** | Derivado |
| **Storage novo / obra / ano** | **2,052 GB/obra/ano** | **4,104 GB/obra/ano** | Derivado |
| **Storage acumulado em 5 anos / obra** (retenção CC art. 618) | **10,26 GB/obra** (ciclo contínuo de reposição de obras) | **20,52 GB/obra** | Derivado |

> **Nota sobre o cálculo de 5 anos:** considera uma carteira constante de *N* obras simultâneas rodando continuamente durante 5 anos (60 meses) sem apagar obras entregues (retenção mínima de 5 anos após a entrega, ADR-0004). É o pior caso estacionário antes de expirar a janela de garantia das obras mais antigas.

### 2.2. Egress (tráfego de saída) e e-mails por obra/mês

- **Portal do cliente (Base):** 2 clientes/obra × 2 acessos/semana × 4,33 semanas ≈ 17,33 → **18 sessões/obra/mês** [HIPÓTESE / G-01].
  - Consumo por sessão [HIPÓTESE]: 30 miniaturas (`30 × 0,04 = 1,20 MB`) + 10 fotos `display` abertas (`10 × 0,50 = 5,00 MB`) + JSON/API (`0,30 MB`) = **6,50 MB/sessão** → `18 × 6,50 =` **117 MB/obra/mês**.
- **Equipe de obra (engenheiro + colaboradores) [HIPÓTESE]:** 30 sessões/obra/mês × (`20 thumbs` + `8 displays` + API = `5,00 MB`) = **150 MB/obra/mês**.
- **PDFs de relatórios e documentos [HIPÓTESE]:** ~4 relatórios/obra/mês + documentos ≈ **33 MB/obra/mês**.
- **Egress total por obra/mês:**
  - **Realista:** `117 + 150 + 33 =` **300 MB (0,30 GB)/obra/mês** (considerado 100% *Uncached Egress* por prudência, pois URLs assinadas de bucket privado têm menor reuso de cache CDN).
  - **Pessimista (3× acessos):** **900 MB (0,90 GB)/obra/mês**.
- **E-mails transacionais [HIPÓTESE]:** ~12 e-mails/obra/mês no realista (atualizações semanais para 2 clientes + convites/recuperação); **36 e-mails/obra/mês** no pessimista (3×).
- **Banco de dados (PostgreSQL) [HIPÓTESE]:** ~50 MB/obra/ano (metadados, EAP, RDO, FVS, `audit_logs`, `progress_snapshots`) → mesmo em 30 obras × 5 anos = ~7,5 GB (cabe nos 8 GB incluídos no Supabase Pro; acima disso, US$ 0,125/GB/mês).
- **Dump externo semanal (90 dias = 13 cópias comprimidas `zstd`/`gzip`) [HIPÓTESE]:** 3 obras ≈ 0,20 GB; 10 obras ≈ 0,65 GB; 30 obras ≈ 1,95 GB (todos abaixo dos 10 GB gratuitos do Cloudflare R2).

### 2.3. Resumo de volumes projetados

| Carteira | Storage Ano 1 (Realista) | Storage Ano 5 (Realista) | Storage Ano 1 (Pessimista) | Storage Ano 5 (Pessimista) | Egress/mês (Realista) | Egress/mês (Pessimista) | E-mails/mês (Real. / Pess.) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **3 obras** | 6,16 GB | 30,78 GB | 12,31 GB | 61,56 GB | 0,90 GB | 2,70 GB | 36 / 108 |
| **10 obras** | 20,52 GB | **102,60 GB** | 41,04 GB | **205,20 GB** | 3,00 GB | 9,00 GB | 120 / 360 |
| **30 obras** | 61,56 GB | **307,80 GB** | **123,12 GB** | **615,60 GB** | 9,00 GB | 27,00 GB | 360 / 1.080 |

*Valores em **negrito** ultrapassam a cota incluída de 100 GB de File Storage do Supabase Pro e geram cobrança excedente de US$ 0,0213/GB/mês. Em todos os cenários até 30 obras, o egress permanece muito abaixo dos 250 GB/mês incluídos.*

---

## 3. Planilha de custo mensal — Cenário Realista (Base)

### 3.1. Ano 1 (implantação e operação inicial)

| Item | 3 obras (MVP) — US$ | 3 obras — R$ | 10 obras — US$ | 10 obras — R$ | 30 obras — US$ | 30 obras — R$ |
|---|---:|---:|---:|---:|---:|---:|
| Supabase Pro (base + 1× Micro prod) | US$ 25,00 | R$ 139,22 | US$ 25,00 | R$ 139,22 | US$ 25,00 | R$ 139,22 |
| Supabase — Upgrade compute prod (Small em 30 obras) | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 | US$ 5,00 | R$ 27,84 |
| Supabase — Homologação (Free em 3 obras; Micro pago em 10/30) | US$ 0,00 | R$ 0,00 | US$ 10,00 | R$ 55,69 | US$ 10,00 | R$ 55,69 |
| Supabase — Excedente DB (> 8 GB) | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 |
| Supabase — Excedente Storage (> 100 GB) | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 |
| Supabase — Excedente Egress (> 250 GB) | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 |
| Frontend — Cloudflare Pages (Free) | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 |
| E-mail transacional — Resend (Free) | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 |
| Dump externo semanal — Cloudflare R2 (Free ≤ 10 GB) | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 |
| Domínio `.com.br` — Registro.br (R$ 40/ano ÷ 12) | US$ 0,60 | R$ 3,33 | US$ 0,60 | R$ 3,33 | US$ 0,60 | R$ 3,33 |
| Monitoramento de erros — Sentry Developer (Free, 1 dev) | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 |
| **TOTAL MENSAL (Ano 1 Realista)** | **US$ 25,60** | **R$ 142,55** | **US$ 35,60** | **R$ 198,23** | **US$ 40,60** | **R$ 226,08** |
| **Custo mensal por obra ativa** | US$ 8,53 | **R$ 47,52** | US$ 3,56 | **R$ 19,82** | US$ 1,35 | **R$ 7,54** |

*Nota de arredondamento: o total em R$ é calculado diretamente sobre os valores exatos em USD × R$ 5,5686 + R$ 3,3333 (podendo variar R$ 0,01 frente à soma das células arredondadas).*

### 3.2. Ano 5 (com retenção acumulada de 5 anos de fotos)

| Item | 3 obras (30,78 GB) — US$ | 3 obras — R$ | 10 obras (102,60 GB) — US$ | 10 obras — R$ | 30 obras (307,80 GB) — US$ | 30 obras — R$ |
|---|---:|---:|---:|---:|---:|---:|
| Subtotal fixo da Tabela 3.1 | US$ 25,60 | R$ 142,55 | US$ 35,60 | R$ 198,23 | US$ 40,60 | R$ 226,08 |
| Supabase — Excedente Storage (`max(0, GB − 100) × US$ 0,0213`) | US$ 0,00 | R$ 0,00 | US$ 0,06 | R$ 0,31 | US$ 4,43 | R$ 24,65 |
| Supabase — Excedente Egress (> 250 GB) | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 | US$ 0,00 | R$ 0,00 |
| **TOTAL MENSAL (Ano 5 Realista)** | **US$ 25,60** | **R$ 142,55** | **US$ 35,65** | **R$ 198,54** | **US$ 45,02** | **R$ 250,72** |
| **Custo mensal por obra ativa** | US$ 8,53 | **R$ 47,52** | US$ 3,57 | **R$ 19,85** | US$ 1,50 | **R$ 8,36** |

---

## 4. Planilha de custo mensal — Cenário Pessimista (2× fotos, 3× acessos)

Considera **300 fotos/obra/mês** e **3× acessos** (egress 0,90 GB/obra/mês; 36 e-mails/obra/mês), no pico acumulado de **5 anos de retenção**. Na coluna final de 30 obras, exibe-se também o impacto de migrar o Sentry para o plano **Team** (+US$ 26/mês) caso o produto já tenha mais de um desenvolvedor ou ultrapasse 5.000 erros/mês.

| Item | 3 obras (61,56 GB) — US$ / R$ | 10 obras (205,20 GB) — US$ / R$ | 30 obras (615,60 GB, dev solo) — US$ / R$ | 30 obras (615,60 GB, Sentry Team) — US$ / R$ |
|---|---:|---:|---:|---:|
| Supabase Pro + Compute + Homologação | US$ 25,00 / R$ 139,22 | US$ 35,00 / R$ 194,90 | US$ 40,00 / R$ 222,74 | US$ 40,00 / R$ 222,74 |
| Supabase — Excedente Storage (> 100 GB) | US$ 0,00 / R$ 0,00 | US$ 2,24 / R$ 12,48 | US$ 10,98 / R$ 61,16 | US$ 10,98 / R$ 61,16 |
| Supabase — Excedente Egress (2,7 / 9 / 27 GB ≪ 250 GB) | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 |
| Frontend (Cloudflare Pages Free) | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 |
| E-mail transacional (Resend Free: 108 / 360 / 1.080/mês) | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 |
| Dump externo semanal (Cloudflare R2 Free ≤ 10 GB) | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 |
| Domínio `.com.br` (Registro.br) | US$ 0,60 / R$ 3,33 | US$ 0,60 / R$ 3,33 | US$ 0,60 / R$ 3,33 | US$ 0,60 / R$ 3,33 |
| Monitoramento de erros (Sentry) | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 0,00 / R$ 0,00 | US$ 26,00 / R$ 144,78 |
| **TOTAL MENSAL (Ano 5 Pessimista)** | **US$ 25,60 / R$ 142,55** | **US$ 37,84 / R$ 210,71** | **US$ 51,58 / R$ 287,23** | **US$ 77,58 / R$ 432,02** |
| **Custo mensal por obra ativa** | US$ 8,53 / **R$ 47,52** | US$ 3,78 / **R$ 21,07** | US$ 1,72 / **R$ 9,57** | US$ 2,59 / **R$ 14,40** |

> **Nota sobre backup off-site de fotos (opcional, além do dump SQL de §32):** caso se decida replicar também **todas as fotos** para um bucket externo no Cloudflare R2 como cópia de segurança independente do Supabase, somar `max(0, Storage_GB − 10) × US$ 0,015/mês` (ex.: em 10 obras Ano 1 = +US$ 0,16/mês; em 30 obras Ano 5 realista = +US$ 4,47/mês).

---

## 5. Ponto de equilíbrio (*break-even*) — Migrar fotos antigas para Cloudflare R2

A arquitetura já prevê a interface `StorageProvider` (ADR-0004) para desacoplar o armazenamento. Abaixo está a análise matemática de **quando vale a pena** ativar o R2 para fotos de obras entregues/antigas (mantendo os primeiros 100 GB já pagos no Supabase Pro):

### 5.1. Comparativo por armazenamento puro (sem excedente de egress)

- Excedente Supabase Storage: **US$ 0,0213 / GB / mês**
- Cloudflare R2 Standard (acima dos 10 GB gratuitos): **US$ 0,0150 / GB / mês** → economia marginal = **US$ 0,0063 / GB / mês**
- Cloudflare R2 Infrequent Access (sem free tier; ideal para garantia 5 anos com raros acessos): **US$ 0,0100 / GB / mês** → economia marginal = **US$ 0,0113 / GB / mês** (descontando US$ 0,01/GB se recuperado)

| Storage total acumulado | Excedente > 100 GB | Custo extra Supabase | R2 Standard (custo / economia) | R2 Infrequent Access (custo / economia) | Compensa migrar para dev solo? |
|---:|---:|---:|---:|---:|---|
| 150 GB | 50 GB | US$ 1,06/mês | US$ 0,60 / **−US$ 0,46** | US$ 0,50 / **−US$ 0,56** | **Não** (economia < R$ 4/mês) |
| 300 GB | 200 GB | US$ 4,26/mês | US$ 2,85 / **−US$ 1,41** | US$ 2,00 / **−US$ 2,26** | **Não** (economia < R$ 13/mês) |
| 500 GB | 400 GB | US$ 8,52/mês | US$ 5,85 / **−US$ 2,67** | US$ 4,00 / **−US$ 4,52** | **Ainda marginal** (~R$ 15–25/mês) |
| 615,6 GB *(30 obras Ano 5 pess.)* | 515,6 GB | US$ 10,98/mês | US$ 7,58 / **−US$ 3,40** | US$ 5,16 / **−US$ 5,83** | **Opcional** (~R$ 19–32/mês) |
| 1.000 GB (1 TB) | 900 GB | US$ 19,17/mês | US$ 13,35 / **−US$ 5,82** | US$ 9,00 / **−US$ 10,17** | **Sim (com R2 IA)** (~R$ 57/mês) |
| 1.500 GB (1,5 TB) | 1.400 GB | US$ 29,82/mês | US$ 20,85 / **−US$ 8,97** | US$ 14,00 / **−US$ 15,82** | **Sim** (~R$ 50–88/mês) |
| 2.000 GB (2 TB) | 1.900 GB | US$ 40,47/mês | US$ 28,35 / **−US$ 12,12** | US$ 19,00 / **−US$ 21,47** | **Sim, claro** (~R$ 67–120/mês) |

### 5.2. Comparativo por egress (fator que acelera a migração)

- Acima de **250 GB/mês** de Uncached Egress, o Supabase cobra **US$ 0,09/GB**, enquanto o Cloudflare R2 cobra **US$ 0,00/GB**.
- Cada **100 GB extras de egress** custam **US$ 9,00/mês (R$ 50,12/mês)** no Supabase vs. **US$ 0,00** no R2.
- Com o perfil do MVP (0,30 GB/obra/mês realista; 0,90 GB/obra/mês pessimista), o teto de 250 GB/mês só seria atingido com **~834 obras** (realista) ou **~278 obras** (pessimista) — ou muito antes caso entrem **vídeos** ou compartilhamento público intenso sem cache.

### 5.3. Regra prática de decisão [RECOMENDAÇÃO]

**Não migrar para R2 no MVP nem até 30 obras no Ano 1.** Implementar o adaptador R2 de `StorageProvider` e o job de arquivamento frio quando o primeiro destes gatilhos disparar:
1. **Egress mensal atingir 200 GB/mês** (80% da cota do Supabase Pro); **ou**
2. **Storage total ultrapassar 500–1.000 GB** (onde R2 Infrequent Access economiza ~US$ 5–10+/mês e reduz a dependência de um único fornecedor); **ou**
3. **Inclusão de vídeo** em fase futura (onde storage e egress crescem 10×–30×).

---

## 6. Recomendação executiva para o MVP (3 obras)

- **Custo mensal estimado do MVP (3 obras):** **US$ 25,60/mês ≈ R$ 142,55/mês** (PTAX 01/12/2026: R$ 5,5686).
- **Com folga estimada de cartão internacional (IOF + spread ~6% [HIPÓTESE]):** **~R$ 151/mês** (~R$ 50/obra/mês para 3 obras; ~R$ 20/obra/mês em 10 obras; ~R$ 8–10/obra/mês em 30 obras).
- **Principal alavanca de economia:** o custo do MVP é quase 100% a assinatura base do **Supabase Pro (US$ 25/mês)**. Manter frontend no Cloudflare Pages Free, dump semanal no Cloudflare R2 Free, e-mails no Resend Free, erros no Sentry Developer Free e homologação em org Free evita facilmente US$ 55–85/mês (~R$ 300–470/mês) em assinaturas paralelas desnecessárias no início.

## Pendências

- Revalidar todas as tarifas e o câmbio na data da contratação efetiva (prevista para 2027, F5).
- Atualizar a Seção 2 com o peso médio real de fotos (`display`, `thumb`, `original`) e sessões reais do portal após as 8 semanas de piloto com Renan.

## Próximo passo

Aprovação de [ADR-0007](../adr/0007-hospedagem-frontend.md) e [ADR-0008](../adr/0008-custos-mensais.md) para encerrar o brief G-01.
