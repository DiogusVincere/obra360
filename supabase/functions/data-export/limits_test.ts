// @vitest-environment node
import { expect, it } from 'vitest'
import { citations, citedForNext, cutInstant, cutPage, LINK_TTL_S, linkTtlSeconds, partLimitBytes, planCut, readPlan, uploadSizeFailure, UserFacingError } from './limits.ts'

const MB = 1024 * 1024

it.each([[undefined, 45], ['', 45], ['50', 50], [' 50 ', 50], ['90', 90], ['0', 45], ['91', 45], ['abc', 45], ['12.5', 45]])(
  'limite da parte de dados (%j) = %i MB', (raw, mb) => {
    expect(partLimitBytes(raw as string | undefined)).toBe(mb * MB)
  })

it('recusa por tamanho do armazenamento vira mensagem clara; outras falhas não', () => {
  expect(uploadSizeFailure({ message: 'The object exceeded the maximum allowed size', statusCode: '413' })).toBeInstanceOf(UserFacingError)
  expect(uploadSizeFailure({ status: 413 })).toBeInstanceOf(UserFacingError)
  expect(uploadSizeFailure({ message: 'Payload too large' })?.message).toContain('limita cada arquivo')
  expect(uploadSizeFailure({ message: 'Invalid JWT', statusCode: '401' })).toBeNull()
  expect(uploadSizeFailure(null)).toBeNull()
})

type Row = { attachment_id: string; project_id: string; variant: string; object_key: string | null; total: number }
const linha = (attachment_id: string, variant: string, object_key: string | null = `k/${attachment_id}/${variant}`, total = 0): Row =>
  ({ attachment_id, project_id: 'obra', variant, object_key, total })
const plano = [linha('foto', 'display'), linha('foto', 'record', null), linha('sem-arquivo', 'record', null),
  linha('r1', 'report'), linha('r-sem-pdf', 'report_missing', null)]
const keptIds = (table: string, page: Record<string, unknown>[]) => cutPage(table, page, planCut(plano)).kept.map((row) => row.id)

it('plano → arquivos a empacotar e o que fica nos dados', () => {
  const cut = planCut(plano)
  expect(cut.packed.map((r) => `${r.attachment_id}/${r.variant}`)).toEqual(['foto/display', 'r1/report'])
  expect([...cut.attachmentIds]).toEqual(['foto', 'sem-arquivo'])
  expect([...cut.reportIds]).toEqual(['r1', 'r-sem-pdf'])
  expect(cut.missingPdf).toEqual(['r-sem-pdf'])
  expect(cut.missingFiles).toEqual([])
})

it('arquivo registrado sem objeto no armazenamento não é empacotado e entra nas listas do manifest', () => {
  const cut = planCut([linha('foto', 'display_missing', null), linha('foto', 'record', null), linha('foto', 'thumb'),
    linha('rdo1', 'rdo'), linha('rdo2', 'rdo_missing', null)])
  expect(cut.packed.map((r) => `${r.attachment_id}/${r.variant}`)).toEqual(['foto/thumb', 'rdo1/rdo'])
  expect(cut.missingFiles).toEqual([{ anexo: 'foto', obra: 'obra', variante: 'display' }])
  expect(cut.missingRdo).toEqual(['rdo2'])
  // O registro do anexo continua nos dados.
  expect([...cut.attachmentIds]).toEqual(['foto'])
})

it('anexo concluído fora do plano sai da parte de dados; no plano (com ou sem arquivo) ou pendente, fica', () => {
  const page = [{ id: 'foto', upload_status: 'complete' }, { id: 'sem-arquivo', upload_status: 'complete' },
    { id: 'depois', upload_status: 'complete' }, { id: 'pendente', upload_status: 'pending' }]
  expect(keptIds('attachments', page)).toEqual(['foto', 'sem-arquivo', 'pendente'])
  expect(cutPage('attachments', page, planCut(plano)).late).toBe(1)
  expect(keptIds('projects', [{ id: 'depois', upload_status: 'complete' }])).toEqual(['depois'])
})

