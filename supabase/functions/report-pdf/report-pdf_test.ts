// @vitest-environment node
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import type { PdfRenderer } from '../_shared/pdf-renderer.ts'
import { renderReportPdf, storeReportPdf, type ReportSource, type ReportStorageProvider } from './template-v1.ts'

const source: ReportSource = {
  version: 1, kind: 'progress_weekly', from: '2026-12-01', to: '2026-12-07',
  company: 'Empresa DEMONSTRATIVA', color: '#274670',
  logo: { key: 'logo.png', mime: 'image/png', etag: 'DEMONSTRATIVO' },
  project: 'Obra DEMONSTRATIVA <script>', code: 'A1', clients: ['Cliente DEMONSTRATIVO'],
  responsibilities: [{ name: 'Profissional DEMONSTRATIVO', type: 'ART', number: 'ART-DEMONSTRATIVA' }],
  progress_at: '2026-12-07T12:00:00Z', physical: 44.5, validated: 30, weights_defaulted: true,
  services: [
    { name: 'Serviço concluído DEMONSTRATIVO', status: 'finished', physical: 100, validated: 100 },
    { name: 'Serviço em execução DEMONSTRATIVO', status: 'in_progress', physical: 50, validated: 0 },
    { name: 'Serviço pendente DEMONSTRATIVO', status: 'finished', physical: 100, validated: 0 },
  ],
  photos: [{ key: 'photo/display', mime: 'image/jpeg', hash: 'DEMONSTRATIVO', description: 'Foto DEMONSTRATIVA',
    at: '2026-12-04T16:00:00Z' }],
}

const id = 'c0300000-0000-7000-8000-000000000010'
const created = '2026-12-08T15:00:00Z'
const pdf = new TextEncoder().encode('%PDF-1.7\nDEMONSTRATIVO')
const image = vi.fn<ReportStorageProvider['image']>(async (asset) => `data:${asset.mime};base64,AA==`)

