// Acesso a arquivos do portal do cliente via interface StorageProvider (AGENTS.md §6, ADR-0004).
// Fotos: exclusivamente variantes "thumb" (listas) e "display" (detalhe/download, sem EXIF/GPS) via URL assinada curta.
// Documentos: PDF publicado via Edge Function project-pdf com { attachmentId, download: true }.
import { supabase } from '@/services/supabase'
import { config } from '@/shared/config'

export type PortalPhotoVariant = 'thumb' | 'display'

export interface PortalStorageProvider {
  getPhotoSignedUrl(attachmentId: string, variant: PortalPhotoVariant, options?: { download?: boolean; forceRefresh?: boolean; coverScope?: string }): Promise<string>
  downloadDocumentPdf(attachmentId: string): Promise<Blob>
}

const SIGNED_PREFIX = '/storage/v1/object/sign/org-files/'
// A URL assinada emitida pela Edge Function vale 5 min; renovamos após 4 min para evitar imagem expirada.
const URL_TTL_MS = 4 * 60_000

const urlCache = new Map<string, { href: string; at: number }>()
// Capas pedidas junto com os dados da obra (PERF-03), por escopo: COVER_LIST ou o id da obra. Só a miniatura de capa
// do mesmo escopo espera por elas; a galeria e as outras obras não.
export const COVER_LIST = 'lista'
type CoverRequest = { at: number; done: boolean; task: Promise<void> }
const coverRequests = new Map<string, CoverRequest>()
// Muda a cada limpeza (Sair): resposta que chega depois não regrava URL da sessão anterior.
let mediaEpoch = 0

/** Conta a partir do pedido, não da resposta: a validade da URL corre desde a assinatura no servidor. */
const isFresh = (at: number) => Date.now() - at < URL_TTL_MS

async function extractFunctionError(error: unknown): Promise<Error> {
  const ctx = (error as { context?: unknown })?.context
  if (ctx instanceof Response) {
    const body = (await ctx.json().catch(() => null)) as { message?: string } | null
    if (body?.message) return new Error(body.message)
    return new Error(`Não foi possível abrir o arquivo (${ctx.status}).`)
  }
  if (error instanceof Error) return error
  return new Error('Não foi possível abrir o arquivo agora.')
}

function cacheKey(attachmentId: string, variant: PortalPhotoVariant, download: boolean): string {
  return `${attachmentId}:${variant}:${download ? 'dl' : 'view'}`
}

export function clearPortalMediaCache(): void {
  mediaEpoch++
  urlCache.clear()
  coverRequests.clear()
}

function signedHref(path: unknown): string | null {
  if (typeof path !== 'string' || !path.startsWith(SIGNED_PREFIX)) return null
  const resolved = new URL(path, config.supabaseUrl)
  return resolved.pathname.startsWith(SIGNED_PREFIX) ? resolved.href : null
}

/**
 * Pede as URLs assinadas das capas (miniatura) em paralelo com os dados da obra, para a foto do LCP não esperar a
 * resposta da obra. Sem projectId: capas da lista de obras. Falha aqui não quebra nada: a miniatura pede sozinha.
 */
export function prefetchPortalCovers(projectId?: string): Promise<void> {
  const scope = projectId ?? COVER_LIST
  // Mesmo pedido feito há pouco ou em andamento; ou a lista já trouxe as capas (a que faltar a miniatura pede sozinha).
  const own = coverRequests.get(scope)
  if (own && isFresh(own.at)) return own.task
  const list = coverRequests.get(COVER_LIST)
  if (list?.done && isFresh(list.at)) return list.task

  const epoch = mediaEpoch
  const request: CoverRequest = { at: Date.now(), done: false, task: Promise.resolve() }
  const forget = () => { if (coverRequests.get(scope) === request) coverRequests.delete(scope) }
  request.task = supabase.functions.invoke<{ covers?: { attachmentId: string; path: string }[] }>('project-photo', {
    body: projectId ? { covers: true, projectId } : { covers: true },
  }).then(({ data, error }) => {
    if (epoch !== mediaEpoch) return
    if (error) return forget()
    for (const cover of data?.covers ?? []) {
      const href = signedHref(cover.path)
      if (href) urlCache.set(cacheKey(cover.attachmentId, 'thumb', false), { href, at: request.at })
    }
    request.done = true
  }).catch(forget)
  coverRequests.set(scope, request)
  return request.task
}

export const portalStorage: PortalStorageProvider = {
  async getPhotoSignedUrl(attachmentId, variant, options = {}) {
    const download = options.download === true
    const key = cacheKey(attachmentId, variant, download)
    if (!options.forceRefresh) {
      const usable = () => { const hit = urlCache.get(key); return hit && isFresh(hit.at) ? hit.href : null }
      const ready = usable()
      if (ready) return ready
      if (options.coverScope) {
        await coverRequests.get(options.coverScope)?.task
        const cover = usable()
        if (cover) return cover
      }
    }
    const epoch = mediaEpoch
    const at = Date.now()
    const { data, error } = await supabase.functions.invoke<{ path: string }>('project-photo', {
      body: { attachmentId, variant, download },
    })
    if (error) throw await extractFunctionError(error)
    const href = signedHref(data?.path)
    if (!href) throw new Error('Link da foto indisponível.')
    if (epoch === mediaEpoch) urlCache.set(key, { href, at })
    return href
  },

  async downloadDocumentPdf(attachmentId) {
    const { data, error } = await supabase.functions.invoke<Blob>('project-pdf', {
      body: { attachmentId, download: true },
    })
    if (error) throw await extractFunctionError(error)
    if (!(data instanceof Blob) || data.size === 0) {
      throw new Error('Documento indisponível para download.')
    }
    return data
  },
}

/** Gera nome seguro para download de PDF no navegador. */
export function safePdfFilename(title: string, version: number): string {
  const slug = title
    // Ordinais (nº, 1ª) não se decompõem em NFD.
    .replace(/º/g, 'o').replace(/ª/g, 'a')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
  return `${slug || 'documento'}-v${version}.pdf`
}
