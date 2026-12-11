/** O retorno do link de acesso falhou? (erro na query ou no fragmento, ou `code` PKCE que não foi trocado e continua na URL.) */
export function callbackFailed(query: Record<string, unknown>, hash: string): boolean {
  if ('error' in query || 'error_code' in query || 'error_description' in query || 'code' in query) return true
  return /(^|[#&])(error|error_code|error_description)=/.test(hash)
}

/** "paulo@exemplo.com" -> "p***@exemplo.com" (não expõe o e-mail inteiro na tela de um aparelho compartilhado). */
export function maskEmail(email: string | null | undefined): string {
  const [name = '', domain = ''] = (email ?? '').split('@')
  if (!name || !domain) return 'outra conta'
  return `${name.slice(0, 1)}***@${domain}`
}
