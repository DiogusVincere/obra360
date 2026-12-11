# Ordem de merge dos PRs abertos

> Estado em 11/12/2026. Base: ensaio de integração #31 (HEAD `2e4393d`), CI de cada PR e comentários dos PRs.
> O #16 (E2E no CI) e o #20 já estão na main. **O #31 nunca é mergeado.**
> Quem faz o merge é o usuário. Agentes só preparam e abrem PRs.

## Como usar
- Mergear na ordem abaixo, um PR por vez, esperando o CI da main ficar verde entre um e outro.
- **Tipos (`src/shared/types/database.ts`):** depois de mergear um PR com migração, o próximo PR com migração precisa
  receber a main (rebase ou merge) e regenerar os tipos. O job `database` do CI mostra o diff exato. Os PRs com
  migração são #12, #17, #22, #28, #29, #42 e #43.
- PRs empilhados (#19 sobre #17, #29 sobre #12): ao mergear o de baixo, trocar a base do de cima para `main`.

## Ensaio #31
- No último CI completo: `database` e `frontend` verdes; 37 E2E passaram, inclusive a auditoria depois da correção do #28.
- Falhou só o passo de Lighthouse ("só reporta", #34/#38):
  - `lighthouse-campo`: a tela ficou em "Carregando…" com 4G lento e CPU 4x, e o botão "Tirar foto de Alvenaria" não
    apareceu em 60 s;
  - `lighthouse-portal`: não achou o texto do aviso.
  - Fica para o dono da pilha de desempenho antes de tirar os PRs de rascunho.
- Registro dos conflitos: fora do repositório, no arquivo de conflitos do ensaio, resumido na coluna "Pendências".

## 1. Pronto para mergear

| # | PR | Depende de | CI | Navegador (C-01B) | Pendências antes do merge |
|---|---|---|---|---|---|
| 1 | #35 E2E falha quando a chave de serviço recebe erro | — | verde | — | nenhuma |
| 2 | #15 Porta do E2E na origem das chamadas à função de fotos | — | verde | — | nenhuma |
| 3 | #12 C-02: exportação de RDOs em PDF | — | verde | — | Configurar o segredo do PDF na implantação (roteiro #24); sem ele a tela responde 503 com orientação (M10). |
| 4 | #29 US-22: equipamentos e anotações no RDO | #12 | verde | — | Trocar a base para `main`, receber a main e regenerar os tipos. Decisões de produto em R18. |
| 5 | #17 G-02: tela de avisos ao cliente | — | verde | — | Receber a main e regenerar os tipos. |
| 6 | #19 G-02c: publicar agora e arquivar com a hora do servidor | #17 | verde | — | Trocar a base para `main`. |
| 7 | #22 C-04: exportação completa dos dados da empresa | — | verde | — | Regenerar os tipos. Traz uma cópia antiga de `docs/planejamento/cobertura-backlog.md`: no conflito com o #24, manter a versão do #24. |
| 8 | #26 US-27: concluir envia para inspeção | — | verde | — | nenhuma |
| 9 | #27 US-14: testar o agendamento do snapshot semanal | — | verde | — | O teste pula sem `pg_cron`; confirmar a extensão no projeto (roteiro #24). |
| 10 | #28 US-21: histórico interno de auditoria por obra | — | verde | — | Regenerar os tipos. |
| 11 | #30 Testar os alertas de ART e alvará | — | verde | — | nenhuma |
| 12 | #36 Limpar o cache de leitura quando a sessão vence | — | verde | — | Entrar **antes** do #32. |
| 13 | #43 Membros e convites | — | verde | itens 1 a 5 passaram | Regenerar os tipos. |
| 14 | #41 EAP no celular | — | verde | — | Rebase depois de #17 e #28: os links "Avisos ao cliente" e "Histórico interno" vão para o bloco novo de atalhos. O E2E `auditoria-obra` do #28 já aceita o rótulo novo "Nome (obrigatório)". |
| 15 | #24 Roteiro de implantação, perguntas pendentes, ADR-0015, ADR-0016, cobertura e esta ordem | — | só docs | — | nenhuma (documentação). Os ADRs 0015 e 0016 entram como **Propostos**. |
| 16 | #37 Guia de uso do piloto | — | verde | — | Conferir os textos dos botões depois dos merges acima (o guia marca "depois do merge do #N"). |

## 2. Pronto, depende de decisão

| PR | Decisão pendente | CI | Navegador (C-01B) | Pendências |
|---|---|---|---|---|
| #40 Textos do ensaio (I7, I8, M6, M8) | R28: percentual do grupo no portal com serviços não publicados. O aviso atual é o padrão conservador. | verde | I7, M6 e M8 passaram (ressalvas em andamento na sessão de planejamento) | Rebase depois do #41: conflitos em `WbsView.vue` (lembrete de foto e painel no item) e `DailyReportView.vue`. A resolução do ensaio mantém os dois. |
| #42 I5: FVS, serviço e NC sincronizados | R22 a R27, R29 e R30 (regras do RT). O comportamento atual é o mínimo combinado. | rodando no head `1cbf07b` (a rodada anterior foi verde) | os 7 itens passaram em `40639a4` | Regenerar os tipos se a main tiver mudado. |
| #39 PWA-01: app instalável que abre sem rede (rascunho) | **Aceite do ADR-0016 pelo usuário.** | A1 a A9 verdes em `dc24533`; a rodada de `e8ae454` falhou só em `offline-rdo` por timeout, em teste fora do PWA que passa no ensaio (provável instabilidade; rodada repetida) | — | Trocar a base de `ci/e2e-playwright` para `main`. Rebase sobre #36 e #32: no ensaio, `pwa.ts` usa a contagem sob demanda do #32 e `main.ts`, `App.vue` e `vite.config.ts` foram unidos. Depois do #32, endurecer o A8 (sem banco offline no portal). |

## 3. Rascunho ou bloqueado

| PR | Motivo | Próximo passo |
|---|---|---|
| #21 C-03: relatórios PDF, ciência e links | Espera o push do C-03; empilhado sobre #12. Depende das perguntas A2 a A4 (IP e navegador). | Rebase sobre a main depois do #12. |
| #18 A11Y-01: acessibilidade das telas de campo | Rascunho. | Tirar do rascunho depois do #41 (o painel com `aria-controls` foi corrigido no #41). |
| #23 RDO-UX-01: aviso de gravação após a releitura | Rascunho; dependia do #16, que já entrou. | Rebase sobre a main e tirar do rascunho. |
| #25, #32, #33, #34, #38, #44 Desempenho (portal e modo campo) e cópia sem rede | Pilha de rascunhos (#32 sobre #25, #33 sobre #32, #34 sobre #33, #38 sobre #34, #44 sobre #38). Lighthouse falha no ensaio. | O #32 precisa entrar **depois** do #36 e incorporar `hasCachedDataLazy`. Corrigir o bloqueante da revisão do #32 (cache não limpo se o chunk falhar) e o Lighthouse. Mergear a pilha em ordem. |
| #31 Ensaio de integração | Nunca mergear. | Fechar depois que a ordem acima terminar. |

## Decisões que o usuário precisa tomar
- **ADR-0016 (PWA):** aceitar ou pedir mudanças. Isso libera o #39.
- **ADR-0015 (e-mail transacional):** aceitar, para o e-mail de "nova atualização" (US-18) e o da exportação.
- **Perguntas ao Renan e ao RT:** R18 a R30 em `perguntas-pendentes.md` (nenhuma bloqueia o merge; mudam regras depois).
- **Perguntas ao advogado:** A1 a A19 (bloqueiam a abertura ao público, não o merge).
