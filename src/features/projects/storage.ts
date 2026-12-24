import { supabase } from '@/services/supabase'
import { config } from '@/shared/config'
import type { Database } from '@/shared/types/database'

type Category = Database['public']['Enums']['document_category']

type Upload = {
  orgId: string
  projectId: string
  file: File
  notes: string
  requireInternal?: boolean
  /** Id do pedido: o mesmo enquanto o formulário não muda, para o reenvio devolver a versão já gravada. */
  requestId?: string
} & ({ documentId: string } | { title: string; category: Category; visible: boolean })

export interface StorageProvider {
  put(input: Upload): Promise<string>
  getSignedUrl(attachmentId: string): Promise<string>
}

async function invoke<T>(body: FormData | { attachmentId: string }, headers?: Record<string, string>) {
  const { data, error } = await supabase.functions.invoke<T>('project-pdf', { body, headers })
  if (error) {
    if (error.context instanceof Response) {
      const result = await error.context.json().catch(() => null)
      if (result?.message) throw new Error(result.message)
    }
    throw error
  }
  if (!data) throw new Error('Resposta de arquivo indisponível.')
  return data
}

export const documentStorage: StorageProvider = {
  async put(input) {
    if (input.file.size > 15 * 1024 * 1024) throw new Error('O PDF deve ter até 15 MB.')
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await input.file.arrayBuffer()))
    const { orgId, projectId, ...fields } = input
    const form = new FormData()
    for (const [key, value] of Object.entries(fields)) form.set(key, value instanceof File ? value : String(value))
    form.set('sha256', Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join(''))
    return (await invoke<{ versionId: string }>(form, { 'X-Org-Id': orgId, 'X-Project-Id': projectId })).versionId
  },
  async getSignedUrl(attachmentId) {
    const { path } = await invoke<{ path: string }>({ attachmentId })
    const prefix = '/storage/v1/object/sign/org-files/'
    if (typeof path !== 'string' || !path.startsWith(prefix)) throw new Error('Link do PDF inválido.')
    const url = new URL(path, config.supabaseUrl)
    if (!url.pathname.startsWith(prefix)) throw new Error('Link do PDF inválido.')
    return url.href
  },
}
