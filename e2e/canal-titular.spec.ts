// US-33: canal do titular LGPD. O e-mail vem de VITE_PRIVACY_CONTACT_EMAIL (playwright.config.ts, DEMONSTRATIVO);
// sem valor, o texto neutro é coberto em PrivacyContact.spec.ts.
import { expect, test } from '@playwright/test'
import { createPortalScenario } from './portal-scenario'
import { fieldScenario, signIn } from './support'

const channel = (scope: import('@playwright/test').Locator) =>
  scope.getByRole('link', { name: 'lgpd@example.com', exact: true })

test('canal do titular: e-mail no rodapé do portal e no perfil da equipe', async ({ browser, page, context }) => {
  const s = await createPortalScenario(page)
  await signIn(context, s.clientA1)
  await page.goto('/portal/obras')
  await expect(page.getByText(/Obra A1 .* DEMONSTRATIVO/).first()).toBeVisible()
  await expect(channel(page.locator('.portal-legal-footer'))).toHaveAttribute('href', 'mailto:lgpd@example.com')

  const team = await browser.newContext()
  const teamPage = await team.newPage()
  await signIn(team, await fieldScenario())
  await teamPage.goto('/perfil')
  await expect(channel(teamPage.getByRole('region', { name: 'Seus dados pessoais' }))).toBeVisible()
  await team.close()
})
