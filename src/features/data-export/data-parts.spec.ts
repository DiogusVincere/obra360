// @vitest-environment node
import { expect, it } from 'vitest'
import { readZip } from './zip.fixture'
import { dataPart, initialState, resumeState, type DataState } from '../../../supabase/functions/data-export/data'
import { planCut } from '../../../supabase/functions/data-export/limits'

type Row = Record<string, unknown>
const row = (n: number, size: number): Row => ({ id: `id-${String(n).padStart(3, '0')}`, email: 'pessoa@demonstrativo.example', tree: [{ texto: 'x'.repeat(size) }] })
const tabelas: Record<string, Row[]> = {
  projects: [row(0, 10)],
  clients: [],
  progress_snapshots: Array.from({ length: 12 }, (_, n) => row(n, 1000)),
  audit_logs: Array.from({ length: 3 }, (_, n) => row(n, 1000)),
}
const PART = 9000
const MAX_ROWS = 2

/** Como o banco: começa depois da chave e para na linha que alcança o teto de bytes. */
async function page(table: string, after: Row | null, maxBytes: number) {
  const rows = tabelas[table]!.filter((r) => !after || String(r.id) > String(after.id))
  const out: Row[] = []
  for (let bytes = 0; out.length < rows.length && out.length < MAX_ROWS && bytes < maxBytes;) {
    bytes += JSON.stringify(rows[out.length]).length
    out.push(rows[out.length]!)
  }
  return out
}

const build = (state: DataState, partBytes = PART) => dataPart({
  state, page, partBytes, chunkBytes: 2000, tables: Object.keys(tabelas), cut: planCut([]),
  sha256: async (bytes) => `sha-${bytes.length}`, manifest: ({ n, tables }) => ({ partes: n, tabelas: tables }),
})

async function exportAll(partBytes = PART) {
  const zips: Uint8Array[] = []
  let state = initialState()
  while (!state.done) {
    // O estado vai ao banco como JSON entre uma invocação e outra.
    const built = await build(JSON.parse(JSON.stringify(state)) as DataState, partBytes)
    zips.push(built.zip)
    state = built.state
  }
  return { zips, state }
}

it('divide os dados em partes que respeitam o teto, sem perder nem repetir linha', async () => {
  const { zips, state } = await exportAll()
  expect(zips.length).toBeGreaterThan(2)
  expect(state.n).toBe(zips.length)
  const files = new Map<string, Uint8Array>()
  for (const zip of zips) {
    // Folga para o manifest da parte e os cabeçalhos do ZIP.
    expect(zip.length).toBeLessThan(PART + 4000)
    for (const [name, data] of readZip(zip)) {
      expect(files.has(name), `entrada repetida: ${name}`).toBe(false)
      files.set(name, data)
    }
  }
  const json = (name: string) => JSON.parse(new TextDecoder().decode(files.get(name))) as Row[]
  const manifest = json('manifest.json') as unknown as { partes: number; tabelas: DataState['tables'] }
  expect(manifest.partes).toBe(zips.length)
  for (const { tabela, linhas, arquivos } of manifest.tabelas) {
    const rows = arquivos.filter((f) => f.caminho.endsWith('.json')).flatMap((f) => json(f.caminho))
    expect(rows).toEqual(tabelas[tabela])
    expect(linhas).toBe(tabelas[tabela]!.length)
    for (const f of arquivos) expect(readZip(zips[f.parte - 1]!).has(f.caminho), `${f.caminho} na parte ${f.parte}`).toBe(true)
  }
  expect(manifest.tabelas.map((t) => t.tabela)).toEqual(Object.keys(tabelas))
})

it('cada bloco passa do teto de bytes no máximo por uma linha, mesmo lido em várias páginas', async () => {
  const { state } = await exportAll()
  const blocks = state.tables.flatMap((t) => t.arquivos).filter((f) => f.caminho.endsWith('.json'))
  const biggestRow = JSON.stringify(row(0, 1000)).length
  for (const block of blocks) expect(block.bytes, block.caminho).toBeLessThan(2000 + biggestRow + 10)
})

it('empresa pequena continua com um ZIP só, e tabela vazia também tem arquivo', async () => {
  const { zips } = await exportAll(1_000_000)
  expect(zips).toHaveLength(1)
  const names = [...readZip(zips[0]!).keys()]
  expect(names).toEqual(expect.arrayContaining(['projects.json', 'projects.csv', 'clients.json', 'manifest.json']))
})

it('refazer uma parte a partir do mesmo estado dá o mesmo conteúdo', async () => {
  const first = await build(initialState())
  const again = async () => (await build(first.state)).state
  expect(await again()).toEqual(await again())
})

it('bloco maior que a parte sai sozinho, em vez de travar', async () => {
  const { state } = await exportAll(1)
  expect(state.done).toBe(true)
  expect(state.tables.find((t) => t.tabela === 'progress_snapshots')?.linhas).toBe(12)
})

it('exportação começada no formato anterior segue nos arquivos; nova começa do zero; com estado, continua dele', async () => {
  expect(resumeState(null, 2)).toMatchObject({ n: 1, done: true })
  expect(resumeState(null, 0)).toEqual(initialState())
  const { state } = await build(initialState())
  expect(resumeState(state, 1)).toBe(state)
})

it('o estado guarda só identificadores: nem dado pessoal, nem campo grande da linha', async () => {
  const { state } = await build(initialState())
  expect(Object.keys(state.after!)).toEqual(['id'])
})
