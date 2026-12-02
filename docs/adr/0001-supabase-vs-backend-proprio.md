# ADR-0001 — Supabase vs. backend próprio

**Status:** Aceito (01/12/2026) · **Data:** 01/12/2026

## Contexto
Dev solo, MVP para 1 empresa, exigência forte de RLS/isolamento, auth com convite/link mágico, storage privado,
custo previsível. Futuro SaaS multiempresa.

## Decisão
**Supabase (plano pago) como backend do MVP**, com regras para manter saída barata:
- Lógica de negócio em **PostgreSQL** (RLS, triggers, funções SQL/plpgsql) — portável para qualquer Postgres.
- Edge Functions apenas para: geração de PDF, exportação, e-mail, operações com `service_role`.
- Migrações versionadas via Supabase CLI no repositório; ambientes dev (local, Docker), homologação e produção separados.
- Storage atrás de `StorageProvider` (ADR-0004). Auth acessada por um módulo único no frontend.
- Realtime desligado no MVP.

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| **Supabase** | Auth, Storage, RLS, backups e Postgres gerenciados; velocidade alta para dev solo; RLS nativa casa com multi-tenant. | Dependência de fornecedor; plano gratuito inadequado (pausa por inatividade, sem backup); limites de Edge Functions. |
| NestJS/Fastify + Postgres gerenciado | Controle total, lógica em TS testável, sem lock-in. | Implementar auth, convites, storage assinado, rate limit, backups: semanas a mais; mais superfície de segurança para um solo. |
| Firebase | Rápido, offline nativo. | NoSQL dificulta EAP, relatórios e auditoria; regras de segurança menos expressivas para este domínio. |

## Consequências
- (+) Entrega mais rápida; RLS testável com pgTAP (`supabase test db`).
- (−) Regras em SQL exigem disciplina de testes; depuração menos amigável que TS.
- Plano de saída: dump Postgres + cópia do bucket + troca de Auth (maior esforço) — estimado em semanas, aceitável.

## Custo [conferir na data]
Plano Pro na ordem de **US$ 25/mês por organização** incluindo um projeto de produção, com cotas de banco, storage e egress;
excedentes cobrados à parte. Homologação pode rodar em projeto gratuito (aceitando pausa) ou como 2º projeto pago.
Somar: dump externo semanal (storage S3/R2, centavos a poucos dólares), domínio, e-mail transacional (camada gratuita
de provedores costuma bastar no MVP). **Revalidar todos os valores antes da contratação.**
