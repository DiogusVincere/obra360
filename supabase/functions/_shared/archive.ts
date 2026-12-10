// Montagem da exportação de dados (C-04): ZIP sem compressão, CSV com ";" e divisão dos arquivos em partes.
// Puro (sem Deno nem rede): roda na Edge Function data-export e nos testes Vitest.

const crcTable = (() => {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    table[n] = c >>> 0
  }
  return table
})()

export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8)
  return (crc ^ 0xffffffff) >>> 0
}

// Limites do formato ZIP clássico (sem ZIP64); as partes ficam bem abaixo deles.
export const ZIP_MAX_ENTRIES = 65_000
export const ZIP_MAX_BYTES = 0xffff_fffe

type Entry = { name: Uint8Array; crc: number; size: number; offset: number; time: number; date: number }

function dosDateTime(at: Date) {
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | Math.floor(at.getUTCSeconds() / 2)
  const date = ((Math.max(at.getUTCFullYear(), 1980) - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate()
  return { time, date }
}

/** ZIP "stored" (método 0): fotos e PDFs já vêm comprimidos, e o leitor de qualquer sistema abre o arquivo. */
export class ZipWriter {
  private chunks: Uint8Array[] = []
  private entries: Entry[] = []
  private offset = 0
  private names = new Set<string>()
  private readonly encoder = new TextEncoder()

  constructor(private readonly at = new Date()) {}

  get size() {
    return this.offset
  }

  add(path: string, data: Uint8Array) {
    // ZIP Slip: nada de caminho absoluto, unidade (C:), barra invertida, controle ou segmento vazio, "." e "..".
    if (!path || /[\\:\u0000-\u001f\u007f]/.test(path) || path.split('/').some((part) => ['', '.', '..'].includes(part))) {
      throw new Error('Caminho inválido no ZIP')
    }
    if (this.names.has(path)) throw new Error(`Arquivo repetido no ZIP: ${path}`)
    if (this.entries.length >= ZIP_MAX_ENTRIES || this.offset + data.length + 1024 > ZIP_MAX_BYTES) {
      throw new Error('Parte do ZIP excede o limite do formato')
    }
    this.names.add(path)
    const name = this.encoder.encode(path)
    const { time, date } = dosDateTime(this.at)
    const entry: Entry = { name, crc: crc32(data), size: data.length, offset: this.offset, time, date }
    const header = new DataView(new ArrayBuffer(30))
    header.setUint32(0, 0x04034b50, true)
    header.setUint16(4, 20, true)
    header.setUint16(6, 0x0800, true) // nomes em UTF-8
    header.setUint16(8, 0, true)
    header.setUint16(10, time, true)
    header.setUint16(12, date, true)
    header.setUint32(14, entry.crc, true)
    header.setUint32(18, data.length, true)
    header.setUint32(22, data.length, true)
    header.setUint16(26, name.length, true)
    header.setUint16(28, 0, true)
    this.push(new Uint8Array(header.buffer), name, data)
    this.entries.push(entry)
  }

  /** Fecha o ZIP num único buffer (o chamador calcula o hash e envia esse mesmo buffer). */
  finish(): Uint8Array<ArrayBuffer> {
    const start = this.offset
    for (const e of this.entries) {
      const header = new DataView(new ArrayBuffer(46))
      header.setUint32(0, 0x02014b50, true)
      header.setUint16(4, 20, true)
      header.setUint16(6, 20, true)
      header.setUint16(8, 0x0800, true)
      header.setUint16(10, 0, true)
      header.setUint16(12, e.time, true)
      header.setUint16(14, e.date, true)
      header.setUint32(16, e.crc, true)
      header.setUint32(20, e.size, true)
      header.setUint32(24, e.size, true)
      header.setUint16(28, e.name.length, true)
      header.setUint32(42, e.offset, true)
      this.push(new Uint8Array(header.buffer), e.name)
    }
    const end = new DataView(new ArrayBuffer(22))
    end.setUint32(0, 0x06054b50, true)
    end.setUint16(8, this.entries.length, true)
    end.setUint16(10, this.entries.length, true)
    end.setUint32(12, this.offset - start, true)
    end.setUint32(16, start, true)
    this.push(new Uint8Array(end.buffer))
    const out = new Uint8Array(this.offset)
    let at = 0
    for (const chunk of this.chunks) {
      out.set(chunk, at)
      at += chunk.length
    }
    this.chunks = []
    return out
  }

  private push(...parts: Uint8Array[]) {
    for (const part of parts) {
      this.chunks.push(part)
      this.offset += part.length
    }
  }
}

// Planilhas tratam como fórmula o texto que começa com estes caracteres (injeção de CSV); o JSON guarda o valor original.
// Inclui quebra de linha ou espaço antes do sinal, que algumas planilhas ignoram.
const formulaStart = /^[\t\r\n]|^\s*[=+\-@]/

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return ''
  let text = typeof value === 'object' ? JSON.stringify(value) : String(value)
  if (typeof value === 'string' && formulaStart.test(text)) text = `'${text}`
  return /[;"\r\n]|^\s|\s$/.test(text) ? `"${text.replaceAll('"', '""')}"` : text
}

/** CSV UTF-8 com BOM (Excel em pt-BR), separador ";" e quebra CRLF. Colunas na ordem em que aparecem. */
export function toCsv(rows: Record<string, unknown>[]): string {
  const columns: string[] = []
  const seen = new Set<string>()
  for (const row of rows) {
    for (const key of Object.keys(row)) {
      if (!seen.has(key)) {
        seen.add(key)
        columns.push(key)
      }
    }
  }
  const lines = [columns.map(csvCell).join(';'), ...rows.map((row) => columns.map((c) => csvCell(row[c])).join(';'))]
  return `﻿${lines.join('\r\n')}\r\n`
}

export type StoredFile = {
  attachment_id: string
  project_id: string
  variant: string
  object_key: string
  size_bytes: number | null
  mime: string
}

const extensions: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/webp': 'webp' }

/** Caminho no ZIP: arquivos/<obra>/<anexo>/<variante>.<extensão>. */
export function filePath(file: StoredFile): string {
  return `arquivos/${file.project_id}/${file.attachment_id}/${file.variant}.${extensions[file.mime] ?? 'bin'}`
}

/** Divide os arquivos em partes de até maxBytes e maxFiles, sem quebrar a ordem. Arquivo maior que o teto vai sozinho. */
export function planFileParts(files: StoredFile[], maxBytes: number, maxFiles: number): StoredFile[][] {
  const parts: StoredFile[][] = []
  let current: StoredFile[] = []
  let bytes = 0
  for (const file of files) {
    // Tamanho desconhecido conta como o teto: o arquivo vai sozinho e a parte não estoura a memória.
    const size = file.size_bytes ?? maxBytes
    if (current.length && (bytes + size > maxBytes || current.length >= maxFiles)) {
      parts.push(current)
      current = []
      bytes = 0
    }
    current.push(file)
    bytes += size
  }
  if (current.length) parts.push(current)
  return parts
}
