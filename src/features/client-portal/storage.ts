// Acesso a arquivos do portal do cliente via interface StorageProvider (AGENTS.md §6, ADR-0004).
// Fotos: exclusivamente variantes "thumb" (listas) e "display" (detalhe/download, sem EXIF/GPS) via URL assinada curta.
// Documentos: PDF publicado via Edge Function project-pdf com { attachmentId, download: true }.
import { supabase } from '@/services/supabase'
import { config } from '@/shared/config'

export type PortalPhotoVariant = 'thumb' | 'display'

export interface PortalStorageProvider {
  getPhotoSignedUrl(attachmentId: string, variant: PortalPhotoVariant, options?: { download?: boolean; forceRefresh?: boolean }): Promise<string>
  downloadDocumentPdf(attachmentId: string): Promise<Blob>
}

const SIGNED_PREFIX = '/storage/v1/object/sign/org-files/'
// A URL assinada emitida pela Edge Function vale 5 min; renovamos após 4 min para evitar imagem expirada.
const URL_TTL_MS = 4 * 60_000

const urlCache = new Map<string, { href: string; at: number }>()
// Capas pedidas junto com os dados da obra (PERF-03); uma miniatura que chega antes espera por elas.
const pendingCovers = new Set<Promise<void>>()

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
  urlCache.clear()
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
  const task = supabase.functions.invoke<{ covers?: { attachmentId: string; path: string }[] }>('project-photo', {
    body: projectId ? { covers: true, projectId } : { covers: true },
  }).then(({ data, error }) => {
    if (error) return
    const at = Date.now()
    for (const cover of data?.covers ?? []) {
      const href = signedHref(cover.path)
      if (href) urlCache.set(cacheKey(cover.attachmentId, 'thumb', false), { href, at })
    }
  }).catch(() => undefined).finally(() => { pendingCovers.delete(task) })
  pendingCovers.add(task)
  return task
}

export const portalStorage: PortalStorageProvider = {
  async getPhotoSignedUrl(attachmentId, variant, options = {}) {
    const download = options.download === true
    const key = cacheKey(attachmentId, variant, download)
    if (!options.forceRefresh) {
      if (variant === 'thumb' && !download && !urlCache.has(key) && pendingCovers.size) {
        await Promise.all(pendingCovers)
      }
      const cached = urlCache.get(key)
      if (cached && Date.now() - cached.at < URL_TTL_MS) return cached.href
    }
    const { data, error } = await supabase.functions.invoke<{ path: string }>('project-photo', {
      body: { attachmentId, variant, download },
    })
    if (error) throw await extractFunctionError(error)
    const href = signedHref(data?.path)
    if (!href) throw new Error('Link da foto indisponível.')
    urlCache.set(key, { href, at: Date.now() })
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
