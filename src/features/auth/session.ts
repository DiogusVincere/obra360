import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/services/supabase'
import { bindNextEmail, clearNext, consumeNext, saveNext } from './next'
import { clearUserCacheLazy, whenOfflineStarted } from '@/features/offline/lazy'
import { classifyIdentityChange, handleIdentityChange } from './identity'
import { cleanupBarrier } from '@/features/offline/cleanupBarrier'

export const useSessionStore = defineStore('session', () => {
  const session = ref<Session | null>(null)
  const ready = ref(false)
  const user = computed(() => session.value?.user ?? null)
  let subscription: { unsubscribe(): void } | null = null
  let signingOut = false

  async function init() {
    const { data } = await supabase.auth.getSession()
    session.value = data.session
    // Uma inscrição só, mesmo com init repetido (HMR, testes).
    subscription?.unsubscribe()
    subscription = supabase.auth.onAuthStateChange((_event, s) => {
      const previous = session.value?.user.id ?? null
      session.value = s
      // Sessão perdida de vez ou outra pessoa assumiu (outra aba): recarrega a aba, sem deixar tela nem store de quem saiu.
      void handleIdentityChange(classifyIdentityChange(previous, s?.user.id ?? null), {
        // Fila só existe se foi ligada nesta aba (o portal não baixa o Dexie); sem fila, não há o que congelar.
        freeze: () => whenOfflineStarted((m) => m.freezeSubmissions()),
        clearNext,
        consumeNext: () => consumeNext(s?.user.email),
        saveResume: (path) => saveNext(path),
        settle: () => cleanupBarrier(),
        go: (url) => window.location.replace(url),
        path: () => window.location.pathname + window.location.search,
      }, { intentional: signingOut })
    }).data.subscription
    ready.value = true
  }

  async function sendMagicLink(email: string, next?: string) {
    // Sem destino na URL, vale o que já está guardado na aba (ex.: convite); nunca sobrescreve com '/'.
    if (next) saveNext(next, undefined, undefined, email)
    else bindNextEmail(email)
    const redirectTo = `${window.location.origin}/auth/callback`
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: redirectTo } })
    if (error) throw error
  }

  async function signOut() {
    // O cache de leitura sai com o usuário; a fila pendente fica e volta a ser enviada no próximo login dele.
    if (user.value) await clearUserCacheLazy(user.value.id).catch(() => undefined)
    signingOut = true
    try { await supabase.auth.signOut() } finally { signingOut = false }
  }

  return { session, user, ready, init, sendMagicLink, signOut }
})
