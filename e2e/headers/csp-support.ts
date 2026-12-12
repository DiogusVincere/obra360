// Apoio dos E2E de CSP (DEPLOY-01), compartilhado entre os specs de e2e/headers.
import { expect, type BrowserContext } from '@playwright/test'

/**
 * Junta, fora da página, as violações de CSP de todas as abas, quadros e navegações do contexto (evento do navegador e
 * aviso no console) e os documentos do app que chegaram sem o cabeçalho. `check` falha se houver algum problema ou se
 * nenhum documento do app foi aberto.
 */
export async function watchCsp(context: BrowserContext, baseURL: string | undefined) {
  if (!baseURL) throw new Error('baseURL não definida na configuração do Playwright.')
  const problems: string[] = []
  let documents = 0
  await context.exposeBinding('__reportCsp', (_source, violation: string) => { problems.push(violation) })
  await context.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      (window as unknown as { __reportCsp: (violation: string) => void })
        .__reportCsp(`${location.pathname}: ${e.violatedDirective} bloqueou ${e.blockedURI} (${e.sourceFile}:${e.lineNumber})`)
    })
  })
  context.on('console', (msg) => { if (/Content Security Policy/i.test(msg.text())) problems.push(msg.text()) })
  context.on('response', (res) => {
    if (res.request().resourceType() !== 'document' || new URL(res.url()).origin !== new URL(baseURL).origin) return
    documents++
    if (!res.headers()['content-security-policy']?.includes("default-src 'self'")) problems.push(`Sem cabeçalho de CSP: ${res.url()}`)
  })
  return {
    async check(label: string) {
      // Ida e volta a cada aba: o que ela já avisou chega antes da conferência.
      await Promise.all(context.pages().map((page) => page.evaluate(() => null)))
      expect(documents, `${label}: documentos do app abertos`).toBeGreaterThan(0)
      expect(problems, label).toEqual([])
    },
  }
}
