import { describe, expect, it } from 'vitest'
import { canArchive, canEdit, publishedAt, toLocalInput, updateState } from './rules'

const now = Date.parse('2026-12-10T12:00:00Z')

describe('linha do tempo do portal', () => {
  it('classifica rascunho, agendada, publicada e arquivada', () => {
    expect(updateState({ published_at: null, archived_at: null }, now)).toBe('draft')
    expect(updateState({ published_at: '2026-12-11T00:00:00Z', archived_at: null }, now)).toBe('scheduled')
    expect(updateState({ published_at: '2026-12-10T11:00:00Z', archived_at: null }, now)).toBe('published')
    expect(updateState({ published_at: '2026-12-10T11:00:00Z', archived_at: '2026-12-10T11:30:00Z' }, now)).toBe('archived')
  })
  it('publicada não é editada; qualquer não arquivada pode ser arquivada', () => {
    const published = { published_at: '2026-12-10T11:00:00Z', archived_at: null }
    expect(canEdit(published, now)).toBe(false)
    expect(canArchive(published, now)).toBe(true)
    expect(canEdit({ published_at: null, archived_at: null }, now)).toBe(true)
    expect(canArchive({ published_at: null, archived_at: null }, now)).toBe(true)
    expect(canArchive({ published_at: null, archived_at: '2026-12-10T11:00:00Z' }, now)).toBe(false)
  })
  it('agendada volta ao campo de data no horário do aparelho', () => {
    expect(toLocalInput(null)).toBe('')
    const local = toLocalInput('2026-12-11T08:00:00Z')
    expect(local).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/)
    expect(Date.parse(local)).toBe(Date.parse('2026-12-11T08:00:00Z'))
  })
  it('agendamento só no futuro', () => {
    expect(publishedAt('draft', '', now)).toEqual({ value: null })
    expect(publishedAt('now', '', now)).toEqual({ value: '2026-12-10T12:00:00.000Z' })
    expect(publishedAt('schedule', '', now)).toEqual({ error: 'Informe a data e a hora do agendamento.' })
    expect('error' in publishedAt('schedule', '2026-12-09T08:00', now)).toBe(true)
    expect(publishedAt('schedule', '2026-12-11T08:00:00Z', now)).toEqual({ value: '2026-12-11T08:00:00.000Z' })
  })
  it('agendamento a menos de 6 min é recusado (o servidor publicaria na hora)', () => {
    expect('error' in publishedAt('schedule', '2026-12-10T12:02:00Z', now)).toBe(true)
    expect('error' in publishedAt('schedule', '2026-12-10T12:05:59Z', now)).toBe(true)
    expect(publishedAt('schedule', '2026-12-10T12:06:00Z', now)).toEqual({ value: '2026-12-10T12:06:00.000Z' })
  })
})
