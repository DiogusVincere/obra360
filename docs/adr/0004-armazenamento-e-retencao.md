# ADR-0004 — Armazenamento de arquivos e política de retenção

**Status:** Aceito (01/12/2026) · **Data:** 01/12/2026

## Contexto
Fotos são a maior massa de dados e o principal ativo probatório. Retenção mínima de 5 anos após entrega
(CC art. 618; garantia). Renan preocupado com custo.

## Decisão
1. **Supabase Storage**, bucket privado `org-files`, chave `org/{organization_id}/project/{project_id}/{attachment_id}/{variant}`.
   Acesso só por URL assinada curta (ex.: 5 min) emitida após checagem RLS da linha em `attachments`.
2. **Variantes por foto:**
   - `display`: lado maior 1920 px, WebP/JPEG q≈0,75, **sem EXIF de GPS** — usada por todos, inclusive cliente.
   - `thumb`: ~320 px.
   - `original`: **preservada somente** quando `is_hidden_work=true` ou vinculada a FVS/NC, com acesso restrito (admin/engenheiro).
   - `sha256_original` calculado **no aparelho antes da compressão**, sempre gravado (mesmo sem guardar o original), mais `sha256_stored`.
3. **Interface `StorageProvider`** (`put`, `getSignedUrl`, `delete`, `copy`), implementação Supabase no MVP; R2/S3 depois.
4. **Ciclo de retenção:** obra ativa → em garantia (≥ 5 anos após `handover_on`) → arquivo frio opcional (fase 2: mover para R2)
   → eliminação **só** após exportação entregue ao tenant e prazo documentado. Sem exclusão física de evidência no MVP.
5. **Limpeza:** job diário remove uploads `pending` > 7 dias sem confirmação e objetos órfãos (sem linha em `attachments`).
6. Validação: tipo real do arquivo (magic bytes), limite 15 MB por arquivo enviado, só imagens e PDF no MVP.

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| **Supabase Storage + variantes** | Integrado à RLS/Auth; simples. | Egress cobrado acima da cota. |
| Cloudflare R2 desde o início | Sem egress; barato por GB. | Mais uma integração/assinatura de URL fora do Supabase; desnecessário no volume do MVP. |
| Guardar sempre o original | Máximo valor probatório. | ~3–5× volume. Desproporcional para fotos comuns. |
| Nunca guardar o original | Mínimo custo. | Enfraquece prova em serviços ocultos. |

## Consequências e estimativa
Premissa P5: 10 obras/ano × 150 fotos/mês × ~0,5 MB ≈ 9–10 GB/ano (+~20% de originais de ocultos) → **~60 GB em 5 anos**.
Tende a caber nas cotas do plano Pro nos primeiros anos; o custo dominante é a **mensalidade base**, não o volume.
**Recalcular com dados reais após 8 semanas de uso. Conferir cotas e preços na data.**
