import { describe, expect, it } from 'vitest'
import { detectImage, hasMetadata, imageSize } from '../../../supabase/functions/_shared/image'
import { readCameraMeta } from './exif'
import { TINY_JPEG, withExif } from './exif.fixture'

describe('dados da câmera', () => {
  const photo = withExif(TINY_JPEG, { dateTime: '2026:12:03 14:30:00', lat: -23.5505, lon: -46.6333 })

  it('lê hora de captura e GPS do original', () => {
    const meta = readCameraMeta(photo)
    expect(meta.capturedAt).toBe('2026-12-03T17:30:00.000Z')
    expect(meta.latitude).toBeCloseTo(-23.5505, 3)
    expect(meta.longitude).toBeCloseTo(-46.6333, 3)
  })
  it('JPEG sem EXIF não tem dados de câmera', () => {
    expect(readCameraMeta(TINY_JPEG)).toEqual({ capturedAt: null, latitude: null, longitude: null })
  })
  it('data zerada fica sem hora de captura e mantém o GPS', () => {
    const meta = readCameraMeta(withExif(TINY_JPEG, { dateTime: '0000:00:00 00:00:00', lat: -23.5505, lon: -46.6333 }))
    expect(meta.capturedAt).toBeNull()
    expect(meta.latitude).toBeCloseTo(-23.5505, 3)
  })
  it('GPS sem hemisfério (N/S, L/O) não é guardado', () => {
    const meta = readCameraMeta(withExif(TINY_JPEG, { dateTime: '2026:12:03 14:30:00', lat: -23.5505, lon: -46.6333, noRef: true }))
    expect(meta).toMatchObject({ latitude: null, longitude: null, capturedAt: '2026-12-03T17:30:00.000Z' })
  })
  it('arquivo corrompido não quebra a captura', () => {
    expect(readCameraMeta(photo.subarray(0, 30))).toEqual({ capturedAt: null, latitude: null, longitude: null })
  })
})

