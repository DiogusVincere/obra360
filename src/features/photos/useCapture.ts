// Captura: prepara a foto no aparelho e coloca na fila. Usado pelo botão da linha (3 toques) e pelo painel.
import { ref } from 'vue'
import { errorMessage } from '@/shared/lib/errors'
import { trackSaving } from '@/shared/lib/unsavedEdits'
import { preparePhoto } from './process'
import { submitPhoto, type PhotoInput } from './offline'

export type CaptureStatus = { kind: 'notice' | 'error'; text: string }

export function useCapture() {
  const working = ref(false)
  async function capture(file: File | undefined, input: Omit<PhotoInput, 'photo'>): Promise<CaptureStatus | null> {
    if (!file) return null
    working.value = true
    const saved = trackSaving()
    try {
      const photo = await preparePhoto(file)
      const result = await submitPhoto({ ...input, photo }, saved)
      return { kind: 'notice', text: result === 'sent' ? 'Foto enviada.'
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
