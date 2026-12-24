import type { Tables } from '@/shared/types/database'
import { readAddress } from './address'
import { contractModes, projectStatuses, projectTypes } from './labels'

export type SummaryRow = { label: string; value: string }

/** "2026-12-31" → "31/12/2026" sem passar por fuso (a data da obra é um dia do calendário, não um instante). */
export function isoDateToBr(iso: string | null | undefined): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso ?? '')
  return m ? `${m[3]}/${m[2]}/${m[1]}` : 'Não informado'
}

const text = (v: string | null | undefined) => (v && v.trim() ? v.trim() : 'Não informado')

/** Dados da obra em modo leitura (colaborador: sem formulário editável). Só campos com valor, exceto os essenciais. */
export function projectSummary(p: Tables<'projects'>): SummaryRow[] {
  const place = readAddress(p.address)
  const address = place.text
  const rows: SummaryRow[] = [
    { label: 'Nome', value: p.name },
    { label: 'Código', value: p.code },
    { label: 'Situação', value: p.archived_at ? 'Arquivada' : projectStatuses[p.status] },
    { label: 'Tipo', value: projectTypes[p.type] },
    { label: 'Modalidade contratual', value: contractModes[p.contract_mode] },
    { label: 'Endereço', value: text(address) },
    { label: 'Bairro', value: text(place.neighborhood) },
    { label: 'Cidade e UF', value: text([place.city, place.state].filter(Boolean).join('/')) },
    { label: 'Início previsto', value: isoDateToBr(p.planned_start) },
    { label: 'Fim previsto', value: isoDateToBr(p.planned_end) },
  ]
  if (p.description?.trim()) rows.splice(2, 0, { label: 'Descrição', value: p.description.trim() })
  if (p.financed) rows.push({ label: 'Agente financeiro', value: text(p.financing_agent) })
  if (p.permit_number) rows.push({ label: 'Alvará', value: p.permit_number })
  if (p.cno) rows.push({ label: 'CNO', value: p.cno })
  return rows
}
