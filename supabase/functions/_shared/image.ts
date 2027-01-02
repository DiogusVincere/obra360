// Leitura mínima de JPEG e WebP, sem dependências (Edge Function e testes). Só o necessário para validar envios:
// tipo real pelos bytes iniciais, presença de metadados (EXIF/XMP) e dimensões.
export type ImageMime = 'image/jpeg' | 'image/webp'

const ascii = (b: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...b.subarray(start, Math.min(b.length, start + Math.min(length, 64))))
const u16be = (b: Uint8Array, i: number) => ((b[i] ?? 0) << 8) | (b[i + 1] ?? 0)
const u16le = (b: Uint8Array, i: number) => (b[i] ?? 0) | ((b[i + 1] ?? 0) << 8)
const u24le = (b: Uint8Array, i: number) => u16le(b, i) | ((b[i + 2] ?? 0) << 16)
const u32le = (b: Uint8Array, i: number) => (u24le(b, i) | ((b[i + 3] ?? 0) << 24)) >>> 0

export function detectImage(b: Uint8Array): ImageMime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg'
  if (b.length >= 12 && ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 4) === 'WEBP') return 'image/webp'
  return null
}

type JpegSegment = { marker: number; start: number; length: number }

/**
 * Todos os segmentos do JPEG, inclusive os que vêm entre os scans (JPEG progressivo). Exige que o arquivo
 * termine exatamente no EOI: nada escondido depois da imagem. null = malformado.
 */
function jpegSegments(b: Uint8Array): JpegSegment[] | null {
  const out: JpegSegment[] = []
  let i = 2
  while (i + 2 <= b.length) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1] ?? 0
    if (marker === 0xff) { i++; continue }
    if (marker === 0xd9) return i + 2 === b.length ? out : null
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { i += 2; continue }
    if (i + 4 > b.length) return null
    const length = u16be(b, i + 2)
    if (length < 2 || i + 2 + length > b.length) return null
    out.push({ marker, start: i + 4, length: length - 2 })
    i += 2 + length
    if (marker === 0xda) {
      // Dados comprimidos: pula até o próximo marcador real (0xFF00 é byte escapado; RSTn faz parte do scan).
      while (i + 1 < b.length && !(b[i] === 0xff && b[i + 1] !== 0 && !((b[i + 1] ?? 0) >= 0xd0 && (b[i + 1] ?? 0) <= 0xd7))) i++
      if (i + 1 >= b.length) return null
    }
  }
  return null
}

type WebpChunk = { id: string; start: number; length: number }

function webpChunks(b: Uint8Array): WebpChunk[] | null {
  if (u32le(b, 4) + 8 !== b.length) return null
  const out: WebpChunk[] = []
  let i = 12
  while (i + 8 <= b.length) {
    const length = u32le(b, i + 4)
    if (i + 8 + length > b.length) return null
    out.push({ id: ascii(b, i, 4), start: i + 8, length })
    i += 8 + length + (length % 2)
  }
  return i === b.length ? out : null
}

// Lista de permitidos (ADR-0004): só o que é preciso para desenhar a imagem. EXIF, XMP (inclusive estendido),
// IPTC/APP13, MPF, comentários e qualquer segmento desconhecido são recusados, porque podem carregar GPS.
const JPEG_ALLOWED = new Set([0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf,
  0xc4, 0xcc, 0xdb, 0xdd, 0xda])
const WEBP_ALLOWED = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP'])

function jpegSegmentAllowed(b: Uint8Array, s: JpegSegment): boolean {
  if (JPEG_ALLOWED.has(s.marker)) return true
  // JFIF só com o cabeçalho padrão (14 bytes) e sem miniatura embutida: nada além disso cabe no segmento.
  if (s.marker === 0xe0) return s.length === 14 && ascii(b, s.start, 5) === 'JFIF\0' && b[s.start + 12] === 0 && b[s.start + 13] === 0
  if (s.marker === 0xe2) return ascii(b, s.start, 12) === 'ICC_PROFILE\0'
  // APP14 Adobe tem tamanho fixo (12 bytes: assinatura, versão, flags e transformação de cor).
  if (s.marker === 0xee) return s.length === 12 && ascii(b, s.start, 5) === 'Adobe'
  return false
}

