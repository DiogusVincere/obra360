# Delegação de módulos entre IAs

**Data:** 01/12/2026 · Todas as IAs seguem [AGENTS.md](../../AGENTS.md). Este arquivo define quem faz o quê, em que ordem e como entregar.

## 1. Distribuição

| Brief | Responsável | Depende de | Pode começar |
|---|---|---|---|
| Módulo 1 — Fundação | Claude | — | Agora |
| [G-01 ADR-0007/0008 hospedagem e custos](G-01-adr-hospedagem-custos.md) | Gemini | — | **Agora** |
| [G-02 Portal do cliente — design](G-02-portal-cliente.md) (fase A) | Gemini | — | **Agora** (protótipo, sem banco) |
| [C-01 Clientes, obras, ART, documentos](C-01-clientes-obras.md) | Codex | Módulo 1 | Após merge do módulo 1 |
| Módulo 3 — EAP + progresso | Claude | Módulo 2 | Após C-01 |
| Módulo 4 — Fotos + fila offline | Claude | Módulo 1 (+ 3 para vínculo) | Após módulo 3 |
| G-02 Portal do cliente (fase B, implementação) | Gemini | Módulos 2, 3, 4 | Após módulo 4 |
| [C-02 RDO](C-02-rdo.md) | Codex | Módulos 2, 4 | Após módulo 4 |
| Módulo 7 — FVS + NC | Claude | Módulos 3, 4 | Após módulo 4 |
| ADR-0006 — PDF | Claude | — | Antes de C-03 |
| [C-03 Relatórios PDF, ciência e links](C-03-relatorios-ciencia.md) | Codex | ADR-0006, módulos 3, 5 | Após G-02 fase B |
| [C-04 Exportação de dados](C-04-exportacao.md) | Codex | Todos os módulos de dados | Por último |
| [PWA-01 App instalável que abre sem rede](PWA-01-app-instalavel-offline.md) (ADR-0016) | A definir | #36, #32 | Em PR (#39); ADR-0016 aceito em 12/12/2026 |
| [OFFLINE-03 Obras guardadas sem rede](OFFLINE-03-obras-guardadas-sem-rede.md) | Claude | #39, #44, #52, #79 | Em construção (dois PRs), antes do piloto |
| [G-03 Revisão cruzada](G-03-revisao-cruzada.md) | Gemini (código do Codex e do Claude) | Cada módulo | A cada PR |

Revisão cruzada: código do Codex → revisado pelo Claude (subagentes `revisor-*`) **e** pelo Gemini (G-03). Código do Claude → revisado pelo Gemini (G-03) ou Codex.

## 2. Regras de trabalho (todas as IAs)

1. **Um branch por brief**: `feat/<id>-<slug>` (ex.: `feat/c-01-clientes-obras`). Um PR por brief. Nunca commitar direto em `main`.
2. **Não editar arquivos de outro módulo.** Precisa mudar algo compartilhado (`src/shared`, `src/offline`, migrações já mergeadas)? Pare e registre no PR como "mudança solicitada" — o dono do módulo decide.
3. **Migrações:** somente arquivos novos em `supabase/migrations/` (formato do Supabase CLI, `<timestamp>_<id>_<slug>.sql`). Nunca editar migração já mergeada. Antes do merge, rebase em `main` e regenerar o timestamp se necessário.
4. **Padrões do módulo 1 são obrigatórios**: helper de RLS, trigger de auditoria, helper pgTAP de matriz de isolamento, convenção de nomes. Copie o padrão; não invente outro.
5. **Definição de pronto** (AGENTS.md §6): lint + type-check + Vitest + pgTAP (incl. matriz RLS da etapa 6 §2) + E2E quando houver fluxo de campo, **com saída dos comandos colada no PR**.
6. **PR deve conter**: histórias atendidas (US-xx), migrações criadas, políticas RLS, testes, como rodar, pendências e decisões tomadas (marcar [FATO]/[HIPÓTESE]/[RECOMENDAÇÃO]). Decisão de arquitetura nova = proposta de ADR no PR, não implementação silenciosa.
7. **Dúvida de regra de negócio ou de norma técnica**: não inventar. Registrar como pergunta no PR e seguir com a opção mais conservadora marcada como [HIPÓTESE].
8. Nada de segredos, `.env` ou dados reais no repositório. Dados de exemplo marcados como DEMONSTRATIVO.

## 3. Documentos de referência obrigatórios
- [Escopo](../planejamento/02-escopo-mvp.md) · [Modelo de domínio](../planejamento/03-modelo-dominio.md) · [Backlog](../planejamento/05-backlog-mvp.md) · [Testes](../planejamento/06-plano-testes.md) · [ADRs](../adr/)
