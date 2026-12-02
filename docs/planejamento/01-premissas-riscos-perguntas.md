# Etapa 1 — Premissas, riscos e perguntas bloqueantes

**Estado:** Aprovado (01/12/2026) · **Data:** 01/12/2026 · **Base:** prompt mestre v2

Legenda: **[FATO]** confirmado · **[HIPÓTESE]** a validar · **[RECOMENDAÇÃO]** proposta da IA.

## 1. Fatos confirmados (por Renan, via conversa inicial)

| # | Fato |
|---|---|
| F1 | Quer EAP hierárquica (grupos → subgrupos → serviços), ex.: Infraestrutura › Estacas, Baldrame, Impermeabilização. |
| F2 | Quer acompanhar a obra e mostrar o andamento ao cliente. |
| F3 | Quer validar serviços e armazenar fotos da execução. |
| F4 | Preocupa-se com custo de armazenamento de imagens e manutenção. |
| F5 | Pretende avaliar o uso a partir de 2027. |
| F6 | O desenvolvedor é solo; primeiro produto para Renan, SaaS depois. |

## 2. Premissas de trabalho (hipóteses até resposta de Renan)

| # | Premissa | Se estiver errada… |
|---|---|---|
| P1 | 3–10 obras simultâneas, maioria residencial nova e reforma. | Template e volume de fotos mudam. |
| P2 | Renan é RT de execução (ART) na maioria das obras. | Fluxo de validação técnica muda de dono. |
| P3 | Quem usa no canteiro: Renan + 1–2 mestres/encarregados, Android de entrada. | Sem colaborador, RDO-rascunho e papel colaborador saem do MVP. |
| P4 | Sinal no canteiro é intermitente. | Se houver sinal bom, offline pode ser simplificado (só fila de fotos). |
| P5 | ~150 fotos/obra/mês, sem vídeo. | Custo de storage recalculado (ADR-0004). |
| P6 | Modalidades: administração e empreitada global. | Regras de visibilidade de custo ao cliente mudam. |
| P7 | Clientes PF acompanham pelo celular e hoje perguntam pelo WhatsApp. | Portal pode ser menos prioritário que o relatório PDF por link. |
| P8 | Poucas obras financiadas (Caixa) no início. | Relatório do banco sobe da fase 2 para o MVP. |
| P9 | Disposição a pagar ainda desconhecida; MVP sem cobrança. | — |
| P10 | Uma empresa (a de Renan) no MVP; multi-tenant pronto no banco. | — |

## 3. Riscos

| # | Risco | Prob. | Impacto | Mitigação [RECOMENDAÇÃO] |
|---|---|---|---|---|
| R1 | **Escopo do MVP grande para dev solo** (17 itens, offline incluso). | Alta | Alto | Fatiar em 0.1a / 0.1b (ver etapa 2); medir uso real cedo. |
| R2 | Offline-first é a parte mais cara e mais propensa a bugs. | Alta | Alto | Escopo offline mínimo; fila própria simples e append-only (ADR-0003); testes E2E com rede desligada. |
| R3 | RLS mal escrita vaza dados entre empresas/clientes. | Média | Crítico | pgTAP obrigatório por tabela; subagente `revisor-rls`; CI bloqueia. |
| R4 | Renan não adotar no dia a dia (RDO vira burocracia). | Média | Alto | Modo campo de 3 toques; RDO pré-preenchido (clima, efetivo do dia anterior); critério de sucesso ≥80% dias. |
| R5 | Valor probatório questionado (fotos editadas, datas manipuladas). | Média | Alto | Hash no aparelho, hora do servidor, imutabilidade, original preservado para ocultos (ADR-0004/0005). Não prometer validade jurídica além de assinatura simples. |
| R6 | Dependência do Supabase (preço, pausa, mudança de plano). | Média | Médio | Postgres puro + migrações versionadas + `StorageProvider`; plano pago desde o 1º cliente real; dump externo semanal (ADR-0001). |
| R7 | Marca "Obra360" conflitar ("SmartObra360" e outros). | Alta | Médio | Busca INPI antes de domínio/logo; nome como configuração. |
| R8 | Responsabilidade técnica/jurídica atribuída à plataforma. | Baixa | Alto | Termos de uso revisados por advogado; textos de interface explícitos (ciência ≠ aprovação ≠ aceite). |
| R9 | Custo de imagens crescer com acessos do portal (egress). | Baixa (MVP) | Médio | Miniaturas, paginação, cache; migração para R2 prevista (ADR-0004). |
| R10 | Normas/resoluções citadas mudarem. | Média | Baixo | Sistema não codifica norma; checklists editáveis; revalidar antes da implementação. |
| R11 | Celular de entrada com pouca memória perde fila IndexedDB (limpeza do navegador). | Média | Alto | `navigator.storage.persist()`, alerta de pendências antigas, envio assim que houver sinal, PWA instalada. |
| R12 | iOS/Safari limita background sync e armazenamento de PWA. | Média | Médio | Sincronizar ao abrir/retomar app; não depender de Background Sync API. |

