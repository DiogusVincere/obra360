// Tratamento centralizado de erros vindos do Supabase/PostgREST.
const FRIENDLY: Record<string, string> = {
  '42501': 'Você não tem permissão para esta ação.',
  P0429: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
}

// Falha de rede: o texto vem em inglês do navegador (Chrome, Firefox, Safari) ou da chamada às Edge Functions.
const NETWORK = /failed to fetch|networkerror when attempting|load failed|failed to send a request to the edge function/i

export function errorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { code?: string; message?: string }
    if (e.code && e.code in FRIENDLY && !e.message?.match(/[áéíóúãõç]/i)) return FRIENDLY[e.code] as string
    if (e.message && NETWORK.test(e.message)) return 'Sem conexão com o servidor. Confira a internet e tente novamente.'
    if (e.message) return e.message
  }
  return 'Erro inesperado. Tente novamente.'
}
