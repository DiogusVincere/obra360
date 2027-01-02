import { supabase } from '@/services/supabase'
import { NO_ABORT } from '@/shared/lib/abort'
import { withStatus } from '@/features/offline/errors'
import { readAllPages } from '@/shared/lib/pages'
import type { Tables, Database } from '@/shared/types/database'

export type Report = Tables<'daily_reports'>
export type Addendum = Tables<'daily_report_addenda'>
export type Weather = Database['public']['Enums']['daily_report_weather']
export type Workforce = Pick<Tables<'daily_report_entries'>, 'id' | 'role_name' | 'own_or_third' | 'quantity'>
// Equipamentos usam o mesmo formato do efetivo: descrição em role_name, próprio ou terceiro e quantidade inteira.
export type Equipment = Workforce
type EntryRow = Workforce & { type: string }
const entryColumns = 'id, type, role_name, own_or_third, quantity'
// Serviço da EAP executado no dia e fotos vinculadas (US-22). Opcionais: o RDO fecha sem eles.
export type ReportService = { id: string; wbs_node_id: string; node_name: string; note: string | null }
export type ServiceOption = { id: string; name: string }
const sideColumns = 'daily_report_services(id, wbs_node_id, node_name, note), daily_report_photos(attachment_id)'

function splitSide(row: { daily_report_services?: ReportService[] | null; daily_report_photos?: { attachment_id: string }[] | null }) {
  return {
    services: [...(row.daily_report_services ?? [])].sort((a, b) => a.id.localeCompare(b.id)),
    photos: (row.daily_report_photos ?? []).map((photo) => photo.attachment_id).sort(),
  }
}

/** Serviços ativos da EAP da obra, para escolher no RDO. */
export async function listServiceOptions(orgId: string, projectId: string, signal: AbortSignal = NO_ABORT): Promise<ServiceOption[]> {
  const data = await readAllPages((from, to) => supabase.from('wbs_nodes').select('id, parent_id, kind, name, active')
    .eq('organization_id', orgId).eq('project_id', projectId).order('path').order('id').range(from, to)
    .retry(false).abortSignal(signal), signal)
  // Um grupo inativo tira a subárvore inteira, como no banco (a ordem por path traz o pai antes dos filhos).
  const off = new Set<string>()
  return data.filter((node) => {
    if (!node.active || (node.parent_id && off.has(node.parent_id))) { off.add(node.id); return false }
    return node.kind === 'service'
  }).map(({ id, name }) => ({ id, name }))
}

/** A regra do envio de foto (can_update_project_services): admin e engenheiro, ou colaborador com a permissão na obra. */
export async function canSendPhotos(orgId: string, projectId: string, userId: string, signal: AbortSignal = NO_ABORT) {
  const { data, error } = await supabase.from('project_members').select('can_update_services')
    .eq('organization_id', orgId).eq('project_id', projectId).eq('profile_id', userId).is('archived_at', null)
    .retry(false).abortSignal(signal).maybeSingle()
  if (error) throw error
  return !!data?.can_update_services
}

function splitEntries(rows: EntryRow[] | null | undefined) {
  const pick = (type: string) => (rows ?? []).filter((row) => row.type === type)
    .map(({ id, role_name, own_or_third, quantity }) => ({ id, role_name, own_or_third, quantity }))
  return { workforce: pick('workforce'), equipment: pick('equipment') }
}

// Leituras do RDO: o cache do aparelho é o plano B (cachedRead). Sem a nova tentativa automática do postgrest-js
// em GET (1 s + 2 s + 4 s), elas falham na hora quando o servidor está inalcançável e a tela cai na cópia do
// aparelho em vez de esperar ~7 s (ADR-0003, OFFLINE-02).
export async function readProject(orgId: string, projectId: string, signal: AbortSignal = NO_ABORT) {
  const { data, error } = await supabase.from('projects').select('name, status, archived_at')
    .eq('organization_id', orgId).eq('id', projectId).retry(false).abortSignal(signal).maybeSingle()
  if (error) throw error
  return data
}

export async function listReportDates(orgId: string, projectId: string, signal: AbortSignal = NO_ABORT) {
  const { data, error } = await supabase.from('daily_reports').select('report_date, status')
    .eq('organization_id', orgId).eq('project_id', projectId).order('report_date', { ascending: false }).limit(30).retry(false).abortSignal(signal)
  if (error) throw error
  return data
}

