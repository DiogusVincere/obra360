import { classifyFailure } from '@/features/offline/errors'

/** Prazo de leitura das telas do portal: passou disso, a tela mostra o erro com "Tentar novamente" em vez de ficar carregando. */
export const PORTAL_LOAD_TIMEOUT_MS = 15_000

/** Corta a espera de uma leitura; o erro de prazo conta como falta de conexão. */
export function withTimeout<T>(pending: Promise<T>, ms = PORTAL_LOAD_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const cut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(Object.assign(new Error('timeout'), { name: 'TimeoutError' })), ms)
  })
  return Promise.race([pending, cut]).finally(() => clearTimeout(timer))
}

/** Texto do erro de leitura: diz o que houve (sem conexão, sessão, sem acesso ou inesperado) e o que fazer. */
export function portalLoadError(err: unknown, what: string): string {
  const e = (err && typeof err === 'object' ? err : {}) as { code?: unknown; status?: unknown }
  const kind = classifyFailure(err)
  const head = `Não foi possível carregar ${what}.`
  if (kind === 'session') return `${head} Sua sessão terminou: entre de novo.`
  if (kind === 'network') return `${head} Sem conexão com o servidor: confira a internet e toque em "Tentar novamente".`
  if (e.code === '42501' || e.status === 403) return `${head} Você não tem acesso a esta informação. Fale com o responsável pela obra.`
  return `${head} Algo inesperado aconteceu: toque em "Tentar novamente" e, se continuar, avise o responsável pela obra.`
}
