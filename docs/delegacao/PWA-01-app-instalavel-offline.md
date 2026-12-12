# PWA-01 — App instalável que abre sem rede

**Decisão:** ADR-0016 (Proposto, aguarda aceite). Não implementar antes do aceite.
**Dependências:** de preferência depois do #36 e do #32. Se o #32 ainda estiver aberto, este módulo não depende dele, mas o E2E de chunk sob demanda só faz sentido com ele.
**Escopo:** só frontend e build. Sem migração e sem tabela.

## Entregas
1. `vite-plugin-pwa` (generateSW, `registerType: 'prompt'`, `injectRegister: false`) no `vite.config.ts`, com:
   - `workbox.globPatterns` para `**/*.{js,css,html,svg,png,woff2}`;
   - `navigateFallback: 'index.html'` e `navigateFallbackDenylist: [/^\/auth\/callback/]`;
   - `cleanupOutdatedCaches: true`;
   - **sem** `runtimeCaching`;
   - `devOptions.enabled: false`.
2. Manifest gerado pelo plugin:
   - nome de `APP_NAME` (variável de build, nunca fixa);
   - `display: standalone`, `lang: 'pt-BR'`, `start_url`/`scope` `/`;
   - ícones provisórios neutros (192, 512 e 512 maskable) em `public/` e `apple-touch-icon` e `theme-color` no `index.html`.
3. `src/app/pwa.ts`, com regra testável fora do componente:
   - registra via `virtual:pwa-register` só em produção;
   - expõe `needRefresh` e `update()`;
   - checa atualização ao abrir e em `visibilitychange`;
   - trata `vite:preloadError` com um único reload por sessão (marca em `sessionStorage`).
4. `src/app/UpdateBanner.vue`, uma faixa acessível (`role="status"`, foco no botão) com o texto "Nova versão disponível" e o botão "Atualizar". Se houver itens na fila, mostra antes a confirmação "Há N itens ainda não enviados. Eles continuam guardados neste aparelho. Atualizar agora?". Se a contagem falhar, mostra o texto genérico (ver revisão do #32).
5. Ajustes:
   - `package.json`;
   - nota no ADR-0003 de que o `persist()` vale também para o app instalado;
   - guia do piloto (#37): passo "Instalar na tela inicial" com o texto real do navegador.
6. Playwright: projeto ou config que rode contra `vite build && vite preview` (o service worker não existe no `vite dev`).

## Critérios de aceite

**A1. Instalável**
- **Dado** o build de produção servido em HTTPS ou `localhost`
- **Quando** o navegador carrega `/`
- **Então** `manifest.webmanifest` é servido com `name` igual a `APP_NAME`, `display: standalone` e ícones 192 e 512 (um maskable), e o service worker fica `activated` com escopo `/`.

**A2. Abre sem rede depois do primeiro acesso**
- **Dado** uma pessoa da equipe que já abriu o app logada uma vez e tem itens na fila
- **Quando** ela fecha a aba, fica sem rede e abre `/` ou `/org/:orgId/obras/:projectId/eap` de novo
- **Então** o app abre, a tela de campo mostra o cache de leitura e o indicador de pendentes mostra a mesma contagem de antes.

**A3. Chunk sob demanda offline**
- **Dado** o service worker ativo e nenhuma rota de RDO visitada
- **Quando** a pessoa fica sem rede e navega para o RDO
- **Então** a rota carrega (o chunk vem do precache), e o "Sair" offline mostra a contagem de pendentes e limpa o cache de leitura.

**A4. API e URLs assinadas fora do cache**
- **Dado** uma sessão com leitura de obra e foto (URL assinada)
- **Quando** o teste lista `caches.keys()` e as entradas de cada cache
- **Então** nenhuma URL é do domínio do Supabase nem contém `token=`, `/storage/v1/` ou `/rest/v1/`.

**A5. Nova versão sob controle da pessoa**
- **Dado** o app aberto na versão N e um build N+1 publicado
- **Quando** o app volta ao primeiro plano
- **Então** aparece "Nova versão disponível" e a versão N continua em uso, com chunks da N servidos pelo precache, sem 404.
- **E quando** a pessoa toca "Atualizar" sem itens na fila
- **Então** a página recarrega na N+1 e as caches da N são removidas.

**A6. Atualizar com pendências**
- **Dado** 2 itens não enviados
- **Quando** a pessoa toca "Atualizar"
- **Então** aparece a confirmação com "2 itens". Ao cancelar, nada muda; ao confirmar, atualiza e a fila continua com 2 itens.

**A7. Chunk velho sem service worker**
- **Dado** uma aba aberta antes do deploy e um chunk que não existe mais no servidor
- **Quando** a navegação dispara `vite:preloadError`
- **Então** a página recarrega uma única vez. Se o erro se repetir, mostra a mensagem de erro, sem laço.

**A8. Portal não guarda dados**
- **Dado** um cliente que usou o portal
- **Quando** o teste inspeciona IndexedDB e Cache Storage
- **Então** não existe o banco `obra360-offline`, e o Cache Storage tem só entradas do precache (código), nenhuma de API ou de imagem.

**A9. Login por link**
- **Dado** o service worker ativo
- **Quando** a pessoa abre o link mágico (`/auth/callback`)
- **Então** a navegação vai à rede (fora do `navigateFallback`) e o login conclui.

## E2E (Playwright, Chromium móvel, contra `vite preview`)
- `e2e/pwa-instalavel.spec.ts`: A1 e A4 (`page.evaluate` em `navigator.serviceWorker.ready`, `caches`).
- `e2e/pwa-offline.spec.ts`: A2 (primeiro acesso logado, `context.setOffline(true)`, nova página no mesmo contexto) e A3.
- `e2e/pwa-atualizacao.spec.ts`: A5 e A6. Gerar o "build N+1" mudando um define de versão e servindo o novo `dist` no mesmo origin; usar `registration.update()`.
- `e2e/portal.spec.ts` (já existe): acrescentar A8.
- Vitest: `src/app/pwa.spec.ts` (reload único em `vite:preloadError`; `update()` pergunta só quando a contagem é maior que 0; texto genérico quando a contagem falha).

## Fora do escopo
Push notifications, Background Sync, `runtimeCaching` de qualquer tipo, cache de fotos, ícones definitivos da marca e tela de instruções de instalação dentro do app.

## Revisão
Antes do PR:
- `revisor-lgpd-seguranca` (Cache Storage, URLs assinadas, portal);
- revisão cruzada (G-03).
Definição de pronto: lint, typecheck, Vitest e E2E verdes no CI.
