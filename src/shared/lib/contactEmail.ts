/**
 * E-mail de contato vindo da configuração: malformado conta como ausente (um link quebrado seria pior que o texto neutro).
 * Formato estrito: `?`, `&`, `,` ou `;` no mailto acrescentariam destinatários ou campos ao e-mail.
 */
export function contactEmail(raw: string | undefined): string {
  const value = (raw ?? '').trim()
  return /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(value) ? value : ''
}
