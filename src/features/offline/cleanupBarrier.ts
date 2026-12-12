// Limpezas do aparelho em andamento (cache de leitura): quem recarrega a aba espera por elas, com teto, para o reload
// não abortar a transação do IndexedDB no meio. Registrado em main.ts pelo vigia do cache.
let barrier: () => Promise<unknown> = async () => undefined

export function setCleanupBarrier(fn: () => Promise<unknown>) { barrier = fn }
export function cleanupBarrier() { return barrier() }
