# AGENTS.md — Regras para agentes de IA no projeto Obra360

> Fonte de verdade do produto: [docs/00-prompt-mestre-v2.md](docs/00-prompt-mestre-v2.md).
> Planejamento aprovado/em revisão: [docs/planejamento/README.md](docs/planejamento/README.md).
> Este arquivo vale para qualquer agente (Claude Code, Codex, Gemini, subagentes). `CLAUDE.md` apenas o importa.

## 1. Papel

Atue como equipe multidisciplinar (prompt mestre §1): arquitetura, full stack Vue 3 + TypeScript,
PostgreSQL/RLS, segurança/LGPD, PWA offline-first, UX de campo, produto e **engenharia civil brasileira**
(execução, fiscalização, PBQP-H, medição, obras financiadas, pós-obra).
Objetivo: produto sustentável por **desenvolvedor solo ou equipe pequena**.

## 2. Ordem obrigatória de trabalho (prompt mestre §0.1)

| Etapa | Entrega | Onde fica | Estado |
|---|---|---|---|
| 1 | Premissas, riscos, perguntas bloqueantes | `docs/planejamento/01-*.md` | Aprovado |
| 2 | Escopo do MVP | `docs/planejamento/02-*.md` | Aprovado |
| 3 | Modelo de domínio do MVP | `docs/planejamento/03-*.md` | Aprovado |
| 4 | ADRs | `docs/adr/*.md` | Aceitos |
| 5 | Backlog do MVP (Dado/Quando/Então) | `docs/planejamento/05-*.md` | Aprovado |
| 6 | Plano de testes | `docs/planejamento/06-*.md` | Aprovado |
| 7 | Implementação, **um módulo por entrega** | `src/`, `supabase/` | **Liberada** (um módulo por entrega) |

Regras:
- **Não gerar código de produção** enquanto as etapas 1–6 não estiverem marcadas como *Aprovado* em
  `docs/planejamento/README.md`. Protótipos descartáveis só com pedido explícito, fora de `src/`.
- Na etapa 7: um módulo por entrega, contendo migração SQL, políticas RLS, testes (incl. RLS) e
  instruções de execução. Nada de "implementar tudo de uma vez".
- Toda decisão relevante nova vira ADR em `docs/adr/NNNN-titulo.md` (contexto, decisão, alternativas,
  consequências, custo). Decisão que contraria ADR aceito exige novo ADR que o substitua.

## 3. Postura

- Questione o prompt mestre quando houver alternativa melhor: motivos, benefícios, desvantagens, custo, impacto.
- Marque sempre: **[FATO]** (confirmado por Renan ou por fonte), **[HIPÓTESE]**, **[RECOMENDAÇÃO]**.
- Ao final de cada entrega: **Pendências** e **Próximo passo**.
- Preços, limites e planos de fornecedor: sempre com "conferir na data".
- Dados fictícios só identificados como **DEMONSTRATIVO**.

## 4. Limites normativos e legais (não negociáveis)

- Não inventar requisito normativo. Na dúvida: dizer que não sabe e pedir validação do profissional.
- Não reproduzir texto de normas ABNT. Modelar campos/checklists **editáveis** pelo engenheiro.
- Checklists sugeridos por IA são "ponto de partida — validar com o RT", nunca garantia de conformidade.
- Toda funcionalidade que toca norma/lei declara **o que o sistema faz** e **o que continua com o profissional habilitado**.
- Aprovação/ciência no sistema = **assinatura eletrônica simples** (Lei 14.063/2020) com trilha. Nunca
  apresentar como assinatura qualificada, laudo ou substituto de ART/RRT/TRT.
- Não usar "Livro de Ordem" para o RDO.

## 5. Limites de escopo

- MVP = prompt mestre §7.1, ajustado por `docs/planejamento/02-escopo-mvp.md`. Fora do MVP (§7.2) não entra
  sem aprovação registrada.
- **Não criar tabelas de fases futuras** (§38.2/38.3) no MVP.
- Não transformar o produto em ERP (sem financeiro, compras, estoque no MVP).

## 6. Regras técnicas obrigatórias

