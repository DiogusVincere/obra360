# ADR-0005 — Auditoria e imutabilidade

**Status:** Aceito (01/12/2026) · **Data:** 01/12/2026

## Contexto
Diferencial do produto = prova técnica. Precisamos de trilha confiável (quem, quando, antes/depois) e de registros críticos
que não possam ser alterados silenciosamente, sem infraestrutura cara.

## Decisão
1. **`audit_logs` por trigger** genérico (`after insert/update/delete`) em todas as tabelas de negócio: `old`, `new` (jsonb),
   `actor_id` (`auth.uid()`), `at = now()` do servidor. Tabela com `revoke update, delete` de todos os papéis de aplicação;
   inserção só pela função trigger `security definer`. Leitura: admin da empresa.
2. **Registros críticos imutáveis:** RDO `closed`, FVS `approved/rejected`, `customer_acknowledgments`, `report_snapshots`,
   `terms_acceptances`, versões publicadas de modelos de FVS, `daily_report_addenda`. Trigger `before update/delete`
   lança erro quando o registro está em estado final.
3. **Hash de conteúdo** (SHA-256) calculado **no servidor** ao fechar/aprovar, sobre JSON canônico (chaves ordenadas)
   do registro + filhos + hashes dos anexos. Gravado em `content_hash`.
4. **Encadeamento por organização [RECOMENDAÇÃO]:** cada registro crítico guarda também `prev_chain_hash` → torna detectável
   remoção/alteração feita por quem tem acesso ao banco. Barato e reforça valor probatório.
5. **Correções:** sempre por novo registro (adendo, reinspeção, nova versão). Nunca UPDATE.
6. **Tempo:** todos os carimbos via `now()` do servidor em UTC; hora do aparelho guardada só como `client_created_at` informativo.
7. **Futuro (fase 2+):** carimbo de tempo externo (TSA/RFC 3161) ou ICP-Brasil para documentos de entrega.

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| **Trigger + hash + cadeia** | Postgres puro, barato, testável com pgTAP. | Quem tem superusuário ainda pode alterar — mitigado pela cadeia e pelo dump externo. |
| Log em serviço externo (ex.: WORM S3 Object Lock) | Mais forte contra admin malicioso. | Custo e complexidade; reavaliar no SaaS. |
| pgAudit | Auditoria de sessão. | Ruído alto, não dá antes/depois de negócio. |

## Consequências
- (+) Trilha completa desde a 1ª migração; dispute-ready.
- (−) Volume de `audit_logs` cresce; particionar por mês se passar de alguns milhões de linhas.
- O sistema **não** confere validade de assinatura qualificada; equivale a assinatura eletrônica simples com trilha (Lei 14.063/2020).

## Custo
Nenhum adicional no MVP.
