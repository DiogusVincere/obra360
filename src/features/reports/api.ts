import { supabase } from '@/services/supabase'
import { config } from '@/shared/config'
import { errorMessage } from '@/shared/lib/errors'

export const reportTitles = {
  progress_weekly: 'Relatório semanal de andamento',
  progress_monthly: 'Relatório mensal de andamento',
  photo: 'Relatório fotográfico',
}
export type ReportKind = keyof typeof reportTitles

export function reportTitle(kind: string) {
  return reportTitles[kind as ReportKind] ?? 'Relatório'
}

async function callReportPdf<T>(body: object) {
  const { data, error } = await supabase.functions.invoke<T>('report-pdf', { body })
  if (error?.context instanceof Response) {
    const result = await error.context.json().catch(() => null)
    if (typeof result?.message === 'string') throw new Error(result.message)
  }
  if (error) throw error
  if (!data) throw new Error('Relatório indisponível.')
  return data
}

interface ReportStorageProvider {
  generate(input: {
    orgId: string; projectId: string; reportId: string; kind: ReportKind; from: string; to: string; publish: boolean
  }): Promise<{ id: string; sha256: string }>
  signedUrl(reportId: string): Promise<string>
  sharedUrl(token: string): Promise<string>
  download(signedUrl: string, expectedHash?: string): Promise<Blob>
}

async function signedUrl(input: object) {
  const { path } = await callReportPdf<{ path: string }>(input)
  const prefix = '/storage/v1/object/sign/org-files/org/'
  if (typeof path !== 'string' || !path.startsWith(prefix)) throw new Error('Link de PDF inválido.')
  const url = new URL(path, config.supabaseUrl)
  const expectedPath = /^\/storage\/v1\/object\/sign\/org-files\/org\/[a-f0-9-]{36}\/project\/[a-f0-9-]{36}\/reports\/[a-f0-9-]{36}\/display$/
  if (url.origin !== new URL(config.supabaseUrl).origin || !expectedPath.test(url.pathname)
    || !url.searchParams.get('token')) throw new Error('Link de PDF inválido.')
  return url.href
}

export const reportStorage: ReportStorageProvider = {
  generate: (input) => callReportPdf({ action: 'generate', ...input }),
  signedUrl: (reportId) => signedUrl({ action: 'open', reportId }),
  sharedUrl: (token) => signedUrl({ action: 'shared', token }),
  async download(url, expectedHash) {
    const response = await fetch(url, { referrerPolicy: 'no-referrer', cache: 'no-store' })
    if (!response.ok || response.headers.get('content-type')?.split(';')[0] !== 'application/pdf') {
      throw new Error('PDF indisponível.')
    }
    const file = await response.blob()
    if (expectedHash) {
      const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
      const hash = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
      if (hash !== expectedHash) throw new Error('O PDF não corresponde à versão publicada.')
    }
    return file
  },
}

export async function listReports(orgId: string, projectId: string) {
  const { data, error } = await supabase.from('report_snapshots')
    .select('id,kind,period_start,period_end,generated_at,publish_to_client,withdrawn_at')
    .eq('organization_id', orgId).eq('project_id', projectId).order('generated_at', { ascending: false })
  if (error) throw error
  return data
}

export async function listReportLinks(orgId: string, projectId: string) {
  const { data, error } = await supabase.from('shared_links')
    .select('id,report_snapshot_id,expires_at,revoked_at,access_count')
    .eq('organization_id', orgId).eq('project_id', projectId).order('created_at', { ascending: false })
  if (error) throw error
  return data
}

export async function createReportLink(reportId: string, days: number) {
  const { data, error } = await supabase.rpc('create_report_link', { p_report: reportId, p_days: days })
  if (error) throw error
  if (!data || typeof data !== 'object' || Array.isArray(data) || typeof data.token !== 'string'
    || !/^[a-f0-9]{64}$/.test(data.token)) throw new Error('Link indisponível.')
  return new URL(`/relatorio#${data.token}`, window.location.origin).href
}

export async function revokeReportLink(linkId: string) {
  const { error } = await supabase.rpc('revoke_report_link', { p_link: linkId })
  if (error) throw error
}

export async function withdrawReport(reportId: string) {
  const { error } = await supabase.rpc('withdraw_report', { p_report: reportId })
  if (error) throw error
}

export type InternalReport = Awaited<ReturnType<typeof listReports>>[number]
export type ReportLink = Awaited<ReturnType<typeof listReportLinks>>[number]

const dateTime = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo' })
export const formatReportTime = (date: string) => dateTime.format(new Date(date))
export const formatReportDay = (date: string) => date.split('-').reverse().join('/')
// Mensagens internas do banco viram texto de tela; o resto segue a regra geral (código conhecido ou texto em pt-BR).
const reportMessages: [RegExp, string][] = [
  [/Reserva de geração/i, 'Já existe uma geração em andamento deste relatório. Aguarde alguns instantes.'],
  [/PDF indisponível no armazenamento/i, 'Não foi possível localizar o arquivo do relatório. Gere novamente.'],
  [/imutável/i, 'Relatórios emitidos não podem ser alterados. Gere um novo relatório.'],
]
export const reportError = (error: unknown, fallback: string) => {
  const message = typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string'
    ? error.message : ''
  if (!message) return fallback
  const known = reportMessages.find(([pattern]) => pattern.test(message))
  return known ? known[1] : errorMessage(error)
}
