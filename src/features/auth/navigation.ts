// Navegação da página inteira (descarta a memória da aba). Isolada para os testes.
export const goTo = (url: string) => window.location.replace(url)
export const currentPath = () => window.location.pathname + window.location.search
export const onCallbackPage = () => window.location.pathname.toLowerCase().startsWith('/auth/callback')
