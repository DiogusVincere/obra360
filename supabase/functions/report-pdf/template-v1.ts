import { isPdf, type PdfRenderer } from '../_shared/pdf-renderer.ts'
import { barlowLatin400 } from '../rdo-pdf/assets/barlow-latin-400.ts'

export type ReportKind = 'progress_weekly' | 'progress_monthly' | 'photo'
export type ReportImage = { key: string; mime: string; hash?: string; etag?: string }
export type ReportSource = {
  version: 1; kind: ReportKind; from: string; to: string
  company: string; color: string | null; logo: ReportImage | null
  project: string; code: string; clients: string[]
  responsibilities: { name: string; type: string; number: string }[]
  progress_at: string | null; physical: number | null; validated: number | null; weights_defaulted: boolean
  services: { name: string; stage?: string | null; status: string; physical: number | null; validated: number | null }[]
  photos: (ReportImage & { description: string | null; at: string })[]
}

const titles = {
  progress_weekly: 'Relatório semanal de andamento',
  progress_monthly: 'Relatório mensal de andamento',
  photo: 'Relatório fotográfico',
}
const status = { not_started: 'Não iniciado', in_progress: 'Em execução', finished: 'Execução finalizada', suspended: 'Suspenso' }
const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })
const number = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })
const timestamp = (value: string) => dateTime.format(new Date(value))
const day = (value: string) => value.split('-').reverse().join('/')
const percent = (value: number | null) => value === null ? 'Não publicado' : `${number.format(value)}%`
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

// Imagens em base64 no HTML. As fotos são a variante display (até 1920 px, JPEG 0,75: ~0,3-0,7 MB cada); a miniatura
// (320 px) fica ilegível impressa. 12 MB em base64 são ~9 MB de JPEG, ~15-30 fotos, e o Chrome embute o JPEG como está:
// o PDF fica abaixo dos 15 MB de MAX_PDF_BYTES. Memória da função (256 MB no Supabase, conferir na data): o HTML existe
// ~4 vezes ao mesmo tempo (texto, TextEncoder da checagem, JSON do pedido, corpo enviado) = ~50 MB, mais até 30 MB do PDF
// recebido e 4 fotos em leitura. shortcut: período com mais fotos que isso recusa; para cobrir 60 fotos, variante média no upload.
export const REPORT_IMAGE_BUDGET = 12 * 1024 * 1024
const PHOTOS_AT_ONCE = 4

export class ReportTooLargeError extends Error {
  constructor() {
    super('O relatório excede o limite de tamanho. Selecione um período menor.')
  }
}

export async function sha256(bytes: Uint8Array<ArrayBuffer>) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes))
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('')
}

export interface ReportStorageProvider {
  image(asset: ReportImage, maxBytes: number): Promise<string>
  readPdf(): Promise<Uint8Array<ArrayBuffer> | null>
  writePdf(bytes: Uint8Array<ArrayBuffer>): Promise<void>
}

