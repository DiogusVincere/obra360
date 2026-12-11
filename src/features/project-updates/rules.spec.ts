import { describe, expect, it } from 'vitest'
import {
  canArchive, canEdit, datePrefix, formalTypes, joinList, personalDataKinds, publishedAt, scheduleBecameNow, shortTitle,
  stateLabels, toLocalInput, updateState, validateUpdate,
} from './rules'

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
  it('aponta CPF, CNPJ, e-mail e telefone no título ou no texto', () => {
    expect(personalDataKinds('Pagamento ao sr. DEMONSTRATIVO', 'CPF 123.456.789-00')).toEqual(['CPF'])
    expect(personalDataKinds('Fornecedor 12.345.678/0001-90')).toEqual(['CNPJ'])
    expect(personalDataKinds('Escreva para obra@demonstrativo.example')).toEqual(['e-mail'])
    expect(personalDataKinds('Ligue (11) 98765-4321')).toEqual(['telefone'])
    expect(personalDataKinds('Plantão 11 3456 7890')).toEqual(['telefone'])
  })
  it('não confunde datas, valores e quantidades com dado pessoal', () => {
    expect(personalDataKinds('Laje concluída em 10/12/2026', 'Custo R$ 12.345,67; 1.200 m² e 35 m³ de concreto.')).toEqual([])
    expect(personalDataKinds('', '')).toEqual([])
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
  it('detecta agendamento que o servidor publicou na hora', () => {
    expect(scheduleBecameNow('2026-12-10T12:07:00.000Z', '2026-12-10T12:07:00+00:00')).toBe(false)
    expect(scheduleBecameNow('2026-12-10T12:07:00.000Z', '2026-12-10T12:03:12.5+00:00')).toBe(true)
    expect(scheduleBecameNow(null, '2026-12-10T12:03:12+00:00')).toBe(false)
  })
  it('rótulos de estado concordam com "aviso" (masculino)', () => {
    expect(Object.values(stateLabels)).toEqual(['Rascunho', 'Agendado', 'Publicado no portal', 'Arquivado (fora do portal)'])
  })
  it('CPF sem pontuação não dispara telefone em duplicidade', () => {
    expect(personalDataKinds('CPF 12345678901')).toEqual(['CPF'])
    expect(personalDataKinds('CPF 12345678901, ligue (11) 98765-4321')).toEqual(['CPF', 'telefone'])
    expect(personalDataKinds('CNPJ 12345678000190')).toEqual(['CNPJ'])
  })
  it('lista em português e prefixo de data', () => {
    expect(joinList(['CPF'])).toBe('CPF')
    expect(joinList(['CPF', 'telefone'])).toBe('CPF e telefone')
    expect(joinList(['CPF', 'telefone', 'e-mail'])).toBe('CPF, telefone e e-mail')
    expect(datePrefix('2026-12-11T00:00:00Z', now)).toBe('Agendado para')
    expect(datePrefix('2026-12-10T11:00:00Z', now)).toBe('Publicado em')
    expect(datePrefix(null, now)).toBe('')
  })
  it('ressalva cobre validação, entrega, relatório e documento', () => {
    expect(formalTypes).toEqual(['validation', 'delivery', 'report', 'document'])
  })
  it('valida campos e trunca título do nome acessível', () => {
    expect(Object.keys(validateUpdate({ title: ' ', body: '', mode: 'schedule', scheduledFor: '' }, now))).toEqual(['title', 'body', 'scheduledFor'])
    expect(validateUpdate({ title: 'a', body: 'b', mode: 'now', scheduledFor: '' }, now)).toEqual({})
    expect(shortTitle('x'.repeat(100)).length).toBe(40)
    expect(shortTitle('curto')).toBe('curto')
  })
})
