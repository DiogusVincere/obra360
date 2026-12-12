// Regras puras da linha do tempo interna (auditoria por obra — US-21).
import type { Json } from '@/shared/types/database'
import { formatDateTime } from '@/shared/lib/format'

export type AuditActionKind = 'insert' | 'update' | 'archive' | 'delete'

export type AuditEventRow = {
  id: number
  at: string
  table_name: string
  row_id: string | null
  action: string
  actor_name: string | null
  changed_fields: string[] | null
  old_values: Json | null
  new_values: Json | null
}

type JsonObject = Record<string, Json | undefined>

const SENSITIVE_KEYS = new Set([
  'ip', 'user_agent', 'token_hash', 'token',
  'email', 'e_mail', 'phone', 'telefone', 'celular',
  'cpf', 'cnpj', 'document_number', 'document_number_masked', 'rg',
  'latitude', 'longitude', 'accuracy_m',
  'storage_key', 'thumb_key', 'original_key', 'file_key',
  'password', 'password_hash', 'secret',
])

const IGNORED_META_KEYS = new Set([
  'id', 'organization_id', 'project_id', 'created_at', 'updated_at', 'created_by',
])

const ACTION_LABELS: Record<AuditActionKind, string> = {
  insert: 'Criado',
  update: 'Alterado',
  archive: 'Arquivado',
  delete: 'Removido',
}

const ENTITY_LABELS: Record<string, string> = {
  projects: 'Obra',
  project_clients: 'Cliente da obra',
  project_members: 'Colaborador da obra',
  technical_responsibilities: 'Responsabilidade técnica',
  documents: 'Documento',
  document_versions: 'Versão de documento',
  attachments: 'Anexo',
  attachment_links: 'Vínculo de anexo',
  attachment_locations: 'Localização de foto',
  wbs_nodes: 'Serviço da EAP',
  progress_entries: 'Lançamento de progresso',
  weight_changes: 'Alteração de peso',
  status_history: 'Histórico de situação',
  progress_snapshots: 'Avanço publicado ao cliente',
  daily_reports: 'RDO',
  daily_report_entries: 'Efetivo do RDO',
  daily_report_addenda: 'Adendo do RDO',
  inspections: 'FVS',
  inspection_photos: 'Foto de FVS',
  inspection_answers: 'Resposta de item da FVS',
  nonconformities: 'Não conformidade',
  nonconformity_photos: 'Foto de não conformidade',
  project_updates: 'Atualização da obra',
}

const FIELD_LABELS: Record<string, string> = {
  name: 'Nome',
  code: 'Código',
  title: 'Título',
  kind: 'Tipo',
  type: 'Tipo',
  category: 'Categoria',
  status: 'Situação',
  op_status: 'Situação operacional',
  quality_status: 'Qualidade',
  answer: 'Resposta',
  percent: 'Percentual',
  executed_qty: 'Quantidade executada',
  planned_qty: 'Quantidade planejada',
  unit: 'Unidade',
  weight: 'Peso',
  severity: 'Gravidade',
  origin: 'Origem',
  due_on: 'Prazo',
  active: 'Ativo',
  archived_at: 'Arquivamento',
  visible_to_client: 'Visível ao cliente',
  published: 'Publicado',
  published_at: 'Publicação',
  requires_inspection: 'Exige inspeção',
  is_hidden_work: 'Serviço oculto',
  measurement_method: 'Método de medição',
  contract_mode: 'Modalidade contratual',
  financed: 'Financiada',
  approved_project: 'Projeto aprovado',
  permit_expires_on: 'Validade do alvará',
  planned_start: 'Início previsto',
  planned_end: 'Fim previsto',
  actual_start: 'Início real',
  actual_end: 'Fim real',
  handover_on: 'Entrega',
  warranty_until: 'Garantia até',
  built_area: 'Área construída',
  can_acknowledge: 'Pode registrar ciência',
  can_update_services: 'Pode atualizar serviços',
  can_publish: 'Pode publicar',
  council: 'Conselho',
  uf: 'UF',
  registered_on: 'Data de registro',
  closed_on: 'Data de baixa',
  upload_status: 'Envio',
  target_type: 'Destino',
  weather_morning: 'Clima (manhã)',
  weather_afternoon: 'Clima (tarde)',
  workable_morning: 'Manhã praticável',
  workable_afternoon: 'Tarde praticável',
  no_activity: 'Sem atividade no dia',
  closed_at: 'Fechamento',
  revision: 'Revisão',
  role_name: 'Função',
  own_or_third: 'Origem do efetivo',
  quantity: 'Quantidade',
  source: 'Origem',
  result_at: 'Conclusão',
  reason: 'Motivo',
  justification: 'Justificativa',
  report_date: 'Data do RDO',
  attempt: 'Tentativa',
  version: 'Versão',
}

