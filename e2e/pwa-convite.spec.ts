// PWA-01 (revisão do service worker): o link de convite vai sempre à rede (o token não passa pelo fallback nem fica
// no Cache Storage) e o login real por link mágico (PKCE) funciona com o service worker antigo ativo e um novo
// esperando, que é o estado de quem abre o e-mail depois de um deploy.
import { createHash, randomBytes, randomUUID } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { admin, fieldScenario } from './support'
import { cacheUrls, checkForUpdate, hasWaitingWorker, publishNewServiceWorker, PWA_URL, waitForControlled } from './pwa-support'

test.use({ baseURL: PWA_URL })

let restore: (() => void) | undefined
test.afterEach(() => { restore?.(); restore = undefined })

/** Link mágico do e-mail, lido na caixa de teste da stack local (Mailpit; Inbucket nas versões antigas da CLI). */
async function magicLink(email: string): Promise<string> {
  const base = `http://${new URL(process.env.E2E_SUPABASE_URL as string).hostname}:54324`
  const pick = (text: string) => {
    const hit = /https?:\/\/[^\s"'<>]+\/auth\/v1\/verify\?[^\s"'<>]+/.exec(text)
    return hit ? hit[0].replaceAll('&amp;', '&') : null
  }
  for (let i = 0; i < 40; i++) {
    const search = await fetch(`${base}/api/v1/search?query=${encodeURIComponent(`to:"${email}"`)}`).catch(() => null)
    if (search?.ok) {
      const id = ((await search.json()) as { messages?: { ID: string }[] }).messages?.[0]?.ID
      if (id) {
        const m = (await (await fetch(`${base}/api/v1/message/${id}`)).json()) as { Text?: string; HTML?: string }
        const link = pick(`${m.Text ?? ''} ${m.HTML ?? ''}`)
        if (link) return link
      }
    } else {
      const box = email.split('@')[0] as string
      const list = await fetch(`${base}/api/v1/mailbox/${box}`).catch(() => null)
      const items = list?.ok ? ((await list.json()) as { id: string }[]) : []
      if (items.length) {
        const m = (await (await fetch(`${base}/api/v1/mailbox/${box}/${items.at(-1)?.id}`)).json()) as
          { body?: { text?: string; html?: string } }
        const link = pick(`${m.body?.text ?? ''} ${m.body?.html ?? ''}`)
        if (link) return link
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 500))
  }
  throw new Error('O e-mail com o link de acesso não chegou à caixa de teste.')
}

test('A12: convite e login PKCE real com o service worker antigo ativo; token fora do Cache Storage', async ({ page }) => {
  const s = await fieldScenario()
  const tag = randomUUID().slice(0, 8)
  const email = `convidado-${tag}@teste.local`
  const { error: userError } = await admin().auth.admin.createUser({ email, password: `Teste-${randomUUID()}`, email_confirm: true })
  if (userError) throw userError
  const token = randomBytes(24).toString('hex')
  const { error } = await admin().from('invitations').insert({
    organization_id: s.orgId, email, role: 'collaborator', created_by: s.userId,
    token_hash: createHash('sha256').update(token, 'utf8').digest('hex'),
    expires_at: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
  })
  if (error) throw error

  // Versão N controlando a página e a N+1 já instalada, esperando o "Atualizar".
  await page.goto('/')
  await waitForControlled(page)
  restore = publishNewServiceWorker()
  await checkForUpdate(page)
  await expect.poll(() => hasWaitingWorker(page)).toBe(true)

  // Controle: uma rota comum do app é servida pelo service worker (fallback para o index.html do precache)...
  expect((await page.goto('/entrar'))?.fromServiceWorker()).toBe(true)
  // ...e o convite não: vai à rede.
  const invite = await page.goto(`/convite/${token}`)
  expect(invite?.fromServiceWorker()).toBe(false)
  await page.getByRole('link', { name: 'Entrar para aceitar' }).click()
  await page.getByLabel('E-mail').fill(email)
  await page.getByRole('button', { name: 'Enviar link de acesso' }).click()

  // O link do e-mail leva ao /auth/v1/verify, que devolve o código PKCE no redirecionamento. O redirect_to desta
  // porta não está na lista do Auth local; o código vale do mesmo jeito e é trocado pelo verificador guardado
  // pelo app nesta origem.
  const verify = await page.request.get(await magicLink(email), { maxRedirects: 0 })
  const code = new URL(verify.headers().location as string).searchParams.get('code')
  expect(code).toBeTruthy()
  const callback = await page.goto(`/auth/callback?code=${code}`)
  expect(callback?.fromServiceWorker()).toBe(false)

  // Logado, de volta ao convite (destino guardado no aparelho), ainda com o service worker antigo.
  await expect(page).toHaveURL(`${PWA_URL}/convite/${token}`)
  await expect(page.getByRole('link', { name: 'Entrar para aceitar' })).toBeHidden()
  await expect(page.getByRole('button', { name: /Sair/ })).toBeVisible()
  expect(await hasWaitingWorker(page)).toBe(true)

  // Nem o token do convite nem o código do login ficaram guardados.
  for (const u of await cacheUrls(page)) {
    expect(u).not.toContain(token)
    expect(u).not.toMatch(/code=|\/convite\/|\/auth\/callback/)
  }
})
