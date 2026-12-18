import type { PdfRenderer } from '../_shared/pdf-renderer.ts'
import { barlowLatin400 } from './assets/barlow-latin-400.ts'
import { barlowLatin700 } from './assets/barlow-latin-700.ts'
import { MAX_RDO_HTML_BYTES, RdoPdfTooLargeError, type RdoPdfSource } from './template-v1.ts'

// Template v2 do PDF do RDO. O template v1 fica congelado em template-v1.ts (ADR-0006, adendo de 11/12/2026):
// a fonte congelada (RdoPdfSource, version 1) é a mesma; só o HTML muda.
export { RdoPdfTooLargeError } from './template-v1.ts'
export const RDO_PDF_TEMPLATE_VERSION = 2
export const DEFAULT_APP_NAME = 'Obra360'

type Rdo = RdoPdfSource['reports'][number]

// Texto do ADR-0006 (o que o PDF não é e o que continua com o profissional), impresso em toda exportação.
export const RDO_PDF_NOTICE = 'Cópia gerada pelo sistema a partir dos registros fechados. '
  + 'Cada página traz a obra, o código da exportação e a data e a hora de geração registradas pelo servidor (horário de Brasília). '
  + 'O fechamento do RDO e cada adendo são registrados no sistema como assinatura eletrônica simples (Lei nº 14.063/2020), '
  + 'gravando o usuário que registrou e a data e a hora do servidor. '
  + 'Cada RDO e adendo traz o código de integridade (SHA-256) do conteúdo salvo no sistema, que permite conferir, '
  + 'em confronto com o registro original no sistema, se esse conteúdo foi alterado; esse código não se refere ao arquivo deste PDF. '
  + 'Este arquivo PDF é apenas uma cópia gerada pelo sistema: não possui assinatura eletrônica avançada nem qualificada (ICP-Brasil), '
  + 'não tem carimbo do tempo oficial emitido por entidade credenciada (padrão RFC 3161), não é laudo técnico e não substitui ART, RRT ou TRT. '
  + 'O fechamento no sistema não equivale à validação técnica; o conteúdo técnico e sua validação continuam sob responsabilidade do responsável técnico.'

