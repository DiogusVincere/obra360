# Etapa 2 — Escopo do MVP

**Estado:** Aprovado (divisão 0.1a/0.1b) · **Data:** 01/12/2026

## 1. Posição geral [RECOMENDAÇÃO]

O MVP da §7.1 está **correto em conteúdo**, mas **grande para um dev solo**. Proponho mantê-lo inteiro, entregando em
**duas fatias**, para Renan usar em obra real o quanto antes (critério de sucesso: 2 obras × 8 semanas).

- **0.1a — "Acompanhar e mostrar"** (meta: em uso real primeiro): itens 1–8, 12 (interna simples), 13 (sem ciência), 15, 17.
- **0.1b — "Provar"**: itens 9, 10, 11, 13 (ciência), 14, 16.

Justificativa: a dor declarada por Renan (F1–F3) é organizar, mostrar ao cliente e guardar fotos. RDO, FVS e ciência
são o diferencial de "prova técnica" (§3.5), mas só têm valor se o hábito de registrar já existir.

## 2. Avaliação item a item (§7.1)

| # | Item | Decisão | Fatia | Justificativa |
|---|---|---|---|---|
| 1 | Auth + 1 empresa, multi-tenant pronto | **Manter** | 0.1a | RLS desde o início é mais barato que migrar depois. |
| 2 | Papéis: admin, engenheiro, colaborador, cliente | **Manter**, com papéis fixos | 0.1a | Tabelas `roles/permissions/role_permissions` configuráveis = **adiar**: no MVP, papéis como enum + permissões finas em colunas booleanas no vínculo (`can_validate`, `can_publish`). Reduz complexidade. Ver §3. |
| 3 | Clientes + convite ao portal | **Manter** | 0.1a | Link mágico/convite de uso único (Supabase Auth). |
| 4 | Obras com tipo, modalidade, ART/RRT/TRT, alvará, CNO, endereço, datas | **Manter** | 0.1a | Campos simples; alertas derivados (sem ART de execução, alvará vencendo). |
| 5 | EAP a partir de template residencial | **Manter** | 0.1a | Núcleo do produto (ADR-0002). |
| 6 | Serviços: peso, %, status operacional e de qualidade | **Manter** | 0.1a | Status de qualidade só muda via FVS em 0.1b; em 0.1a fica "Não aplicável/Aguardando". |
| 7 | Progresso ponderado + histórico + snapshots | **Manter** | 0.1a | Snapshot semanal por job agendado (pg_cron). |
| 8 | Fotos offline, compressão, serviço oculto | **Manter** | 0.1a | Maior valor percebido; primeiro alvo do offline. |
| 9 | RDO offline com fechamento imutável | **Manter** | 0.1b | Depende do hábito; offline reaproveita a fila de 8. |
| 10 | FVS com modelos versionados | **Manter, simplificado** | 0.1b | Modelos só criados pelo engenheiro (sem biblioteca IA no MVP; no máx. 3 modelos-exemplo marcados "a validar pelo RT"). |
| 11 | Não conformidades básicas | **Manter** | 0.1b | Nasce de FVS reprovada ou manual. |
| 12 | Linha do tempo interna + publicada | **Manter** | 0.1a/b | Interna = visão da auditoria (0.1a). Publicada = posts curados (0.1a, sem sugestão automática). |
| 13 | Portal somente leitura + ciência | **Manter** | 0.1a/b | Leitura em 0.1a; ciência auditável em 0.1b. |
| 14 | PDF semanal/mensal por link com validade | **Manter** | 0.1b | Geração no servidor (ADR-0006 pendente). |
| 15 | Auditoria append-only | **Manter** | 0.1a | Triggers desde a 1ª migração (ADR-0005). |
| 16 | Exportação completa da empresa | **Manter, simplificado** | 0.1b | MVP: job assíncrono gera ZIP (JSON por tabela + arquivos) e envia link assinado. Sem UI de filtros. |
| 17 | Termos, privacidade, DPA (rascunhos) | **Manter** | 0.1a | Texto aceito no primeiro login do admin, versionado. Revisão por advogado é pendência externa. |

## 3. Ajustes ao prompt mestre [RECOMENDAÇÃO]

1. **Documentos (§26):** a §38.1 lista `documents/document_versions`, mas a §7.1 não lista a central de documentos.
   Decisão: incluir **documentos mínimos** (upload, categoria, versão, visibilidade) porque ART/RRT e alvará exigem PDF anexo.
   Sem alertas de validade (fase 2).
2. **Notificações (§28):** MVP só com e-mail transacional (convite, "nova atualização publicada"). Sem notificações internas
   in-app na 0.1a — a tela inicial com pendências cumpre o papel.
3. **Permissões configuráveis** (`roles`, `permissions`, `role_permissions`): adiar para fase SaaS. Papel fixo + flags.
4. **Offline do RDO e da FVS:** ver ADR-0003 — offline de **criação/edição de rascunho**; fechamento e aprovação exigem conexão
   (carimbo de tempo do servidor e hash são gerados no servidor).
5. **Atualização de % offline:** permitida, registrada como `progress_entries` append-only; recálculo do progresso no servidor.
6. **Relatório do banco:** permanece fase 2, salvo resposta de Renan (pergunta 4) indicar muitas obras financiadas.

## 4. Fora do MVP (confirmado, §7.2)

Financeiro e orçamento; compras e estoque; Gantt; WhatsApp API; ICP-Brasil/gov.br; white-label; cobrança; apps nativos; vídeo;
FVM e controle tecnológico; medição; cronograma com linha de base; SST; dossiê de entrega; Web Push; cálculo de atraso.

## 5. Critérios de sucesso (§7.5) — sem alteração

2 obras reais × 8 semanas; RDO ≥ 80% dos dias trabalhados (mede a partir da 0.1b); ≥ 1 cliente/semana no portal;
zero vazamento nos testes; custo mensal documentado.

## Pendências
- ~~Aprovação da divisão 0.1a / 0.1b~~ — aprovada em 01/12/2026.
- Confirmar com Renan (pergunta 6) se colaboradores usarão o app já na 0.1a.

## Próximo passo
Etapa 3 — modelo de domínio restrito ao escopo acima.
