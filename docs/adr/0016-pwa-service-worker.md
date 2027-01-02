# ADR-0016 — PWA: manifest, service worker e atualização de versão

**Status:** Aceito em 12/12/2026 · **Data:** 10/12/2026 · **Texto alinhado ao código do #39 em:** 12/12/2026

## Contexto

### O que já foi prometido [FATO]
- Prompt mestre §2 (linha 121): aplicação "instalável como PWA, com operação offline no canteiro". §35.1: "PWA com Service Worker (ex.: Workbox)". §37: `app/` concentra o bootstrap e a PWA.
- ADR-0003: o modo campo funciona sem sinal, com cache de leitura e fila (Dexie). `navigator.storage.persist()` é pedido "na instalação". Os gatilhos de envio são abrir ou retomar o app e o evento `online`, sem Background Sync.
- ADR-0007, item 5: `public/_headers` com `no-cache, must-revalidate` para `/sw.js`, `/registerSW.js`, `/manifest.webmanifest` e `/index.html`, e `immutable` para `/assets/*`. O ADR já supõe um service worker gerado.
- Riscos R11 e R12 (planejamento 01): PWA instalada reduz a perda da fila por limpeza do navegador. O iOS limita o service worker; a mitigação é sincronizar ao abrir.
- Plano de testes 06, §4.1: "Offline: criar progresso, 20 fotos, rascunho de RDO e FVS → fechar aba → **reabrir** → fila intacta".

### O que existe hoje (origin/main, 10/12/2026) [FATO]
- Não há `vite-plugin-pwa`, Workbox, `sw.js`, `manifest.webmanifest`, ícones, `public/`, `_headers` nem `wrangler.jsonc`. O `vite.config.ts` tem só `vue()`.
- `index.html` não tem `<link rel="manifest">`, `theme-color` nem `apple-touch-icon`. O app **não é instalável**: o navegador não oferece "Instalar" ou "Adicionar à tela inicial" como app.
- **Abrir sem rede depois do primeiro acesso:** nada intercepta a navegação. O navegador tenta buscar `index.html` (que deve ir com `no-cache`, ADR-0007) e mostra a página de erro de rede, então o app não abre. A fila e o cache em IndexedDB continuam no aparelho, mas só ficam acessíveis quando houver sinal. Com a aba ainda aberta, o app segue funcionando offline, exceto ao carregar um chunk de rota que nunca foi baixado.
- O E2E offline atual usa `context.setOffline(true)` com a página já carregada. Por isso não cobre "reabrir sem rede" (06 §4.1 está coberto só em parte).
- Ligação com o #32 (Dexie sob demanda): sem precache, o `import()` dinâmico falha sem rede ou depois de um deploy que removeu o chunk antigo. Esse é o bloqueante da revisão do #32: a limpeza do cache no "Sair" falha em silêncio.

### Restrições
- O portal do cliente (`/portal/*`) roda na mesma SPA e na mesma origem que a equipe. O cliente não usa offline, e o portal não pode guardar dados no aparelho (só o código do app).
- Respostas da API (Supabase, outro domínio) e URLs assinadas de storage nunca entram em cache do service worker. Os dados de leitura offline já têm dono: o Dexie (ADR-0003), com retenção e limpeza por usuário.
- Desenvolvedor solo: a solução precisa de pouca manutenção e de testes automatizados no CI.

## Decisão

Adotar **`vite-plugin-pwa` em modo `generateSW`** (Workbox), com `registerType: 'prompt'`.

1. **Precache do app shell, com o portal.** Entram `index.html` e os JS, CSS, fontes e imagens do build (rotas da equipe
   e do portal do cliente, Dexie, ícones). O portal não funciona offline, mas precisa estar no precache: sem isso, o
   `index.html` antigo pede chunks do portal que o servidor novo não tem, e o portal quebra depois de cada deploy até a
   pessoa tocar em "Atualizar" [FATO: E2E com dois builds, 12/12/2026]. O custo é de 53,7 KB (21,6 KB com gzip), cerca de
   5% do precache. O manifesto de precache é gerado no build com hash de conteúdo. Tamanho máximo
   por arquivo: o padrão do Workbox, com teto revisto se algum chunk passar dele.
2. **Navegação.** `navigateFallback: 'index.html'` para rotas da SPA: o app da equipe abre sem rede depois do primeiro
   acesso. Vão sempre à rede, por `navigateFallbackDenylist`:
   - `/auth/callback`, porque a troca do código de login precisa do servidor;
   - `/convite/*`, para o endereço com o token do convite não passar pelo fallback;
   - `/storage/*`, `/functions/*`, `/rest/*` e `/auth/v1/*`, para o service worker nunca responder `index.html` no lugar da
     API, se um dia ela for servida na mesma origem.
