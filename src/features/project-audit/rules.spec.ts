import { describe, expect, it } from 'vitest'
import {
  actionLabel,
  actorDisplay,
  entityLabel,
  resolveAction,
  summarizeChange,
  type AuditEventRow,
} from './rules'

function makeEvent(overrides: Partial<AuditEventRow> = {}): AuditEventRow {
  return {
    id: 1,
    at: '2026-12-10T15:00:00Z',
    table_name: 'projects',
    row_id: '00000000-0000-7000-8000-000000000001',
    action: 'UPDATE',
    actor_name: 'Ana Admin (DEMONSTRATIVO)',
    changed_fields: [],
    old_values: null,
    new_values: null,
    ...overrides,
  }
}

describe('rótulos de entidade (US-21)', () => {
  it('mapeia entidades principais em pt-BR', () => {
    expect(entityLabel('projects')).toBe('Obra')
    expect(entityLabel('wbs_nodes', { kind: 'service' })).toBe('Serviço da EAP')
    expect(entityLabel('wbs_nodes', { kind: 'group' })).toBe('Grupo da EAP')
    expect(entityLabel('daily_reports')).toBe('RDO')
    expect(entityLabel('inspections')).toBe('FVS')
    expect(entityLabel('nonconformities')).toBe('Não conformidade')
    expect(entityLabel('attachments', { kind: 'photo' })).toBe('Foto')
    expect(entityLabel('attachments', { kind: 'document' })).toBe('Documento anexado')
    expect(entityLabel('tabela_desconhecida')).toBe('Registro da obra')
  })
})

describe('classificação e rótulo de ação (US-21)', () => {
  it('distingue inserir, alterar, arquivar e remover', () => {
    expect(resolveAction(makeEvent({ action: 'INSERT' }))).toBe('insert')
    expect(actionLabel('insert')).toBe('Criado')

    expect(resolveAction(makeEvent({ action: 'UPDATE', old_values: { status: 'planning' }, new_values: { status: 'in_progress' } }))).toBe('update')
    expect(actionLabel('update')).toBe('Alterado')

    expect(resolveAction(makeEvent({
      action: 'UPDATE',
      old_values: { archived_at: null },
      new_values: { archived_at: '2026-12-10T15:00:00Z' },
    }))).toBe('archive')
    expect(actionLabel('archive')).toBe('Arquivado')

    expect(resolveAction(makeEvent({
      action: 'UPDATE',
      old_values: { status: 'in_progress' },
      new_values: { status: 'archived' },
    }))).toBe('archive')

    expect(resolveAction(makeEvent({ action: 'DELETE' }))).toBe('delete')
    expect(actionLabel('delete')).toBe('Removido')
  })

  it('reativação (archived_at volta a null) é classificada como alterar', () => {
    const ev = makeEvent({
      action: 'UPDATE',
      changed_fields: ['archived_at'],
      old_values: { name: 'Residência DEMONSTRATIVO', archived_at: '2026-12-09T10:00:00Z' },
      new_values: { name: 'Residência DEMONSTRATIVO', archived_at: null },
    })
    expect(resolveAction(ev)).toBe('update')
    expect(summarizeChange(ev)).toBe('Residência DEMONSTRATIVO — reativado')
  })
})

