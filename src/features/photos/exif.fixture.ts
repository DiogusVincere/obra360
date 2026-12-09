// Apoio a testes: insere um bloco EXIF (data de captura e GPS) num JPEG. Dados DEMONSTRATIVOS.
export function withExif(jpeg: Uint8Array, opts: { dateTime: string; lat: number; lon: number; noRef?: boolean }): Uint8Array {
  const parts: number[] = []
  const u16 = (v: number) => parts.push((v >> 8) & 0xff, v & 0xff)
  const u32 = (v: number) => parts.push((v >>> 24) & 0xff, (v >>> 16) & 0xff, (v >>> 8) & 0xff, v & 0xff)
  const rational3 = (deg: number) => {
    const d = Math.floor(deg); const m = Math.floor((deg - d) * 60); const s = Math.round(((deg - d) * 60 - m) * 60 * 100)
    u32(d); u32(1); u32(m); u32(1); u32(s); u32(100)
  }
  // TIFF big-endian: cabeçalho (8) | IFD0 com 2 entradas (2+24+4=30) | Exif IFD 1 entrada (18) | GPS IFD 4 entradas (54)
  // | data (20) | lat (24) | lon (24)
  const ifd0 = 8; const exifIfd = ifd0 + 30; const gpsIfd = exifIfd + 18; const dateAt = gpsIfd + 54
  const latAt = dateAt + 20; const lonAt = latAt + 24
  parts.push(0x4d, 0x4d); u16(42); u32(ifd0)
  u16(2)
  u16(0x8769); u16(4); u32(1); u32(exifIfd)
  u16(0x8825); u16(4); u32(1); u32(gpsIfd)
  u32(0)
  u16(1); u16(0x9003); u16(2); u32(20); u32(dateAt); u32(0)
  u16(4)
  u16(1); u16(2); u32(2); parts.push(opts.noRef ? 0 : opts.lat < 0 ? 0x53 : 0x4e, 0, 0, 0)
  u16(2); u16(5); u32(3); u32(latAt)
  u16(3); u16(2); u32(2); parts.push(opts.noRef ? 0 : opts.lon < 0 ? 0x57 : 0x45, 0, 0, 0)
  u16(4); u16(5); u32(3); u32(lonAt)
  u32(0)
  for (const c of opts.dateTime.padEnd(19).slice(0, 19)) parts.push(c.charCodeAt(0))
  parts.push(0)
  rational3(Math.abs(opts.lat)); rational3(Math.abs(opts.lon))
  const tiff = Uint8Array.from(parts)
  const header = [0xff, 0xe1, ((tiff.length + 8) >> 8) & 0xff, (tiff.length + 8) & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0]
  const out = new Uint8Array(jpeg.length + header.length + tiff.length)
  out.set(jpeg.subarray(0, 2)); out.set(header, 2); out.set(tiff, 2 + header.length)
  out.set(jpeg.subarray(2), 2 + header.length + tiff.length)
  return out
}

/** JPEG mínimo válido (1×1, cinza), para testes de cabeçalho. */
export const TINY_JPEG = Uint8Array.from(atob(
  '/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/' +
  'wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q=='), (c) => c.charCodeAt(0))
