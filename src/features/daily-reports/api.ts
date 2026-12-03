import { supabase } from '@/services/supabase'
import type { Tables, Database } from '@/shared/types/database'

export type Report = Tables<'daily_reports'>
export type Addendum = Tables<'daily_report_addenda'>
export type Weather = Database['public']['Enums']['daily_report_weather']
export type Workforce = Pick<Tables<'daily_report_entries'>, 'id' | 'role_name' | 'own_or_third' | 'quantity'>

export async function readProject(orgId: string, projectId: string) {
  const { data, error } = await supabase.from('projects').select('name, status, archived_at')
    .eq('organization_id', orgId).eq('id', projectId).maybeSingle()
  if (error) throw error
  return data
}

export async function listReportDates(orgId: string, projectId: string) {
  const { data, error } = await supabase.from('daily_reports').select('report_date, status')
    .eq('organization_id', orgId).eq('project_id', projectId).order('report_date', { ascending: false }).limit(30)
  if (error) throw error
  return data
}

async function readWorkforce(orgId: string, projectId: string, reportId: string): Promise<Workforce[]> {
  const entries: Workforce[] = []
  const pageSize = 500
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await supabase.from('daily_report_entries').select('id, role_name, own_or_third, quantity')
      .eq('organization_id', orgId).eq('project_id', projectId).eq('daily_report_id', reportId)
      .order('id').range(offset, offset + pageSize - 1)
    if (error) throw error
    entries.push(...data)
    if (data.length < pageSize) return entries
  }
}

export async function readReport(orgId: string, projectId: string, date: string) {
  const result = await supabase.from('daily_reports').select('*')
    .eq('organization_id', orgId).eq('project_id', projectId).eq('report_date', date).maybeSingle()
  if (result.error) throw result.error
  const report = result.data
  if (!report) {
    const previous = await supabase.from('daily_reports').select('id, report_date')
      .eq('organization_id', orgId).eq('project_id', projectId).lt('report_date', date)
      .order('report_date', { ascending: false }).limit(1).maybeSingle()
    if (previous.error) throw previous.error
    return {
      report: null, addenda: [] as Addendum[],
      workforce: previous.data ? await readWorkforce(orgId, projectId, previous.data.id) : [],
      suggestedFrom: previous.data?.report_date ?? null,
    }
  }
  const [workforce, addenda] = await Promise.all([
    readWorkforce(orgId, projectId, report.id),
    supabase.from('daily_report_addenda').select('*').eq('organization_id', orgId)
      .eq('project_id', projectId).eq('daily_report_id', report.id).order('created_at').order('id'),
  ])
  if (addenda.error) throw addenda.error
  return { report, workforce, addenda: addenda.data, suggestedFrom: null }
}

export async function saveDraft(input: {
  orgId: string
  projectId: string
  id: string
  date: string
  revision: number
  morning: Weather | null
  afternoon: Weather | null
  workableMorning: boolean | null
  workableAfternoon: boolean | null
  workforce: Workforce[]
}) {
  const { data, error } = await supabase.rpc('save_daily_report_draft', {
    p_org: input.orgId, p_project: input.projectId, p_report: input.id, p_date: input.date, p_revision: input.revision,
    p_morning: input.morning ?? undefined, p_afternoon: input.afternoon ?? undefined,
    p_workable_morning: input.workableMorning ?? undefined, p_workable_afternoon: input.workableAfternoon ?? undefined,
    p_workforce: input.workforce,
  })
  if (error) throw error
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
