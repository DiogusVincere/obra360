# ADR-0006 — Geração de PDF

**Status:** Aceito (04/12/2026) · **Data:** 04/12/2026 · **Insumo:** pesquisa de 03/12/2026 (`docs/delegacao/revisoes/ADR-0006-pesquisa.md`, fora do repositório)

> **Aviso:** preços, cotas e limites de fornecedor foram consultados em 03/12/2026 e devem ser **conferidos na data** da contratação.

## Contexto

O C-02 exporta RDO fechado em PDF. O C-03 gera relatórios semanais, mensais e fotográficos, compartilhados por link (WhatsApp) e usados na ciência do cliente. Esses arquivos precisam de:

1. **Hash confiável.** O `pdf_sha256` embasa a ciência e precisa ser calculado no servidor, sobre os bytes gravados. **[FATO]** (C-03, ADR-0005)
2. **Identificador único no rodapé de cada página**, com data e hora do servidor. **[FATO]** (C-03)
3. **Conteúdo rico:** logotipo e cor da empresa, dados da obra, do cliente e do RT (com nº da ART/RRT), progresso físico e validado separados (ADR-0013), tabelas longas da EAP e do RDO e galeria de fotos visíveis ao cliente, sem GPS no EXIF. Na fase 2 entram gráficos, FVS, NC e dossiê de entrega. **[FATO]**
4. **Retenção mínima de 5 anos após a entrega**, em bucket privado. **[FATO]** (ADR-0004)
5. **Manutenção por desenvolvedor solo** e custo previsível para 3, 10 e 30 obras. **[FATO]** (AGENTS §1, ADR-0008)

