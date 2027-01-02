// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { errorTag, friendlyMessage } from './errors.ts'

const fallback = 'Mensagem genérica'

it('P0429 e P0507 (códigos do projeto) passam com a mensagem escrita para a pessoa', () => {
  const limite = 'Limite de envios atingido. Tente mais tarde.'
  const espaco = 'O espaço de arquivos da sua empresa está cheio (10 MB de 10 MB usados no plano gratuito).'
  expect(friendlyMessage({ code: 'P0429', message: limite }, fallback)).toBe(limite)
  expect(friendlyMessage({ code: 'P0507', message: espaco }, fallback)).toBe(espaco)
})

it('23514 e 23505 com texto cru do Postgres viram a mensagem genérica', () => {
  expect(friendlyMessage({ code: '23514', message: 'new row for relation "attachments" violates check constraint "x_check"' }, fallback)).toBe(fallback)
  expect(friendlyMessage({ code: '23505', message: 'duplicate key value violates unique constraint "y_key"' }, fallback)).toBe(fallback)
  expect(friendlyMessage({ code: '42501', message: 'Obra arquivada' }, fallback)).toBe(fallback)
  expect(friendlyMessage(null, fallback)).toBe(fallback)
})

it('mensagens conhecidas de 23514 e 23505 chegam à pessoa', () => {
  expect(friendlyMessage({ code: '23514', message: 'Obra arquivada' }, fallback)).toBe('Obra arquivada')
  expect(friendlyMessage({ code: '23505', message: 'Já existe um RDO para esta data. Abra o registro existente.' }, fallback))
    .toBe('Já existe um RDO para esta data. Abra o registro existente.')
})

it('toda mensagem de 23514/23505 escrita nas migrações está na lista conhecida', () => {
  const dir = new URL('../../migrations/', import.meta.url)
  const found = new Set<string>()
  for (const file of readdirSync(dir).filter((name) => name.endsWith('.sql'))) {
    const sql = readFileSync(new URL(file, dir), 'utf8')
    for (const [, statement] of sql.matchAll(/raise\s+exception\s+((?:'(?:[^']|'')*'|[^;'])+?)\s*;/gi)) {
      if (!/errcode\s*=\s*'(23514|23505)'/i.test(statement)) continue
      const literal = statement.match(/^\s*'((?:[^']|'')*)'\s*using/i)
      // Mensagem montada em tempo de execução (||, format) não dá para conferir aqui: o teste recusa, para ser tratada.
      expect(literal, `${file}: mensagem não literal em ${statement.slice(0, 80)}`).not.toBeNull()
      found.add(literal![1]!.replace(/''/g, "'"))
    }
  }
  expect(found.size).toBeGreaterThan(40)
  for (const message of found) {
    expect(friendlyMessage({ code: message.length ? '23514' : '', message }, fallback), message).toBe(message)
  }
})

it('o log leva só o código ou o tipo do erro', () => {
  expect(errorTag({ code: '23514', message: 'Fulano da Silva, CPF 1' })).toBe('23514')
  expect(errorTag(new TypeError('dado pessoal'))).toBe('TypeError')
  expect(errorTag(null)).toBe('desconhecido')
})