const dateTime = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'medium' })
const weekday = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long' })
const quantity = new Intl.NumberFormat('pt-BR')
const weatherLabels: Record<string, string> = { sun: 'Ensolarado', cloud: 'Nublado', rain: 'Chuva', storm: 'Tempestade' }
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const day = (value: string) => value.slice(0, 10).split('-').reverse().join('/')
const weekdayOf = (value: string) => {
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`)
  return Number.isNaN(date.getTime()) ? '' : weekday.format(date)
}
const weather = (value: string) => weatherLabels[value] ?? 'Não informado'
const condition = (value: boolean | null) => value === null ? 'Não informada' : value ? 'Praticável' : 'Impraticável'
// Código curto e legível de um identificador interno: os 8 primeiros caracteres, em maiúsculas.
const shortCode = (id: string) => id.replace(/-/g, '').slice(0, 8).toUpperCase()
const stamp = (value: string) => `${dateTime.format(new Date(value))} (horário de Brasília, registro do servidor)`

function table(head: string[], rows: string[][], numericLast: boolean, foot = '') {
  const cell = (tag: string, text: string, index: number) => `<${tag}${tag === 'th' ? ' scope="col"' : ''}${numericLast && index === head.length - 1 ? ' class="num"' : ''}>${text}</${tag}>`
  return `<table><thead><tr>${head.map((text, i) => cell('th', text, i)).join('')}</tr></thead>
    <tbody>${rows.map((row) => `<tr>${row.map((text, i) => cell('td', text, i)).join('')}</tr>`).join('')}</tbody>${foot}</table>`
}

const extraNotes = [
  ['materials_note', 'Materiais recebidos'], ['visits_note', 'Visitas'], ['occurrences_note', 'Ocorrências'],
  ['pending_note', 'Pendências'], ['next_day_plan', 'Plano do dia seguinte'],
] as const

function reportHtml(report: Rdo) {
  const total = report.workforce.reduce((sum, entry) => sum + entry.quantity, 0)
  const workforce = report.no_activity ? '<p>Sem atividade na obra neste dia; sem efetivo em campo.</p>'
    : report.workforce.length === 0 ? '<p>Sem efetivo registrado.</p>'
      : table(['Função', 'Contratação', 'Pessoas'], report.workforce.map((entry) => [escape(entry.role_name),
        entry.own_or_third === 'own' ? 'Própria' : 'Terceirizada', quantity.format(entry.quantity)]), true,
      `<tfoot><tr><th scope="row" colspan="2">Total de pessoas no dia</th><td class="num">${quantity.format(total)}</td></tr></tfoot>`)
  const equipment = report.equipment?.length ? `<h3>Equipamentos</h3>${table(['Equipamento', 'Posse', 'Quantidade'],
    report.equipment.map((entry) => [escape(entry.role_name), entry.own_or_third === 'own' ? 'Próprio' : 'Locado ou de terceiros',
      quantity.format(entry.quantity)]), true)}` : ''
  const services = report.services?.length ? `<h3>Serviços executados</h3>${table(['Serviço', 'Observação'],
    report.services.map((entry) => [escape(entry.node_name), entry.note ? escape(entry.note) : '—']), false)}` : ''
  // Fotos: só a contagem e as legendas. A imagem fica no sistema, com o código de integridade (SHA-256) no RDO.
  const photos = report.photos?.length ? `<h3>Fotos do dia</h3><p>${quantity.format(report.photos.length)} foto(s) vinculada(s) ao RDO; as imagens ficam guardadas no sistema.</p>
    <ol>${report.photos.map((photo) => `<li>${escape(photo.description ?? 'Sem legenda')}${photo.captured_at ? ` · capturada em ${dateTime.format(new Date(photo.captured_at))} (relógio do aparelho)` : ''}</li>`).join('')}</ol>` : ''
  const notes = extraNotes.filter(([key]) => report[key])
    .map(([key, label]) => `<h3>${label}</h3><p class="note">${escape(report[key]!)}</p>`).join('')
  const addenda = report.addenda.map((item, index) => `<section class="adendo">
    <p>Adendo nº ${index + 1} · ${escape(item.author_name ?? `Usuário sem nome cadastrado (identificador ${shortCode(item.author_id)})`)} · ${stamp(item.created_at)}</p>
    <p class="note">${escape(item.text)}</p><p class="hash">Código de integridade do adendo (SHA-256): ${escape(item.content_hash)}</p></section>`).join('')
  const closer = report.closed_by_name ?? `Usuário sem nome cadastrado (identificador ${shortCode(report.closed_by)})`
  const label = weekdayOf(report.report_date)
  return `<article><h2>RDO de ${label ? `${label}, ` : ''}${escape(day(report.report_date))}</h2>
    <p>Fechado no sistema por ${escape(closer)} em ${stamp(report.closed_at)}.</p>
    <p class="hash">Código de integridade do RDO (SHA-256): ${escape(report.content_hash)}</p>
    <h3>Clima e condição de trabalho</h3>
    <p>Manhã · Clima: ${weather(report.weather_morning)} · Condição de trabalho: ${condition(report.workable_morning)}</p>
    ${report.morning_note ? `<p class="note">${escape(report.morning_note)}</p>` : ''}
    <p>Tarde · Clima: ${weather(report.weather_afternoon)} · Condição de trabalho: ${condition(report.workable_afternoon)}</p>
    ${report.afternoon_note ? `<p class="note">${escape(report.afternoon_note)}</p>` : ''}
    <h3>Efetivo</h3>${workforce}
    ${equipment}${services}${photos}${notes}
    ${addenda ? `<h3>Adendos</h3><p>Registros posteriores ao fechamento. Complementam o RDO sem alterá-lo.</p>${addenda}` : ''}</article>`
}

export function renderRdoPdf(renderer: PdfRenderer, source: RdoPdfSource, id: string, createdAt: string, options: { appName?: string } = {}) {
  const { html, footer } = rdoPdfTemplateV2(source, id, createdAt, options.appName?.trim() || DEFAULT_APP_NAME)
  if (new TextEncoder().encode(html).length > MAX_RDO_HTML_BYTES) return Promise.reject(new RdoPdfTooLargeError())
  return renderer.render(html, { footer })
}

export function rdoPdfTemplateV2(source: RdoPdfSource, id: string, createdAt: string, appName = DEFAULT_APP_NAME) {
  const period = `${day(source.from)} a ${day(source.to)}`
  const footer = `<div style="font:9px sans-serif;width:100%;padding:0 14mm;display:flex;justify-content:space-between;gap:8px">
    <span>Obra ${escape(source.project_code)} · Código da exportação: ${escape(shortCode(id))} · PDF gerado em ${stamp(createdAt)}</span>
    <span style="white-space:nowrap">Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`
  const body = source.reports.length === 0
    ? `<p>Nenhum Relatório Diário de Obra fechado com data do RDO no período de ${escape(period)}. Dias sem RDO lançado e RDOs ainda abertos não constam deste documento.</p>`
    : source.reports.map(reportHtml).join('')
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
    <title>${escape(`RDO · ${source.project_code} · ${source.project_name} · ${period}`)}</title><style>
    @page{size:A4;margin:14mm 14mm 20mm}
    @font-face{font-family:Barlow;src:url(data:font/woff2;base64,${barlowLatin400}) format('woff2')}
    @font-face{font-family:Barlow;font-weight:700;src:url(data:font/woff2;base64,${barlowLatin700}) format('woff2')}
    body{font:11pt/1.4 Barlow,sans-serif;color:#222;margin:0} h1,h2,h3,th{font-weight:700} h1,h2,h3{break-after:avoid} h2{border-bottom:1px solid #666}
    table{width:100%;border-collapse:collapse} th,td{text-align:left;padding:4px;border-bottom:1px solid #ddd} .num{text-align:right}
    tr{break-inside:avoid} .adendo{border-left:1px solid #aaa;padding-left:8px} .hash{font-size:9pt;overflow-wrap:anywhere}
    .aviso{border:1px solid #666;padding:6px 8px;font-size:10pt} .note{white-space:pre-wrap;overflow-wrap:anywhere} p,td{overflow-wrap:anywhere}</style></head>
    <body><h1>Relatório Diário de Obra</h1><p><strong>Obra:</strong> ${escape(source.project_code)} · ${escape(source.project_name)}</p>
    <p><strong>Período:</strong> de ${escape(day(source.from))} a ${escape(day(source.to))}</p>
    <p>Documento gerado pelo sistema ${escape(appName)}. Reúne o clima, a condição de trabalho, o efetivo, os equipamentos e as anotações
    (materiais recebidos, visitas, ocorrências, pendências e plano do dia seguinte, quando preenchidos) registrados pela equipe de obra nos RDOs fechados
    cuja data do RDO está no período selecionado (vale a data do RDO, não a do fechamento), com os adendos registrados até a geração deste PDF.
    Dias sem RDO lançado e RDOs ainda abertos não constam.</p>
    <p class="aviso">${RDO_PDF_NOTICE}</p>
    ${body}</body></html>`
  return { html, footer }
}
