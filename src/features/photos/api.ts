// Fotos de serviço: leitura pelo banco (RLS) e arquivos só pela Edge Function project-photo (StorageProvider).
import { supabase } from '@/services/supabase'
import { db } from '@/features/offline/db'
import { config } from '@/shared/config'

export type PhotoVariant = 'display' | 'thumb' | 'original'
export type ServicePhoto = {
  id: string; captured_at: string | null; uploaded_at: string | null; author_id: string; description: string | null
  location_text: string | null; is_hidden_work: boolean; visible_to_client: boolean; width: number | null
  height: number | null; has_original: boolean
}

/** Erro HTTP da função, no formato que a fila sabe classificar (status + mensagem do servidor). */
export async function functionError(error: unknown, failure = 'Falha no envio'): Promise<unknown> {
  const context = (error as { context?: unknown })?.context
  if (context instanceof Response) {
    const body = await context.json().catch(() => null) as { message?: string } | null
    return { status: context.status, message: body?.message ?? `${failure} (${context.status}).` }
  }
  return error
}

export interface PhotoStorageProvider {
  put(input: { orgId: string; projectId: string; attachmentId: string; userId: string; form: FormData; signal?: AbortSignal }): Promise<void>
  getSignedUrl(attachmentId: string, variant: PhotoVariant, download?: boolean): Promise<string>
}

export const photoStorage: PhotoStorageProvider = {
  async put({ orgId, projectId, attachmentId, userId, form, signal }) {
    // A foto sai com a sessão de quem a tirou: troca de usuário no meio do envio vira "entre de novo" e a fila fica.
    const { data: { session } } = await supabase.auth.getSession()
    if (session?.user.id !== userId) throw { status: 401, message: 'Entre novamente para enviar as fotos pendentes.' }
    const { error } = await supabase.functions.invoke('project-photo', {
      body: form, headers: { 'X-Org-Id': orgId, 'X-Project-Id': projectId, 'X-Attachment-Id': attachmentId }, signal,
    })
    if (error) throw await functionError(error)
  },
  async getSignedUrl(attachmentId, variant, download = false) {
    const { data, error } = await supabase.functions.invoke<{ path: string }>('project-photo', {
      body: { attachmentId, variant, download },
    })
    if (error) throw await functionError(error, 'Não foi possível abrir a foto')
    const prefix = '/storage/v1/object/sign/org-files/'
    const url = new URL(data?.path ?? '', config.supabaseUrl)
    if (!data?.path?.startsWith(prefix) || !url.pathname.startsWith(prefix)) throw new Error('Link da foto inválido.')
    return url.href
  },
}

export async function listServicePhotos(nodeId: string): Promise<ServicePhoto[]> {
  const { data, error } = await supabase.rpc('list_service_photos', { p_node: nodeId })
  if (error) throw error
  return data as ServicePhoto[]
}

/** Serviço marcado como oculto na EAP. Sem rede devolve null: a tela mantém o que a pessoa marcou. */
/** Serviço oculto na EAP. Sem rede, vale a marcação da cópia da EAP guardada no aparelho (a da tela da EAP). */
export async function getNodeHiddenWork(nodeId: string, copy?: { userId: string | null; orgId: string; projectId: string }): Promise<boolean | null> {
  const { data, error } = await supabase.from('wbs_nodes').select('is_hidden_work').eq('id', nodeId).retry(false).maybeSingle()
  if (!error) return data ? data.is_hidden_work : null
  if (!copy?.userId) return null
  const hit = await db.cache.get(`${copy.userId}:wbs-tree:${copy.orgId}:${copy.projectId}`).catch(() => undefined)
  if (hit?.user_id !== copy.userId) return null
  const node = (hit.value as { list?: { id: string; is_hidden_work: boolean }[] } | null)?.list?.find((n) => n.id === nodeId)
  return node ? node.is_hidden_work : null
}

/** Relatórios publicados ao cliente que trazem a foto: ocultá-la não a tira deles. */
export async function listPublishedReportsWithPhoto(attachmentId: string) {
  const { data, error } = await supabase.rpc('published_reports_with_photo', { p_attachment: attachmentId })
  if (error) throw error
  return data ?? []
}

export async function setPhotoVisibility(attachmentId: string, visible: boolean): Promise<void> {
  const { error } = await supabase.rpc('set_photo_visibility', { p_attachment: attachmentId, p_visible: visible })
  if (error) throw error
}
