// Segundo fator do administrador da plataforma (ADR-0009): cadastro, recarga e novo login, com o TOTP do Supabase local.
import { execFileSync } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { expect, test } from '@playwright/test'
import { fieldScenario, signIn } from './support'

/** Código de 6 números do aplicativo autenticador (RFC 6238, SHA-1, 30 s). */
function totp(secret: string): string {
  const bits = [...secret.replace(/=+$/, '')]
    .map((c) => 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'.indexOf(c).toString(2).padStart(5, '0')).join('')
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)))
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)))
  const hash = createHmac('sha1', key).update(counter).digest()
  const offset = hash[hash.length - 1]! & 15
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, '0')
}

test('administrador cadastra o segundo fator, recarrega sem pedir de novo e informa o código no novo login', async ({ browser }) => {
  const s = await fieldScenario()
  // app.platform_admins não sai pela API: entra por SQL, como no roteiro de implantação.
  execFileSync('npx', ['supabase', 'db', 'query',
    `insert into app.platform_admins (profile_id, note) values ('${s.userId}', 'E2E DEMONSTRATIVO')`])

  const first = await browser.newContext()
  await signIn(first, s)
  const page = await first.newPage()
  await page.goto('/dev')
  await expect(page.getByRole('img', { name: 'QR code para o aplicativo autenticador' })).toBeVisible()
  const secret = (await page.locator('code').innerText()).trim()
  await page.getByLabel('Código de 6 números').fill(totp(secret))
  await page.getByRole('button', { name: 'Confirmar' }).click()
  await expect(page.getByRole('heading', { name: 'Empresas', exact: true })).toBeVisible()

  await page.reload()
  await expect(page.getByRole('heading', { name: 'Empresas', exact: true })).toBeVisible()
  await expect(page.getByLabel('Código de 6 números')).toHaveCount(0)
  await first.close()

  const second = await browser.newContext()
  await signIn(second, s)
  const again = await second.newPage()
  await again.goto('/dev')
  await expect(again.getByLabel('Código de 6 números')).toBeVisible()
  await expect(again.getByRole('img', { name: 'QR code para o aplicativo autenticador' })).toHaveCount(0)
  await again.getByLabel('Código de 6 números').fill(totp(secret))
  await again.getByRole('button', { name: 'Confirmar' }).click()
  await expect(again.getByRole('heading', { name: 'Empresas', exact: true })).toBeVisible()
  await second.close()
})
