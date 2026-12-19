import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import type { Session } from '@supabase/supabase-js'
import { AUTH_STORAGE_KEY, supabase } from '@/services/supabase'
import { bindNextEmail, clearNext, consumeNext, saveNext } from './next'
import { clearCacheOnSignOut, freezeQueue } from '@/features/offline/lazy'
import { classifyIdentityChange, handleIdentityChange } from './identity'
import { condemnTab, isTabCondemned, setExpectedUser } from '@/services/pinnedUser'
import { leavePage, runTransitionHooks, switching } from './transition'
import { currentPath, onCallbackPage } from './navigation'
import { cleanupBarrier } from '@/features/offline/cleanupBarrier'

/** Espera `promise`, no máximo `ms`. */
const within = (promise: Promise<unknown>, ms: number) =>
  Promise.race([promise.catch(() => undefined), new Promise((resolve) => setTimeout(resolve, ms))])

export const useSessionStore = defineStore('session', () => {
  const session = ref<Session | null>(null)
  const ready = ref(false)
  const user = computed(() => session.value?.user ?? null)
  let subscription: { unsubscribe(): void } | null = null

  /** Entra em transição: tela oculta e inerte, fila congelada, dono da aba travado (só o reload libera). */
  function beginTransition() {
    condemnTab()
    freezeQueue()
    switching.value = true
    clearNext()
    // <dialog> modal fica acima de qualquer z-index: fecha os abertos.
    document.querySelectorAll('dialog[open]').forEach((d) => (d as HTMLDialogElement).close())
  }

  async function init() {
    const { data } = await supabase.auth.getSession()
    session.value = data.session
    setExpectedUser(data.session?.user.id ?? null)
    // Uma inscrição só, mesmo com init repetido (HMR, testes).
    subscription?.unsubscribe()
    subscription = supabase.auth.onAuthStateChange((_event, s) => {
      // Aba condenada: nenhum evento muda mais nada (nem o dono, nem a sessão em memória, nem uma segunda transição).
      if (isTabCondemned()) return
      const previous = session.value?.user.id ?? null
      const previousEmail = session.value?.user.email
      const nextId = s?.user.id ?? null
      const onCallback = onCallbackPage()
      let change = classifyIdentityChange(previous, nextId)
      // Aba sem ninguém que passa a ter usuário por login em outra aba: recarrega (não herda tela nem convite aberto).
      if (change === 'none' && !previous && nextId && !onCallback) change = 'switched'
      if (change === 'none') {
        session.value = s
        if (!previous && s) setExpectedUser(s.user.id)
        return
      }
      // Transição: `session.value` fica como estava (a identidade anterior); o reload traz a nova.
      void handleIdentityChange(change, {
        freeze: freezeQueue,
        clearNext,
        consumeNext: () => consumeNext(s?.user.email),
        // A rota de quem perdeu a sessão só vale para o e-mail dele.
        saveResume: (path) => { if (previousEmail) saveNext(path, undefined, undefined, previousEmail) },
        begin: beginTransition,
        settle: async () => { await runTransitionHooks(previous); await cleanupBarrier() },
        go: leavePage,
        path: currentPath,
      }, { intentional: false })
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
    if (isTabCondemned()) return
    const uid = user.value?.id
    // Antes de qualquer espera: tela oculta, fila congelada, destino apagado. Nada depende da rede daqui em diante.
    beginTransition()
    try {
      // Telas com edição ainda fora da fila guardam o rascunho sob o dono antes do reload.
      await within(runTransitionHooks(uid ?? null), 3000)
      // O cache de leitura sai com o usuário; a fila pendente fica e volta a ser enviada no próximo login dele.
      // O SIGNED_OUT que vem em seguida não repete a limpeza (clearCacheOnSignOut).
      if (uid) await within(clearCacheOnSignOut(uid), 3000)
      await within(supabase.auth.signOut(), 4000)
      // Garante a saída local mesmo se a rede falhou ou demorou.
      await within(supabase.auth.signOut({ scope: 'local' }), 3000)
      // Chamada pendurada segura a trava do supabase-js, e a saída local acima não roda: o token sai daqui mesmo assim,
      // se ainda for desta pessoa (outra pode ter entrado em outra aba durante a espera).
      try {
        const saved = JSON.parse(localStorage.getItem(AUTH_STORAGE_KEY) ?? 'null') as Session | null
        if (saved?.user?.id === uid) localStorage.removeItem(AUTH_STORAGE_KEY)
      } catch { /* armazenamento bloqueado: não há token guardado */ }
    } finally {
      leavePage('/entrar')
    }
  }

  return { session, user, ready, init, sendMagicLink, signOut }
})
