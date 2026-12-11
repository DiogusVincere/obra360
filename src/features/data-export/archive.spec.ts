import { describe, expect, it } from 'vitest'
import { crc32, filePath, planFileParts, toCsv, ZipWriter, type StoredFile } from '../../../supabase/functions/_shared/archive'
import { exportState, formatBytes } from './rules'

// Leitor mínimo de ZIP "stored": percorre o diretório central e devolve nome → conteúdo, conferindo o CRC.
function readZip(zip: Uint8Array) {
  const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
  const end = zip.length - 22
  expect(view.getUint32(end, true)).toBe(0x06054b50)
  const count = view.getUint16(end + 10, true)
  let at = view.getUint32(end + 16, true)
  const files = new Map<string, string>()
  for (let i = 0; i < count; i++) {
    expect(view.getUint32(at, true)).toBe(0x02014b50)
    expect(view.getUint16(at + 8, true) & 0x0800).toBe(0x0800)
    const crc = view.getUint32(at + 16, true)
    const size = view.getUint32(at + 24, true)
    const nameLength = view.getUint16(at + 28, true)
    const offset = view.getUint32(at + 42, true)
    const name = new TextDecoder().decode(zip.subarray(at + 46, at + 46 + nameLength))
    expect(view.getUint32(offset, true)).toBe(0x04034b50)
    const start = offset + 30 + view.getUint16(offset + 26, true)
    const data = zip.subarray(start, start + size)
    expect(crc32(data)).toBe(crc)
    files.set(name, new TextDecoder().decode(data))
    at += 46 + nameLength
  }
  return files
}

describe('ZIP da exportação', () => {
  it('CRC-32 confere com o valor de referência', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926)
  })

  it('grava arquivos com nome UTF-8 e conteúdo íntegro', () => {
    const zip = new ZipWriter(new Date('2026-12-10T12:00:00Z'))
    zip.add('obras.json', new TextEncoder().encode('[{"nome":"Obra DEMONSTRATIVA"}]'))
    zip.add('arquivos/ação/foto.jpg', new Uint8Array([0xff, 0xd8, 0xff]))
    const files = readZip(zip.finish())
    expect([...files.keys()]).toEqual(['obras.json', 'arquivos/ação/foto.jpg'])
    expect(files.get('obras.json')).toBe('[{"nome":"Obra DEMONSTRATIVA"}]')
  })

  it('recusa caminho absoluto, com .. ou repetido', () => {
    const zip = new ZipWriter()
    expect(() => zip.add('/etc/x', new Uint8Array())).toThrow()
    expect(() => zip.add('a/../b', new Uint8Array())).toThrow()
    for (const bad of ['..\\x', 'a\\..\\..\\x', 'C:/x', 'a\u0000b', 'a//b', './a', 'a/']) {
      expect(() => zip.add(bad, new Uint8Array())).toThrow('Caminho inválido no ZIP')
    }
    zip.add('a.json', new Uint8Array())
    expect(() => zip.add('a.json', new Uint8Array())).toThrow()
  })
})

describe('CSV da exportação', () => {
  it('usa BOM, ";" e CRLF, com aspas quando preciso e JSON nas colunas compostas', () => {
    const csv = toCsv([
      { id: 'a', nome: 'Obra; DEMONSTRATIVA', obs: 'disse "ok"', extra: null },
      { id: 'b', nome: 'Linha\nquebrada', dados: { a: 1 } },
    ])
    expect(csv.startsWith('﻿id;nome;obs;extra;dados\r\n')).toBe(true)
    expect(csv).toContain('a;"Obra; DEMONSTRATIVA";"disse ""ok""";;\r\n')
    expect(csv).toContain('b;"Linha\nquebrada";;;"{""a"":1}"\r\n')
  })

  it('neutraliza fórmula em texto, mas não em número', () => {
    const csv = toCsv([{ texto: '=HYPERLINK("x")', valor: -10 }])
    expect(csv).toContain(`"'=HYPERLINK(""x"")";-10`)
    const tricky = toCsv([{ a: ' =1+1', b: '\n=1+1', c: '+55 11 3456-7890', d: 'texto comum' }])
    expect(tricky).toContain(`' =1+1;"'\n=1+1";'+55 11 3456-7890;texto comum`)
  })

  it('tabela vazia gera só o BOM e a quebra', () => {
    expect(toCsv([])).toBe('﻿\r\n')
  })
})

