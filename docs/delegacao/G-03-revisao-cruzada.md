# Brief G-03 — Revisão cruzada de PRs

**Responsável:** Gemini · **Quando:** a cada PR de módulo feito por outra IA (Claude ou Codex). Não revisar o próprio código.

## Objetivo
Segundo olhar independente, focado em defeitos reais — não em estilo.

## Leia antes
`AGENTS.md`; o brief do módulo em `docs/delegacao/`; as histórias citadas no PR; os critérios em `.claude/agents/revisor-rls.md`, `revisor-engenharia-civil.md` e `revisor-lgpd-seguranca.md` (use-os como checklist).

## Como revisar
1. Leia o diff inteiro, não só o resumo do PR.
2. **Segurança/RLS (prioridade máxima):** toda tabela nova tem RLS, políticas por operação com `with check`, teste pgTAP da matriz da etapa 6 §2; funções `security definer` com `search_path` fixo; nenhum segredo no frontend.
3. **Regras de negócio:** confira cada critério Dado/Quando/Então das histórias contra código **e** testes. Critério sem teste = achado.
4. **Imutabilidade/auditoria:** registros críticos bloqueados por trigger; correções por novo registro.
5. **Domínio:** termos corretos, nenhuma norma inventada ou transcrita, textos ao cliente sem promessa de conformidade.
6. **Offline:** operações idempotentes, nada perdido sem sinal, uso da fila existente (não uma nova).
7. Rode os testes localmente se possível e diga se rodou ou não.

## Formato da resposta (comentário no PR)
Lista priorizada: **Bloqueante / Importante / Sugestão**. Cada item: arquivo:linha, cenário concreto de falha (entrada → resultado errado), correção proposta.
Se não houver achados, liste o que foi verificado. Não aprove PR com item Bloqueante aberto.
