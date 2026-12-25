// OFFLINE-02: ramos de leitura do RDO em daily-reports/api.ts, com rede e sem rede (cópia do aparelho):
// dia sem RDO sugere o efetivo do dia anterior; RDO fechado traz os adendos.
import { randomUUID } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { addUser, fieldScenario, signIn, userClient, type FieldScenario } from './support'

/** Data (aaaa-mm-dd) de n dias antes de `now`, no fuso da obra. */
function daysAgo(n: number, now: number) {
  const d = new Date(now - n * 86_400_000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit' })
    .format(d)
}

/** Navegação da própria SPA (sem recarregar: sem service worker, o código da tela só existe nesta página). */
async function spaPush(page: Page, to: string) {
  await page.evaluate((path) => {
    const app = (document.querySelector('#app') as unknown as { __vue_app__: { config: { globalProperties: {
      $router: { push(path: string): Promise<unknown> } } } } }).__vue_app__
    return app.config.globalProperties.$router.push(path)
  }, to)
}

async function seedReports(s: FieldScenario) {
  // Um instante só para todas as datas: a virada do dia no meio do cenário não desencontra os dias.
  const now = Date.now()
  const engineer = await userClient(await addUser(s, 'engineer'))
  const check = <T>(r: { data: T; error: unknown }) => { if (r.error) throw r.error; return r.data }
  const draft = (date: string, role: string, quantity: number) => {
    const id = randomUUID()
    return engineer.rpc('save_daily_report_draft', {
      p_org: s.orgId, p_project: s.projectId, p_report: id, p_date: date, p_revision: 0,
      p_morning: 'sun', p_afternoon: 'cloud', p_workable_morning: true, p_workable_afternoon: true,
      p_workforce: [{ id: randomUUID(), role_name: role, own_or_third: 'own', quantity }],
    }).then((r) => ({ id, revision: check(r) as number }))
  }
  // Fechado com adendo.
  const closed = await draft(daysAgo(10, now), 'Equipe FECHADA DEMONSTRATIVA', 5)
  check(await engineer.rpc('close_daily_report', { p_report: closed.id, p_revision: closed.revision }))
  check(await engineer.rpc('add_daily_report_addendum', { p_report: closed.id, p_text: 'Adendo DEMONSTRATIVO do dia fechado' }))
  // Dia anterior com efetivo; o dia seguinte fica sem RDO (sugestão).
  await draft(daysAgo(6, now), 'Pedreiros DEMONSTRATIVO', 3)
  return { closedDay: daysAgo(10, now), emptyDay: daysAgo(5, now) }
}

test('RDO: sugestão do dia anterior e adendos do dia fechado, com rede e depois sem rede', async ({ context, page }) => {
  const s = await fieldScenario()
  const { closedDay, emptyDay } = await seedReports(s)
  await signIn(context, s)
  const rdo = (date: string) => `/org/${s.orgId}/obras/${s.projectId}/rdo?date=${date}`
  const closedShows = async () => {
    await expect(page.getByRole('heading', { name: 'Adendos' })).toBeVisible()
    await expect(page.getByText('Adendo DEMONSTRATIVO do dia fechado')).toBeVisible()
  }
  const suggestionShows = async () => {
    await expect(page.getByText(/Revise o efetivo copiado do RDO de/)).toBeVisible()
    await expect(page.getByLabel('Função', { exact: true })).toHaveValue('Pedreiros DEMONSTRATIVO')
    await expect(page.getByLabel('Pessoas', { exact: true })).toHaveValue('3')
  }

  // Com rede: cada ramo vem do servidor e fica guardado no aparelho.
  await page.goto(rdo(closedDay))
  await closedShows()
  await spaPush(page, rdo(emptyDay))
  await suggestionShows()

  // Sem rede: os mesmos dias abrem pela cópia do aparelho, com o aviso.
  await context.setOffline(true)
  await spaPush(page, rdo(closedDay))
  await expect(page.getByText(/Mostrando o RDO salvo no aparelho/)).toBeVisible()
  await closedShows()
  await spaPush(page, rdo(emptyDay))
  await expect(page.getByText(/Mostrando o RDO salvo no aparelho/)).toBeVisible()
  await suggestionShows()
  await context.setOffline(false)
})
