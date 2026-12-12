import { describe, expect, it } from 'vitest'
import type { Tables } from '@/shared/types/database'
import { isoDateToBr, projectSummary } from './summary'

describe('isoDateToBr', () => {
  it('converte sem mudar o dia por fuso', () => {
    expect(isoDateToBr('2026-12-01')).toBe('01/12/2026')
    expect(isoDateToBr(null)).toBe('Não informado')
  })
})

describe('projectSummary', () => {
  const base = {
    name: 'Casa A', code: 'C-1', status: 'in_progress', archived_at: null, type: 'renovation', contract_mode: 'lump_sum',
    address: { text: 'Rua 1' }, planned_start: '2026-01-05', planned_end: null, description: '', financed: false,
    financing_agent: null, permit_number: null, cno: null,
  } as unknown as Tables<'projects'>

  it('traduz códigos e formata datas', () => {
    const rows = projectSummary(base)
    expect(rows).toContainEqual({ label: 'Situação', value: 'Em andamento' })
    expect(rows).toContainEqual({ label: 'Tipo', value: 'Reforma' })
    expect(rows).toContainEqual({ label: 'Endereço', value: 'Rua 1' })
    expect(rows).toContainEqual({ label: 'Início previsto', value: '05/01/2026' })
    expect(rows).toContainEqual({ label: 'Fim previsto', value: 'Não informado' })
  })
  it('inclui campos opcionais só quando existem', () => {
    const labels = projectSummary({ ...base, financed: true, cno: '123' }).map((r) => r.label)
    expect(labels).toContain('Agente financeiro')
    expect(labels).toContain('CNO')
    expect(labels).not.toContain('Alvará')
  })
})
