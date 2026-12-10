import type { PdfRenderer } from '../_shared/pdf-renderer.ts'
import { barlowLatin400 } from './assets/barlow-latin-400.ts'

type Weather = 'sun' | 'cloud' | 'rain' | 'storm'
type Addendum = { text: string; author_name: string | null; author_id: string; created_at: string; content_hash: string }
type Rdo = {
  report_date: string; closed_at: string; closed_by_name: string | null; closed_by: string; content_hash: string
  weather_morning: Weather; weather_afternoon: Weather; workable_morning: boolean | null; workable_afternoon: boolean | null
  morning_note: string | null; afternoon_note: string | null; no_activity: boolean
  workforce: { role_name: string; own_or_third: 'own' | 'third'; quantity: number }[]
  addenda: Addendum[]
}
export type RdoPdfSource = { version: 1; project_name: string; project_code: string; from: string; to: string; reports: Rdo[] }

const dateTime = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
})
const quantity = new Intl.NumberFormat('pt-BR')
const weatherLabels: Record<Weather, string> = { sun: 'Ensolarado', cloud: 'Nublado', rain: 'Chuva', storm: 'Tempestade' }
const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const day = (value: string) => value.split('-').reverse().join('/')
const condition = (value: boolean | null) => value === null ? 'Não informada' : value ? 'Praticável' : 'Impraticável'

function reportHtml(report: Rdo) {
  const workforce = report.no_activity ? '<p>Sem atividade no dia.</p>' : `<table>
    <thead><tr><th>Função</th><th>Origem</th><th>Pessoas</th></tr></thead>
    <tbody>${report.workforce.map((entry) => `<tr><td>${escape(entry.role_name)}</td>
      <td>${entry.own_or_third === 'own' ? 'Própria' : 'Terceirizada'}</td><td>${quantity.format(entry.quantity)}</td></tr>`).join('')}</tbody>
    </table>`
  const addenda = report.addenda.map((item) => `<section class="adendo">
    <p>${escape(item.author_name ?? `Autor ${item.author_id}`)} · ${dateTime.format(new Date(item.created_at))}</p>
    <p class="note">${escape(item.text)}</p><p class="hash">SHA-256 ${escape(item.content_hash)}</p></section>`).join('')
  return `<article><h2>${escape(day(report.report_date))}</h2>
    <p>Fechado por ${escape(report.closed_by_name ?? `usuário ${report.closed_by}`)} em ${dateTime.format(new Date(report.closed_at))}.</p>
    <p class="hash">SHA-256 do RDO ${escape(report.content_hash)}</p>
    <h3>Clima e condição de trabalho</h3>
    <p>Manhã · ${weatherLabels[report.weather_morning]} · ${condition(report.workable_morning)}</p>
    ${report.morning_note ? `<p class="note">${escape(report.morning_note)}</p>` : ''}
    <p>Tarde · ${weatherLabels[report.weather_afternoon]} · ${condition(report.workable_afternoon)}</p>
    ${report.afternoon_note ? `<p class="note">${escape(report.afternoon_note)}</p>` : ''}
    <h3>Efetivo</h3>${workforce}
    ${addenda ? `<h3>Adendos</h3>${addenda}` : ''}</article>`
}

// Teto do HTML enviado ao renderizador externo, medido em bytes UTF-8 (inclui a fonte embutida).
export const MAX_RDO_HTML_BYTES = 4 * 1024 * 1024
export class RdoPdfTooLargeError extends Error {
  constructor() {
    super('O conteúdo do período é grande demais para um único PDF. Selecione um período menor.')
  }
}

export function renderRdoPdf(renderer: PdfRenderer, source: RdoPdfSource, id: string, createdAt: string) {
  const { html, footer } = rdoPdfTemplateV1(source, id, createdAt)
  if (new TextEncoder().encode(html).length > MAX_RDO_HTML_BYTES) return Promise.reject(new RdoPdfTooLargeError())
  return renderer.render(html, { footer })
}

function rdoPdfTemplateV1(source: RdoPdfSource, id: string, createdAt: string) {
  const footer = `<div style="font:9px sans-serif;width:100%;padding:0 14mm;display:flex;justify-content:space-between">
    <span>${escape(id)} · ${dateTime.format(new Date(createdAt))} (Brasília)</span>
    <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
    <title>Relatório Diário de Obra</title><style>
    @font-face{font-family:Barlow;src:url(data:font/woff2;base64,${barlowLatin400}) format('woff2')}
    body{font:11pt Barlow,sans-serif;color:#222;margin:0} h1,h2,h3{break-after:avoid} h2{border-bottom:1px solid #666}
    table{width:100%;border-collapse:collapse} th,td{text-align:left;padding:4px;border-bottom:1px solid #ddd}
    tr{break-inside:avoid} .adendo{border-left:1px solid #aaa;padding-left:8px} .hash{font-size:9pt;overflow-wrap:anywhere}
    .note{white-space:pre-wrap;overflow-wrap:anywhere} p,td{overflow-wrap:anywhere}</style></head>
    <body><h1>Relatório Diário de Obra</h1><p>${escape(source.project_code)} · ${escape(source.project_name)}</p>
    <p>Período de ${escape(day(source.from))} a ${escape(day(source.to))}</p>
    <p>Esta cópia documental reúne clima, condição de trabalho e efetivo dos RDOs fechados no período selecionado,
    com os adendos registrados até a preparação da exportação. A validação técnica do conteúdo cabe ao responsável técnico.</p>
    ${source.reports.map(reportHtml).join('')}</body></html>`
  return { html, footer }
}
