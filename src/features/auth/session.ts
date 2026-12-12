import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/services/supabase'
import { saveNext } from './next'
import { clearCacheOnSignOut } from '@/features/offline/lazy'

export const useSessionStore = defineStore('session', () => {
  const session = ref<Session | null>(null)
  const ready = ref(false)
  const user = computed(() => session.value?.user ?? null)
  let subscription: { unsubscribe(): void } | null = null

  async function init() {
    const { data } = await supabase.auth.getSession()
    session.value = data.session
    // Uma inscrição só, mesmo com init repetido (HMR, testes).
    subscription?.unsubscribe()
    subscription = supabase.auth.onAuthStateChange((_event, s) => {
      session.value = s
    }).data.subscription
    ready.value = true
  }

  async function sendMagicLink(email: string, next = '/') {
    saveNext(next)
    const redirectTo = `${window.location.origin}/auth/callback`
    const { error } = await supabase.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: redirectTo } })
    if (error) throw error
  }

  async function signOut() {
    // O cache de leitura sai com o usuário; a fila pendente fica e volta a ser enviada no próximo login dele.
    // O SIGNED_OUT que vem em seguida não repete a limpeza (clearCacheOnSignOut).
    if (user.value) await clearCacheOnSignOut(user.value.id).catch(() => undefined)
    await supabase.auth.signOut()
  }

  return { session, user, ready, init, sendMagicLink, signOut }
})
