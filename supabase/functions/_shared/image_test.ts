// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { cameraImageSize } from './image.ts'

const u16 = (n: number) => [n >> 8, n & 255]
const segment = (marker: number, body: number[]) => [0xff, marker, ...u16(body.length + 2), ...body]
const ascii = (s: string) => Array.from(s, (c) => c.charCodeAt(0))

/** JPEG mínimo como o de um celular: EXIF/GPS, MPF, SOF, SOS, EOI e, opcionalmente, dados depois do EOI (HDR). */
function jpeg(width: number, height: number, { eoi = true, trailer = false, sof = true } = {}) {
  const bytes = [0xff, 0xd8,
    ...segment(0xe1, [...ascii('Exif\0\0'), 1, 2, 3, 4, 0xff, 0xd9]), // um FFD9 dentro do EXIF não pode fechar a imagem
    ...segment(0xe2, [...ascii('MPF\0'), 9, 9, 9]),
    ...segment(0xdb, new Array(65).fill(1)),
    ...(sof ? segment(0xc0, [8, ...u16(height), ...u16(width), 1, 1, 0x11, 0]) : []),
    ...segment(0xda, [1, 1, 0, 0, 63, 0]), 0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56]
  if (eoi) bytes.push(0xff, 0xd9)
  if (trailer) bytes.push(0xff, 0xd8, ...segment(0xe1, ascii('HDRGAIN')), 0xff, 0xd9, 7, 7, 7)
  return new Uint8Array(bytes)
}

describe('dimensões do original de câmera', () => {
  it('lê JPEG de celular com EXIF, MPF e imagem extra depois do EOI', () => {
    expect(cameraImageSize(jpeg(4000, 3000))).toEqual({ width: 4000, height: 3000 })
    expect(cameraImageSize(jpeg(4000, 3000, { trailer: true }))).toEqual({ width: 4000, height: 3000 })
  })

  it('lê as dimensões também acima do teto (quem recusa é a função)', () => {
    expect(cameraImageSize(jpeg(13000, 100))).toEqual({ width: 13000, height: 100 })
  })

  it('recusa arquivo cortado, sem SOF ou com marcador quebrado', () => {
    expect(cameraImageSize(jpeg(10, 10, { eoi: false }))).toBeNull()
    expect(cameraImageSize(jpeg(10, 10, { sof: false }))).toBeNull()
    expect(cameraImageSize(jpeg(10, 10).subarray(0, 40))).toBeNull()
    expect(cameraImageSize(new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff, 1, 2]))).toBeNull()
    expect(cameraImageSize(new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]))).toBeNull()
  })

  it('lê WebP (VP8X) e recusa cabeçalho curto', () => {
    const vp8x = [...ascii('RIFF'), 0, 0, 0, 0, ...ascii('WEBP'), ...ascii('VP8X'), 10, 0, 0, 0, 0, 0, 0, 0,
      0xef, 0x0f, 0, 0xb7, 0x0b, 0]
    expect(cameraImageSize(new Uint8Array(vp8x))).toEqual({ width: 4080, height: 3000 })
    expect(cameraImageSize(new Uint8Array(vp8x.slice(0, 26)))).toBeNull()
  })
})
