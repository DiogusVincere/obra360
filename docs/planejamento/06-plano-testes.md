# Etapa 6 — Plano de testes do MVP

**Estado:** Aprovado (01/12/2026) · **Data:** 01/12/2026

## 1. Ferramentas [RECOMENDAÇÃO]
| Camada | Ferramenta |
|---|---|
| Banco (RLS, triggers, funções, estados) | **pgTAP** via `supabase test db` (Postgres local em Docker) |
| Lógica TS (fila offline, compressão, formatação) | **Vitest** + `fake-indexeddb` |
| E2E (fluxos, offline) | **Playwright** (Chromium mobile emulado; `context.setOffline`, throttling 3G via CDP) |
| Acessibilidade | `@axe-core/playwright` + revisão manual com leitor de tela no portal |
| Manual de campo | Android de entrada real, modo avião, sol forte (contraste), uso com uma mão |

CI (GitHub Actions): lint → type-check → Vitest → pgTAP → Playwright. Merge bloqueado se qualquer etapa falhar.

## 2. RLS e isolamento (obrigatório, por tabela)
Fixture padrão: **Org A** (admin A, eng A, col A1 atribuído à obra A1, col A2 não atribuído, cliente A1 da obra A1, cliente A2 da obra A2) e **Org B** (admin B, eng B, cliente B).

Para **cada tabela** do MVP, gerar (por função helper pgTAP) a matriz:
| Ator | SELECT | INSERT | UPDATE | DELETE |
|---|---|---|---|---|
| Usuário da Org B em dados da Org A | 0 linhas | nega | 0 linhas | 0 linhas |
| Col A2 em obra A1 | 0 linhas | nega | 0 linhas | 0 linhas |
| Cliente A2 em obra A1 | 0 linhas | nega | nega | nega |
| Cliente A1 em item **não publicado** da obra A1 | 0 linhas | nega | nega | nega |
| `anon` | 0 linhas | nega | nega | nega |

Casos adicionais:
- Cliente nunca lê `audit_logs`, `progress_entries`, `inspections` em rascunho, `original_key`, GPS, `document_number`.
- Colaborador sem `can_update_services` não altera serviços; ninguém sem `can_validate` aprova FVS.
- `organization_id` não pode ser alterado por UPDATE (tentativa de "mover" linha para outro tenant).
- INSERT com `organization_id` de outra org é negado (`with check`).
- Storage: URL assinada só emitida se a linha de `attachments` é visível; acesso direto ao objeto sem URL → negado.
- Convites/links: token inválido, expirado, revogado, reutilizado → negado.
- Teste "sentinela": script falha o CI se existir tabela em `public` com RLS desabilitada ou sem políticas.

## 3. Regras de negócio
**Progresso (pgTAP sobre a função SQL única)**
- Exemplo §16.3 → 44%.
- N/A e cancelado fora do denominador; todos N/A → progresso indefinido exibido como "—", não 0% nem erro.
- Pesos zero em todos os irmãos → média simples com aviso "pesos não definidos" (decidido em 02/12/2026), sem divisão por zero.
- 3+ níveis: pai = média ponderada dos filhos; nunca soma pai + filhos.
- Método por quantidade: executed/planned limitado a 100%; planned = 0 → erro de validação.
- Redução sem justificativa → rejeitada; com justificativa → `progress_entries` registra.
- Snapshot reflete exatamente o cálculo na hora (imutável).

**Máquinas de estado** — para cada transição da etapa 5: transição válida com papel certo passa; papel errado falha;
transição inválida (ex.: not_started → approved) falha; campos obrigatórios ausentes falham; `status_history` gravado.
"Concluído" derivado: 4 combinações de (finished?, requires_inspection?, approved?).

**Imutabilidade** — UPDATE/DELETE em RDO fechado, FVS aprovada/reprovada, ciência, snapshot, termos, versão publicada de modelo:
falha para todos os papéis (inclusive admin). Hash recalculado confere com o gravado. Adendo não altera o original.
`audit_logs`: UPDATE/DELETE falham; toda escrita de negócio gera linha com old/new.

**FVS** — N/A sem justificativa; foto obrigatória ausente; reinspeção cria attempt+1; versão do modelo preservada.

## 4. Offline (Vitest + Playwright)
1. Offline: criar progresso, 20 fotos, rascunho de RDO e FVS → fechar aba → reabrir → fila intacta.
2. Voltar online → tudo sincroniza; nenhuma duplicata (reenvio do mesmo `op_id` é idempotente).
3. Falha no meio do upload → retentativa com backoff → conclui.
4. Conflito: dois aparelhos editam o mesmo campo do RDO rascunho → último vence + auditoria; entradas de efetivo somam.
5. RDO fechado no servidor enquanto aparelho editava offline → sync rejeita edição e cria aviso/adendo sugerido.
6. Ação que exige conexão (fechar RDO, aprovar FVS) offline → botão indica "precisa de internet", nada é perdido.
7. Sessão expirada enquanto offline → ao reconectar, pede login sem apagar a fila.
8. Pendência > 24 h → alerta visível.
9. Rede 3G simulada: abertura do app < 3 s (meta §32) medida em Playwright com throttling + Lighthouse.

## 5. Upload
- Arquivo 30 MB → recusado no aparelho antes do envio; > limite no servidor também recusado.
- Extensão `.jpg` com conteúdo não-imagem → recusado (magic bytes).
- HEIC do iPhone → convertido no aparelho ou recusado com mensagem (decidir).
- EXIF: `display` sem GPS; hash do original confere com o calculado no aparelho.
- Órfãos: upload pendente > 7 dias e objeto sem linha → removidos pelo job; evidências confirmadas nunca removidas.

## 6. E2E de fluxo principal
Criar obra → aplicar template → ajustar pesos → foto offline de serviço oculto → enviar para inspeção → FVS aprova →
publicar atualização → cliente entra pelo convite → vê progresso e foto sem GPS → registra ciência → relatório PDF por link
→ link expira.

## 7. Acessibilidade (portal)
axe sem violações sérias/críticas; navegação por teclado; contraste AA; textos alternativos nas fotos (descrição);
leitor de tela (TalkBack) em 1 fluxo completo.

## 8. Backup e restauração
Teste documentado a cada trimestre: restaurar dump externo em projeto de homologação, conferir contagens e hashes de 10 registros críticos (RPO ≤ 24 h, RTO ≤ 8 h).

## Pendências
- Decidir HEIC e regra de "todos os pesos zero".
- Celular de teste real (modelo de entrada usado pela equipe de Renan).

## Próximo passo
Aprovação das etapas 1–6 → etapa 7, módulo 1: fundação (organizações, membros, convites, termos, auditoria, sentinela de RLS).