const VALUE_LABELS: Record<string, Record<string, string>> = {
  status: {
    planning: 'Em planejamento',
    awaiting_start: 'Aguardando início',
    in_progress: 'Em andamento',
    suspended: 'Suspensa',
    completed: 'Concluída',
    in_warranty: 'Em garantia',
    archived: 'Arquivada',
    cancelled: 'Cancelada',
    draft: 'Rascunho',
    closed: 'Fechado',
    approved: 'Aprovada',
    rejected: 'Reprovada',
    discarded: 'Descartada',
    open: 'Aberta',
    analysis: 'Em análise',
    correcting: 'Em correção',
    awaiting_reinspection: 'Aguardando reinspeção',
    resolved: 'Resolvida',
    active: 'Ativa',
    replaced: 'Substituída',
  },
  op_status: {
    not_started: 'Não iniciado',
    in_progress: 'Em andamento',
    finished: 'Finalizado',
    suspended: 'Suspenso',
    cancelled: 'Cancelado',
    not_applicable: 'Não se aplica',
  },
  quality_status: {
    not_applicable: 'Sem inspeção',
    awaiting_inspection: 'Aguardando inspeção',
    approved: 'Aprovado na FVS',
    rejected: 'Reprovado na FVS',
    in_correction: 'Em correção',
    awaiting_reinspection: 'Aguardando reinspeção',
  },
  answer: {
    conforming: 'Conforme',
    non_conforming: 'Não conforme',
    not_applicable: 'Não se aplica',
  },
  severity: {
    low: 'Baixa',
    medium: 'Média',
    high: 'Alta',
    critical: 'Crítica',
  },
  origin: {
    fvs: 'FVS reprovada',
    inspection_visit: 'Vistoria',
    client: 'Cliente',
    other: 'Outra',
  },
  category: {
    design: 'Projeto',
    technical_responsibility: 'Responsabilidade técnica',
    legal: 'Legal',
    contract: 'Contrato',
    memorial: 'Memorial',
    report_test: 'Relatório ou ensaio',
    safety: 'Segurança',
    manual: 'Manual',
    other: 'Outro',
  },
  contract_mode: {
    administration: 'Administração',
    lump_sum: 'Empreitada global',
    unit_price: 'Preço unitário',
    labor_only: 'Somente mão de obra',
    consulting: 'Consultoria',
  },
  weather_morning: {
    sun: 'Ensolarado',
    cloud: 'Nublado',
    rain: 'Chuva',
    storm: 'Tempestade',
  },
  weather_afternoon: {
    sun: 'Ensolarado',
    cloud: 'Nublado',
    rain: 'Chuva',
    storm: 'Tempestade',
  },
  own_or_third: {
    own: 'Própria',
    third: 'Terceirizada',
  },
  upload_status: {
    pending: 'Pendente',
    complete: 'Concluído',
    failed: 'Falhou',
  },
  measurement_method: {
    percent: 'Percentual',
    quantity: 'Quantidade',
    milestones: 'Marcos',
  },
  kind: {
    group: 'Grupo',
    service: 'Serviço',
    photo: 'Foto',
    document: 'Documento',
  },
  type: {
    ART: 'ART',
    RRT: 'RRT',
    TRT: 'TRT',
  },
  target_type: {
    project: 'Obra',
    wbs_node: 'Serviço da EAP',
    daily_report: 'RDO',
    inspection: 'FVS',
    nonconformity: 'Não conformidade',
    document: 'Documento',
    photo: 'Foto',
  },
  source: {
    field: 'Campo',
    admin: 'Escritório',
    sync: 'Sincronização',
  },
}