A variante de exibição das fotos do módulo 4 é gravada em JPEG (`src/features/photos/process.ts` no PR #7) **[FATO]**, então o formato da foto não restringe o motor.

Volume estimado: 24 a 600 PDFs por mês, entre 3 e 30 obras. **[HIPÓTESE]** (pesquisa §2)

## Decisão

**Arquitetura (independe do motor).**

1. O PDF é gerado **no servidor**, numa Supabase Edge Function. O navegador só pede a geração e recebe o link.
2. A função valida o JWT e a permissão no banco. Depois lê a fonte **imutável**: o RDO fechado (C-02) ou o `report_snapshots.data` (C-03). Nunca lê dados vivos.
3. A função monta um **HTML canônico** a partir de templates versionados no repositório. Os templates usam fontes embutidas (Barlow, licença SIL OFL, empacotadas com a função, nunca baixadas de CDN) e formatação fixa: pt-BR, `America/Sao_Paulo`, `dd/mm/aaaa` e `R$ 1.234,56`.
4. As fotos entram por URL assinada de 60 a 120 s, que não é impressa nem registrada em log, ou embutidas no HTML.
5. O HTML é renderizado por uma interface interna `PdfRenderer` (`render(html, { footer }) → bytes`).
6. A função calcula o SHA-256 dos bytes, grava o arquivo uma única vez no bucket privado `org-files` e fecha o vínculo (`pdf_attachment_id` e `pdf_sha256`) por RPC, na trilha do ADR-0005. O arquivo não é regravado: correção vira nova versão do relatório.

**Motor no MVP. [RECOMENDAÇÃO]** Usar **Cloudflare Browser Rendering** (endpoint `/pdf`) atrás de `PdfRenderer`:

- reaproveita a conta Cloudflare do ADR-0007;
- não há container para operar;
- tem HTML/CSS completo (Chromium) e rodapé paginado com o identificador;
- custo de US$ 0 no piloto e de US$ 5/mês no plano Workers Paid para 10 a 30 obras **[conferir na data]**.

**PDF/A fica fora do MVP.** A retenção de 5 anos é atendida pelo arquivo original, pelo hash e pelo snapshot imutável. Se o PDF/A-2b for exigido (dossiê de entrega na fase 2, banco financiador ou orientação jurídica), troca-se só o adaptador de `PdfRenderer` para **Gotenberg 9 em Cloud Run**, com remediação PDF/A-2b e os mesmos templates.

**O que o sistema faz e o que continua com o profissional** (AGENTS §4):

- **O sistema faz:** gera um PDF legível e imutável no armazenamento, com identificador em cada página, data e hora do servidor e SHA-256 ligado ao snapshot.
- **O PDF não é:** assinatura qualificada (ICP-Brasil), carimbo de tempo oficial (RFC 3161), laudo, nem substituto de ART/RRT/TRT.
- **Continua com o responsável técnico:** o conteúdo técnico e sua validação.

## Alternativas consideradas

| Opção | Por que não no MVP |
|---|---|
| Impressão do navegador ou `pdf-lib`/`jsPDF` no aparelho | O hash não é confiável, porque os bytes vêm do cliente. O layout também varia por aparelho. |
| `pdf-lib` puro na Edge Function | Custo zero, mas o layout é manual: tabelas paginadas da EAP e do RDO e gráficos da fase 2 ficam caros de manter. Opera perto do limite de CPU e memória da função em relatório fotográfico **[conferir na data]**. |
| Gotenberg 9 em Cloud Run desde já | Entrega PDF/A nativo, mas exige container, conta GCP e IAM para operar. Fica como evolução (acima). |
| SaaS de HTML → PDF (DocRaptor e similares) | Custo de US$ 15 a 75/mês, novo fornecedor e novo suboperador sem ganho no MVP **[conferir na data]**. |

## Consequências

- **Positivas:** o hash é confiável e o PDF é reprodutível a partir do snapshot. Os mesmos templates servem a C-02, C-03 e fase 2. O motor é trocado sem mexer em tabelas, RLS ou telas.
- **Negativas:**
  - O HTML do relatório (dados de obra e cliente) passa pela Cloudflare durante a renderização. Isso a torna **suboperador de processamento efêmero**, a registrar na política de privacidade e no DPA **[validar com advogado]**.
  - A geração depende de serviço externo: com falha, o pedido fica pendente e é refeito, sem gerar PDF parcial.
- **Riscos a medir antes do C-03:**
  - limite de tamanho da requisição `/pdf` com cerca de 30 fotos (fotos por URL assinada versus embutidas);
  - tempo de geração dentro do limite da Edge Function, ou geração assíncrona com fila;
  - limites vigentes do plano.

## Custo [conferir na data]

| Obras | Cloudflare Browser Rendering | Gotenberg em Cloud Run (evolução) |
|---|---|---|
| 3 | US$ 0 (Free) | ~US$ 0 (free tier) |
| 10 | US$ 5/mês (Workers Paid) | ~US$ 0–1 |
| 30 | US$ 5/mês (Workers Paid) | ~US$ 0–2 |

## Pendências

1. Renan e advogado: confirmar que PDF/A pode ficar para a fase 2; registrar a Cloudflare como suboperador (DPA, transferência internacional).
2. C-03: protótipo de `PdfRenderer` com relatório fotográfico de 30 fotos para medir tamanho e tempo.
3. Conferir preços e limites (Workers Paid, Browser Rendering, Edge Functions do Supabase Pro) na data da contratação.

**Próximo passo:** liberar a exportação de PDF do C-02 e o C-03 sobre a arquitetura acima.

## Adendo de 11/12/2026 — versionamento do template e textos do PDF do RDO

**Decisão.** Template versionado é imutável: `template-v1.ts` fica congelado e `template-v2.ts` passa a gerar todo PDF novo do RDO, sobre a mesma fonte congelada (`version: 1`). PDFs já gravados não mudam (o objeto é imutável e o mesmo hash da fonte só reabre o arquivo existente). Qualquer mudança futura de texto ou layout cria `template-v3.ts`, nunca edita o anterior.

**Mudanças da v2** (revisão do PR #12):
- Obra rotulada ("Obra:"), nome do sistema configurável (`APP_NAME` da Edge Function, padrão Obra360) e título do HTML com obra e período.
- Aviso cita a Lei nº 14.063/2020 (fechamento e adendo como assinatura eletrônica simples, gravando o usuário e a data e a hora do servidor), diz que o arquivo PDF não tem assinatura eletrônica avançada nem qualificada (ICP-Brasil) nem carimbo do tempo oficial (RFC 3161), que o SHA-256 de cada RDO só se confere em confronto com o registro original no sistema e que o fechamento no sistema não equivale à validação técnica pelo RT. Texto revisado em 12/12/2026 (revisão do Gemini no PR #55); **pendente revisão por advogado ou RT**.
- Rodapé em todas as páginas: obra, "Código da exportação" curto (8 caracteres do identificador), horário de Brasília (registro do servidor) e página x de y.
- Adendo numerado, com fuso e "registro do servidor". Signatário ou autor sem nome: "Usuário sem nome cadastrado (identificador <código curto>)" ("registro" ficaria ambíguo com registro profissional).
- Efetivo vazio, dia sem atividade na obra, total de pessoas por dia, período sem RDO fechado e clima desconhecido têm texto próprio. O período filtra pela data do RDO, não pela data do fechamento; dias sem RDO lançado não constam.
- Tabelas com `scope="col"`, números à direita, "Contratação" e "Quantidade"; `@page` A4, `line-height` 1.4, Barlow 400 e 700 embutidas (cerca de 60 KB no total, dentro do teto de 4 MiB do HTML); dia da semana no cabeçalho de cada RDO.

**Fora da v2 (pendências).** Empresa e responsável técnico (nome e registro) não constam da fonte congelada nem do fechamento do RDO; incluí-los exige nova versão da fonte e migração nova. Fica pendente.