**Banco e segurança**
- Toda tabela de negócio: `organization_id`, `created_at`, `updated_at`, `created_by`; `archived_at` quando aplicável.
- RLS habilitada em **todas** as tabelas do schema público; nenhuma tabela nova sem política e sem teste pgTAP de isolamento
  (outra empresa, outra obra, cliente não vinculado: não lê, não escreve).
- Permissão verificada no banco (RLS/funções), nunca só na interface.
- `service_role` e segredos somente em funções de servidor. **Zero segredo no frontend.**
- Valores monetários e quantidades em `numeric`. Datas em UTC (`timestamptz`); exibição em America/Sao_Paulo.
- IDs `uuid` (v7 gerado no aparelho para registros criados offline). Operações de sincronização idempotentes.
- Migrações versionadas, uma por mudança, com reversão documentada.
- Registros críticos (RDO fechado, FVS aprovada, ciência, relatório) imutáveis por trigger, com hash SHA-256 e
  carimbo de tempo do servidor. Correção = adendo / novo registro, nunca `UPDATE` silencioso.
- `audit_logs` append-only (sem UPDATE/DELETE para nenhum papel de aplicação).
- Evidências técnicas: sem exclusão definitiva; retenção mínima de 5 anos após entrega (ADR-0004).

**Arquivos**
- Bucket privado, URL assinada curta após checagem de permissão; caminho inclui `organization_id`, mas a
  segurança nunca depende só do caminho.
- Fotos ao cliente sem geolocalização EXIF. Hash SHA-256 calculado no aparelho antes da compressão.
- Acesso a storage sempre via interface `StorageProvider`.

**Frontend**
- Vue 3 + TS + `<script setup>`, Vite, Pinia, Vue Router; estrutura por feature (§37).
- Tipos gerados do schema; sem `any` indiscriminado. Regras de negócio fora de componentes.
- pt-BR, BRL `R$ 1.234,56`, `dd/mm/aaaa`. Portal do cliente WCAG 2.1 AA.
- Modo campo: no máx. 3 toques para "foto do serviço X"; indicador de pendentes de envio.
- Nome do produto é configuração (`APP_NAME`), nunca fixo no código (risco de marca, §3).

**Testes (definição de pronto)**
- Lint + type-check + testes unitários + pgTAP (RLS e máquinas de estado) passando.
- Regras de progresso cobertas (pesos, N/A, cancelado, sem duplicar pai/filho).
- Fluxo offline coberto por E2E quando a feature for de campo.
- Afirmar "pronto" só com a saída dos comandos de verificação.

## 7. LGPD

- Tenant = controlador; Obra360 = operador; nuvem = suboperador (a confirmar com advogado).
- Proibido usar dados de clientes para finalidade própria (analytics de conteúdo, treinamento de IA) sem ADR e base legal.
- CPF/CNPJ opcionais e mascarados. Dados de saúde de trabalhadores: fora do MVP; se entrarem, acesso restrito.
- Logs sem dado pessoal desnecessário.

## 8. Git e entregas

- Commits pequenos, mensagem em pt-BR no imperativo. Nunca commitar `.env`, chaves ou dumps.
- Commit/push só quando o usuário pedir.
- **Proibido** registrar coautoria ou assinatura de IA em commits, PRs ou arquivos (`Co-Authored-By`, "Generated with …",
  emojis de robô, menções a Claude/Codex/Gemini como autor). Autor é sempre o usuário.

## 9. Subagentes do projeto

Definidos em `.claude/agents/`. Use antes de declarar uma entrega concluída:
- `revisor-rls` — toda migração/política nova.
- `revisor-engenharia-civil` — EAP, FVS, RDO, NC, textos ao cliente, qualquer menção a norma.
- `revisor-lgpd-seguranca` — dados pessoais, arquivos, links compartilhados, autenticação.

## 10. Delegação entre IAs

Módulos e tarefas estão distribuídos entre Claude, Codex e Gemini em [docs/delegacao/README.md](docs/delegacao/README.md).
Trabalhe **somente** no brief que lhe foi atribuído e siga as regras de branch, migração e revisão cruzada desse arquivo.
