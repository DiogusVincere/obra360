// Preparo da foto no aparelho (ADR-0004): hash do arquivo da câmera antes de qualquer compressão, leitura de
// hora/GPS, e variantes recodificadas (display 1920 px e thumb 320 px). Recodificar pelo canvas descarta todo
// o EXIF, inclusive GPS. O original só segue para o servidor quando a foto é de serviço oculto.
import { detectImage, hasMetadata, sha256Hex } from '../../../supabase/functions/_shared/image'
import { readCameraMeta, type CameraMeta } from './exif'

/** Original de serviço oculto: é o que sobe e fica guardado, limite da função project-photo. */
export const MAX_PHOTO_BYTES = 15 * 1024 * 1024
/** Foto comum: o original não sobe (só display e miniatura), mas é lido inteiro na memória para o hash e a recodificação;
 *  câmeras de 50 a 108 MP fazem JPEGs de 10 a 30 MB, por isso o teto é maior. */
export const MAX_COMMON_PHOTO_BYTES = 40 * 1024 * 1024
export const DISPLAY_MAX = 1920
export const THUMB_MAX = 320

export type PreparedPhoto = CameraMeta & {
  sha256Original: string
  original: { bytes: ArrayBuffer; type: string }
  display: { bytes: ArrayBuffer; type: string }
  thumb: { bytes: ArrayBuffer; type: string }
  width: number
  height: number
}

/** Dimensões finais mantendo a proporção, sem ampliar. */
export function fitWithin(width: number, height: number, max: number) {
  const scale = Math.min(1, max / Math.max(width, height))
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}

export async function preparePhoto(file: Blob, options: { hiddenWork?: boolean } = {}): Promise<PreparedPhoto> {
  if (options.hiddenWork && file.size > MAX_PHOTO_BYTES) throw new Error('A foto de serviço oculto deve ter até 15 MB: o original fica guardado.')
  if (file.size > MAX_COMMON_PHOTO_BYTES) throw new Error('A foto deve ter até 40 MB.')
  const original = await file.arrayBuffer()
  const bytes = new Uint8Array(original)
  const type = detectImage(bytes)
  if (!type) throw new Error('Formato não aceito. Use a câmera do aparelho (JPEG) ou uma imagem WebP.')
  const sha256Original = await sha256Hex(bytes)
  const meta = readCameraMeta(bytes)
  // imageOrientation aplica a rotação do EXIF antes de recodificar (a variante sai "em pé").
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' })
    .catch(() => { throw new Error('Não foi possível ler esta foto. Tire de novo pela câmera do aparelho.') })
  try {
    const display = await encode(bitmap, DISPLAY_MAX, 0.75)
    const thumb = await encode(bitmap, THUMB_MAX, 0.7)
    // Mesma checagem do servidor, antes de entrar na fila: um navegador que grave metadados no JPEG do canvas
    // teria o envio recusado depois, com a foto já fora da câmera.
    if (hasMetadata(new Uint8Array(display.bytes)) !== false || hasMetadata(new Uint8Array(thumb.bytes)) !== false) {
      throw new Error('Este navegador grava dados extras na foto e o envio seria recusado. Use o Chrome ou avise o suporte.')
    }
    return { ...meta, sha256Original, original: { bytes: original, type }, display, thumb,
      width: display.width, height: display.height }
  } finally {
    bitmap.close()
  }
}

async function encode(bitmap: ImageBitmap, max: number, quality: number) {
  const size = fitWithin(bitmap.width, bitmap.height, max)
  const canvas = document.createElement('canvas')
  canvas.width = size.width
  canvas.height = size.height
  const context = canvas.getContext('2d')
  if (!context) throw new Error('Este aparelho não conseguiu processar a foto.')
  context.drawImage(bitmap, 0, 0, size.width, size.height)
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))
  if (!blob) throw new Error('Este aparelho não conseguiu processar a foto.')
  return { bytes: await blob.arrayBuffer(), type: 'image/jpeg', ...size }
}
