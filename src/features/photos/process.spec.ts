import { afterEach, expect, it, vi } from 'vitest'
import { TINY_JPEG } from './exif.fixture'
import { preparePhoto } from './process'

afterEach(() => vi.unstubAllGlobals())

it('foto que o navegador não decodifica: a mensagem é em português e diz o que fazer', async () => {
  vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new DOMException('The source image could not be decoded.', 'InvalidStateError') }))
  await expect(preparePhoto(new Blob([TINY_JPEG], { type: 'image/jpeg' })))
    .rejects.toThrow('Não foi possível ler esta foto. Tire de novo pela câmera do aparelho.')
})