/** Algo além dos dados da imagem (EXIF, XMP, IPTC, comentário, trailer...). null = arquivo malformado. */
export function hasMetadata(b: Uint8Array): boolean | null {
  const mime = detectImage(b)
  if (mime === 'image/jpeg') {
    const segments = jpegSegments(b)
    if (!segments) return null
    return segments.some((s) => !jpegSegmentAllowed(b, s))
  }
  if (mime === 'image/webp') {
    const chunks = webpChunks(b)
    if (!chunks) return null
    return chunks.some((c) => !WEBP_ALLOWED.has(c.id))
  }
  return null
}

export function imageSize(b: Uint8Array): { width: number; height: number } | null {
  const mime = detectImage(b)
  if (mime === 'image/jpeg') {
    const sof = jpegSegments(b)?.find((s) => s.marker >= 0xc0 && s.marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(s.marker))
    if (!sof || sof.length < 5) return null
    return { height: u16be(b, sof.start + 1), width: u16be(b, sof.start + 3) }
  }
  if (mime === 'image/webp') {
    const chunk = webpChunks(b)?.[0]
    if (!chunk) return null
    const s = chunk.start
    // Cabeçalho menor que o necessário: arquivo malformado (não lê bytes de outro chunk).
    if (chunk.length < ({ VP8X: 10, VP8L: 5, 'VP8 ': 10 } as Record<string, number>)[chunk.id]!) return null
    if (chunk.id === 'VP8X') return { width: u24le(b, s + 4) + 1, height: u24le(b, s + 7) + 1 }
    if (chunk.id === 'VP8L') {
      const bits = u32le(b, s + 1)
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 }
    }
    if (chunk.id === 'VP8 ') return { width: u16le(b, s + 6) & 0x3fff, height: u16le(b, s + 8) & 0x3fff }
  }
  return null
}

/**
 * Dimensões do arquivo original da câmera, lendo só o que vem antes dos dados da imagem. Ao contrário de imageSize,
 * aceita o que celulares reais gravam: EXIF, MPF, XMP e imagens extras (HDR, ganho) depois do EOI. Confere que a
 * estrutura do cabeçalho fecha (marcadores com tamanho coerente, SOF, SOS) e que a imagem principal termina (EOI).
 * shortcut: não decodifica os dados comprimidos; só o cabeçalho e o fim da imagem principal são conferidos.
 */
export function cameraImageSize(b: Uint8Array): { width: number; height: number } | null {
  const mime = detectImage(b)
  if (mime === 'image/webp') {
    const id = ascii(b, 12, 4)
    const need = ({ VP8X: 10, VP8L: 5, 'VP8 ': 10 } as Record<string, number>)[id]
    if (!need || 20 + need > b.length || u32le(b, 16) < need) return null
    if (id === 'VP8X') return { width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 }
    if (id === 'VP8L') return { width: (u32le(b, 21) & 0x3fff) + 1, height: ((u32le(b, 21) >> 14) & 0x3fff) + 1 }
    return { width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff }
  }
  if (mime !== 'image/jpeg') return null
  let i = 2
  let size: { width: number; height: number } | null = null
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) return null
    const marker = b[i + 1] ?? 0
    if (marker === 0xff) { i++; continue }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) { i += 2; continue }
    if (marker === 0xd9) return null
    const length = u16be(b, i + 2)
    if (length < 2 || i + 2 + length > b.length) return null
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) {
      if (length < 8 || size) return null
      size = { height: u16be(b, i + 5), width: u16be(b, i + 7) }
    }
    i += 2 + length
    if (marker === 0xda) {
      if (!size) return null
      // Dados comprimidos: 0xFF00 é byte escapado e RSTn faz parte do scan; o primeiro FFD9 real fecha a imagem principal.
      for (; i + 1 < b.length; i++) if (b[i] === 0xff && b[i + 1] === 0xd9) return size
      return null
    }
  }
  return null
}

export async function sha256Hex(b: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', b))
  return Array.from(digest, (x) => x.toString(16).padStart(2, '0')).join('')
}
