// Navegação da página inteira (descarta a memória da aba). Isolada para os testes.
export const goTo = (url: string) => window.location.replace(url)
export const currentPath = () => window.location.pathname + window.location.search
let signingIn = false
export const onCallbackPage = () => signingIn || window.location.pathname.toLowerCase().startsWith('/auth/callback')
/** Login pelo código: como no retorno do link, o usuário que aparece é o desta aba, e ela não é recarregada. */
export async function signingInHere<T>(work: () => Promise<T>): Promise<T> {
  signingIn = true
  try { return await work() } finally { signingIn = false }
}