describe('validação do servidor (Edge Function)', () => {
  it('reconhece JPEG pelos bytes, não pela extensão', () => {
    expect(detectImage(TINY_JPEG)).toBe('image/jpeg')
    expect(detectImage(new TextEncoder().encode('%PDF-1.7'))).toBeNull()
  })
  it('detecta EXIF (GPS) e aceita JPEG limpo', () => {
    expect(hasMetadata(TINY_JPEG)).toBe(false)
    expect(hasMetadata(withExif(TINY_JPEG, { dateTime: '2026:12:03 10:00:00', lat: 1, lon: 1 }))).toBe(true)
  })
  it('JPEG truncado é tratado como inválido', () => {
    expect(hasMetadata(TINY_JPEG.subarray(0, 10))).toBeNull()
  })
  it('lê as dimensões do JPEG', () => {
    expect(imageSize(TINY_JPEG)).toEqual({ width: 1, height: 1 })
  })
  it('detecta EXIF em WebP', () => {
    const chunk = (id: string, data: number[]) => [...id].map((c) => c.charCodeAt(0))
      .concat([data.length, 0, 0, 0], data, data.length % 2 ? [0] : [])
    const body = [...chunk('VP8X', [0, 0, 0, 0, 99, 0, 0, 49, 0, 0]), ...chunk('EXIF', [1, 2])]
    const riff = [...'RIFF'].map((c) => c.charCodeAt(0)).concat([body.length + 4, 0, 0, 0], [...'WEBP'].map((c) => c.charCodeAt(0)), body)
    const webp = Uint8Array.from(riff)
    expect(detectImage(webp)).toBe('image/webp')
    expect(hasMetadata(webp)).toBe(true)
    expect(imageSize(webp)).toEqual({ width: 100, height: 50 })
  })

  describe('servidor aceita só segmentos de imagem (lista de permitidos)', () => {
    const bytes = (text: string) => [...text].map((c) => c.charCodeAt(0))
    const segment = (marker: number, payload: number[]) => {
      const out = new Uint8Array(TINY_JPEG.length + payload.length + 4)
      out.set(TINY_JPEG.subarray(0, 2))
      out.set([0xff, marker, ((payload.length + 2) >> 8) & 0xff, (payload.length + 2) & 0xff, ...payload], 2)
      out.set(TINY_JPEG.subarray(2), payload.length + 6)
      return out
    }
    it.each([
      ['XMP estendido', 0xe1, bytes('http://ns.adobe.com/xmp/extension/\0GPS')],
      ['IPTC (APP13)', 0xed, bytes('Photoshop 3.0\0')],
      ['MPF (APP2)', 0xe2, bytes('MPF\0')],
      ['comentário', 0xfe, bytes('autor DEMONSTRATIVO')],
      ['APP desconhecido', 0xe5, bytes('x')],
    ])('recusa %s', (_name, marker, payload) => {
      expect(hasMetadata(segment(marker, payload))).toBe(true)
    })
    it('JFIF só com cabeçalho padrão, sem miniatura embutida', () => {
      const jfif = (extra: number[]) => bytes('JFIF\0').concat([1, 1, 0, 0, 1, 0, 1], extra)
      expect(hasMetadata(segment(0xe0, jfif([0, 0])))).toBe(false)
      expect(hasMetadata(segment(0xe0, jfif([1, 1, 0xaa, 0xbb, 0xcc])))).toBe(true)
      expect(hasMetadata(segment(0xe0, jfif([0, 0, 0x47, 0x50, 0x53])))).toBe(true)
    })
    it('APP14 Adobe só com o tamanho padrão (12 bytes)', () => {
      const adobe = (extra: number[]) => bytes('Adobe').concat([0, 100, 0, 0, 0, 0, 1], extra)
      expect(hasMetadata(segment(0xee, adobe([])))).toBe(false)
      expect(hasMetadata(segment(0xee, adobe([0x47, 0x50, 0x53])))).toBe(true)
    })
    it('aceita perfil de cor ICC', () => {
      expect(hasMetadata(segment(0xe2, bytes('ICC_PROFILE\0\x01\x01')))).toBe(false)
    })
    it('recusa bytes depois do fim da imagem', () => {
      expect(hasMetadata(Uint8Array.from([...TINY_JPEG, ...bytes('GPS -23.5')]))).toBeNull()
    })
    const webp = (chunks: [string, number[]][], extra = 0) => {
      const body = chunks.flatMap(([id, data]) => bytes(id).concat([data.length, 0, 0, 0], data, data.length % 2 ? [0] : []))
      const size = body.length + 4 + extra
      return Uint8Array.from([...bytes('RIFF'), size & 0xff, (size >> 8) & 0xff, 0, 0, ...bytes('WEBP'), ...body])
    }
    const vp8x: [string, number[]] = ['VP8X', [0, 0, 0, 0, 99, 0, 0, 49, 0, 0]]
    it('WebP: aceita só blocos de imagem', () => {
      expect(hasMetadata(webp([vp8x, ['ALPH', [1, 2]]]))).toBe(false)
      expect(hasMetadata(webp([vp8x, ['XMP ', [1]]]))).toBe(true)
      expect(hasMetadata(webp([vp8x, ['ABCD', [1]]]))).toBe(true)
    })
    it('WebP: cabeçalho de imagem curto demais não tem dimensões', () => {
      expect(imageSize(webp([['VP8X', [0, 0, 0, 0]]]))).toBeNull()
      expect(imageSize(webp([['VP8L', [0x2f, 1]]]))).toBeNull()
      expect(imageSize(webp([['VP8 ', [0, 0, 0, 0]]]))).toBeNull()
    })
    it('WebP: tamanho do RIFF precisa bater com o arquivo', () => {
      expect(hasMetadata(webp([vp8x], 8))).toBeNull()
    })
  })
})
