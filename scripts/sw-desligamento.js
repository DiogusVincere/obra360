// Service worker de desligamento (ADR-0016). NÃO faz parte do build: só é publicado como /sw.js ao voltar para uma versão sem
// PWA (docs/implantacao/roteiro.md, seção 7). Sem ele, /sw.js dá 404 e o worker instalado segue servindo a versão ruim.
// Não responde a nenhuma requisição e apaga só o Cache Storage (código do app). Nunca tocar no IndexedDB: a fila de envios
// ainda não enviados fica lá.
self.addEventListener('install', () => { self.skipWaiting() })
self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).map((name) => caches.delete(name)))
    await self.registration.unregister()
  })())
})
