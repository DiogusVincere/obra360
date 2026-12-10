import { describe, expect, it } from 'vitest'
import { canArchive, canEdit, publishedAt, updateState } from './rules'

const now = Date.parse('2026-12-10T12:00:00Z')

describe('linha do tempo do portal', () => {
  it('classifica rascunho, agendada, publicada e arquivada', () => {
    expect(updateState({ published_at: null, archived_at: null }, now)).toBe('draft')
    expect(updateState({ published_at: '2026-12-11T00:00:00Z', archived_at: null }, now)).toBe('scheduled')
    expect(updateState({ published_at: '2026-12-10T11:00:00Z', archived_at: null }, now)).toBe('published')
    expect(updateState({ published_at: '2026-12-10T11:00:00Z', archived_at: '2026-12-10T11:30:00Z' }, now)).toBe('archived')
  })
  it('publicada não é editada, só arquivada', () => {
    const published = { published_at: '2026-12-10T11:00:00Z', archived_at: null }
    expect(canEdit(published, now)).toBe(false)
    expect(canArchive(published, now)).toBe(true)
    expect(canEdit({ published_at: null, archived_at: null }, now)).toBe(true)
    expect(canArchive({ published_at: null, archived_at: null }, now)).toBe(false)
  })
  it('agendamento só no futuro', () => {
    expect(publishedAt('draft', '', now)).toEqual({ value: null })
    expect(publishedAt('now', '', now)).toEqual({ value: '2026-12-10T12:00:00.000Z' })
    expect(publishedAt('schedule', '', now)).toEqual({ error: 'Informe a data e a hora do agendamento.' })
    expect('error' in publishedAt('schedule', '2026-12-10T08:00', now)).toBe(true)
    expect(publishedAt('schedule', '2026-12-11T08:00:00Z', now)).toEqual({ value: '2026-12-11T08:00:00.000Z' })
  })
})
