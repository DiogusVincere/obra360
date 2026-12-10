import { supabase } from '@/services/supabase'
import { config } from '@/shared/config'

// Validade do link assinado criado pela função rdo-pdf (createSignedUrl com 300 s).
export const RDO_PDF_LINK_TTL_MS = 5 * 60_000

// Navegação isolada para os testes trocarem por espião.
export function openRdoPdfLink(url: string) {
  window.location.assign(url)
}

export interface RdoPdfStorageProvider {
  exportPeriod(input: { orgId: string; projectId: string; from: string; to: string }): Promise<{ url: string; sha256: string }>
}

export const rdoPdfStorage: RdoPdfStorageProvider = {
  async exportPeriod(input) {
    const { data, error } = await supabase.functions.invoke<{ id: string; path: string; sha256: string }>('rdo-pdf', { body: input })
    if (error) {
      if (error.context instanceof Response) {
        const result = await error.context.json().catch(() => null)
        if (typeof result?.message === 'string') throw new Error(result.message)
      }
      throw error
    }
    const prefix = `/storage/v1/object/sign/org-files/org/${input.orgId.toLowerCase()}/project/${input.projectId.toLowerCase()}/rdo/`
    if (!data || typeof data.path !== 'string' || !data.path.startsWith(prefix) || !/^[0-9a-f]{64}$/.test(data.sha256)) {
      throw new Error('Link do PDF inválido.')
    }
    const url = new URL(data.path, config.supabaseUrl)
    if (url.origin !== new URL(config.supabaseUrl).origin || url.pathname !== `${prefix}${data.id}/display`
      || !url.searchParams.get('token')) throw new Error('Link do PDF inválido.')
    return { url: url.href, sha256: data.sha256 }
  },
}
