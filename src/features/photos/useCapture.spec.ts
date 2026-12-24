import { flushPromises } from '@vue/test-utils'
import { expect, it, vi } from 'vitest'
import { effectScope } from 'vue'
import { handleNeedReload, resetPwaForTests } from '@/app/pwa'
import { hasOpenEdits, hasUnsavedEdits } from '@/shared/lib/unsavedEdits'

const prepare = vi.hoisted(() => vi.fn())
const submitPhoto = vi.hoisted(() => vi.fn())
vi.mock('./process', () => ({ preparePhoto: prepare }))
vi.mock('./offline', () => ({ submitPhoto }))

import { useCapture } from './useCapture'

const input = { orgId: 'o', projectId: 'p', nodeId: 'n', nodeName: 'Reboco DEMONSTRATIVO' }
const file = new File(['x'], 'foto.jpg')

it('foto em preparo segura a recarga, mesmo se a tela sair, até ficar gravada no aparelho', async () => {
  let ready: (photo: unknown) => void = () => {}
  let sent: (result: string) => void = () => {}
  let saved = () => {}
  prepare.mockReturnValue(new Promise((ok) => { ready = ok }))
  submitPhoto.mockImplementation((_: unknown, onSaved: () => void) => { saved = onSaved; return new Promise((ok) => { sent = ok }) })
  const scope = effectScope()
  const done = scope.run(() => useCapture())!.capture(file, input)
  // A tela que tirou a foto é desmontada, e a captura continua.
  scope.stop()
  const reload = vi.fn()
  handleNeedReload(reload)
  expect(reload).not.toHaveBeenCalled()
  expect(hasUnsavedEdits()).toBe(true)
  expect(hasOpenEdits()).toBe(false)
  ready({})
  await flushPromises()
  expect(hasUnsavedEdits()).toBe(true)
  saved()
  handleNeedReload(reload)
  expect(reload).toHaveBeenCalledOnce()
  resetPwaForTests()
  sent('sent')
  await done
  expect(hasUnsavedEdits()).toBe(false)
})

it('foto que não pôde ser preparada libera a recarga', async () => {
  prepare.mockRejectedValue(new Error('Arquivo inválido.'))
  await expect(useCapture().capture(file, input)).resolves.toEqual({ kind: 'error', text: 'Arquivo inválido.' })
  expect(hasUnsavedEdits()).toBe(false)
})

it('foto recusada depois de guardada: a mensagem diz que ela continua no aparelho', async () => {
  prepare.mockResolvedValue({})
  submitPhoto.mockImplementation(async (_: unknown, onSaved: () => void) => { onSaved(); throw new Error('Serviço inativo.') })
  const status = await useCapture().capture(file, input)
  expect(status).toMatchObject({ kind: 'error', photoId: expect.any(String), text: expect.stringContaining('continua neste aparelho') })
})

it('foto já guardada no aparelho: o motivo não manda tirar a foto de novo nem diz que nada foi guardado', async () => {
  prepare.mockResolvedValue({})
  submitPhoto.mockImplementation(async (_: unknown, onSaved: () => void) => {
    onSaved()
    throw new Error('QuotaExceededError: The quota has been exceeded.')
  })
  const status = await useCapture().capture(file, input)
  expect(status).toMatchObject({ kind: 'error' })
  const text = (status as { text: string }).text
  expect(text).toContain('continua neste aparelho')
  expect(text).toContain('sem espaço')
  expect(text).not.toContain('tiradas de novo')
  expect(text).not.toContain('Nada foi guardado')
})
