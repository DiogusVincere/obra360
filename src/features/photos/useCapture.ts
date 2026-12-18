// Captura: prepara a foto no aparelho e coloca na fila. Usado pelo botão da linha (3 toques) e pelo painel.
import { ref } from 'vue'
import { errorMessage } from '@/shared/lib/errors'
import { trackSaving } from '@/shared/lib/unsavedEdits'
import { uuidv7 } from '@/shared/lib/uuid'
import { preparePhoto } from './process'
import { submitPhoto, type PhotoInput } from './offline'

export type CaptureStatus = { kind: 'notice' | 'error'; text: string; photoId?: string }

export function useCapture() {
  const working = ref(false)
  async function capture(file: File | undefined, input: Omit<PhotoInput, 'photo'>): Promise<CaptureStatus | null> {
    if (!file) return null
    working.value = true
    const saved = trackSaving()
    try {
      const photo = await preparePhoto(file)
      const opId = uuidv7()
      const result = await submitPhoto({ ...input, photo, opId }, saved)
      return { kind: 'notice', photoId: opId, text: result === 'sent' ? 'Foto enviada.'
        : 'Foto salva no aparelho. Será enviada quando a internet voltar (com o app aberto).' }
    } catch (err) {
      return { kind: 'error', text: errorMessage(err) }
    } finally {
      saved()
      working.value = false
    }
  }
  return { working, capture }
}
