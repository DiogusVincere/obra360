# Planejamento Obra360 — índice e aprovações

Etapas 1–6 aprovadas em 01/12/2026 com base nas premissas da etapa 1; respostas de Renan que contrariem P2–P4 ou P6–P8 reabrem a etapa afetada. Agentes: ver [AGENTS.md](../../AGENTS.md).

| Etapa | Documento | Estado | Aprovado por / data |
|---|---|---|---|
| 1 | [Premissas, riscos, perguntas](01-premissas-riscos-perguntas.md) | Aprovado | Usuário, 01/12/2026 |
| 2 | [Escopo do MVP](02-escopo-mvp.md) | Aprovado (fatias 0.1a/0.1b) | Usuário, 01/12/2026 |
| 3 | [Modelo de domínio](03-modelo-dominio.md) | Aprovado | Usuário, 01/12/2026 |
| 4 | ADRs: [0001](../adr/0001-supabase-vs-backend-proprio.md) · [0002](../adr/0002-eap-arvore-autorreferenciada.md) · [0003](../adr/0003-offline-e-sincronizacao.md) · [0004](../adr/0004-armazenamento-e-retencao.md) · [0005](../adr/0005-auditoria-e-imutabilidade.md) | Aceitos | Usuário, 01/12/2026 |
| 5 | [Backlog do MVP](05-backlog-mvp.md) | Aprovado | Usuário, 01/12/2026 |
| 6 | [Plano de testes](06-plano-testes.md) | Aprovado | Usuário, 01/12/2026 |
| 7 | Implementação por módulo | Liberada — próximo: módulo 1 (Fundação) | Usuário, 01/12/2026 |

## ADRs ainda a escrever
- 0006 — Geração de PDF no servidor vs. frontend (§27).
- 0007 — Hospedagem do frontend e CDN (§40) — delegado ao Gemini ([G-01](../delegacao/G-01-adr-hospedagem-custos.md)).
- 0008 — Planilha de custo mensal para 3, 10 e 30 obras (§32, §40) — delegado ao Gemini (G-01).

## Pendências abertas (consolidadas)
1. Respostas de Renan às perguntas bloqueantes (3, 6, 2, 7, 8, 9) — etapa 1 §4.
2. ~~Aprovar fatias 0.1a / 0.1b~~ — aprovado em 01/12/2026.
3. Regra do "percentual validado" — etapa 3 §3.
4. HEIC e "todos os pesos zero" — etapa 6.
5. Busca de marca no INPI.
6. Revisão jurídica de termos, privacidade e DPA.
7. Conferir preços/cotas do Supabase na data da contratação.

## Ordem prevista de módulos (etapa 7) — responsáveis em [delegacao/README.md](../delegacao/README.md)
1. Fundação: organizações, membros, convites, termos, auditoria, sentinela de RLS, CI.
2. Clientes e obras (+ responsabilidade técnica, documentos mínimos).
3. EAP + templates + progresso + snapshots.
4. Fotos + fila offline.
5. Linha do tempo + portal do cliente (leitura). → **fim da 0.1a, uso real por Renan**
6. RDO. 7. FVS + NC. 8. Ciência + relatórios PDF + links. 9. Exportação.