describe('partes de arquivos', () => {
  const file = (id: string, size: number, mime = 'image/jpeg'): StoredFile => ({
    attachment_id: id, project_id: 'obra', variant: 'display', object_key: `org/x/${id}`, size_bytes: size, mime,
  })

  it('respeita teto de bytes e de quantidade, sem perder a ordem', () => {
    const parts = planFileParts([file('1', 30), file('2', 30), file('3', 50), file('4', 10), file('5', 10)], 60, 2)
    expect(parts.map((p) => p.map((f) => f.attachment_id))).toEqual([['1', '2'], ['3', '4'], ['5']])
  })

  it('arquivo maior que o teto vai sozinho', () => {
    expect(planFileParts([file('1', 10), file('2', 100), file('3', 10)], 50, 10).map((p) => p.length)).toEqual([1, 1, 1])
  })

  it('2.000 fotos com display, miniatura e original (6.000 objetos) ficam em partes de até 20 MB e 200 arquivos', () => {
    const sizes = { display: 300 * 1024, thumb: 30 * 1024, original: 2.5 * 1024 * 1024 }
    const files = Array.from({ length: 2000 }, (_, i) => Object.entries(sizes).map(([variant, size]) =>
      ({ ...file(String(i), size), variant }))).flat()
    const parts = planFileParts(files, 20 * 1024 * 1024, 200)
    expect(parts.flat()).toHaveLength(6000)
    expect(parts.every((p) => p.length <= 200 && p.reduce((sum, f) => sum + (f.size_bytes ?? 0), 0) <= 20 * 1024 * 1024))
      .toBe(true)
  })

  it('arquivo sem tamanho conhecido vai sozinho na parte', () => {
    const parts = planFileParts([file('1', 10), { ...file('2', 0), size_bytes: null }, file('3', 10)], 50, 10)
    expect(parts.map((p) => p.map((f) => f.attachment_id))).toEqual([['1'], ['2'], ['3']])
  })

  // Gerador determinístico (sem Math.random): o mesmo volume em toda execução.
  function synthetic(count: number, seed: number): StoredFile[] {
    let state = seed
    const next = () => (state = (state * 1103515245 + 12345) % 2 ** 31) / 2 ** 31
    const variants = ['display', 'original', 'thumb']
    return Array.from({ length: count }, (_, i) => {
      const roll = next()
      const size = roll < 0.03 ? null : Math.round(5 + next() * (roll < 0.1 ? 15 * 1024 * 1024 : 600 * 1024))
      return { ...file(`a${String(Math.floor(i / 3)).padStart(5, '0')}`, 0), variant: variants[i % 3]!, size_bytes: size }
    })
  }

  for (const count of [2000, 6000]) {
    it(`${count} anexos sintéticos (tamanhos variados e nulos): limites, cobertura e plano estável`, () => {
      const files = synthetic(count, count)
      const max = 20 * 1024 * 1024
      const parts = planFileParts(files, max, 200)
      expect(parts.every((p) => p.length <= 200 && p.reduce((sum, f) => sum + (f.size_bytes ?? max), 0) <= max)).toBe(true)
      expect(parts.every((p) => p.length === 1 || p.every((f) => f.size_bytes !== null))).toBe(true)
      // Todo arquivo em exatamente uma parte, na ordem original.
      expect(parts.flat()).toEqual(files)
      // Mesma lista (como a continuação relê com o corte em started_at) → mesmo plano.
      expect(planFileParts(structuredClone(files), max, 200)).toEqual(parts)
    })
  }

  it('ZIP de 300 arquivos de 100 KB: memória extra fica perto de 2 vezes o conteúdo (estimativa)', () => {
    const payload = 300 * 100 * 1024
    // O app não tem tipos de Node: process existe só no Vitest.
    const node = (globalThis as unknown as { process: { memoryUsage(): { heapUsed: number; arrayBuffers: number } } }).process
    const used = () => node.memoryUsage().heapUsed + node.memoryUsage().arrayBuffers
    const before = used()
    let peak = before
    const zip = new ZipWriter()
    for (let i = 0; i < 300; i++) {
      const data = new Uint8Array(100 * 1024).fill(i % 251)
      zip.add(`arquivos/obra/${i}/display.jpg`, data)
      peak = Math.max(peak, used())
    }
    const out = zip.finish()
    peak = Math.max(peak, used())
    expect(out.length).toBeGreaterThan(payload)
    const ratio = (peak - before) / payload
    expect(ratio).toBeLessThan(3)
  })

  it('caminho no ZIP por obra, anexo e variante', () => {
    expect(filePath(file('anexo', 1, 'application/pdf'))).toBe('arquivos/obra/anexo/display.pdf')
    expect(filePath(file('anexo', 1, 'text/plain'))).toBe('arquivos/obra/anexo/display.bin')
  })
})

describe('estado exibido', () => {
  const now = Date.parse('2026-12-10T12:00:00Z')
  it('pronta com prazo vencido aparece como vencida', () => {
    expect(exportState({ status: 'ready', expires_at: '2026-12-11T00:00:00Z' }, now)).toBe('ready')
    expect(exportState({ status: 'ready', expires_at: '2026-12-10T11:00:00Z' }, now)).toBe('expired')
    expect(exportState({ status: 'requested', expires_at: null }, now)).toBe('queued')
    expect(exportState({ status: 'failed', expires_at: null }, now)).toBe('failed')
  })
  it('tamanho em KB ou MB no formato brasileiro', () => {
    expect(formatBytes(512)).toBe('1 KB')
    expect(formatBytes(1.5 * 1024 * 1024)).toBe('1,5 MB')
  })
})