describe('resumo curto das mudanças (US-21)', () => {
  it('descreve alteração de situação da obra', () => {
    const ev = makeEvent({
      table_name: 'projects',
      action: 'UPDATE',
      changed_fields: ['status'],
      old_values: { name: 'Obra Sul DEMONSTRATIVO', status: 'planning' },
      new_values: { name: 'Obra Sul DEMONSTRATIVO', status: 'in_progress' },
    })
    expect(summarizeChange(ev)).toBe('Obra Sul DEMONSTRATIVO — Situação: Em planejamento → Em andamento')
  })

  it('descreve arquivamento de obra', () => {
    const ev = makeEvent({
      table_name: 'projects',
      action: 'UPDATE',
      changed_fields: ['archived_at'],
      old_values: { name: 'Obra Sul DEMONSTRATIVO', archived_at: null },
      new_values: { name: 'Obra Sul DEMONSTRATIVO', archived_at: '2026-12-10T15:00:00Z' },
    })
    expect(summarizeChange(ev)).toBe('Obra Sul DEMONSTRATIVO — arquivado')
  })

  it('descreve avanço na EAP e em progress_entries', () => {
    const wbsEv = makeEvent({
      table_name: 'wbs_nodes',
      action: 'UPDATE',
      changed_fields: ['percent'],
      old_values: { kind: 'service', name: 'Alvenaria', percent: 20 },
      new_values: { kind: 'service', name: 'Alvenaria', percent: 60 },
    })
    expect(summarizeChange(wbsEv)).toBe('Alvenaria — Percentual: 20% → 60%')

    const entryEv = makeEvent({
      table_name: 'progress_entries',
      action: 'INSERT',
      new_values: { percent_before: 20, percent_after: 60 },
    })
    expect(summarizeChange(entryEv)).toBe('Progresso de 20% para 60%')
  })

  it('descreve fechamento de RDO com data em dd/mm/aaaa', () => {
    const rdoEv = makeEvent({
      table_name: 'daily_reports',
      action: 'UPDATE',
      changed_fields: ['status'],
      old_values: { report_date: '2026-12-10', status: 'draft' },
      new_values: { report_date: '2026-12-10', status: 'closed' },
    })
    expect(summarizeChange(rdoEv)).toBe('RDO de 10/12/2026 — Situação: Rascunho → Fechado')
  })

  it('descreve criação de FVS e de NC com gravidade', () => {
    const fvsEv = makeEvent({
      table_name: 'inspections',
      action: 'INSERT',
      new_values: { attempt: 1, status: 'draft' },
    })
    expect(summarizeChange(fvsEv)).toBe('Tentativa 1 iniciada')

    const ncEv = makeEvent({
      table_name: 'nonconformities',
      action: 'INSERT',
      new_values: { title: 'Prumo fora', severity: 'high' },
    })
    expect(summarizeChange(ncEv)).toBe('Prumo fora · gravidade Alta')
  })

  it('limita o resumo a 3 campos e indica excedente', () => {
    const ev = makeEvent({
      table_name: 'projects',
      action: 'UPDATE',
      changed_fields: ['status', 'planned_start', 'planned_end', 'built_area'],
      old_values: { status: 'planning', planned_start: '2026-01-01', planned_end: '2026-06-01', built_area: 100 },
      new_values: { status: 'in_progress', planned_start: '2026-02-01', planned_end: '2026-07-01', built_area: 120 },
    })
    expect(summarizeChange(ev)).toContain('+1 campo(s)')
  })
})

describe('proteção LGPD e exibição de autor (US-21)', () => {
  it('nunca exibe chaves nem valores sensíveis no resumo', () => {
    const ev = makeEvent({
      table_name: 'projects',
      action: 'UPDATE',
      changed_fields: ['ip', 'user_agent', 'token_hash', 'email', 'phone', 'telefone', 'cpf', 'cnpj', 'status'],
      old_values: {
        ip: '192.0.2.1',
        user_agent: 'Mozilla/5.0',
        token_hash: 'segredo_hash',
        email: 'a@segredo.local',
        phone: '11999990000',
        telefone: '11988887777',
        cpf: '12345678901',
        cnpj: '12345678000199',
        status: 'planning',
      },
      new_values: {
        ip: '192.0.2.2',
        user_agent: 'Agent/2.0',
        token_hash: 'outro_hash',
        email: 'b@segredo.local',
        phone: '11977776666',
        telefone: '11966665555',
        cpf: '98765432100',
        cnpj: '98765432000100',
        status: 'in_progress',
      },
    })
    const summary = summarizeChange(ev)
    expect(summary).toBe('Situação: Em planejamento → Em andamento')
    expect(summary).not.toMatch(/192\.0\.2|Mozilla|Agent|segredo|1199|1197|12345678|98765432|token_hash|cpf|cnpj|email/i)
  })

  it('usa Sistema quando actor_name está ausente', () => {
    expect(actorDisplay(null)).toBe('Sistema')
    expect(actorDisplay('   ')).toBe('Sistema')
    expect(actorDisplay('Bruno Engenheiro')).toBe('Bruno Engenheiro')
  })
})
