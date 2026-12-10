// Glossário de textos ao cliente em linguagem simples (docs/design/portal/03-glossario-textos-cliente.md).
// Regra (AGENTS.md §4): nunca prometer conformidade normativa, garantia da plataforma ou chamar RDO de "Livro de Ordem".
import { formatDate, formatDateTime } from '@/shared/lib/format'
import type { Database } from '@/shared/types/database'

export type ProjectStatus = Database['public']['Enums']['project_status']
export type DocumentCategory = Database['public']['Enums']['document_category']
export type ProjectUpdateType = Database['public']['Enums']['project_update_type']

export type BadgeVariant = 'validated' | 'done' | 'progress' | 'awaiting' | 'idle' | 'attention' | 'hidden'
export type ServiceStatusKey = 'validated' | 'done' | 'progress' | 'awaiting' | 'paused' | 'idle'

export type StatusPresentation = {
  label: string
  variant: BadgeVariant
}

export function projectStatusDisplay(status: ProjectStatus, handoverOn: string | null): StatusPresentation {
  switch (status) {
    case 'in_progress':
      return { label: 'Em andamento', variant: 'progress' }
    case 'completed':
      return { label: handoverOn ? 'Obra entregue' : 'Concluída', variant: 'done' }
    case 'in_warranty':
      return { label: 'Obra entregue', variant: 'done' }
    case 'awaiting_start':
      return { label: 'Aguardando início', variant: 'idle' }
    case 'suspended':
      return { label: 'Pausada', variant: 'idle' }
    case 'planning':
      return { label: 'Em planejamento', variant: 'idle' }
    case 'cancelled':
      return { label: 'Encerrada', variant: 'idle' }
    case 'archived':
      return { label: 'Arquivada', variant: 'idle' }
  }
}

/**
 * Traduz o estado congelado no snapshot publicado para linguagem simples ao cliente.
 * Nunca usa dados ao vivo de execução ou rascunhos de inspeção.
 */
export function serviceStatusDisplay(node: {
  op_status: string | null
  validated: number | null
  requires_inspection: boolean
}): StatusPresentation & { key: ServiceStatusKey } {
  if (node.op_status === 'finished') {
    if (node.validated === 100) {
      return node.requires_inspection
        ? { key: 'validated', label: 'Validado pelo engenheiro', variant: 'validated' }
        : { key: 'done', label: 'Concluído', variant: 'done' }
    }
    return { key: 'awaiting', label: 'Aguardando conferência', variant: 'awaiting' }
  }
  if (node.op_status === 'in_progress') {
    return { key: 'progress', label: 'Em execução', variant: 'progress' }
  }
  if (node.op_status === 'suspended') {
    return { key: 'paused', label: 'Pausado', variant: 'idle' }
  }
  return { key: 'idle', label: 'Não iniciado', variant: 'idle' }
}

const UPDATE_TYPES: Record<ProjectUpdateType, StatusPresentation> = {
  milestone: { label: 'Marco da obra', variant: 'done' },
  progress: { label: 'Avanço da obra', variant: 'progress' },
  photos: { label: 'Novas fotos', variant: 'progress' },
  validation: { label: 'Etapa validada', variant: 'validated' },
  issue: { label: 'Atenção', variant: 'attention' },
  document: { label: 'Documento disponível', variant: 'done' },
  schedule: { label: 'Aviso de prazo', variant: 'progress' },
  report: { label: 'Relatório disponível', variant: 'done' },
  delivery: { label: 'Obra entregue', variant: 'done' },
}

export function updateTypeDisplay(type: ProjectUpdateType): StatusPresentation {
  return UPDATE_TYPES[type]
}

export const DOCUMENT_CATEGORY_LABELS: Record<DocumentCategory, string> = {
  technical_responsibility: 'Responsabilidade técnica (ART/RRT/TRT)',
  design: 'Projetos',
  legal: 'Licenças e alvará',
  contract: 'Contrato',
  memorial: 'Memorial',
  report_test: 'Relatórios e ensaios',
  safety: 'Segurança',
  manual: 'Manuais e garantias',
  other: 'Outros documentos',
}

export function documentCategoryLabel(category: DocumentCategory): string {
  return DOCUMENT_CATEGORY_LABELS[category]
}

const percentFormatter = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 })

export function formatPercent(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—'
  return `${percentFormatter.format(value)}%`
}

/** Formata data civil ISO (YYYY-MM-DD) em dd/mm/aaaa sem deslocamento de fuso. */
export function formatCivilDate(value: string | null | undefined): string {
  if (!value) return '—'
  const isoDay = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00Z` : value
  const parsed = new Date(isoDay)
  if (Number.isNaN(parsed.getTime())) return '—'
  return formatDate(parsed)
}

export function formatTimestampDate(value: string | null | undefined): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return formatDate(parsed)
}

export function formatTimestampDateTime(value: string | null | undefined): string {
  if (!value) return '—'
  const parsed = new Date(value)
  if (Number.isNaN(parsed.getTime())) return '—'
  return formatDateTime(parsed)
}

export function firstName(fullName: string | null | undefined): string {
  const first = (fullName ?? '').trim().split(/\s+/)[0]
  return first || 'cliente'
}

export function photoAltText(photo: {
  description: string | null
  service_name: string | null
  location_text: string | null
}): string {
  const parts = [photo.description?.trim(), photo.service_name?.trim(), photo.location_text?.trim()].filter(
    (part): part is string => !!part,
  )
  return parts.length ? parts.join(' — ') : 'Registro fotográfico publicado da obra'
}