describe('PDF do relatório', () => {
  it('mostra o código da obra só quando ele vem no retrato (PDF interno)', async () => {
    const renderer = { render: vi.fn<PdfRenderer['render']>(async () => pdf) }
    const storage: ReportStorageProvider = { image, readPdf: async () => null, writePdf: async () => {} }
    await renderReportPdf(renderer, source, id, created, storage)
    await renderReportPdf(renderer, { ...source, code: '' }, id, created, storage)
    const [internal, client] = renderer.render.mock.calls.map(([html]) => String(html))
    expect(internal).toContain('· A1')
    expect(client).not.toContain('· A1')
    expect(client).toContain('Obra DEMONSTRATIVA')
  })

  it('renderiza os mesmos dados para o mesmo snapshot e põe o identificador no rodapé', async () => {
    const renderer = { render: vi.fn<PdfRenderer['render']>(async () => pdf) }
    const storage: ReportStorageProvider = { image, readPdf: async () => null, writePdf: async () => {} }
    await renderReportPdf(renderer, source, id, created, storage)
    await renderReportPdf(renderer, structuredClone(source), id, created, storage)

    expect(renderer.render.mock.calls).toHaveLength(2)
    expect(renderer.render.mock.calls[0]).toEqual(renderer.render.mock.calls[1])
    const [html, options] = renderer.render.mock.calls[0]!
    expect(html).toContain('Físico 44,5% · Validado 30%')
    expect(html).toContain('ART-DEMONSTRATIVA')
    expect(html).toContain('Foto DEMONSTRATIVA')
    expect(html).toContain('Serviços concluídos')
    expect(html).toContain('Serviços em execução')
    expect(html).toContain('Serviços não iniciados, suspensos ou aguardando validação')
    expect(html).toContain('não é laudo técnico')
    expect(html).toContain('data:image/png;base64,')
    expect(html).toContain('data:image/jpeg;base64,')
    expect(html).not.toContain('<script>')
    expect(html).not.toContain('photo/display')
    expect(options.footer).toContain(id)
    expect(options.footer).toContain('08/12/2026, 12:00')
    expect(options.footer).toContain('pageNumber')
  })

  it('US-29: mensal e fotográfico têm título próprio; no fotográfico as fotos vêm antes do progresso', async () => {
    const renderer = { render: vi.fn<PdfRenderer['render']>(async () => pdf) }
    const storage: ReportStorageProvider = { image, readPdf: async () => null, writePdf: async () => {} }
    for (const kind of ['progress_weekly', 'progress_monthly', 'photo'] as const) {
      await renderReportPdf(renderer, { ...source, kind }, id, created, storage)
    }
    const [weekly, monthly, photo] = renderer.render.mock.calls.map(([html]) => String(html))
    const order = (html: string) => {
      const photos = html.indexOf('Registro fotográfico')
      const progress = html.indexOf('Progresso total da obra')
      // Título sumido daria -1 e a comparação passaria: os dois têm de estar no HTML.
      expect(photos).toBeGreaterThanOrEqual(0)
      expect(progress).toBeGreaterThanOrEqual(0)
      return photos - progress
    }
    expect(photo).toContain('<h1>Relatório fotográfico</h1>')
    expect(order(photo!)).toBeLessThan(0)
    expect(order(weekly!)).toBeGreaterThan(0)
    expect(order(monthly!)).toBeGreaterThan(0)
    expect(monthly).toContain('<h1>Relatório mensal de andamento</h1>')
    expect(weekly).toContain('<h1>Relatório semanal de andamento</h1>')
    expect(photo).toContain('Foto DEMONSTRATIVA')
  })

  it('atesta os bytes armazenados e recupera gravações sem renderizar novamente', async () => {
    let stored: Uint8Array<ArrayBuffer> | null = null
    const winningPdf = new TextEncoder().encode('%PDF-1.7\nDEMONSTRATIVO armazenado')
    const storage: ReportStorageProvider = {
      image,
      readPdf: async () => stored,
      writePdf: vi.fn(async () => { stored = winningPdf }),
    }
    const renderer = { render: vi.fn<PdfRenderer['render']>(async () => pdf) }
    const first = await storeReportPdf(renderer, source, id, created, storage)
    const retry = await storeReportPdf(renderer, source, id, created, storage)
    expect(first).toEqual({ size: winningPdf.length, hash: createHash('sha256').update(winningPdf).digest('hex') })
    expect(retry).toEqual(first)
    expect(renderer.render).toHaveBeenCalledOnce()
    expect(storage.writePdf).toHaveBeenCalledOnce()
  })

  it('cabe um período com várias fotos em tamanho de tela, na ordem, baixando no máximo 4 por vez', async () => {
    const photos = Array.from({ length: 12 }, (_, n) => ({ ...source.photos[0]!, key: `foto-${n}`, description: `Foto ${n} DEMONSTRATIVA` }))
    let open = 0
    let most = 0
    // ~700 KB em base64 cada, como uma foto de 1920 px: 12 delas (8 MB) passavam do limite antigo de 4 MB.
    const big = vi.fn<ReportStorageProvider['image']>(async (asset) => {
      most = Math.max(most, ++open)
      await new Promise((resolve) => setTimeout(resolve, asset.key === 'foto-0' ? 20 : 1))
      open--
      return `data:${asset.mime};base64,${'A'.repeat(700 * 1024)}`
    })
    const renderer = { render: vi.fn<PdfRenderer['render']>(async () => pdf) }
    await renderReportPdf(renderer, { ...source, logo: null, photos }, id, created, { image: big, readPdf: async () => null, writePdf: async () => {} })
    const html = String(renderer.render.mock.calls[0]![0])
    expect(most).toBe(4)
    const order = [...html.matchAll(/Foto (\d+) DEMONSTRATIVA/g)].map((match) => Number(match[1]))
    expect(order).toEqual(photos.map((_, n) => n))
  })

  it('fotos além do orçamento recusam com a orientação de período menor', async () => {
    const photos = Array.from({ length: 20 }, (_, n) => ({ ...source.photos[0]!, key: `foto-${n}` }))
    const big = vi.fn<ReportStorageProvider['image']>(async (asset) => `data:${asset.mime};base64,${'A'.repeat(700 * 1024)}`)
    const renderer = { render: vi.fn<PdfRenderer['render']>(async () => pdf) }
    await expect(renderReportPdf(renderer, { ...source, logo: null, photos }, id, created, { image: big, readPdf: async () => null, writePdf: async () => {} }))
      .rejects.toThrow('Selecione um período menor')
    expect(renderer.render).not.toHaveBeenCalled()
  })

  it('rejeita objeto armazenado que não é PDF', async () => {
    const storage: ReportStorageProvider = {
      image, readPdf: async () => new TextEncoder().encode('DEMONSTRATIVO'), writePdf: vi.fn(),
    }
    const renderer = { render: vi.fn<PdfRenderer['render']>() }
    await expect(storeReportPdf(renderer, source, id, created, storage)).rejects.toThrow('PDF armazenado inválido')
    expect(renderer.render).not.toHaveBeenCalled()
  })
})
