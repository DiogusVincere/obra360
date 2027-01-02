// Captura: prepara a foto no aparelho e coloca na fila. Usado pelo botão da linha (3 toques) e pelo painel.
import { ref } from 'vue'
import { errorMessage, photoKeptMessage } from '@/shared/lib/errors'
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
    const release = trackSaving()
    const opId = uuidv7()
    let onDevice = false
    try {
      const photo = await preparePhoto(file, { hiddenWork: !!input.hiddenWork })
      const result = await submitPhoto({ ...input, photo, opId }, () => { onDevice = true; release() })
      return { kind: 'notice', photoId: opId, text: result === 'sent' ? 'Foto enviada.'
        : 'Foto salva no aparelho. Será enviada quando a internet voltar (com o app aberto).' }
    } catch (err) {
      const text = errorMessage(err)
      // Com o id, o RDO liga a foto guardada: se "Tentar de novo" der certo, ela já está no rascunho.
      return onDevice ? { kind: 'error', photoId: opId, text: `A foto não foi enviada, mas continua neste aparelho: na barra de envios, toque em “Ver” para tentar de novo. Motivo: ${photoKeptMessage(text)}` }
        : { kind: 'error', text }
    } finally {
      release()
      working.value = false
    }
  }
  return { working, capture }
}