it('relatório com PDF fora do plano sai; no plano (mesmo sem o PDF no Storage) ou sem PDF, fica', () => {
  const page = [{ id: 'r1', pdf_sha256: 'a' }, { id: 'r-sem-pdf', pdf_sha256: 'a' }, { id: 'r-depois', pdf_sha256: 'a' },
    { id: 'r-rascunho', pdf_sha256: null }]
  expect(keptIds('report_snapshots', page)).toEqual(['r1', 'r-sem-pdf', 'r-rascunho'])
  // Sem o plano, todo relatório com PDF sairia: o teste prova que o plano chega ao corte.
  expect(cutPage('report_snapshots', page, planCut([])).kept.map((r) => r.id)).toEqual(['r-rascunho'])
})

it('plano lido em páginas pela chave até vir página vazia; total que não bate falha a exportação', async () => {
  const todas = Array.from({ length: 5 }, (_, n) => linha(`a${n}`, 'display', 'k', 5))
  const pedidos: unknown[] = []
  const pagina = (tamanho: number, lista = todas) => async (after: { id: string; variant: string } | null) => {
    pedidos.push(after)
    const inicio = after ? lista.findIndex((r) => r.attachment_id === after.id && r.variant === after.variant) + 1 : 0
    return lista.slice(inicio, inicio + tamanho)
  }
  expect((await readPlan(pagina(2))).map((r) => r.attachment_id)).toEqual(['a0', 'a1', 'a2', 'a3', 'a4'])
  expect(pedidos).toEqual([null, { id: 'a1', variant: 'display' }, { id: 'a3', variant: 'display' }, { id: 'a4', variant: 'display' }])
  // A API cortou a página (max_rows menor que o pedido) e a última não veio: a soma não bate com o total.
  await expect(readPlan(async (after) => after ? [] : todas.slice(0, 3))).rejects.toThrow('Lista de arquivos incompleta: 3 de 5')
  expect(await readPlan(async () => [])).toEqual([])
})

it('início nulo ou inválido para a exportação em vez de deixar passar tudo', () => {
  expect(() => cutInstant(null)).toThrow('Exportação sem início de processamento')
  expect(() => cutInstant('não é data')).toThrow('Exportação sem início de processamento')
})

it('referência a anexo cortado fica na linha e o anexo citado vai para a lista da próxima exportação', () => {
  const { attachmentIds } = planCut(plano)
  const c = citations(attachmentIds)
  // Versão de PDF e vínculo de foto lidos antes da tabela de anexos; ordem não importa.
  c.add('document_versions', [{ id: 'v1', attachment_id: 'no-zip' }, { id: 'v2', attachment_id: 'foto' }])
  c.add('technical_responsibilities', [{ id: 't1', pdf_attachment_id: 'pendente' }, { id: 't2', pdf_attachment_id: null }])
  c.add('attachments', cutPage('attachments', [{ id: 'foto', upload_status: 'complete' }, { id: 'no-zip', upload_status: 'complete' },
    { id: 'pendente', upload_status: 'pending' }], planCut(plano)).kept)
  expect(citedForNext(c.state())).toEqual(['no-zip'])
  // O estado segue de uma parte para a outra.
  const next = citations(attachmentIds, c.state())
  next.add('inspection_photos', [{ id: 'i1', attachment_id: 'outro' }])
  expect(citedForNext(next.state())).toEqual(['no-zip', 'outro'])
})

it('link assinado da parte vale no máximo 120 s e nunca passa do vencimento do ZIP', () => {
  expect(LINK_TTL_S).toBe(120)
  expect(linkTtlSeconds(24 * 3600)).toBe(120) // ZIP recém-pronto (24 h): o teto de 120 s
  expect(linkTtlSeconds(120)).toBe(120)
  expect(linkTtlSeconds(45)).toBe(45) // faltam 45 s para o ZIP vencer: o link vence junto
  expect(linkTtlSeconds(1)).toBe(1)
})