const PERCENT_FIELDS = new Set([
  'percent', 'percent_before', 'percent_after', 'physical_percent', 'validated_percent',
])

const TIMESTAMP_FLAG_FIELDS = new Set([
  'archived_at', 'published_at', 'closed_at', 'result_at',
])

/** Campos de texto cujo conteúdo numérico (ex.: código "001") não deve virar número. */
const TEXT_FIELDS = new Set(['name', 'code', 'title', 'uf', 'council', 'role_name', 'unit'])

/** Campos enumerados: valor sem tradução nunca é exibido cru. */
const ENUM_FIELDS = new Set(['kind', 'type', 'target_type'])

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HASH_RE = /^[0-9a-f]{32,}$/i
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/

const NUMBER_FORMAT = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

function asObject(value: Json | null | undefined): JsonObject {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value
  }
  return {}
}

function asString(value: Json | undefined): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function asNumber(value: Json | undefined): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }
  return null
}

function formatIsoDate(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return value
  return `${match[3]}/${match[2]}/${match[1]}`
}

function formatNumber(value: number): string {
  return NUMBER_FORMAT.format(value)
}

/** dd/mm/aaaa HH:mm em America/Sao_Paulo (sem a vírgula do Intl). */
export function formatAuditDateTime(value: string | Date): string {
  return formatDateTime(value).replace(', ', ' ')
}

function formatIsoDateTime(value: string): string {
  let iso = value.replace(' ', 'T')
  if (/[+-]\d{2}$/.test(iso)) iso += ':00'
  else if (!/(Z|[+-]\d{2}:?\d{2})$/i.test(iso)) iso += 'Z'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? 'registrado' : formatAuditDateTime(date)
}

function isTechnicalField(field: string): boolean {
  return field.endsWith('_id') || field.endsWith('_hash') || field.endsWith('_by')
}

function formatValue(field: string, value: Json | undefined): string | null {
  if (value === null || value === undefined) return null
  if (TIMESTAMP_FLAG_FIELDS.has(field)) return 'registrado'
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não'
  if (typeof value === 'number') {
    return PERCENT_FIELDS.has(field) ? `${formatNumber(value)}%` : formatNumber(value)
  }
  if (typeof value === 'string') {
    const trimmed = value.trim()
    if (!trimmed) return null
    const mapped = VALUE_LABELS[field]?.[trimmed]
    if (mapped) return mapped
    if (UUID_RE.test(trimmed) || HASH_RE.test(trimmed)) return null
    if (ENUM_FIELDS.has(field)) return null
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return formatIsoDate(trimmed)
    if (ISO_DATETIME_RE.test(trimmed)) return formatIsoDateTime(trimmed)
    if (!TEXT_FIELDS.has(field) && /^-?\d+(\.\d+)?$/.test(trimmed)) {
      const num = Number(trimmed)
      return PERCENT_FIELDS.has(field) ? `${formatNumber(num)}%` : formatNumber(num)
    }
    return trimmed.length > 60 ? `${trimmed.slice(0, 59)}…` : trimmed
  }
  return null
}

