// Tratamento centralizado de erros vindos do Supabase/PostgREST.
const FRIENDLY: Record<string, string> = {
  '42501': 'Você não tem permissão para esta ação.',
  P0429: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
}

// Falha de rede: o texto vem em inglês do navegador (Chrome, Firefox, Safari) ou da chamada às Edge Functions.
const NETWORK = /failed to fetch|networkerror when attempting|load failed|failed to send a request to the edge function/i

// Servidor fora do ar ou com erro sem mensagem própria: texto da biblioteca em inglês ou página HTML do proxy (502).
const SERVER_FAILURE = /edge function returned a non-2xx|relay error invoking the edge function|^\s*</i

export function errorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { code?: string; message?: string }
    if (e.code && e.code in FRIENDLY && !e.message?.match(/[áéíóúãõç]/i)) return FRIENDLY[e.code] as string
    if (e.message && NETWORK.test(e.message)) return 'Sem conexão com o servidor. Confira a internet e tente novamente.'
    if (e.message && SERVER_FAILURE.test(e.message)) return 'O servidor não concluiu o pedido. Tente novamente em instantes.'
    if (e.message) return e.message
  }
  return 'Erro inesperado. Tente novamente.'
}
