// Apoio dos E2E de CSP (DEPLOY-01): captura de violações do navegador, compartilhada entre os specs de e2e/headers.
import type { BrowserContext, Page } from '@playwright/test'

export type Violation = { directive: string; blocked: string; source: string }

/** Registra violações de CSP (evento do navegador e aviso no console) desde o carregamento da página. */
export async function watchCsp(context: BrowserContext) {
  await context.addInitScript(() => {
    const list: Violation[] = []
    ;(window as unknown as { __csp: Violation[] }).__csp = list
    document.addEventListener('securitypolicyviolation', (e) => {
      list.push({ directive: e.violatedDirective, blocked: e.blockedURI, source: `${e.sourceFile}:${e.lineNumber}` })
    })
  })
  const consoleViolations: string[] = []
  context.on('console', (msg) => { if (/Content Security Policy/i.test(msg.text())) consoleViolations.push(msg.text()) })
  return consoleViolations
}

export const violations = (page: Page) => page.evaluate(() => (window as unknown as { __csp: Violation[] }).__csp)