export async function renderReportPdf(
  renderer: PdfRenderer, source: ReportSource, id: string, createdAt: string, storage: ReportStorageProvider,
) {
  if (source.version !== 1) throw new Error('Versão de relatório indisponível')
  let remaining = REPORT_IMAGE_BUDGET
  const image = async (asset: ReportImage) => {
    const src = await storage.image(asset, Math.floor(remaining * 3 / 4))
    remaining -= src.length
    if (remaining < 0) throw new ReportTooLargeError()
    if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(src)) throw new Error('Imagem inválida')
    return src
  }
  const logo = source.logo ? `<img class="logo" src="${await image(source.logo)}" alt="">` : ''
  const photos = []
  // Baixa de 4 em 4: uma a uma, 60 fotos lentas passariam do tempo da função.
  for (let start = 0; start < source.photos.length; start += PHOTOS_AT_ONCE) {
    const batch = source.photos.slice(start, start + PHOTOS_AT_ONCE)
    const sources = await Promise.all(batch.map(image))
    batch.forEach((photo, index) => photos.push(`<figure><img src="${sources[index]}" alt="Foto do serviço, ${timestamp(photo.at)}"><figcaption>${timestamp(photo.at)}
      ${photo.description ? ` · ${escape(photo.description)}` : ''}</figcaption></figure>`))
  }
  const completed = (item: ReportSource['services'][number]) => item.status === 'finished' && item.validated === 100
  const serviceList = (label: string, items: ReportSource['services']) => `<h3>${label}</h3>${
    items.length === 0 ? '<p>Nenhum serviço na seleção.</p>' : `<ul>${items.map((item) =>
      `<li>${item.stage ? `${escape(item.stage)} / ` : ''}${escape(item.name)}
      · ${item.status === 'finished' && !completed(item) ? 'Execução finalizada, validação pendente' : status[item.status as keyof typeof status] ?? 'Pendente'}
      · físico ${percent(item.physical)}
      · validado ${percent(item.validated)}</li>`).join('')}</ul>`
  }`
  const color = source.color && /^#[0-9a-f]{6}$/i.test(source.color) ? source.color : '#253f56'
  const date = timestamp(createdAt)
  const gallery = `<h2>Registro fotográfico</h2>${photos.join('') || '<p>Nenhuma foto disponível no período.</p>'}`
  const html = `<!doctype html><html lang="pt-BR"><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:; img-src data:">
    <style>
    @font-face{font-family:Barlow;src:url(data:font/woff2;base64,${barlowLatin400}) format('woff2')}
    body{font:12pt Barlow,sans-serif;color:#17232e} h1,h2,h3{color:${color};break-after:avoid}
    header{border-bottom:3px solid ${color};padding-bottom:8px}.logo{max-width:150px;max-height:66px}
    figure{margin:12px 0;break-inside:avoid}figure img{max-width:100%;max-height:230mm}
    li{margin:4px 0}figcaption,li,p{overflow-wrap:anywhere} footer{font-size:10pt}
    </style><body><header>${logo}<p>${escape(source.company)}</p><h1>${titles[source.kind]}</h1></header>
    <p><strong>Obra</strong> ${escape(source.project)}${source.code ? ` · ${escape(source.code)}` : ''}</p>
    <p><strong>Cliente</strong> ${source.clients.map(escape).join(', ') || 'Não informado'}</p>
    <p><strong>Responsabilidade técnica</strong> ${source.responsibilities.map((rt) =>
      `${escape(rt.name)} · ${rt.number ? `${escape(rt.type)} nº ${escape(rt.number)}`
        : 'registro de responsabilidade técnica não informado'}`).join('; ') || 'Não informada'}</p>
    <p><strong>Período</strong> ${day(source.from)} a ${day(source.to)} · <strong>Geração</strong> ${date}</p>
    ${source.kind === 'photo' ? gallery : ''}
    <h2>Progresso total da obra</h2>
    <p>Físico ${percent(source.physical)} · Validado ${percent(source.validated)}</p>
    <p>Físico: avanço executado informado pela equipe de obra. Validado: parcela do avanço conferida pelo engenheiro
    responsável. Os percentuais são indicativos e não constituem medição contratual.</p>
    ${source.progress_at ? `<p>Dados de progresso até ${timestamp(source.progress_at)}</p>` : ''}
    ${source.weights_defaulted ? '<p>Em parte dos serviços não há peso definido. Nesses grupos o percentual foi calculado como média simples, e o resultado é aproximado.</p>' : ''}
    ${serviceList('Serviços concluídos e validados', source.services.filter(completed))}
    ${serviceList('Serviços em execução', source.services.filter((item) => item.status === 'in_progress'))}
    ${serviceList('Serviços não iniciados, suspensos ou aguardando validação', source.services.filter((item) => !completed(item) && item.status !== 'in_progress'))}
    ${source.kind === 'photo' ? '' : gallery}
    <footer>Este relatório registra os dados informados para o período e não é laudo técnico, boletim de medição nem
    aceite de obra. Não substitui ART, RRT ou TRT. A conferência técnica e a responsabilidade pelo conteúdo cabem ao
    responsável técnico indicado acima.</footer>
    </body></html>`
  if (new TextEncoder().encode(html).length > REPORT_IMAGE_BUDGET + 1024 * 1024) throw new ReportTooLargeError()
  const footer = `<div style="font:9px Arial;width:100%;margin:0 14mm;display:flex;justify-content:space-between">
    <span>Relatório ${escape(id)} · Geração ${date}</span><span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`
  return renderer.render(html, { footer })
}

export async function storeReportPdf(
  renderer: PdfRenderer, source: ReportSource, id: string, createdAt: string, storage: ReportStorageProvider,
) {
  let bytes = await storage.readPdf()
  if (!bytes) {
    const rendered = await renderReportPdf(renderer, source, id, createdAt, storage)
    if (!isPdf(rendered)) throw new Error('Renderizador retornou um PDF inválido')
    await storage.writePdf(rendered)
    bytes = await storage.readPdf()
  }
  if (!bytes || !isPdf(bytes)) throw new Error('PDF armazenado inválido')
  return { size: bytes.length, hash: await sha256(bytes) }
}
