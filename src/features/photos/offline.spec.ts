import 'fake-indexeddb/auto'
import { beforeEach, expect, it, vi } from 'vitest'

const put = vi.hoisted(() => vi.fn())
vi.mock('./api', () => ({ photoStorage: { put } }))

import { db } from '@/features/offline/db'
import { resetSyncForTests, retry, setUserProvider } from '@/features/offline/sync'
import type { PreparedPhoto } from './process'
import { registerPhotoHandlers, submitPhoto } from './offline'

const file = { bytes: new ArrayBuffer(4), type: 'image/jpeg' }
const photo: PreparedPhoto = { display: file, thumb: file, original: file, sha256Original: 'a'.repeat(64),
  capturedAt: null, latitude: null, longitude: null, width: 4, height: 3 }
const input = { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Armadura DEMONSTRATIVA', photo, hiddenWork: true }

beforeEach(async () => {
  resetSyncForTests()
  setUserProvider(async () => 'u1')
  registerPhotoHandlers()
  await db.outbox.clear()
  await db.files.clear()
})

it('foto recusada com internet fica no aparelho com o original, e "Tentar de novo" a envia', async () => {
  put.mockRejectedValueOnce({ status: 409, message: 'Serviço inativo.' })
  await expect(submitPhoto(input)).rejects.toMatchObject({ message: 'Serviço inativo.' })
  const [op] = await db.outbox.toArray()
  expect(op).toMatchObject({ status: 'error', last_error: 'Serviço inativo.' })
  expect((await db.files.get(op!.op_id))?.files.original).toBeDefined()

  put.mockResolvedValueOnce(undefined)
  await retry(op!.op_id)
  expect(await db.outbox.count()).toBe(0)
  expect(await db.files.count()).toBe(0)
})
