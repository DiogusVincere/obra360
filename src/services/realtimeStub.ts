// Substitui o @supabase/realtime-js no pacote (alias no vite.config.ts): o app não usa o Realtime do Supabase.
// Tem só o que o supabase-js chama: `setAuth` sozinho, a cada troca de sessão; o resto, se alguém pedir um canal.
// Para usar o Realtime, remova o alias, este arquivo, o teste dele e a conferência de "phx_join" no bundle-budget.mjs. O realtimeStub.spec.ts falha se o supabase-js passar a chamar mais.
export class RealtimeClient {
  setAuth(token?: string | null): Promise<void> { void token; return Promise.resolve() }
  channel(): never { throw new Error('O Realtime do Supabase não está no pacote do app (ver src/services/realtimeStub.ts).') }
  getChannels(): never[] { return [] }
  removeChannel(): Promise<'ok'> { return Promise.resolve('ok') }
  removeAllChannels(): Promise<'ok'[]> { return Promise.resolve([]) }
}