function extractSubject(tableName: string, data: JsonObject): string | null {
  if (tableName === 'daily_reports') {
    const date = asString(data.report_date)
    return date ? `RDO de ${formatIsoDate(date)}` : null
  }
  if (tableName === 'inspections') {
    const attempt = asNumber(data.attempt)
    return attempt !== null ? `Tentativa ${formatNumber(attempt)}` : null
  }
  if (tableName === 'document_versions') {
    const version = asNumber(data.version)
    return version !== null ? `Versão ${formatNumber(version)}` : null
  }
  if (tableName === 'technical_responsibilities') {
    const type = formatValue('type', data.type)
    const council = asString(data.council)
    const uf = asString(data.uf)
    if (type && council && uf) return `${type} (${council}/${uf})`
    return type
  }
  if (tableName === 'documents') {
    const category = asString(data.category)
    return category ? formatValue('category', category) : null
  }
  if (tableName === 'daily_report_entries') {
    return asString(data.role_name)
  }
  return asString(data.name) ?? asString(data.title) ?? asString(data.code)
}

/** Rótulo da entidade auditada em pt-BR. */
export function entityLabel(tableName: string, data?: Json | null): string {
  const obj = asObject(data)
  if (tableName === 'wbs_nodes') {
    if (obj.kind === 'group') return 'Grupo da EAP'
    return obj.kind === 'service' ? 'Serviço da EAP' : 'Item da EAP'
  }
  if (tableName === 'attachments') {
    if (obj.kind === 'photo') return 'Foto'
    return obj.kind === 'document' ? 'Documento anexado' : 'Anexo'
  }
  return ENTITY_LABELS[tableName] ?? 'Registro da obra'
}

/** Rótulo da entidade do evento, usando old_values e new_values juntos (new pode vir parcial). */
export function eventEntityLabel(event: Pick<AuditEventRow, 'table_name' | 'old_values' | 'new_values'>): string {
  return entityLabel(event.table_name, { ...asObject(event.old_values), ...asObject(event.new_values) })
}

/** Texto anunciado ao leitor de tela depois de "Carregar mais". */
export function loadMoreAnnouncement(added: number, hasMore: boolean): string {
  const entered = added === 1 ? '1 registro adicionado' : `${added} registros adicionados`
  if (added === 0) return hasMore ? 'Nenhum registro novo.' : 'Fim do histórico.'
  return hasMore ? `${entered}.` : `${entered}. Fim do histórico.`
}

/** Classifica a ação auditada em inserir, alterar, arquivar ou remover. */
export function resolveAction(event: Pick<AuditEventRow, 'action' | 'old_values' | 'new_values'>): AuditActionKind {
  const op = event.action.toUpperCase()
  if (op === 'INSERT') return 'insert'
  if (op === 'DELETE') return 'delete'
  const oldObj = asObject(event.old_values)
  const newObj = asObject(event.new_values)
  const archivedNow = !asString(oldObj.archived_at) && !!asString(newObj.archived_at)
  const statusArchived = oldObj.status !== 'archived' && newObj.status === 'archived'
  if (archivedNow || statusArchived) return 'archive'
  return 'update'
}

/** Rótulo em pt-BR da ação classificada. */
export function actionLabel(kind: AuditActionKind): string {
  return ACTION_LABELS[kind]
}

/** Nome de exibição do autor (somente nome do perfil ou "Sistema"; nunca e-mail ou telefone). */
export function actorDisplay(actorName: string | null | undefined): string {
  const trimmed = actorName?.trim()
  if (!trimmed) return 'Sistema'
  if (trimmed.includes('@') || /\d{7,}/.test(trimmed.replace(/[\s().+-]/g, ''))) return 'Usuário'
  return trimmed
}

/**
 * Resumo curto em pt-BR do que mudou no evento auditado.
 * Ignora defensivamente qualquer chave sensível, mesmo que a RPC já faça lista de permissão.
 */
