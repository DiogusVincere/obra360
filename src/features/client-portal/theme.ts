// Tema dinâmico do portal derivado de organizations.brand_color com garantia de contraste WCAG 2.1 AA.
// Base: docs/design/portal/02-guia-visual.md §4.

export const DEFAULT_BRAND_COLOR = '#1B4332'
const HEX_RE = /^#[0-9a-fA-F]{6}$/

export type BrandThemeStyle = Record<
  '--brand-primary' | '--brand-on-primary' | '--brand-ink' | '--brand-soft' | '--brand-bar' | '--brand-accent',
  string
>

export function normalizeBrandColor(color: string | null | undefined): string {
  const trimmed = color?.trim() ?? ''
  return HEX_RE.test(trimmed) ? trimmed.toUpperCase() : DEFAULT_BRAND_COLOR
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeBrandColor(hex).slice(1)
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ]
}

export function relativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => {
    const s = channel / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }) as [number, number, number]
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA)
  const lumB = relativeLuminance(hexB)
  const lighter = Math.max(lumA, lumB)
  const darker = Math.min(lumA, lumB)
  return (lighter + 0.05) / (darker + 0.05)
}

/** Garante cor de texto/link/borda da marca com contraste >= 4,5:1 sobre fundo branco (#FFFFFF). */
export function deriveBrandInk(hex: string): string {
  const base = normalizeBrandColor(hex)
  if (contrastRatio(base, '#FFFFFF') >= 4.5) return base
  let [r, g, b] = hexToRgb(base)
  for (let i = 0; i < 60; i += 1) {
    r *= 0.92
    g *= 0.92
    b *= 0.92
    const candidate = `#${[r, g, b]
      .map((n) => Math.max(0, Math.round(n)).toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()}`
    if (contrastRatio(candidate, '#FFFFFF') >= 4.6) return candidate
  }
  return '#111827'
}

export function mixWithWhite(hex: string, weight = 0.09): string {
  const [r, g, b] = hexToRgb(hex)
  const mix = (c: number) => Math.round(255 * (1 - weight) + c * weight)
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`
}

export function buildBrandTheme(brandColor: string | null | undefined): BrandThemeStyle {
  const primary = normalizeBrandColor(brandColor)
  const whiteContrast = contrastRatio('#FFFFFF', primary)
  const darkContrast = contrastRatio('#111827', primary)
  const onPrimary = whiteContrast >= darkContrast ? '#FFFFFF' : '#111827'
  const ink = deriveBrandInk(primary)
  const bar = contrastRatio(primary, '#E2E8F0') >= 3.0 ? primary : ink
  const accent = contrastRatio(primary, '#FFFFFF') >= 3.0 ? primary : ink

  return {
    '--brand-primary': primary,
    '--brand-on-primary': onPrimary,
    '--brand-ink': ink,
    '--brand-soft': mixWithWhite(primary, 0.09),
    '--brand-bar': bar,
    '--brand-accent': accent,
  }
}

/** Duas iniciais para o monograma do cabeçalho quando não há logotipo público. */
export function orgInitials(name: string | null | undefined): string {
  const words = (name ?? '')
    .trim()
    .split(/\s+/)
    .filter((w) => /[A-Za-zÀ-ÿ0-9]/.test(w))
  if (words.length === 0) return 'OB'
  if (words.length === 1) return (words[0] ?? 'OB').slice(0, 2).toUpperCase()
  return `${(words[0] ?? '').charAt(0)}${(words[1] ?? '').charAt(0)}`.toUpperCase()
}

/**
 * Aceita só URL HTTPS pública do Storage do próprio projeto (mesma origem do Supabase), que a CSP já libera em
 * img-src (DEPLOY-01). Logotipo em outro domínio, chave interna ou protocolo inseguro cai no monograma: a CSP não é
 * afrouxada para hosts de terceiros. Em ambiente local (http://127.0.0.1) a origem do Supabase também vale.
 */
export function safeLogoUrl(logoPath: string | null | undefined, storageOrigin: string): string | null {
  const raw = logoPath?.trim() ?? ''
  if (!raw) return null
  try {
    const parsed = new URL(raw)
    if (parsed.origin !== new URL(storageOrigin).origin) return null
    return parsed.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(parsed.hostname) ? parsed.href : null
  } catch {
    return null
  }
}
