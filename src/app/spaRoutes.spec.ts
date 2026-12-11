// DEPLOY-01: toda rota do app precisa de reescrita em public/_redirects (no Cloudflare não há fallback da SPA,
// para asset ausente dar 404). Sem a linha, abrir a rota direto (link, F5) dá 404.
import { describe, expect, it } from 'vitest'
import redirects from '../../public/_redirects?raw'
import routerSource from './router.ts?raw'

const rules = redirects
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => line.split(/\s+/))

function covered(path: string): boolean {
  return rules.some(([from]) => (from?.endsWith('/*') ? path.startsWith(from.slice(0, -1)) : path === from))
}

describe('public/_redirects', () => {
  it('só reescreve para a raiz com 200', () => {
    expect(rules.length).toBeGreaterThan(0)
    for (const rule of rules) expect(rule.slice(1)).toEqual(['/', '200'])
  })

  it('cobre toda rota de topo do router (exceto a raiz e o curinga)', () => {
    const paths = [...routerSource.matchAll(/path: '(\/[^']*)'/g)]
      .map((m) => m[1] as string)
      .filter((p) => p !== '/' && !p.startsWith('/:pathMatch'))
      // Parâmetro vira um valor de exemplo.
      .map((p) => p.replace(/:[A-Za-z]+/g, 'x'))
    expect(paths.length).toBeGreaterThan(5)
    expect(paths.filter((p) => !covered(p))).toEqual([])
  })

  it('nunca cobre /assets (arquivo ausente lá precisa dar 404)', () => {
    expect(covered('/assets/index-abc.js')).toBe(false)
  })
})
