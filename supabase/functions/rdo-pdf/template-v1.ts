import type { PdfRenderer } from '../_shared/pdf-renderer.ts'
import { barlowLatin400 } from './assets/barlow-latin-400.ts'

type Weather = 'sun' | 'cloud' | 'rain' | 'storm'
type Addendum = { text: string; author_name: string | null; author_id: string; created_at: string; content_hash: string }
type Rdo = {
  report_date: string; closed_at: string; closed_by_name: string | null; closed_by: string; content_hash: string
  weather_morning: Weather; weather_afternoon: Weather; workable_morning: boolean | null; workable_afternoon: boolean | null
  morning_note: string | null; afternoon_note: string | null; no_activity: boolean
  workforce: { role_name: string; own_or_third: 'own' | 'third'; quantity: number }[]
  // US-22: só vêm no payload quando preenchidos (RDOs antigos não têm as chaves).
  equipment?: { role_name: string; own_or_third: 'own' | 'third'; quantity: number }[]
  // US-22: serviços da EAP executados no dia e fotos vinculadas (só legenda e data; o PDF não leva a imagem).
  services?: { node_name: string; note: string | null }[]
  photos?: { description: string | null; captured_at: string | null }[]
  materials_note?: string; visits_note?: string; occurrences_note?: string; pending_note?: string; next_day_plan?: string
  addenda: Addendum[]
}

const extraNotes = [
  ['materials_note', 'Materiais recebidos'], ['visits_note', 'Visitas'], ['occurrences_note', 'Ocorrências'],
  ['pending_note', 'Pendências'], ['next_day_plan', 'Plano do dia seguinte'],
] as const
export type RdoPdfSource = { version: 1; project_name: string; project_code: string; from: string; to: string; reports: Rdo[] }

// Texto do ADR-0006 (o que o PDF não é e o que continua com o profissional), impresso em toda exportação.
export const RDO_PDF_NOTICE = 'Cópia gerada pelo sistema a partir dos registros fechados, com identificador em cada página, '
  + 'data e hora do servidor. Cada RDO e adendo traz o código de integridade (SHA-256) do conteúdo registrado no '
  + 'sistema, que permite conferir se esse registro foi alterado; o código não se refere ao arquivo deste PDF. '
  + 'O fechamento do RDO no sistema é assinatura eletrônica simples. '
  + 'Este PDF não é assinatura qualificada (ICP-Brasil), carimbo de tempo oficial (RFC 3161), laudo, '
  + 'nem substituto de ART/RRT/TRT. O conteúdo técnico e sua validação continuam com o responsável técnico.'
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
  const workforce = report.no_activity ? '<p>Sem atividade registrada no dia.</p>' : `<table>
    <thead><tr><th>Função</th><th>Vínculo</th><th>Pessoas</th></tr></thead>
    <tbody>${report.workforce.map((entry) => `<tr><td>${escape(entry.role_name)}</td>
      <td>${entry.own_or_third === 'own' ? 'Própria' : 'Terceirizada'}</td><td>${quantity.format(entry.quantity)}</td></tr>`).join('')}</tbody>
    </table>`
  const equipment = report.equipment?.length ? `<h3>Equipamentos</h3><table>
    <thead><tr><th>Equipamento</th><th>Origem</th><th>Qtd. (un.)</th></tr></thead>
    <tbody>${report.equipment.map((entry) => `<tr><td>${escape(entry.role_name)}</td>
      <td>${entry.own_or_third === 'own' ? 'Próprio' : 'Locado ou de terceiro'}</td><td>${quantity.format(entry.quantity)}</td></tr>`).join('')}</tbody>
    </table>` : ''
  const notes = extraNotes.filter(([key]) => report[key])
    .map(([key, label]) => `<h3>${label}</h3><p class="note">${escape(report[key]!)}</p>`).join('')
  const addenda = report.addenda.map((item) => `<section class="adendo">
    <p>${escape(item.author_name ?? 'Autor sem nome cadastrado')} · ${dateTime.format(new Date(item.created_at))}</p>
    <p class="note">${escape(item.text)}</p><p class="hash">Código de integridade do adendo (SHA-256) ${escape(item.content_hash)}</p></section>`).join('')
  return `<article><h2>${escape(day(report.report_date))}</h2>
    <p>Fechado no sistema por ${escape(report.closed_by_name ?? 'usuário sem nome cadastrado')} em ${dateTime.format(new Date(report.closed_at))} (horário de Brasília).</p>
    <p class="hash">Código de integridade do RDO (SHA-256) ${escape(report.content_hash)}</p>
    <h3>Clima e condição de trabalho</h3>
    <p>Manhã · Clima: ${weatherLabels[report.weather_morning]} · Condição de trabalho: ${condition(report.workable_morning)}</p>
    ${report.morning_note ? `<p class="note">${escape(report.morning_note)}</p>` : ''}
    <p>Tarde · Clima: ${weatherLabels[report.weather_afternoon]} · Condição de trabalho: ${condition(report.workable_afternoon)}</p>
    ${report.afternoon_note ? `<p class="note">${escape(report.afternoon_note)}</p>` : ''}
    <h3>Efetivo</h3>${workforce}
    ${equipment}${notes}
    ${addenda ? `<h3>Adendos</h3><p>Registros posteriores ao fechamento. Complementam o RDO sem alterá-lo.</p>${addenda}` : ''}</article>`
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
    <span>Exportação ${escape(id)} · gerada em ${dateTime.format(new Date(createdAt))} (Brasília)</span>
    <span>Página <span class="pageNumber"></span> de <span class="totalPages"></span></span></div>`
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; font-src data:">
    <title>Relatório Diário de Obra</title><style>
    @font-face{font-family:Barlow;src:url(data:font/woff2;base64,${barlowLatin400}) format('woff2')}
    body{font:11pt Barlow,sans-serif;color:#222;margin:0} h1,h2,h3{break-after:avoid} h2{border-bottom:1px solid #666}
    table{width:100%;border-collapse:collapse} th,td{text-align:left;padding:4px;border-bottom:1px solid #ddd}
    tr{break-inside:avoid} .adendo{border-left:1px solid #aaa;padding-left:8px} .hash{font-size:9pt;overflow-wrap:anywhere}
    .aviso{border:1px solid #666;padding:6px 8px;font-size:10pt} .note{white-space:pre-wrap;overflow-wrap:anywhere} p,td{overflow-wrap:anywhere}</style></head>
    <body><h1>Relatório Diário de Obra</h1><p>${escape(source.project_code)} · ${escape(source.project_name)}</p>
    <p>Período de ${escape(day(source.from))} a ${escape(day(source.to))}</p>
    <p>Este documento reúne o clima, a condição de trabalho, o efetivo, os equipamentos e as anotações livres registradas pela equipe de obra nos RDOs fechados no período selecionado,
    com os adendos registrados até a geração deste PDF. RDOs ainda abertos não constam.</p>
    <p class="aviso">${RDO_PDF_NOTICE}</p>
    ${source.reports.map(reportHtml).join('')}</body></html>`
  return { html, footer }
}
