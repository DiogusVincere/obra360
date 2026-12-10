import { describe, expect, it } from 'vitest'
import {
  buildBrandTheme,
  contrastRatio,
  DEFAULT_BRAND_COLOR,
  deriveBrandInk,
  normalizeBrandColor,
  orgInitials,
  safeLogoUrl,
} from './theme'

describe('tema da marca com contraste WCAG 2.1 AA', () => {
  it('usa fallback seguro quando brand_color é ausente ou inválida', () => {
    expect(normalizeBrandColor(null)).toBe(DEFAULT_BRAND_COLOR)
    expect(normalizeBrandColor('')).toBe(DEFAULT_BRAND_COLOR)
    expect(normalizeBrandColor('red')).toBe(DEFAULT_BRAND_COLOR)
    expect(normalizeBrandColor('#123')).toBe(DEFAULT_BRAND_COLOR)
    expect(normalizeBrandColor('#1b4332')).toBe('#1B4332')
  })

  it('mantém contraste AA/AAA para marca escura (#1B4332)', () => {
    const theme = buildBrandTheme('#1B4332')
    expect(theme['--brand-on-primary']).toBe('#FFFFFF')
    expect(theme['--brand-ink']).toBe('#1B4332')
    expect(contrastRatio(theme['--brand-on-primary'], theme['--brand-primary'])).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(theme['--brand-ink'], '#FFFFFF')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(theme['--brand-bar'], '#E2E8F0')).toBeGreaterThanOrEqual(3.0)
  })

  it('ajusta texto sobre botão, link e barra para marca clara (#F2C94C)', () => {
    const theme = buildBrandTheme('#F2C94C')
    expect(theme['--brand-on-primary']).toBe('#111827')
    expect(theme['--brand-ink']).not.toBe('#F2C94C')
    expect(contrastRatio(theme['--brand-on-primary'], theme['--brand-primary'])).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(theme['--brand-ink'], '#FFFFFF')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(theme['--brand-bar'], '#E2E8F0')).toBeGreaterThanOrEqual(3.0)
  })

  it('garante contraste mínimo em cores extremas (branco puro, preto puro, ciano claro)', () => {
    for (const color of ['#FFFFFF', '#000000', '#7ED6DF', '#FFFF00', '#FF6B6B', '#0EA5E9']) {
      const theme = buildBrandTheme(color)
      expect(contrastRatio(theme['--brand-on-primary'], theme['--brand-primary'])).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(theme['--brand-ink'], '#FFFFFF')).toBeGreaterThanOrEqual(4.5)
      expect(contrastRatio(theme['--brand-bar'], '#E2E8F0')).toBeGreaterThanOrEqual(3.0)
    }
    const whiteInk = deriveBrandInk('#FFFFFF')
    expect(whiteInk).not.toBe('#FFFFFF')
    expect(contrastRatio(whiteInk, '#FFFFFF')).toBeGreaterThanOrEqual(4.5)
    expect(contrastRatio(whiteInk, '#F8FAFC')).toBeGreaterThanOrEqual(4.5)
  })

  it('gera iniciais e valida URL segura de logotipo', () => {
    expect(orgInitials('Construtora Modelo (DEMONSTRATIVO)')).toBe('CM')
    expect(orgInitials('Atelier')).toBe('AT')
    expect(orgInitials('')).toBe('OB')
    expect(safeLogoUrl('https://cdn.exemplo.com/logo.png')).toBe('https://cdn.exemplo.com/logo.png')
    expect(safeLogoUrl('javascript:alert(1)')).toBeNull()
    expect(safeLogoUrl('org/123/logo.png')).toBeNull()
    expect(safeLogoUrl('http://inseguro.local/logo.png')).toBeNull()
  })
})
