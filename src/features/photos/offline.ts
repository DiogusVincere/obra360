// Fotos pela fila offline (US-15): a foto fica no aparelho (IndexedDB) até o servidor confirmar.
// O id da foto é o op_id da fila; reenviar a mesma foto confirma o registro existente (sem duplicar).
import { db } from '@/features/offline/db'
import { enqueue, registerHandler, submit, type SubmitResult } from '@/features/offline/sync'
import { uuidv7 } from '@/shared/lib/uuid'
import { photoStorage } from './api'
import type { PreparedPhoto } from './process'

export const PHOTO_OP = 'attachment.upload'

export type PhotoPayload = {
  nodeId: string
  capturedAt: string | null
  sha256Original: string
  description: string | null
  locationText: string | null
  hiddenWork: boolean
  visible: boolean
  latitude: number | null
  longitude: number | null
}

/**
 * O fetch não informa o avanço do envio, então o limite vem do tamanho: 1 min fixo mais 1 s a cada 20 KB (uns
 * 160 kbit/s, o mínimo tolerado), até 15 min. Foto comum: ~75 s; original de 15 MB em serviço oculto: ~14 min.
 */
export function photoTimeoutMs(bytes: number) {
  return Math.min(15 * 60_000, 60_000 + Math.ceil(bytes / 20_000) * 1000)
}

export function registerPhotoHandlers() {
  registerHandler(PHOTO_OP, async (payload, op, _isCurrent, signal) => {
    const p = payload as PhotoPayload
    const stored = await db.files.get(op.op_id)
    if (!stored?.files.display || !stored.files.thumb) throw new Error('A foto não está mais neste aparelho.')
    const form = new FormData()
    form.set('meta', JSON.stringify({ ...p, attachmentId: op.op_id, accuracy: null }))
    for (const variant of ['display', 'thumb', 'original'] as const) {
      const file = stored.files[variant]
      if (file && (variant !== 'original' || p.hiddenWork)) {
        form.set(variant, new Blob([file.bytes], { type: file.type }), variant)
      }
    }
    if (!op.project_id) throw new Error('Foto sem obra.')
    await photoStorage.put({ orgId: op.org_id, projectId: op.project_id, attachmentId: op.op_id, userId: op.user_id, form, signal })
  }, {
    ordered: false,
    timeoutMs: async (op) => photoTimeoutMs(Object.values((await db.files.get(op.op_id))?.files ?? {})
      .reduce((total, file) => total + (file?.bytes.byteLength ?? 0), 0)),
  })
}

export type PhotoInput = {
  orgId: string
  projectId: string
  nodeId: string
  nodeName: string
  photo: PreparedPhoto
  description?: string
  locationText?: string
  hiddenWork?: boolean
  visible?: boolean
  /** Identificador da foto gerado antes (ex.: para vincular ao RDO). Sem ele, um novo é gerado. */
  opId?: string
}

/**
 * Salva a foto no aparelho e tenta enviar. O original fica guardado só se for serviço oculto.
 * Recusada pelo servidor, ela continua na fila com o erro: pode ser a única prova do serviço oculto.
 */
/** `onSaved`: a foto já está no aparelho (antes do envio). */
export function submitPhoto(input: PhotoInput, onSaved?: () => void): Promise<SubmitResult> {
  const { photo } = input
  const hiddenWork = !!input.hiddenWork
  const payload: PhotoPayload = {
    nodeId: input.nodeId,
    capturedAt: photo.capturedAt,
    sha256Original: photo.sha256Original,
    description: input.description?.trim() || null,
    locationText: input.locationText?.trim() || null,
    hiddenWork,
    visible: !!input.visible,
    latitude: photo.latitude,
    longitude: photo.longitude,
  }
  const files = { display: photo.display, thumb: photo.thumb, ...(hiddenWork ? { original: photo.original } : {}) }
  return submit({
    op_id: input.opId ?? uuidv7(),
    type: PHOTO_OP,
    payload,
    org_id: input.orgId,
    project_id: input.projectId,
    target_id: input.nodeId,
    label: `Foto: ${input.nodeName}${hiddenWork ? ' (serviço oculto)' : ''}`,
  }, files, { keepRejected: true, save: async (...args) => {
    const op = await enqueue(...args)
    onSaved?.()
    return op
  } })
}

/** Miniatura de uma foto ainda no aparelho (para mostrar antes do envio). */
export async function localThumbUrl(opId: string): Promise<string | null> {
  const thumb = (await db.files.get(opId))?.files.thumb
  return thumb ? URL.createObjectURL(new Blob([thumb.bytes], { type: thumb.type })) : null
}
