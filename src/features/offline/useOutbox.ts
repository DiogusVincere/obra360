// Lista reativa das pendências do usuário atual (IndexedDB → Vue).
import { liveQuery } from 'dexie'
import { computed, onScopeDispose, ref, watch, type Ref } from 'vue'
import { db, type OutboxOp } from './db'
import { STALE_MS } from './sync'

export function useOutbox(userId: Ref<string | null | undefined>) {
  const ops = ref<OutboxOp[]>([])
  /** A leitura do aparelho falhou: a lista vazia não quer dizer que nada espera envio. */
  const readFailed = ref(false)
  let sub: { unsubscribe(): void } | null = null
  watch(userId, (uid) => {
    sub?.unsubscribe()
    ops.value = []
    readFailed.value = false
    if (!uid) return
    sub = liveQuery(() => db.outbox.where('user_id').equals(uid).sortBy('op_id'))
      .subscribe({ next: (list) => { ops.value = list; readFailed.value = false }, error: () => { readFailed.value = true } })
  }, { immediate: true })
  // Relógio de minuto: o aviso de 24 h aparece mesmo com o app aberto e a fila parada.
  const now = ref(Date.now())
  const clock = setInterval(() => { now.value = Date.now() }, 60_000)
  onScopeDispose(() => { sub?.unsubscribe(); clearInterval(clock) })

  const pending = computed(() => ops.value.filter((o) => o.status === 'pending'))
  const failed = computed(() => ops.value.filter((o) => o.status === 'error'))
  const stale = computed(() => pending.value.some((o) => now.value - Date.parse(o.created_at_device) > STALE_MS))
  const byTarget = computed(() => {
    const map = new Map<string, OutboxOp[]>()
    for (const o of ops.value) if (o.target_id) map.set(o.target_id, [...(map.get(o.target_id) ?? []), o])
    return map
  })
  return { ops, pending, failed, stale, byTarget, readFailed }
}