3. **Sem `runtimeCaching`.** Nenhuma rota de outra origem é interceptada; o Supabase (REST, Auth, Storage e URLs assinadas) passa direto para a rede e para o cache HTTP normal do navegador. Teste de regressão: nenhuma chave do Cache Storage contém o domínio do Supabase nem `token=`.
4. **Nova versão.** `registerType: 'prompt'`, sem `skipWaiting` automático. Ao detectar uma versão nova, o app mostra a faixa "Nova versão disponível — Atualizar". O botão:
   - avisa e pede confirmação se houver itens não enviados. A fila não se perde, mas uma troca no meio de um envio é evitada;
   - chama `updateSW(true)`, que faz `skipWaiting` e recarrega.
   Com a atualização pedida em uma aba, as outras também recarregam, exceto a que tem edição não salva registrada: ela mostra
   um aviso e espera a pessoa salvar. O mesmo vale para link que só existe na memória da aba (relatório
   recebido, convite e link de relatório recém-gerados), com a orientação de reabrir ou copiar, e para a foto em preparo, até ficar
   gravada no aparelho. Registram edição não salva: RDO (rascunho e adendo), FVS e não conformidades, modelos de
   FVS, avisos ao cliente, EAP (item, lançamento e modelos), local e descrição da foto, e-mail da entrada, cadastros (empresa, perfil, convite, cliente,
   obra, documento, responsabilidade técnica) e painel da plataforma. Escolha solta, filtro e arquivo selecionado não contam.
   O mesmo registro faz o app perguntar antes de trocar de tela, e o navegador antes de recarregar ou fechar a página
   (`src/app/unsavedGuard.ts`), exceto no Sair, na troca de conta e na sessão vencida, em que o RDO guarda o rascunho.
   Da confirmação até a página sair, a tela fica inerte, porque o que fosse digitado nesse intervalo se perderia. Se a recarga
   não acontecer em 10 s, a tela volta ao normal e a confirmação de descarte deixa de valer. No portal, o aviso não mostra
   quantos itens há na fila, mesmo com a sessão da equipe no aparelho. O aviso fica fora da entrada do app, pelo limite de
   tamanho do portal, e baixa junto com o registro do service worker: depois da troca de versão, o arquivo antigo não existe.
   **Esquema do IndexedDB:** uma versão que mude o esquema precisa tratar duas abas abertas, porque o Dexie fecha a conexão
   da aba antiga quando a nova abre o banco. Nada foi implementado para isso.
   Tela nova com texto digitado usa `trackUnsavedForm` ou `trackUnsavedEdits` (`src/shared/lib/unsavedEdits.ts`).
   O próprio service worker novo, em `activate`, remove as caches antigas (`cleanupOutdatedCaches`). A checagem de versão roda ao abrir, ao voltar ao app (`visibilitychange`), no mesmo gatilho do ADR-0003, e de hora em hora com a tela aberta.
   **Versão que quebra na abertura:** o aviso não chega a aparecer, e recarregar reabriria a versão guardada. Por isso o
   "Tentar de novo" da tela de falha (`public/boot-guard.js`) procura a versão nova, ativa-a e só então recarrega.
5. **Registro adiado na primeira instalação.** Sem service worker no controle da página, o registro espera o evento `load`,
   mais 5 s e um momento ocioso (no máximo outros 5 s). O precache disputava a rede lenta com a primeira tela e atrasava o
   botão de foto. Com o service worker já instalado, o registro é imediato, para o aviso de versão nova aparecer logo. A
   consequência é que fechar o app antes desse prazo, no primeiro acesso, deixa a instalação para o acesso seguinte.
   **Cabeçalhos:** a cópia do `index.html` no precache leva a CSP junto. A revisão dela inclui o hash do `public/_headers`, então
   um deploy que muda só os cabeçalhos também aparece como versão nova.
   **Desligamento:** voltar para uma versão sem PWA exige publicar `scripts/sw-desligamento.js` como `/sw.js` (roteiro, seção 7).
