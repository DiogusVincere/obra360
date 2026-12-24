// Apoio a testes: leitor mínimo de ZIP "stored" (o que a exportação grava). Percorre o diretório central e devolve
// nome → bytes, conferindo assinaturas, nome UTF-8 e CRC. Usado pelo teste unitário e pelo E2E da exportação.
import { crc32 } from '../../../supabase/functions/_shared/archive'

export function readZip(zip: Uint8Array): Map<string, Uint8Array> {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const check = (ok: boolean, what: string) => { if (!ok) throw new Error(`ZIP inválido: ${what}`) }
  const end = zip.length - 22
  check(view.getUint32(end, true) === 0x06054b50, 'fim do diretório central')
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const files = new Map<string, Uint8Array>()
  for (let i = 0; i < count; i++) {
    check(view.getUint32(at, true) === 0x02014b50, 'entrada do diretório central')
    check((view.getUint16(at + 8, true) & 0x0800) === 0x0800, 'nome sem UTF-8')
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const offset = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength))
    check(view.getUint32(offset, true) === 0x04034b50, `cabeçalho local de ${name}`)
    const start = offset + 30 + view.getUint16(offset + 26, true)
    const data = zip.subarray(start, start + size)
    check(crc32(data) === crc, `CRC de ${name}`)
    files.set(name, data)
    at += 46 + nameLength
  }
  return files
}
