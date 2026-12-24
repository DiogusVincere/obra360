// Tratamento centralizado de erros vindos do Supabase/PostgREST.
const FRIENDLY: Record<string, string> = {
  '42501': 'Você não tem permissão para esta ação.',
  P0429: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
}

// Falha de rede: o texto vem em inglês do navegador (Chrome, Firefox, Safari) ou da chamada às Edge Functions.
const NETWORK = /failed to fetch|networkerror when attempting|load failed|failed to send a request to the edge function/i

// Servidor fora do ar ou com erro sem mensagem própria: texto da biblioteca em inglês ou página HTML do proxy (502).
const SERVER_FAILURE = /edge function returned a non-2xx|relay error invoking the edge function|^\s*</i

// Textos em inglês do banco, do PostgREST e do login que chegavam crus à tela. Mensagens em português das funções do
// banco já são para a pessoa e passam como vieram. Restrição com nome conhecido ganha texto próprio.
const CONSTRAINTS: Record<string, string> = {
  projects_organization_id_code_key: 'Já existe uma obra com esse código nesta empresa.',
}
const RAW: [RegExp, string][] = [
  [/duplicate key value violates unique constraint/i, 'Este registro já existe. Atualize a página e confira antes de salvar de novo.'],
  [/violates foreign key constraint/i, 'Um item ligado a este registro não existe mais. Atualize a página e tente de novo.'],
  [/violates check constraint/i, 'Algum dado não passou na conferência. Revise os campos e tente de novo.'],
  [/violates not-null constraint/i, 'Falta preencher um campo obrigatório.'],
  [/invalid input syntax|invalid input value for enum/i, 'Algum dado está num formato que o sistema não aceita. Revise e tente de novo.'],
  [/jwt expired|invalid jwt|refresh token not found|invalid refresh token/i, 'Sua sessão expirou. Entre novamente.'],
  [/schema cache/i, 'O servidor não concluiu o pedido. Tente novamente em instantes.'],
  [/email rate limit exceeded|over_email_send_rate_limit|for security purposes, you can only request this/i,
    'Muitos pedidos de e-mail. Aguarde alguns minutos e tente de novo.'],
  [/unable to validate email address|email address .* is invalid/i, 'Confira o endereço de e-mail.'],
  [/error sending (confirmation|magic link|recovery|invite) email/i, 'Não foi possível enviar o e-mail. Tente novamente em instantes.'],
  [/invalid login credentials/i, 'E-mail ou código não conferem. Peça um novo código.'],
]

/** Falha de rede ou do servidor sem resposta: o pedido pode ter sido gravado mesmo assim. */
export function isLostResponse(err: unknown): boolean {
  const message = err && typeof err === 'object' ? (err as { message?: string }).message : undefined
  return !!message && (NETWORK.test(message) || SERVER_FAILURE.test(message))
}

export function errorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { code?: string; message?: string }
    if (e.code && e.code in FRIENDLY && !e.message?.match(/[áéíóúãõç]/i)) return FRIENDLY[e.code] as string
    if (e.message && NETWORK.test(e.message)) return 'Sem conexão com o servidor. Confira a internet e tente novamente.'
    if (e.message && SERVER_FAILURE.test(e.message)) return 'O servidor não concluiu o pedido. Tente novamente em instantes.'
    const constraint = e.message?.match(/constraint "([^"]+)"/)?.[1]
    if (constraint && constraint in CONSTRAINTS) return CONSTRAINTS[constraint] as string
    const raw = e.message ? RAW.find(([pattern]) => pattern.test(e.message as string)) : undefined
    if (raw) return raw[1]
    if (e.message) return e.message
  }
  return 'Erro inesperado. Tente novamente.'
}
