# ADR-0002 — EAP como árvore autorreferenciada

**Status:** Aceito (01/12/2026) · **Data:** 01/12/2026

## Contexto
EAP precisa de profundidade variável (grupo → subgrupo → serviço, às vezes mais níveis), reordenação, duplicação,
templates, progresso ponderado sem duplicar peso, e mapeamento futuro para orçamento e cronograma do banco.

## Decisão
Tabela única **`wbs_nodes`** com `parent_id`, `kind {group, service}`, `position`, `path ltree` (mantido por trigger)
e colunas de serviço preenchidas **só quando `kind=service`** (CHECK). Serviço = nó folha; grupo não pode ter execução
e serviço não pode ter filhos (trigger).

Regras derivadas registradas aqui:
- **Pesos relativos entre irmãos.** Progresso do pai = média ponderada dos filhos ativos; cancelado/N/A sai do denominador.
  Nunca soma pai + filhos. Não exige soma 100; a UI mostra a participação percentual normalizada.
- **"Concluído" não é armazenado**: `op_status=finished ∧ (¬requires_inspection ∨ quality_status=approved)`, exposto por view/função.
- Cálculo de progresso em **função SQL única** (fonte da verdade). O frontend offline mostra estimativa marcada "provisória".

## Alternativas
| Opção | Prós | Contras |
|---|---|---|
| **Árvore única + ltree** | Profundidade livre; templates triviais (copiar subárvore); consultas de subárvore rápidas; uma só tabela para RLS. | Colunas nulas para grupos; precisa de CHECK/trigger para invariantes. |
| Entidades fixas (etapa/subetapa/serviço) | Esquema explícito, FKs simples. | Profundidade fixa; 3 tabelas × RLS × templates; mapear para cronograma do banco fica rígido. |
| Árvore + tabela 1:1 `services` | Sem colunas nulas. | Join constante, duas RLS, sincronização offline mais complexa. |
| Closure table | Consultas ancestrais rápidas. | Escrita mais cara; desnecessária para árvores de centenas de nós. |

## Consequências
- (+) Flexível para reforma/comercial e para níveis extras sem migração.
- (−) Recursão (CTE) no cálculo; mitigado por tamanho pequeno (centenas de nós) e snapshots.
- "Mapeamento para etapas do banco" (fase 2) será tabela N:N `wbs_node ↔ etapa_do_banco`, sem mudar a árvore.

## Custo
Nenhum adicional (extensão `ltree` disponível no Postgres do Supabase — conferir).
