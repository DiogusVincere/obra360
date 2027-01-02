import { afterEach, expect, it } from 'vitest'
import { exportState, failureText, formatClock } from './rules'

const timezone = process.env.TZ
afterEach(() => { if (timezone === undefined) delete process.env.TZ; else process.env.TZ = timezone })

it('o horário é o de Brasília, qualquer que seja o fuso do aparelho', () => {
  process.env.TZ = 'Asia/Tokyo'
  expect(formatClock(Date.UTC(2026, 11, 10, 15, 0))).toBe('12:00')
})

const at = (iso: string) => Date.parse(iso)
const base = { expires_at: null, created_at: '2027-01-01T12:00:00Z', updated_at: '2027-01-01T12:00:00Z' }

it('preparo sem sinal há mais de 15 min conta como falha, e o botão deixa de ficar travado', () => {
  expect(exportState({ ...base, status: 'running' }, at('2027-01-01T12:14:00Z'))).toBe('running')
  expect(exportState({ ...base, status: 'running' }, at('2027-01-01T12:16:00Z'))).toBe('failed')
  expect(exportState({ ...base, status: 'running', updated_at: '2027-01-01T12:10:00Z' }, at('2027-01-01T12:16:00Z'))).toBe('running')
})

it('pedido que não começou em 10 min conta como falha', () => {
  expect(exportState({ ...base, status: 'requested' }, at('2027-01-01T12:09:00Z'))).toBe('queued')
  expect(exportState({ ...base, status: 'requested' }, at('2027-01-01T12:11:00Z'))).toBe('failed')
})

it('motivo escrito para a pessoa aparece como está; texto técnico vira a orientação geral', () => {
  const size = 'A parte de dados da exportação passou de 45 MB, o limite do armazenamento. Fale com o suporte.'
  expect(failureText(size)).toBe(size)
  expect(failureText('O armazenamento recusou a parte da exportação por tamanho. O plano atual limita cada arquivo; fale com o suporte.'))
    .toContain('fale com o suporte')
  expect(failureText('Processamento interrompido. Solicite uma nova exportação.')).toContain('interrompido')
  expect(failureText('data_export_page: 22023')).toContain('Não conseguimos preparar')
  expect(failureText(null)).toContain('Não conseguimos preparar')
})