## 4. Perguntas bloqueantes (prompt §2.3)

Bloqueante = muda modelo de dados ou escopo do MVP. As demais refinam.

| Pergunta | Bloqueia | Decisão afetada |
|---|---|---|
| 3. É RT de execução em todas? Há RRT/TRT? | **Sim** | Quem valida FVS e fecha RDO; obrigatoriedade de ART por obra. |
| 6. Quem usa no canteiro? Celular? Sinal? | **Sim** | Papel colaborador, escopo offline (ADR-0003). |
| 2. Modalidade contratual mais comum? | **Sim** | Visibilidade padrão no portal; custos visíveis. |
| 7. Fotos por visita? Vídeo? | **Sim** | Custo, compressão, preservação do original (ADR-0004). |
| 8. O que o cliente mais pergunta? | **Sim** | Prioridade portal × relatório PDF por WhatsApp. |
| 9. Já teve disputa? Que prova faltou? | **Sim** | Prioridade de RDO, ciência, serviço oculto. |
| 4. Obras financiadas? Preenche cronograma do banco? | Parcial | Relatório do banco no MVP ou fase 2. |
| 5. Como recebe (medição, etapa, mensal)? | Parcial | Medição antecipada para o MVP? |
| 1. Quantas obras e tipos? | Não | Templates adicionais. |
| 10. Faz controle tecnológico? Onde guarda? | Não | FVM/concretagem na fase 2. |
| 11. PBQP-H? SINAPI? | Não | Pesos por custo (fase 2). |
| 12. Cliente acessa após entrega? Por quanto tempo? | Não | Retenção já assume 5 anos. |
| 13. Quanto pagaria? Já usou outras ferramentas? | Não | Modelo comercial (pós-MVP). |

**Pergunta extra [RECOMENDAÇÃO]:** pedir a Renan 1 RDO, 1 relatório e 1 checklist que ele já use hoje
(papel/planilha/foto). Isso vale mais que qualquer template gerado por IA.

## 5. O que o sistema faz × o que fica com o profissional (geral)

| Sistema faz | Profissional habilitado continua responsável por |
|---|---|
| Organiza EAP, registros, fotos, checklists editáveis, trilha de auditoria. | Critérios técnicos, conformidade com projeto e normas. |
| Registra ART/RRT/TRT e alerta ausência/baixa. | Emitir, dar baixa e manter ART/RRT/TRT nos conselhos. |
| Gera RDO imutável, FVS com autoria e hash. | Conteúdo técnico, inspeção presencial, laudos. |
| Registra ciência do cliente (assinatura eletrônica simples). | Contratos, aceite definitivo, assinatura qualificada quando exigida. |

## Pendências
- Respostas de Renan às perguntas bloqueantes.
- Busca de marca no INPI.

## Próximo passo
Validar etapa 2 (escopo) com as premissas acima; reabrir se as respostas de Renan contrariarem P2–P4, P6–P8.