export async function readReport(orgId: string, projectId: string, date: string, signal: AbortSignal = NO_ABORT) {
  // A revisão, o efetivo e os equipamentos precisam vir do mesmo snapshot. O banco limita cada lista a 200 linhas.
  const result = await supabase.from('daily_reports').select(`*, daily_report_entries(${entryColumns}), ${sideColumns}`)
    .eq('organization_id', orgId).eq('project_id', projectId).eq('report_date', date)
    .order('id', { referencedTable: 'daily_report_entries' }).retry(false).abortSignal(signal).maybeSingle()
  if (result.error) throw result.error
  if (!result.data) {
    const previousDay = new Date(`${date}T00:00:00Z`)
    previousDay.setUTCDate(previousDay.getUTCDate() - 1)
    const previous = await supabase.from('daily_reports').select(`report_date, daily_report_entries(${entryColumns})`)
      .eq('organization_id', orgId).eq('project_id', projectId).eq('report_date', previousDay.toISOString().slice(0, 10))
      .order('id', { referencedTable: 'daily_report_entries' }).retry(false).abortSignal(signal).maybeSingle()
    if (previous.error) throw previous.error
    const { workforce, equipment } = splitEntries(previous.data?.daily_report_entries)
    return {
      report: null, addenda: [] as Addendum[], workforce, equipment, services: [] as ReportService[], photos: [] as string[],
      suggestedFrom: workforce.length || equipment.length ? previous.data?.report_date ?? null : null,
    }
  }
  const { daily_report_entries: entries, daily_report_services, daily_report_photos, ...report } = result.data
  const { workforce, equipment } = splitEntries(entries)
  const { services, photos } = splitSide({ daily_report_services, daily_report_photos })
  if (report.status === 'draft') return { report, workforce, equipment, services, photos, addenda: [] as Addendum[], suggestedFrom: null }
  const addenda = await supabase.from('daily_report_addenda').select('*').eq('organization_id', orgId)
    .eq('project_id', projectId).eq('daily_report_id', report.id).order('created_at').order('id').retry(false).abortSignal(signal)
  if (addenda.error) throw addenda.error
  return { report, workforce, equipment, services, photos, addenda: addenda.data, suggestedFrom: null }
}

export type DraftInput = {
  orgId: string
  projectId: string
  id: string
  date: string
  revision: number
  morning: Weather | null
  afternoon: Weather | null
  workableMorning: boolean | null
  workableAfternoon: boolean | null
  morningNote: string
  afternoonNote: string
  noActivity: boolean
  workforce: Workforce[]
  // Opcionais: envios antigos da fila não os têm e, sem eles, o servidor preserva o que já estava gravado.
  equipment?: Equipment[]
  materialsNote?: string
  visitsNote?: string
  occurrencesNote?: string
  pendingNote?: string
  nextDayPlan?: string
  // Serviços executados (id do aparelho, serviço da EAP, observação) e identificadores das fotos do dia.
  services?: { id: string; wbs_node_id: string; node_name: string; note: string | null }[]
  photos?: string[]
}

export async function saveDraft(input: DraftInput, operationId?: string, signal?: AbortSignal) {
  const request = supabase.rpc('save_daily_report_draft', {
    p_org: input.orgId, p_project: input.projectId, p_report: input.id, p_date: input.date, p_revision: input.revision,
    p_morning: input.morning ?? undefined, p_afternoon: input.afternoon ?? undefined,
    p_workable_morning: input.workableMorning ?? undefined, p_workable_afternoon: input.workableAfternoon ?? undefined,
    p_workforce: input.workforce, p_no_activity: input.noActivity,
    p_morning_note: input.morningNote, p_afternoon_note: input.afternoonNote,
    p_operation: operationId,
    p_equipment: input.equipment, p_materials_note: input.materialsNote, p_visits_note: input.visitsNote,
    p_occurrences_note: input.occurrencesNote, p_pending_note: input.pendingNote, p_next_day_plan: input.nextDayPlan,
    p_services: input.services?.map(({ id, wbs_node_id, note }) => ({ id, wbs_node_id, note })),
    p_photos: input.photos,
  })
  const { data, error, status } = await (signal ? request.abortSignal(signal) : request)
  if (error) throw withStatus(error, status)
  return data
}

export async function closeReport(reportId: string, revision: number) {
  const { error } = await supabase.rpc('close_daily_report', { p_report: reportId, p_revision: revision })
  if (error) throw error
}

export async function addAddendum(reportId: string, id: string, text: string) {
  const { error } = await supabase.rpc('add_daily_report_addendum', { p_report: reportId, p_text: text, p_id: id })
  if (error) throw error
}
