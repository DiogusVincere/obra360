// Dados da câmera lidos no aparelho, antes da compressão: hora de captura e GPS (EXIF de JPEG).
// O GPS vai para coluna restrita (admin/engenheiro); as variantes enviadas são recodificadas sem EXIF.
export type CameraMeta = { capturedAt: string | null; latitude: number | null; longitude: number | null }

const EMPTY: CameraMeta = { capturedAt: null, latitude: null, longitude: null }

export function readCameraMeta(b: Uint8Array): CameraMeta {
  try {
    const tiff = findExif(b)
    return tiff === null ? EMPTY : parseTiff(b, tiff)
  } catch {
    return EMPTY
  }
}

function findExif(b: Uint8Array): number | null {
  if (b[0] !== 0xff || b[1] !== 0xd8) return null
  let i = 2
  while (i + 4 <= b.length && b[i] === 0xff) {
    const marker = b[i + 1] ?? 0
    if (marker === 0xda || marker === 0xd9) return null
    const length = ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)
    if (marker === 0xe1 && String.fromCharCode(...b.subarray(i + 4, i + 10)) === 'Exif\0\0') return i + 10
    i += 2 + length
  }
  return null
}

function parseTiff(b: Uint8Array, base: number): CameraMeta {
  const view = new DataView(b.buffer, b.byteOffset, b.byteLength)
  const little = view.getUint16(base) === 0x4949
  const u16 = (o: number) => view.getUint16(base + o, little)
  const u32 = (o: number) => view.getUint32(base + o, little)
  const entries = (ifd: number) => {
    const map = new Map<number, { type: number; count: number; value: number }>()
    const n = u16(ifd)
    for (let k = 0; k < n; k++) {
      const e = ifd + 2 + k * 12
      map.set(u16(e), { type: u16(e + 2), count: u32(e + 4), value: e + 8 })
    }
    return map
  }
  const ascii = (entry?: { count: number; value: number }) => {
    if (!entry) return null
    const at = entry.count > 4 ? u32(entry.value) : entry.value
    return String.fromCharCode(...b.subarray(base + at, base + at + Math.min(entry.count, 64))).replace(/\0+$/, '')
  }
  const rationals = (entry?: { count: number; value: number }) => {
    if (!entry || entry.count < 3) return null
    const at = u32(entry.value)
    // Denominador 0 é valor inválido: a coordenada inteira é descartada (não vira um número inventado).
    const parts = [0, 1, 2].map((k) => {
      const den = u32(at + k * 8 + 4)
      return den ? u32(at + k * 8) / den : NaN
    })
    return parts.every(Number.isFinite) ? parts : null
  }

  const ifd0 = entries(u32(4))
  let capturedAt: string | null = null
  const exifPointer = ifd0.get(0x8769)
  if (exifPointer) {
    const exif = entries(u32(exifPointer.value))
    const raw = ascii(exif.get(0x9003)) ?? ascii(ifd0.get(0x0132))
    const m = raw?.match(/^(\d{4}):(\d{2}):(\d{2}) (\d{2}):(\d{2}):(\d{2})/)
    // Fuso: OffsetTimeOriginal (0x9011) quando a câmera grava; sem ele, horário de Brasília (UTC−3).
    const offset = ascii(exif.get(0x9011))
    const zone = offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? offset : '-03:00'
    // Data zerada ou impossível ("0000:00:00") fica sem hora de captura; o GPS segue valendo.
    const date = m && m[1] !== '0000' ? new Date(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}${zone}`) : null
    if (date && !Number.isNaN(date.getTime())) capturedAt = date.toISOString()
  }
  let latitude: number | null = null
  let longitude: number | null = null
  const gpsPointer = ifd0.get(0x8825)
  if (gpsPointer) {
    const gps = entries(u32(gpsPointer.value))
    const lat = rationals(gps.get(2))
    const lon = rationals(gps.get(4))
    if (lat && lon) {
      const toDeg = (d: number[]) => (d[0] ?? 0) + (d[1] ?? 0) / 60 + (d[2] ?? 0) / 3600
      // Sem o hemisfério (N/S, L/O) a coordenada é ambígua: não guarda.
      const latRef = ascii(gps.get(1))
      const lonRef = ascii(gps.get(3))
      if ((latRef === 'N' || latRef === 'S') && (lonRef === 'E' || lonRef === 'W')) {
        latitude = toDeg(lat) * (latRef === 'S' ? -1 : 1)
        longitude = toDeg(lon) * (lonRef === 'W' ? -1 : 1)
        if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) latitude = longitude = null
      }
    }
  }
  return { capturedAt, latitude, longitude }
}
