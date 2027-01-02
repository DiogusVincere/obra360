import { afterEach, expect, it, vi } from 'vitest'
import { TINY_JPEG } from './exif.fixture'
import { MAX_COMMON_PHOTO_BYTES, MAX_PHOTO_BYTES, preparePhoto } from './process'

afterEach(() => vi.unstubAllGlobals())

it('foto que o navegador não decodifica: a mensagem é em português e diz o que fazer', async () => {
  vi.stubGlobal('createImageBitmap', vi.fn(async () => { throw new DOMException('The source image could not be decoded.', 'InvalidStateError') }))
  await expect(preparePhoto(new Blob([TINY_JPEG], { type: 'image/jpeg' })))
    .rejects.toThrow('Não foi possível ler esta foto. Tire de novo pela câmera do aparelho.')
})

const big = (bytes: number) => new Blob([new Uint8Array(bytes)], { type: 'image/jpeg' })

it('foto comum acima de 15 MB não é recusada pelo limite do original (só o teto de segurança vale)', async () => {
  // Passa do tamanho e cai no formato: o que importa é que a recusa não seja a de tamanho.
  await expect(preparePhoto(big(MAX_PHOTO_BYTES + 1))).rejects.toThrow('Formato não aceito')
})

it('foto comum acima do teto de segurança é recusada', async () => {
  await expect(preparePhoto(big(MAX_COMMON_PHOTO_BYTES + 1))).rejects.toThrow('A foto deve ter até 40 MB.')
})

it('serviço oculto mantém o limite de 15 MB do original', async () => {
  await expect(preparePhoto(big(MAX_PHOTO_BYTES + 1), { hiddenWork: true }))
    .rejects.toThrow('A foto de serviço oculto deve ter até 15 MB: o original fica guardado.')
})
