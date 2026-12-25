// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { discardRefused, lowerIds, sourceForAudience } from './refusal.ts'

const photo = { code: '23514', message: 'Uma foto deixou de ser visível ao cliente. Gere o relatório de novo.' }

describe('relatório recusado', () => {
  it('UUID em maiúsculas vira minúsculas; o resto fica', () => {
    expect(lowerIds({ orgId: 'AB-CD', projectId: 'EF', reportId: 'A1', kind: 'X' })).toEqual({ orgId: 'ab-cd', projectId: 'ef', reportId: 'a1', kind: 'X' })
    expect(lowerIds(null)).toBeNull()
  })

  it('foto ocultada: apaga o PDF e devolve a mensagem que pede um novo relatório', async () => {
    const remove = vi.fn(async () => ({ error: null }))
    expect(await discardRefused(photo, remove)).toEqual({ refused: true, message: photo.message })
    expect(remove).toHaveBeenCalledOnce()
  })

  it('remoção que falha (erro ou rejeição) só registra: a resposta continua sendo a recusa, nunca "pronto"', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(await discardRefused(photo, async () => ({ error: { message: 'storage' } }))).toEqual({ refused: true, message: photo.message })
    expect(await discardRefused(photo, () => Promise.reject(new Error('rede')))).toEqual({ refused: true, message: photo.message })
    expect(log).toHaveBeenCalledTimes(2)
    log.mockRestore()
  })

  it('outras recusas 23514 apagam sem mensagem própria; outros erros mantêm o PDF para a repetição', async () => {
    const remove = vi.fn(async () => ({ error: null }))
    expect(await discardRefused({ code: '23514', message: 'PDF indisponível no armazenamento' }, remove)).toEqual({ refused: true, message: null })
    expect(await discardRefused({ code: '42501', message: 'Reserva de geração indisponível' }, remove)).toEqual({ refused: false, message: null })
    expect(await discardRefused(new Error('rede'), remove)).toEqual({ refused: false, message: null })
    expect(remove).toHaveBeenCalledOnce()
  })
})

it('PDF ao cliente sai sem o código interno da obra; o interno mantém', () => {
  const source = { code: 'OBRA-07', name: 'Obra DEMONSTRATIVA' }
  expect(sourceForAudience(source, true)).toEqual({ code: '', name: 'Obra DEMONSTRATIVA' })
  expect(sourceForAudience(source, false)).toBe(source)
  expect(source.code).toBe('OBRA-07')
})
