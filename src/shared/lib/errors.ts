// Tratamento centralizado de erros vindos do Supabase/PostgREST.
const FRIENDLY: Record<string, string> = {
  '42501': 'Você não tem permissão para esta ação.',
  P0429: 'Muitas tentativas. Aguarde alguns minutos e tente novamente.',
}

export function errorMessage(err: unknown): string {
  if (err && typeof err === 'object') {
    const e = err as { code?: string; message?: string }
    if (e.code && e.code in FRIENDLY && !e.message?.match(/[áéíóúãõç]/i)) return FRIENDLY[e.code] as string
    if (e.message) return e.message
  }
  return 'Erro inesperado. Tente novamente.'
}