export function summarizeChange(event: Pick<AuditEventRow, 'table_name' | 'action' | 'changed_fields' | 'old_values' | 'new_values'>): string {
  const kind = resolveAction(event)
  const oldObj = asObject(event.old_values)
  const newObj = asObject(event.new_values)
  const activeObj = Object.keys(newObj).length ? newObj : oldObj
  const subject = extractSubject(event.table_name, activeObj)

  if (kind === 'archive') {
    return subject ? `${subject} — arquivado` : 'Registro arquivado'
  }

  if (kind === 'delete') {
    return subject ? `Removido: ${subject}` : 'Registro removido'
  }

  if (kind === 'insert') {
    if (event.table_name === 'progress_entries') {
      const before = asNumber(newObj.percent_before)
      const after = asNumber(newObj.percent_after)
      if (before !== null && after !== null) {
        return `Progresso de ${formatNumber(before)}% para ${formatNumber(after)}%`
      }
    }
    if (event.table_name === 'weight_changes') {
      const before = asNumber(newObj.weight_before)
      const after = asNumber(newObj.weight_after)
      if (before !== null && after !== null) {
        return `Peso de ${formatNumber(before)} para ${formatNumber(after)}`
      }
    }
    if (event.table_name === 'status_history') {
      const field = asString(newObj.field)
      const fromVal = asString(newObj.from_value)
      const toVal = asString(newObj.to_value)
      if (field && toVal && FIELD_LABELS[field]) {
        const label = FIELD_LABELS[field]
        const toLabel = formatValue(field, toVal)
        const fromLabel = fromVal ? formatValue(field, fromVal) : null
        if (toLabel) return fromLabel ? `${label}: de ${fromLabel} para ${toLabel}` : `${label}: ${toLabel}`
      }
    }
    if (event.table_name === 'progress_snapshots') {
      const phys = asNumber(newObj.physical_percent)
      const val = asNumber(newObj.validated_percent)
      if (phys !== null) {
        return val !== null
          ? `Físico ${formatNumber(phys)}%, validado ${formatNumber(val)}%`
          : `Físico ${formatNumber(phys)}%`
      }
    }
    if (event.table_name === 'daily_report_entries') {
      const role = asString(newObj.role_name)
      const qty = asNumber(newObj.quantity)
      if (role && qty !== null) return `${role}: ${formatNumber(qty)}`
    }
    if (event.table_name === 'nonconformities') {
      const title = asString(newObj.title)
      const sev = formatValue('severity', newObj.severity)
      if (title && sev) return `${title}, gravidade ${sev}`
    }
    if (event.table_name === 'inspections') {
      return subject ? `${subject} iniciada` : 'FVS iniciada'
    }
    if (event.table_name === 'inspection_answers') {
      const answer = formatValue('answer', newObj.answer)
      return answer ? `Resposta de item registrada: ${answer}` : 'Resposta de item registrada'
    }
    return subject ? `Criado: ${subject}` : 'Novo registro criado'
  }

  // UPDATE (não arquivamento)
  const unarchived = !!asString(oldObj.archived_at) && !asString(newObj.archived_at)
  if (unarchived) {
    return subject ? `${subject} — reativado` : 'Registro reativado'
  }

  const allowedFields = (event.changed_fields ?? []).filter(
    (field) => !SENSITIVE_KEYS.has(field) && !IGNORED_META_KEYS.has(field) && !isTechnicalField(field),
  )
  // Campo sem rótulo em pt-BR nunca aparece pelo nome técnico: entra só na contagem de "outros campos".
  const safeFields = allowedFields.filter((field) => FIELD_LABELS[field])
  const unmappedCount = allowedFields.length - safeFields.length

  const parts: string[] = []
  for (const field of safeFields.slice(0, 3)) {
    const label = FIELD_LABELS[field]
    const before = formatValue(field, oldObj[field])
    const after = formatValue(field, newObj[field])
    if (before && after && before !== after) {
      parts.push(`${label}: de ${before} para ${after}`)
    } else if (!before && after) {
      parts.push(`${label}: ${after}`)
    } else if (before && !after) {
      parts.push(`${label}: sem valor`)
    } else {
      parts.push(`Alteração em ${label}`)
    }
  }

  const extra = Math.max(0, safeFields.length - 3) + unmappedCount
  if (extra > 0) {
    parts.push(extra === 1 ? '+1 outro campo' : `+${extra} outros campos`)
  }

  if (!parts.length) {
    return subject ? `${subject} — dados atualizados` : 'Dados atualizados'
  }

  const detail = parts.join('; ')
  return subject ? `${subject} — ${detail}` : detail
}
