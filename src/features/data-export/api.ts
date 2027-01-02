// Exportação completa dos dados da empresa (C-04). Pedido e links pela Edge Function data-export; status pela RLS.
import { supabase } from '@/services/supabase'
import { config } from '@/shared/config'
import type { Database } from '@/shared/types/database'
import type { ExportPart } from './rules'

type Row = Database['public']['Tables']['data_exports']['Row']
export type DataExport = Pick<Row, 'id' | 'status' | 'created_at' | 'updated_at' | 'started_at' | 'finished_at' | 'expires_at'
  | 'error_message' | 'missing_files'> & { parts: ExportPart[] }
export type ExportLink = { n: number; bytes: number; sha256: string; url: string }

async function invoke<T>(body: object): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>('data-export', { body })
  if (error) {
    const context = (error as { context?: unknown }).context
    if (context instanceof Response) {
      const result = await context.json().catch(() => null) as { message?: string } | null
      if (result?.message) throw new Error(result.message)
    }
    throw error
  }
  if (!data) throw new Error('Resposta da exportação indisponível.')
  return data
}

export async function listExports(orgId: string): Promise<DataExport[]> {
  const { data, error } = await supabase.from('data_exports')
    .select('id, status, created_at, updated_at, started_at, finished_at, expires_at, error_message, missing_files, parts')
    .eq('organization_id', orgId)
    .order('created_at', { ascending: false })
    .limit(10)
  if (error) throw error
  return (data ?? []).map((row) => ({ ...row, parts: (row.parts ?? []) as ExportPart[] }))
}

export async function requestExport(orgId: string): Promise<string> {
  const { exportId } = await invoke<{ exportId: string }>({ action: 'request', orgId })
  return exportId
}

const SIGNED_PREFIX = '/storage/v1/object/sign/org-exports/'

/** Links assinados das partes (cada link vale 2 min; os arquivos ficam 24 h). Recusa caminho fora do bucket de exportação. */
export async function exportLinks(exportId: string): Promise<ExportLink[]> {
  const { links } = await invoke<{ links: { n: number; bytes: number; sha256: string; path: string }[] }>({
    action: 'links', exportId,
  })
  return links.map(({ path, ...link }) => {
    const url = new URL(path, config.supabaseUrl)
    if (!path.startsWith(SIGNED_PREFIX) || !url.pathname.startsWith(SIGNED_PREFIX)) {
      throw new Error('Link da exportação inválido.')
    }
    return { ...link, url: url.href }
  })
}
