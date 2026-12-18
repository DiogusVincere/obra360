/** E-mail de contato vindo da configuração: malformado conta como ausente (um link quebrado seria pior que o texto neutro). */
export function contactEmail(raw: string | undefined): string {
  const value = (raw ?? '').trim()
  return /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(value) ? value : ''
}
