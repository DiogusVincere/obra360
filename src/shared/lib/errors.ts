// Tratamento centralizado de erros vindos do Supabase/PostgREST.
const FRIENDLY: Record<string, string> = {
  '42501': 'Você não tem permissão para esta ação.',
  P0429: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
}

// Falha de rede: o texto vem em inglês do navegador (Chrome, Firefox, Safari, iOS) ou da chamada às Edge Functions.
// Também usada pela fila (offline/errors.ts): uma lista só para as duas.
export const NETWORK = new RegExp('failed to fetch|networkerror when attempting|load failed|failed to send a request to the edge function'
  + '|connection was lost|internet connection appears to be offline|hostname could not be found|request timed out'
  + '|operation (was aborted|timed out)|signal (is aborted|timed out)|user aborted', 'i')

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
  [/email rate limit exceeded|over_email_send_rate_limit|request rate limit reached|over_request_rate_limit|for security purposes, you can only request this/i,
    'Muitos pedidos de e-mail. Aguarde alguns minutos e tente de novo.'],
  [/unable to validate email address|email address .* is invalid/i, 'Confira o endereço de e-mail.'],
  [/error sending (confirmation|magic link|recovery|invite) email/i, 'Não foi possível enviar o e-mail. Tente novamente em instantes.'],
  [/invalid login credentials/i, 'E-mail ou código não conferem. Peça um novo código.'],
  [/signups? not allowed|email logins are disabled/i, 'Este e-mail não pode entrar. Peça um convite ao administrador da empresa.'],
  [/database error (saving|granting)|user is banned/i, 'Não foi possível concluir a entrada agora. Tente de novo; se continuar, avise o suporte.'],
  // Armazenamento do aparelho (fila offline, IndexedDB): o nome do erro vem na mensagem do Dexie.
  [/quotaexceeded|quota has been exceeded/i, 'O aparelho está sem espaço para guardar este registro. Apague fotos ou apps que não usa e tente de novo.'
    + ' Nada foi guardado neste aparelho. O texto digitado continua na tela; fotos têm de ser tiradas de novo.'],
  // Disco cheio costuma abortar a transação sem dizer "quota" (Dexie: "Transaction aborted"; Chrome: "The transaction was
  // aborted…"): a causa não é certa, então o texto só a sugere.
  [/transaction aborted|transaction was aborted/i, 'Não foi possível guardar este registro no aparelho (pode ser falta de espaço).'
    + ' Libere espaço e tente de novo. O texto digitado continua na tela; fotos têm de ser tiradas de novo.'],
  [/backing store|databaseclosed|openfailed|indexed ?database|indexeddb/i, 'Este navegador não deixa o app guardar dados no aparelho (aba privada ou'
    + ' armazenamento bloqueado). Abra o app numa janela normal e tente de novo. Nada foi guardado. O texto digitado continua na tela.'],
  [/value too long for type/i, 'Um texto passou do tamanho permitido. Encurte e tente de novo.'],
  [/numeric field overflow|out of range/i, 'Um número ou uma data está fora do limite aceito. Confira os valores.'],
  [/statement timeout|canceling statement|deadlock detected|could not serialize|remaining connection slots|too many connections/i,
    'O servidor está ocupado. Tente novamente em instantes.'],
  [/json object requested|cannot coerce the result to a single json/i,
    'Este registro não está mais disponível ou você perdeu o acesso. Atualize a página.'],
]

/** Falha de rede ou do servidor sem resposta: o pedido pode ter sido gravado mesmo assim. */
export function isLostResponse(err: unknown): boolean {
  const message = err && typeof err === 'object' ? (err as { message?: string }).message : undefined
  return !!message && (NETWORK.test(message) || SERVER_FAILURE.test(message))
}

/** A foto já está guardada no aparelho: tira da mensagem o conselho de refazê-la e a afirmação de que nada foi guardado. */
export function photoKeptMessage(text: string): string {
  return text.replace(/\s*Nada foi guardado( neste aparelho)?\./, '').replace(/\s*O texto digitado continua na tela(; fotos têm de ser tiradas de novo)?\./, '')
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
