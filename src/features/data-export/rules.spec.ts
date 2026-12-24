import { afterEach, expect, it } from 'vitest'
import { formatClock } from './rules'

const timezone = process.env.TZ
afterEach(() => { if (timezone === undefined) delete process.env.TZ; else process.env.TZ = timezone })

it('o horário é o de Brasília, qualquer que seja o fuso do aparelho', () => {
  process.env.TZ = 'Asia/Tokyo'
  expect(formatClock(Date.UTC(2026, 11, 10, 15, 0))).toBe('12:00')
})