6. **Chunk velho.** Enquanto a pessoa não atualiza, o service worker antigo serve o `index.html` e os chunks antigos
   de forma consistente, porque estão todos no precache. Para os casos residuais (aba aberta antes da instalação, navegador
   sem service worker), vale o tratamento de
   `src/app/loadFailure.ts` (#48): com uma tela aberta, ela fica como está e um aviso oferece recarregar; na primeira tela
   da abertura, há uma recarga por sessão e depois a tela de falha. O evento `vite:preloadError` não é usado, porque
   dispara também em código opcional que já tem plano B. A tela de falha funciona sem rede: `boot-guard.js` e
   `boot-guard.css` estão no precache.
7. **Portal do cliente.** O service worker vale para a origem toda e guarda só código do app. O portal não registra dados em
   Cache Storage nem em IndexedDB: a fila offline só inicia na primeira rota da equipe. O E2E do portal confere que não há
   banco `obra360-offline` e que o Cache Storage não tem API, URL assinada nem foto.
8. **Manifest.**
   - `name` e `short_name` vêm de `APP_NAME` em build, nunca de texto fixo;
   - `display: standalone`, `start_url: '/'`, `scope: '/'`, `lang: 'pt-BR'`, `theme_color` e `background_color` do tema;
   - ícones 192, 512 e 512 *maskable*, mais `apple-touch-icon`, todos provisórios e neutros até a marca (risco de marca, §3).
9. **Persistência.** `navigator.storage.persist()` continua sendo pedido na abertura (ADR-0003). Com o app instalado, a chance de concessão aumenta [HIPÓTESE: varia por navegador].
10. **Cabeçalhos.** Os do ADR-0007 já cobrem o caso: `sw.js`, `registerSW.js`, `manifest.webmanifest` e `index.html` com `no-cache`. A CSP do #45, já na main, tem `worker-src 'self'` e `manifest-src 'self'`.

## Alternativas

| Opção | Prós | Contras |
|---|---|---|
| **vite-plugin-pwa `generateSW` (escolhida)** | Configuração declarativa; manifesto de precache, limpeza e `registerSW` prontos; versão 2.0.0 aceita Vite 8 [FATO: `npm view`, 10/12/2026, conferir na data]. | Menos controle fino; mais uma dependência de build. |
| vite-plugin-pwa `injectManifest` | Service worker próprio em TS com o precache injetado; permite lógica extra (ex.: mensagem de pendências ao service worker). | Mais código e testes. Hoje não há lógica extra a pôr no service worker, porque a sincronização roda na página (sem Background Sync, R12). Migração simples se surgir a necessidade. |
| Service worker manual, sem plugin | Zero dependência. | É preciso gerar a lista de precache com hash, versionar, limpar caches antigas e tratar a atualização à mão, com o maior risco de servir chunk velho ou `index.html` misturado. Inviável para dev solo. |
| Portal fora do precache, com `/portal` sempre à rede | Precache cerca de 5% menor; o cliente que abre `/portal` direto já recebe a versão nova. | Entrar pela raiz (como abre o app instalado) ou trocar de tela com o portal aberto ainda falha depois de um deploy [FATO: mesmo E2E]. Exigiria também mudar a navegação interna. |
| Continuar sem service worker | Nada a manter. | Viola o prompt mestre e o plano de testes 06 §4.1, porque o app não abre sem sinal. Deixa aberto o bloqueante do #32 e não é instalável, o que agrava R11. |
| `registerType: 'autoUpdate'` | Atualiza sozinho. | Troca o código no meio do uso em campo (formulário aberto, envio em andamento) e aumenta o risco de chunk 404 na aba aberta. |

## Consequências
- (+) O app abre sem sinal depois do primeiro acesso e pode ser instalado na tela inicial; fecha 06 §4.1 de ponta a ponta.
- (+) Chunks sob demanda (Dexie, rotas) ficam disponíveis offline, o que remove a causa raiz do bloqueante do #32 nos aparelhos com service worker ativo.
- (+) A versão em uso fica previsível: muda só quando a pessoa toca "Atualizar".
- (−) Uma correção urgente só chega quando a pessoa atualiza. Mitigação: a faixa é persistente e, se necessário no futuro, uma versão mínima pode ser checada contra o servidor. Fica fora do MVP.
- (−) Depurar com service worker ativo exige cuidado (desativado em `vite dev`, ativo em `vite preview` e no E2E).
- (−) iOS: o Safari pode descartar o service worker e o armazenamento de um site não instalado após dias sem uso [HIPÓTESE, conferir na data]. A orientação do piloto (guia #37) é instalar na tela inicial.

- (−) **Versão antiga em uso por um tempo.** A equipe e o cliente ficam na versão antiga até tocar em "Atualizar", e o app não
  força a troca. Por isso, mudança de banco, RPC ou Edge Function precisa continuar compatível com a versão anterior do app
  por **30 dias** [FATO: decisão do usuário, 12/12/2026]: primeiro acrescentar o novo, e só depois desse prazo, em outra
  entrega, remover o antigo. O prazo conta da publicação da versão do app que deixa de usar a parte
  antiga do banco [FATO: decisão do usuário, 12/12/2026]. Quem passar desse prazo sem tocar em "Atualizar" pode ver erro nas telas afetadas até atualizar.

## Custo
Zero de infraestrutura. Implementação estimada em 1 a 2 dias, com E2E (PR #39). Uma dependência de build a mais (`vite-plugin-pwa`).

## Pendências
- Ícones definitivos dependem da marca (`APP_NAME`).
- **Decisão provisória (10/12/2026, planejamento):** com envio em andamento ou itens na fila, o "Atualizar" só avisa e pede confirmação, sem bloquear. A fila fica no IndexedDB e é retomada depois da recarga. Revisar após o piloto.
