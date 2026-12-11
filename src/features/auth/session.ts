import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/services/supabase'
import { bindNextEmail, clearNext, consumeNext, saveNext } from './next'
import { clearUserCache } from '@/features/offline/cache'
import { freezeSubmissions } from '@/features/offline/sync'
import { classifyIdentityChange, handleIdentityChange } from './identity'
import { setExpectedUser } from '@/services/pinnedUser'
import { runTransitionHooks, switching } from './transition'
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
    setExpectedUser(data.session?.user.id ?? null)
    // Uma inscrição só, mesmo com init repetido (HMR, testes).
    subscription?.unsubscribe()
    subscription = supabase.auth.onAuthStateChange((_event, s) => {
      const previous = session.value?.user.id ?? null
      const previousEmail = session.value?.user.email
      session.value = s
      // Login nesta aba (não havia ninguém): a aba passa a pertencer a quem entrou.
      if (!previous && s) setExpectedUser(s.user.id)
      // Sessão perdida de vez ou outra pessoa assumiu (outra aba): recarrega a aba, sem deixar tela nem store de quem saiu.
      void handleIdentityChange(classifyIdentityChange(previous, s?.user.id ?? null), {
        freeze: freezeSubmissions,
        clearNext,
        consumeNext: () => consumeNext(s?.user.email),
        // A rota de quem perdeu a sessão só vale para o e-mail dele.
        saveResume: (path) => saveNext(path, undefined, undefined, previousEmail),
        begin: () => { switching.value = true },
        settle: async () => { await runTransitionHooks(); await cleanupBarrier() },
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
    if (user.value) await clearUserCache(user.value.id).catch(() => undefined)
    signingOut = true
    try { await supabase.auth.signOut() } finally { signingOut = false }
  }

  return { session, user, ready, init, sendMagicLink, signOut }
})
