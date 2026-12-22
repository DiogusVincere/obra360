import { expect, it } from 'vitest'
import { errorMessage } from './errors'

it.each([
  'Failed to send a request to the Edge Function',
  'TypeError: Failed to fetch',
  'NetworkError when attempting to fetch resource.',
  'Load failed',
])('falha de rede vira aviso em português: %s', (message) => {
  expect(errorMessage(new Error(message))).toBe('Sem conexão com o servidor. Confira a internet e tente novamente.')
})

it.each([
  'Edge Function returned a non-2xx status code',
  'Relay Error invoking the Edge Function',
  '<html><body><h1>502 Bad Gateway</h1></body></html>',
])('servidor que falha sem mensagem própria vira aviso em português: %s', (message) => {
  expect(errorMessage(new Error(message))).toBe('O servidor não concluiu o pedido. Tente novamente em instantes.')
})

it('mensagem do servidor continua igual', () => {
  expect(errorMessage(new Error('Obra indisponível.'))).toBe('Obra indisponível.')
})

it.each([
  ['duplicate key value violates unique constraint "projects_organization_id_code_key"', 'Já existe uma obra com esse código nesta empresa.'],
  ['duplicate key value violates unique constraint "clients_pkey"', 'Este registro já existe. Atualize a página e confira antes de salvar de novo.'],
  ['insert or update on table "x" violates foreign key constraint "x_fk"', 'Um item ligado a este registro não existe mais. Atualize a página e tente de novo.'],
  ['new row for relation "projects" violates check constraint "projects_dates"', 'Algum dado não passou na conferência. Revise os campos e tente de novo.'],
  ['null value in column "name" of relation "x" violates not-null constraint', 'Falta preencher um campo obrigatório.'],
  ['invalid input syntax for type uuid: "abc"', 'Algum dado está num formato que o sistema não aceita. Revise e tente de novo.'],
  ['JWT expired', 'Sua sessão expirou. Entre novamente.'],
  ['Could not query the database for the schema cache. Retrying.', 'O servidor não concluiu o pedido. Tente novamente em instantes.'],
  ['Email rate limit exceeded', 'Muitos pedidos de e-mail. Aguarde alguns minutos e tente de novo.'],
  ['Unable to validate email address: invalid format', 'Confira o endereço de e-mail.'],
  ['Error sending magic link email', 'Não foi possível enviar o e-mail. Tente novamente em instantes.'],
])('texto cru em inglês vira aviso em português: %s', (message, expected) => {
  expect(errorMessage(new Error(message))).toBe(expected)
})

it('mensagem em português das funções do banco passa como veio, mesmo com código de restrição', () => {
  expect(errorMessage(Object.assign(new Error('Template sem itens'), { code: '23514' }))).toBe('Template sem itens')
})
