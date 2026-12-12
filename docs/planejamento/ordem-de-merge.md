# Ordem de merge dos PRs abertos

> Estado em 12/12/2026, com a main em `d18c36f`. As seções do ensaio #31 descrevem as rodadas de 11/12 e continuam valendo
> para os PRs abertos. **O #31 nunca é mergeado.**
> Quem faz o merge é o usuário. Agentes só preparam e abrem PRs.

## Como usar
- Mergear na ordem abaixo, um PR por vez, e esperar o CI da main ficar verde entre um e outro.
- **Tipos (`src/shared/types/database.ts`):** depois de mergear um PR com migração, o próximo PR com migração precisa
  receber a main e regenerar os tipos. O job `database` do CI mostra o diff exato. Nenhum PR aberto tem migração hoje.
- **Versão da migração:** duas migrações com o mesmo prefixo quebram o `db push`. Conferir com
  `ls supabase/migrations | cut -d_ -f1 | sort | uniq -d`, que não pode listar nada.
- **Rota nova de primeiro nível:** acrescentar a linha em `public/_redirects`. O `spaRoutes.spec.ts` acusa a falta.
- PRs empilhados: ao mergear o de baixo, trocar a base do de cima para `main`.
- A partir do #45, o `vite build` exige `VITE_SUPABASE_URL` (falha de propósito sem ela). O CI já define a variável.

## Ensaio #31 (2ª rodada)
Entraram, sobre a main:
- #12 0ff1114, #29 e819319, #17 9171a86, #19 99a90be, #22 ccfc7cf, #26 f614f1f, #27 859d321, #28 46b7d1a;
- #46 8c50131, #45 c73503b, #36 145eaf8, #43 ae9bfe5, #41 6291252, #40 2c87122, #42 23dc1d0;
- a pilha #32/#33/#34/#38, #44 1b56fc5 e #39 ebe8bf3.

| Job | Resultado (run 48780616088) |
|---|---|
| `database` (pgTAP) | verde |
| `frontend` (lint, typecheck, 386 testes Vitest, build) | verde |
| `e2e` | 50 passaram, 1 falhou: **A5 do PWA**, que vem do #39 `ebe8bf3` (registro do SW adiado). A falha também acontece no próprio #39. Por causa dela, o Lighthouse e o teste de cabeçalhos (CSP) não rodaram. |
| OFFLINE-02 (tempo até a cópia do aparelho) | servidor inalcançável: EAP 16 ms, RDO 112 ms; sem rede: EAP 55 ms, RDO 49 ms |

Os conflitos e ajustes estão anotados fora do repositório, no 2º arquivo de conflitos do ensaio. O que importa para os
PRs reais aparece na coluna "Pendências" das tabelas abaixo.

Ajustes que só existem no ensaio e precisam ir para os PRs reais:
- **Teste da época do cache com o tempo-limite de 2,5 s** (`cache.spec.ts`):
  - cobre o #36 junto com o #44;
  - quem mergear o segundo dos dois precisa trazer esse teste;
  - o `put` do `cachedRead` do #44 tem que manter `epoch === cacheEpoch` (#36, f9d9710).
- **`OFFLINE_DB_NAME`:** a fonte única é `src/features/offline/names.ts`, que vem pelo #36 (`rawDb.ts`) e pelo #32.
  O #39 já usa o mesmo arquivo (904c7ba): `db.ts` importa de `./names` com o cabeçalho igual ao do #32. Nenhum PR
  precisa remover nada. Se ainda houver conflito em `db.ts`, mantenha só `import { OFFLINE_DB_NAME } from './names'`.
