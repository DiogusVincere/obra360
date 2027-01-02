// Parte de dados da exportação: as tabelas em JSON e CSV, em quantos ZIPs forem precisos. Puro (sem Deno nem rede).
import { toCsv, ZipWriter } from '../_shared/archive.ts'
import { citations, cutPage, type Cut } from './limits.ts'

type Row = Record<string, unknown>
type DataFile = { caminho: string; parte: number; bytes: number; sha256: string }

/** De onde a leitura continua. Gravado junto com cada parte: a invocação seguinte retoma daqui, sem repetir nem pular. */
export type DataState = {
  /** Partes de dados já gravadas. */
  n: number
  done: boolean
  /** Tabela em leitura, com a última linha lida, os blocos e as linhas que já saíram dela. */
  table: string | null
  after: Row | null
  chunk: number
  rows: number
  files: DataFile[]
  tables: { tabela: string; linhas: number; arquivos: DataFile[] }[]
  late: Record<string, number>
  cited: string[]
  loose: string[]
}

export const initialState = (): DataState => ({ n: 0, done: false, table: null, after: null, chunk: 0, rows: 0, files: [],
  tables: [], late: { attachments: 0, report_snapshots: 0 }, cited: [], loose: [] })

/**
 * Só as colunas de identificador: o estado fica gravado no banco e não leva dado pessoal nem campo grande. Toda chave
 * primária exportada é 'id' ou '…_id' (o pgTAP confere), e o banco recusa cursor sem a chave.
 */
export const cursorOf = (row: Row): Row => Object.fromEntries(Object.entries(row).filter(([key]) => /^(id|.+_id)$/.test(key)))

/**
 * Estado de onde a invocação continua. Parte gravada sem estado é de exportação começada antes de os dados saírem em
 * várias partes: a parte 1 tinha todos os dados e o manifest, e os arquivos seguem da parte 2, na mesma divisão.
 */
export const resumeState = (saved: DataState | null, recordedParts: number): DataState =>
  saved ?? (recordedParts ? { ...initialState(), n: 1, done: true } : initialState())

type Options = {
  state: DataState
  tables: string[]
  cut: Cut
  /** Página depois de `after`; só a página vazia encerra a tabela (o banco corta por bytes, não só por linhas). */
  page: (table: string, after: Row | null, maxBytes: number) => Promise<Row[]>
  sha256: (bytes: Uint8Array<ArrayBuffer>) => Promise<string>
  manifest: (state: DataState) => object
  /** Fecha o ZIP antes do bloco que passaria daqui. */
  partBytes: number
  /** Fecha o bloco (um JSON e um CSV) quando as linhas lidas chegam aqui: passa no máximo por uma linha. */
  chunkBytes: number
}

/** Monta a próxima parte de dados e devolve o estado a gravar com ela. A última leva o manifest.json. */
export async function dataPart({ state, tables, cut, page, sha256, manifest, partBytes, chunkBytes }: Options) {
  const encoder = new TextEncoder()
  const json = (data: object) => encoder.encode(JSON.stringify(data, null, 2))
  const n = state.n + 1
  const zip = new ZipWriter()
  const listed: DataFile[] = []
  const close = (next: DataState) => {
    zip.add(`manifest-parte-${String(n).padStart(2, '0')}.json`, json({ parte: n, gerado_em: new Date().toISOString(), arquivos: listed }))
    return { zip: zip.finish(), files: listed.length + 1, state: { ...next, n } }
  }

  let current = state
  const start = state.table === null ? 0 : tables.indexOf(state.table)
  if (start < 0) throw new Error('Tabela da continuação fora da lista')
  for (const table of tables.slice(start)) {
    if (current.table !== table) current = { ...current, table, after: null, chunk: 0, rows: 0, files: [] }
    for (let last = false; !last;) {
      const rows: Row[] = []
      const cited = citations(cut.attachmentIds, current)
      const late = { ...current.late }
      let after = current.after
      for (let size = 0; size < chunkBytes;) {
        const read = await page(table, after, chunkBytes - size)
        if (!read.length) { last = true; break }
        after = cursorOf(read[read.length - 1]!)
        // Mesmo corte dos arquivos (data_export_files): anexo concluído depois do início não teria o arquivo no ZIP.
        const { kept, late: out } = cutPage(table, read, cut)
        if (out) late[table] = (late[table] ?? 0) + out
        cited.add(table, kept)
        for (const row of kept) rows.push(row)
        size += JSON.stringify(read).length
      }
      let next: DataState = { ...current, after, late, ...cited.state(), rows: current.rows + rows.length }
      if (rows.length || (last && current.chunk === 0)) {
        const chunk = current.chunk + 1
        const name = last && chunk === 1 ? table : `${table}-${String(chunk).padStart(4, '0')}`
        const contents = [['json', encoder.encode(JSON.stringify(rows))], ['csv', encoder.encode(toCsv(rows))]] as const
        // Não coube: a parte fecha no bloco anterior, e este é lido de novo na próxima.
        if (listed.length && zip.size + contents[0][1].length + contents[1][1].length > partBytes) return close(current)
        const files: DataFile[] = []
        for (const [extension, bytes] of contents) {
          zip.add(`${name}.${extension}`, bytes)
          files.push({ caminho: `${name}.${extension}`, parte: n, bytes: bytes.length, sha256: await sha256(bytes) })
        }
        listed.push(...files)
        next = { ...next, chunk, files: [...current.files, ...files] }
      }
      current = next
    }
    current = { ...current, tables: [...current.tables, { tabela: table, linhas: current.rows, arquivos: current.files }] }
  }
  const final: DataState = { ...current, n, done: true }
  zip.add('manifest.json', json(manifest(final)))
  return { zip: zip.finish(), files: listed.length + 1, state: final }
}
