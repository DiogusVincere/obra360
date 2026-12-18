import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { hasOpenEdits, hasUnsavedEdits } from '@/shared/lib/unsavedEdits'

const prepare = vi.hoisted(() => vi.fn())
const submitPhoto = vi.hoisted(() => vi.fn())
vi.mock('./process', () => ({ preparePhoto: prepare }))
vi.mock('./offline', () => ({ submitPhoto }))

import { useCapture } from './useCapture'

const input = { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Reboco DEMONSTRATIVO' }
const file = new File(['x'], 'foto.jpg')

it('foto em preparo segura a recarga até ficar gravada no aparelho; o envio e a troca de tela não', async () => {
  let ready: (photo: unknown) => void = () => {}
  let sent: (result: string) => void = () => {}
  let saved = () => {}
  prepare.mockReturnValue(new Promise((ok) => { ready = ok }))
  submitPhoto.mockImplementation((_: unknown, onSaved: () => void) => { saved = onSaved; return new Promise((ok) => { sent = ok }) })
  const done = useCapture().capture(file, input)
  expect(hasUnsavedEdits()).toBe(true)
  expect(hasOpenEdits()).toBe(false)
  ready({})
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(true)
  saved()
  expect(hasUnsavedEdits()).toBe(false)
  sent('sent')
  await done
  expect(hasUnsavedEdits()).toBe(false)
})

it('foto que não pôde ser preparada libera a recarga', async () => {
  prepare.mockRejectedValue(new Error('Arquivo inválido.'))
  await expect(useCapture().capture(file, input)).resolves.toMatchObject({ kind: 'error' })
  expect(hasUnsavedEdits()).toBe(false)
})