- **Guarda do tempo até o botão Foto (#38 39cb69c, propagada ao #44 em 8ec4988):** a partir do #38, o CI falha
  em dois casos.
  - A mediana do tempo até o botão "Foto" passa de 6,5 s. O teste `e2e/perf/lighthouse-campo.spec.ts` mede no 4G
    lento com CPU 4x. Hoje dá 5,6 s no #38 e no ensaio, com a correção do #40 0b0c970 e o agrupamento de chunks do
    #38 4c00c69. Antes, o ensaio dava 7,3 s.
  - Os arquivos da 1ª leva passam de 13, ou os da leva da EAP passam de 16. Quem confere é o `npm run bundle:check`;
    hoje são 11 e 14 no #38, e 11 e 15 no ensaio.
  - Quem mergear o #38 com o #39 resolve o `vite.config.ts` mantendo o PWA e acrescentando o
    `build.rolldownOptions.output.codeSplitting` do 4c00c69. O #40 precisa entrar com o 0b0c970: sem ele, a EAP
    espera o lembrete de foto ao cliente, e o ensaio fica em ~6,5–6,75 s, perto do teto.

## Já na main
Cada merge teve o OK do usuário. Ordem de entrada:

| Commit | PR | Assunto |
|---|---|---|
| 404bbb1 | #20 | Corrida no E2E do RDO |
| 42f235b | #35 | E2E falha quando a chave de serviço recebe erro |
| 8646bc4 | #15 | Origem da porta no E2E de fotos |
| acbf22b | #46 | Testes de formatação pt-BR e segunda sentinela de RLS |
| 11b1d3b | #12 | RDO em PDF |
| 770a9bb | #29 | Equipamentos e anotações do RDO (US-22) |
| e6562a5 | #27 | Teste do snapshot semanal agendado (US-14) |
| 381ad22 | #30 | Testes dos alertas da obra (US-07) |
| 22c95c0 | #17 | Avisos ao cliente (US-18) |
| a7ecc84 | #19 | Publicar agora e arquivar com a hora do servidor |
| c76fa99 | #22 | Exportação completa dos dados (US-32) |
| 05b3ba9 | #26 | Finalizar execução e enviar para inspeção (US-27) |
| 944557c | #43 | Membros, convites e perfil |
| cce348f | #24 | Roteiro, perguntas, ADR-0015 e ADR-0016 (propostos), cobertura |
| 696f72e | #28 | Histórico interno por obra (US-21) |
| 0bc88a6 | #57 | E2E da auditoria sem nome só com dígitos (instável na main) |
| 9f1d854 | #56 | Textos dos alertas de alvará e ART/RRT/TRT |
| 9dd1e5e | #54 | Actions fixadas por SHA e CodeQL no CI |
| 49a5f68 | #42 | FVS, serviço e NC sincronizados (I5) |
| 5d64181 | #37 | Guia de uso do piloto |
| d0da511 | #55 | PDF do RDO: template v2 |
| 05112a2 | #40 | Textos do ensaio |
| ff6135e | #45 | Cabeçalhos de segurança e CSP (DEPLOY-01) |
| 3302920 | #41 | EAP no celular |
| aca99f6 | #64 | Guia do piloto com os recursos já liberados |
| 54c3f0c | #21 | Relatórios PDF, ciência e links (US-29 a US-31) |
| d18c36f | #47 | Trilha de ciência para o engenheiro (US-31) |

Ajustes feitos no caminho, úteis para os próximos:
- as migrações do #21 e do #47 foram renumeradas para `20261223000100`, `20261223000200` e `20261224000100`, porque o prefixo
  `20261222000100` já era do #42;
- `/perfil` (#43) e `/relatorio` (#21) entraram em `public/_redirects`;
- o link "Relatórios PDF" foi para o bloco de atalhos do #41 em `ProjectView.vue`.

## 4ª rodada do ensaio (verde, 11/12/2026)
O Actions voltou com o repositório público. O ensaio passou em `0ab3f5e` (run 48824577253). A rodada tinha a main
`770a9bb`, o #52 a7bed2b, o #40 1543b61, o #38 4c00c69, o #44 8ffc7fd, o #45 aa699e8 e o #36 9c69f97.
- **frontend:** 451/451 testes Vitest.
- **database:** pgTAP com 26 arquivos e 2147 testes.
- **e2e:** 57/57, inclusive `destino-pos-login-outra-pessoa`, `leitura-offline-login-vencido` e "portal não baixa o
  Dexie".
- **Lighthouse:** acessibilidade 100 em todas as páginas. Performance: obras 94, resumo 91, RDO 87, foto 85, serviços
  83.
- **CSP:** 7/7, e a exportação baixou o ZIP.
- **Tempo até o botão "Foto":** **5,61 s** (5,64 / 5,58 / 5,61). Fica abaixo da meta de 6 s.
- **Integração do #52:** o teste "Sair sem rede" precisou de ajuste só no ensaio. Agora o Sair sem rede encerra a sessão
  e leva a `/entrar`. No servidor de desenvolvimento essa navegação cai na página de erro do navegador, e o `signIn` dos
  E2E grava o token de novo a cada carregamento. O teste passou a conferir o cache depois, com rede. **O #52 precisa
  levar esse ajuste ao `e2e/sessao-vencida.spec.ts` quando receber o #32.**

## Pilha de desempenho: heads novos (CI verde)

| PR | Head |
|---|---|
| #32 | 644f753 (lighthouse 12.8.2 fixo em devDependency, `npx --no-install`) |
| #33 | 4f0b0af |
| #34 | 9746086 |
| #38 | 4bcbe26 (CI 48851381502 verde; Foto 5,06 s) |
| #44 | 0d2eb76 (CI 48851389571 verde; Foto 5,08 s) |
| #39 | 56e78f5 (atualização sem recarregar com edição aberta, convite fora do fallback, deploy real no E2E, foto assinada fora do cache) |

**#22:** PASS completo do C-01B em c6af9af.

**Ensaio d64844d (run 48843087802):**
- e2e passou inteiro: 68/68, build 4/4, Foto em 5,55 s e CSP 7/7 com o ZIP baixado.
- frontend falhou só no orçamento de bundle: em `campo-lista-de-servicos` a rota tem 17 arquivos, e o limite é 16
  (PERF-04, medido + 2). Os PRs da pilha somam arquivos na rota. Quem mergear por último reavalia o limite ou
  agrupa os chunks.

**Correção do orçamento (#38 048bc86, #44 668165e):**
- O `codeSplitting` do `vite.config.ts` passa a pôr no grupo `nucleo` o `shared/lib/(abort|unsavedEdits).ts` e o
  `auth/callbackFailure.ts`.
- No grupo `offline` entram `features/(wbs|photos|daily-reports)/(api|pending).ts`.
- Na junção com o ensaio fica a versão do ensaio (PWA e o `readOnlyMode` do #52 no `nucleo`), mais essas entradas.

| Página | Entrada + rota | gzip |
|---|---|---|
| EAP | 11 + 13 | 173,1 KB |
| RDO | 11 + 9 | 164,6 KB |
| Portal lista | 11 + 10 | 127,5 KB |
| Portal resumo | 11 + 14 | 134,1 KB |

O ciclo entre os chunks `nucleo` e `pinnedUser` foi resolvido no #38 4bcbe26 e no #44 0d2eb76: `services/pinnedUser.ts`
passou para o grupo `nucleo`. No ensaio 078666d não sobra nenhum ciclo.

| Página | Entrada + rota | gzip |
|---|---|---|
| EAP | 10 + 12 | 172,7 KB |
| RDO | 10 + 8 | 164,1 KB |

A sugestão B do #52 (`jwt.ts`) continua opcional.

**Junção no ensaio com o #32 644f753:**
- `lighthouse-portal.spec.ts` fica com o helper `lighthouseTable` (`e2e/perf/lighthouse.ts`).
- O helper usa `npx --no-install lighthouse`.
- `package-lock.json` foi regenerado.

**Junção com o #39 56e78f5:**
- `App.vue`: `UpdateBanner` com `needRefresh || reloadBlocked`.
- `ci.yml`: `PROJECT_PHOTO_ALLOWED_ORIGIN` com `:5184` e `DATA_EXPORT_ALLOWED_ORIGIN`.

- O #38 deixa o botão Foto em 5,61 s.
- O #32 separa a limpeza em andamento da limpeza que falhou (`cacheUntrusted`): só a falha tira a cópia de uso.
  `clearCacheOnSignOut` evita repetir a limpeza no SIGNED_OUT.
- O #44 já traz o ajuste do ensaio: o `pruneCache` do login só invalida leituras de outra pessoa.
- O #32 conflita com o #52 e o #36. O ensaio está em d64844d, com a pilha, o #52 bea03e9, o #55 a356a3b e o #51
  70ecb2c. Para se juntarem, os PRs reais precisam do seguinte:
  - **`session.ts`:** usar a estrutura do #52 e do #36. O logout normal chama
    `within(clearCacheOnSignOut(uid), 3000)` no lugar do `clearUserCacheLazy`. O `cacheUntrusted` vem de `rawDb`.
  - **`lazy.ts` e `sync.ts`:** `SyncControls` e `noteSyncLoaded` passam a incluir o `freezeSubmissions` do #52.
  - **`cache.ts`:** a checagem `cacheUntrusted()` fica no `readCopy`, o que cobre a queda por rede e o ramo
    "lenta". Vale uma única implementação da poda do login: a do #44 (`running` com `invalid`). Saem o `stale` e o
    `dropOtherUsersReads` do ensaio. O `put` mantém `!readOnlyOffline.value`, e o bloco `NoLocalCopyError` do #52
    continua no início do `cachedRead`.
  - **`daily-reports/offline.ts`:** manter `enqueueAs` e `Workforce`.
  - **`main.ts`:** manter o `beforeEach` do PERF-04 e as flags `failed`/`mounted` (#48). O retorno do
    `beforeResolve` vai para o `stopGuard`.
- **#55 a356a3b:** o `template-v2.ts` reexporta o `RdoPdfTooLargeError`. Antes a função `rdo-pdf` não subia
  ("worker boot error"), e só o CSP de fluxos (#51), que sobe a função de verdade, pegou o erro.
- **#51 70ecb2c:** "Pronta para baixar" com `exact: true`, porque a região `sr-live` repete o texto.

## #52 (modo só leitura sem rede com login vencido): integração no ensaio

**Head bea03e9 (CI verde).** A suposta regressão com login real vinha do roteiro de teste, que editava só o
`expires_at` com o JWT ainda válido. A recusa nesse caso é deliberada.
- Entraram E2E permanentes com login real pelo link.
- A tolerância do `exp` subiu para 60 s.
- O #52 volta à fila depois da revalidação do C-01B.

**Head c1aa19b (CI verde), substitui o bea03e9.**
- O modo só leitura entra em 3 a 4 s (antes, cerca de 25 s).
- A faixa "Verificando conexão…" aparece na hora (`setReadOnlyChecking`).
- Durante a verificação, o "Sair" é local e imediato.
- No ensaio (7e26f21), a junção pede só o import `setReadOnlyChecking` junto dos imports lazy (`clearCacheOnSignOut`,
  `cacheOwnersRaw`).

**Pendência opcional (sugestão B da sessão de CI):** mover `jwtSub`/`jwtTimes` para `src/services/jwt.ts`. Isso
quebra o ciclo `readOnlyMode`↔`pinnedUser`, que no build aparece como importação circular `nucleo`↔`pinnedUser`.

**Head 547db10 (sobre o #36 b18199b), substituído pelo bea03e9.** Onde diverge do ensaio, vale a versão do #52:
- `signOut` em modo só leitura mantém o `wasReadOnly`: só limpeza local, sem chamar o supabase-js. O `scope:'local'`
  sem teto trazia de volta os 22 s do "Sair".
- O #52 usa o `clearAllCache` direto. Depois do #32, troca pela versão `Lazy`.
- Os testes de sessão ficam em dois arquivos, um do #52 e um do #36.
- O `guardedFetch` isenta `/auth/v1/token` da checagem de dono. Sem isso, a renovação falha com "Sessão alterada".

Integração com o #36 b18199b no ensaio (o 547db10 já resolve):
- um helper único `identityDeps(previous, email, previousEmail)` com `beginTransition`/`goTo`/`currentPath`, usado
  também pelo `tryRecover`;
- o `tryRecover` não zera `session.value`;
- `isTabCondemned()` primeiro.

O que segue abaixo descreve a primeira integração (3e89100), sobre o #36 antigo.
Entra depois do #36, do #32 e do #44. No ensaio (3e89100), os conflitos foram em `App.vue`, `session.ts`, `cache.ts`,
`PhotoButton.vue`, `WbsView.vue` e no ADR-0003. Todos foram resolvidos preservando os dois lados.

O que o #52 real precisa antes do merge:
- **`session.ts`:** não importar `offline/cache` nem `offline/sync` de forma estática. Usar `clearUserCacheLazy`,
  `clearAllCacheLazy` e `whenOfflineStarted((m) => m.freezeSubmissions())` de `lazy.ts`, e `cacheOwnersRaw` de
  `rawDb.ts`.
- **`rawDb.ts`:** acrescentar `cacheOwnersRaw()`, que lê os donos do cache pelo IndexedDB cru, sem Dexie, e o teste
  correspondente.
- **`vite.config.ts`:** incluir `readOnlyMode` e `ReadOnlyBanner.vue` no grupo `nucleo` do #38. Sem isso, o chunk
  `offline`, que traz o Dexie, entra no `index.html` por modulepreload.
- **`App.vue`:**
  - manter o `UpdateBanner` do #39;
  - `SyncIndicator` só com `route.matched.length && !isPortal`;
  - `ReadOnlyBanner` com `!isPortal`.
- **`cache.ts`:** usar o `cachedRead` do #44, com o tempo-limite de 2,5 s e o atalho offline. O put ganha a condição
  `epoch === cacheEpoch && !readOnlyOffline.value`.
- **`WbsView.vue` e `DailyReportView.vue`:**
  - "Tentar de novo" com `:disabled="readOnlyOffline || loading"`;
  - todo botão de gravação com `readOnlyOffline || …`, incluindo os do painel no item (#41) e o lembrete de foto
    (#40).
- **`PhotoButton.vue`:** manter o grupo e a caixa "Foto visível ao cliente", e só acrescentar `readOnlyOffline` ao
  `:disabled` e ao `:title`.
- **ADR-0003:** unir com as notas do OFFLINE-02 (#44).
- **Conferir:** suíte inteira e `bundle:check`.

O registro completo dos conflitos está fora do repositório, no 4º arquivo de conflitos do ensaio.

## 1. Aberto, com CI verde

| PR | Head | CI | Observação |
|---|---|---|---|
| #51 E2E de CSP dos fluxos | da66c07 | run 48980148547 | Base `main`. O teste do PDF aparece como pulado no CI, por falta de credencial de renderização. |
| #18 Acessibilidade das telas internas (rascunho) | 9c11e69 | run 48980192714 | A main só tem axe no portal. |
| #23 Aviso do RDO depois da releitura (rascunho) | 18d6b51 | run 48980110868 | O `refreshAfterWrite` foi refeito sobre o código do #29. |
| #58 a #60 Actions | 8bf526c / 838c0ff / 66a7f79 | verdes | SHAs fixados conferidos com as tags oficiais. |
| #61 Dependências menores | fde3497 | run 48977688679 | Traz o vite novo: a pilha de desempenho precisa medir de novo o `bundle:check`. |

O #63 (vue-router 5) fica aberto até decisão do usuário. O #62 foi fechado com o OK do usuário.

## 2. Aberto, com ordem obrigatória
1. **#36** antes do #32, do #44 e do #52. **Pendência conhecida:** uma linha incompleta do RDO se perde na troca de conta.
2. **Pilha de desempenho:** #25 → #32 → #33 → #34 → #38 → #44. O #32 segue o passo a passo abaixo.
3. **#39** (PWA): depende do **aceite do ADR-0016** pelo usuário.
4. **#52:** depois do #36, do #32 e do #44.
5. **#48:** quem entrar por último, entre ele e o #39, unifica o tratamento de `vite:preloadError`.
6. **#31:** nunca mergear; fechar quando a fila acima terminar.

**#44 e #36 conflitam em `cache.ts` (`cacheEpoch`):** quem entrar por último fica com uma única versão, a do #44, com o `put`
condicionado a `epoch === cacheEpoch` (e `!readOnlyOffline.value` se o #52 já estiver na main).

**Aviso "Carregando…" do #32:** usa a classe `.carregando-app` (d4159b0), porque a CSP do #45, já na main, bloqueia `style`
inline.

**Três diálogos de confirmação separados:**
- o `src/shared/ui/ConfirmDialog.vue` do #17;
- o alertdialog próprio do `UpdateBanner` do #39;
- um diálogo inline no `WbsView` do #26.

O do #17 e o do #26 já estão na main. Depois do #39, unificar no `ConfirmDialog` do #17, candidato a substituir os outros dois desde o head 26fcee6. É
melhoria de manutenção e não bloqueia nenhum merge.

**Dois tratadores de `vite:preloadError` (#39 e #48):**
- O `initPwa` do #39 recarrega uma vez por janela de tempo, só com rede (`pwa:preload-reload`).
- O `installLoadFailureHandlers` do #48 recarrega uma vez por sessão e depois mostra a tela de falha
  (`obra360:recarga-automatica`). Ele também trata `router.onError`.
- No ensaio os dois convivem, e no primeiro erro com rede os dois pedem a recarga.
- Quem mergear o segundo unifica: uma só regra de recarga e a tela de falha do #48 no fim. Também decide o caso sem
  rede, em que o #39 não recarrega e o #48 recarrega.

**`main.ts` com o #48 sobre o #32:** o `installLoadFailureHandlers` vai depois de `app.use(router)` e antes de
`await router.isReady()`. O aviso do `index.html` fica com o texto do #48, mais o `boot-guard.js` depois dos
`preconnect` do #34. O `testIgnore` do Playwright une `perf`, `headers` e `build`.

**#44 c8ec215 sobre o #36 e o #52 (resolução no ensaio, 0db0d12):**
- Uma única definição de `cacheEpoch`, a do #44: `bumpCacheEpoch` também aborta as leituras em curso. Remover a do #36,
  que fica duplicada no merge.
- No `put`: `userId && current() && !readOnlyOffline.value`, com `current()` = `epoch === cacheEpoch` mais a regra da
  leitura mais recente por chave.
- `offlineDbExists()` em `clearUserCache` e `clearAllCache`, para o portal não criar o banco.
- Telas: manter `readOnlyOffline ||` nos botões mexidos pelo #44 (ex.: "Tentar de novo" do RDO, com
  `load(false, true, true)`).
- `ci.yml`: o passo do build do #48 fica antes do Lighthouse.

**#36 5a2c67c (rodada 4) sobre o #32, o #44 e o #52 (resolução no ensaio, 20ff495). O que os PRs reais precisam:**
1. `main.ts` (#36): sem imports estáticos de `sync`, `cache` e `registerXHandlers`, sem
   `setUserProvider`/`startSync`/`register*Handlers` no topo. Tudo pelo `features/offline/lazy` (`startOfflineQueue`,
   `whenOfflineStarted`). Só `clearLegacyNext()`, de `auth/next`, fica estático, logo depois de
   `runPendingCacheCleanup`.
2. `session.ts` (#36): `whenOfflineStarted` e `clearUserCacheLazy` no lugar de `freezeSubmissions`/`clearUserCache`
   estáticos.
   - Incorporar o `identityDeps(email, previousEmail)` do #52, com `begin` (`switching`) e `settle` (`runTransitionHooks`
     e depois `cleanupBarrier`).
   - `setExpectedUser` no `init` e no evento de login.
3. `App.vue` (#36): o wrapper de `switching` (com `inert` e o overlay "Trocando de conta…") envolve o conteúdo atual:
   "Meu perfil", `signingOut`, `UpdateBanner`, `ReadOnlyBanner` e os `v-if` com `route.matched.length && !isPortal`.
4. `pinnedUser.ts` (#36): manter a barreira `readOnlyOffline` do #52 no `guardedFetch`. A checagem de token usa
   `owner = pinned ?? expected`.
5. `sync.ts` (#36): `assertWritable()` em `enqueue` e `enqueueAs`, e `readOnlyOffline.value` em `retry`.
6. `DailyReportView.vue` (#36): manter `loadRequest++` e `reads.abort()` do #44 no `onUnmounted`.
7. **A decidir:** em modo só leitura, o hook de transição não consegue guardar o rascunho sob o dono original, porque
   `enqueueAs` recusa. É coerente com a tela só leitura, mas precisa de decisão registrada.

## Passo a passo: o #32 depois do #36 (head 534cf35)
O #36 importa o Dexie de forma estática em `session.ts` e `main.ts`. O #32 tira o Dexie do carregamento inicial. Ao
receber a main com o #36 no #32:
1. **`src/features/auth/session.ts`:**
   - trocar `import { clearUserCache } from '@/features/offline/cache'` por
     `import { clearUserCacheLazy, whenOfflineStarted } from '@/features/offline/lazy'`;
   - apagar `import { freezeSubmissions } from '@/features/offline/sync'`;
   - em `handleIdentityChange`, usar `freeze: () => whenOfflineStarted((m) => m.freezeSubmissions())`. A fila só existe
     se foi ligada na aba; o portal não baixa o Dexie;
   - no `signOut`, usar `clearUserCacheLazy(user.value.id)`;
   - manter o `cleanupBarrier`: ele não importa nada e pode ficar estático.
2. **`src/features/offline/boot.ts`:**
   `import { flush, freezeSubmissions, resetSyncState, setUserProvider, startSync } from './sync'` e
   `export { flush, freezeSubmissions, resetSyncState }`.
3. **`src/main.ts`:**
   - o `watchSessionCache` do #36 recebe as versões sob demanda: `clearAll: clearAllCacheLazy`,
     `prune: (uid) => pruneCacheLazy(uid)` e `hasData: hasCachedDataLazy`. O `hasCachedDataLazy` só abre o banco se
     `offlineDbExists()` (de `rawDb.ts`, sem Dexie) confirmar que ele existe;
   - não importar `./features/offline/sync` nem `./features/offline/cache` de forma estática;
   - manter `setCleanupBarrier(() => sessionCache.settled())`;
   - `sessionCache.ts`, `cleanupBarrier.ts` e `rawDb.ts` não importam Dexie e podem ficar estáticos.
4. **Conferir:**
   - `npx vite build`, e depois que o chunk de entrada não contém `dexie`
     (`grep -l dexie dist/assets/index-*.js` não acha nada);
   - Vitest de `src/features/auth` e `src/features/offline`;
   - E2E de sessão vencida (#36) e do portal.

O ensaio #31 já tem essa combinação, para comparar com `git diff origin/perf/dexie-sob-demanda origin/integracao/ensaio-mvp
-- src/features/auth/session.ts src/features/offline/boot.ts src/main.ts`. A combinação lá foi feita com o #36 145eaf8;
para o 534cf35, siga os passos acima.

## 3ª rodada do ensaio (verde)
- Run 48786248515, HEAD `a5b8ec5`: `database`, `frontend` (396 testes Vitest), `e2e` (52 E2E, Lighthouse e CSP
  do #45) verdes.
- Entraram nesta rodada:
  - #27 919fd2a, #36 534cf35, #42 f301775, #43 3db8ca4;
  - #44 ca9de5d, #45 cfe1692;
  - #39 904c7ba, que inclui a correção do A5 (677951f).
- Houve conflito só no #36 (`session.ts` e `main.ts`), resolvido conforme o passo a passo acima.
- Ajuste de integração: o aviso "Carregando…" passou a usar uma classe em vez de `style` inline. A correção já está na
  origem, no #32 d4159b0, com o CI verde.

| Medida (build de produção, 4G lento + CPU 4x) | Mediana |
|---|---|
| Abrir a EAP até o botão "Foto" habilitado | 7,31 s (era 7,21 s antes do registro adiado do SW: sem ganho) |
| Lighthouse do modo campo: lista de serviços / foto / RDO | 82 / 92 / 93 (acessibilidade 100) |
| Lighthouse do portal: lista de obras | 90, LCP 2,92 s (acessibilidade 100) |
| OFFLINE-02 (cópia do aparelho) | servidor inalcançável: EAP 30 ms, RDO 78 ms; sem rede: EAP 36 ms, RDO 31 ms |

## Decisões que o usuário precisa tomar
- **ADR-0016 (PWA):** aceitar ou pedir mudanças. Isso libera o #39.
- **ADR-0015 (e-mail transacional):** aceitar.
- **Perguntas ao Renan e ao RT:** R18 a R30 em `perguntas-pendentes.md`. Nenhuma bloqueia merge.
- **Perguntas ao advogado:** A1 a A19. Bloqueiam a abertura ao público, não o merge.
