import { describe, expect, it } from 'vitest'
import {
  documentCategoryLabel,
  firstName,
  formatCivilDate,
  formatPercent,
  photoAltText,
  projectStatusDisplay,
  serviceStatusDisplay,
  updateTypeDisplay,
} from './labels'

describe('glossário e formatação do portal do cliente', () => {
  it('traduz situação da obra em linguagem simples', () => {
    expect(projectStatusDisplay('in_progress', null)).toEqual({ label: 'Em andamento', variant: 'progress' })
    expect(projectStatusDisplay('completed', '2026-06-15')).toEqual({ label: 'Obra entregue', variant: 'done' })
    expect(projectStatusDisplay('completed', null)).toEqual({ label: 'Concluída', variant: 'done' })
    expect(projectStatusDisplay('in_warranty', '2026-06-15')).toEqual({ label: 'Obra entregue', variant: 'done' })
    expect(projectStatusDisplay('suspended', null)).toEqual({ label: 'Pausada', variant: 'idle' })
  })

  it('separa execução física de validação técnica no status do serviço', () => {
    expect(
      serviceStatusDisplay({ op_status: 'finished', validated: 100, requires_inspection: true }),
    ).toEqual({ key: 'validated', label: 'Validado pelo engenheiro', variant: 'validated' })

    expect(
      serviceStatusDisplay({ op_status: 'finished', validated: 100, requires_inspection: false }),
    ).toEqual({ key: 'done', label: 'Concluído', variant: 'done' })

    expect(
      serviceStatusDisplay({ op_status: 'finished', validated: 0, requires_inspection: true }),
    ).toEqual({ key: 'awaiting', label: 'Aguardando conferência', variant: 'awaiting' })

    expect(
      serviceStatusDisplay({ op_status: 'in_progress', validated: 0, requires_inspection: true }),
    ).toEqual({ key: 'progress', label: 'Em execução', variant: 'progress' })

    expect(
      serviceStatusDisplay({ op_status: 'suspended', validated: 0, requires_inspection: false }),
    ).toEqual({ key: 'paused', label: 'Pausado', variant: 'idle' })

    expect(
      serviceStatusDisplay({ op_status: 'not_started', validated: 0, requires_inspection: false }),
    ).toEqual({ key: 'idle', label: 'Não iniciado', variant: 'idle' })
  })

  it('traduz categorias de atualização e documentos', () => {
    expect(updateTypeDisplay('validation')).toEqual({ label: 'Etapa validada', variant: 'validated' })
    expect(updateTypeDisplay('issue')).toEqual({ label: 'Atenção', variant: 'attention' })
    expect(documentCategoryLabel('technical_responsibility')).toBe('Responsabilidade técnica (ART/RRT/TRT)')
    expect(documentCategoryLabel('legal')).toBe('Licenças e alvará')
  })

  it('formata percentuais com separador decimal pt-BR e até uma casa', () => {
    expect(formatPercent(44)).toBe('44%')
    expect(formatPercent(62.56)).toBe('62,6%')
    expect(formatPercent(0)).toBe('0%')
    expect(formatPercent(null)).toBe('—')
  })

  it('formata datas civis sem deslocamento de fuso, primeiro nome e texto alternativo', () => {
    expect(formatCivilDate('2026-11-28')).toBe('28/11/2026')
    expect(formatCivilDate(null)).toBe('—')
    expect(firstName('Maria Silva DEMONSTRATIVO')).toBe('Maria')
    expect(firstName('')).toBe('cliente')
    expect(
      photoAltText({
        description: 'Armadura dos pilares DEMONSTRATIVO',
        service_name: 'Pilares do térreo',
        location_text: 'Térreo · Eixo B',
      }),
    ).toBe('Armadura dos pilares DEMONSTRATIVO — Pilares do térreo — Térreo · Eixo B')
    expect(photoAltText({ description: null, service_name: null, location_text: null })).toBe(
      'Registro fotográfico publicado da obra',
    )
  })
})
