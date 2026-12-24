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

// Erros reais (Dexie, navegadores, GoTrue, Postgres, PostgREST): nenhum pode chegar à tela em inglês.
const ENGLISH = /\b(the|failed|error|exceeded|quota|violates|constraint|database|rows?|object|allowed|disabled|banned|timeout|timed|aborted|connection|network|overflow|range|deadlock|statement)\b/i
it.each([
  'QuotaExceededError: The quota has been exceeded.',
  'QuotaExceededError Transaction (outbox, files) ran out of space',
  'Transaction aborted',
  'AbortError The transaction was aborted, so the request cannot be fulfilled.',
  'UnknownError: Internal error opening backing store for indexedDB.open.',
  'DatabaseClosedError: Database has been closed',
  'OpenFailedError: Connection to Indexed Database server lost. Refresh the page to try again',
  'The network connection was lost.',
  'The Internet connection appears to be offline.',
  'A server with the specified hostname could not be found.',
  'The request timed out.',
  'The operation was aborted.',
  'signal is aborted without reason',
  'The user aborted a request.',
  'Signups not allowed for otp',
  'Email logins are disabled',
  'Database error saving new user',
  'User is banned',
  'Request rate limit reached',
  'value too long for type character varying(120)',
  'numeric field overflow',
  'value "99999999999" is out of range for type integer',
  'canceling statement due to statement timeout',
  'deadlock detected',
  'remaining connection slots are reserved for non-replication superuser connections',
  'JSON object requested, multiple (or no) rows returned',
  'Cannot coerce the result to a single JSON object',
])('erro técnico em inglês não chega à tela: %s', (message) => {
  expect(errorMessage(new Error(message))).not.toMatch(ENGLISH)
})

it('texto do aparelho cheio diz que nada foi guardado e que o digitado continua na tela', () => {
  expect(errorMessage(new Error('QuotaExceededError: The quota has been exceeded.'))).toMatch(/Nada foi guardado.*continua na tela/)
})

it.each([
  'A foto deve ter até 15 MB',
  'Limite de envios atingido. Tente mais tarde.',
  'O envio demorou demais. Ele fica neste aparelho e será tentado de novo.',
  'Não foi possível ler esta foto. Tire de novo pela câmera do aparelho.',
  'Não foi possível abrir a foto (500).',
  'Período fora do limite: o fim não pode ser depois de hoje.',
  'Foto acima do tamanho permitido',
])('texto nosso em português passa como veio: %s', (message) => {
  expect(errorMessage(new Error(message))).toBe(message)
})
