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
    for (const start of sql.matchAll(/raise\s+exception\s+/gi)) {
      let at = start.index + start[0].length
      // Lê o literal entre aspas (aspas duplicadas são aspas no texto); sem regex aninhada, para não custar tempo.
      let literal = ''
      if (sql[at] === "'") {
        for (at++; at < sql.length; at++) {
          if (sql[at] === "'" && sql[at + 1] === "'") { literal += "'"; at++ } else if (sql[at] === "'") break
          else literal += sql[at]
        }
        at++
      }
      const tail = sql.slice(at, sql.indexOf(';', at))
      if (!/errcode\s*=\s*'(23514|23505|check_violation|unique_violation)'/i.test(tail)) continue
      // Mensagem montada em tempo de execução (||, format) não dá para conferir aqui: o teste recusa, para ser tratada.
      expect(/^\s*(using|,)/i.test(tail) && literal, `${file}: mensagem não literal perto de "${sql.slice(start.index, start.index + 80)}"`).toBeTruthy()
      found.add(literal)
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
