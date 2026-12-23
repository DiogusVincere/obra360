import { onBeforeUnmount, onMounted } from 'vue'

/** Chama `refresh` quando a aba do portal volta a ficar visível: o cliente volta depois de um tempo e vê o que mudou. */
export function useRefreshOnVisible(refresh: () => void): void {
  const onChange = () => {
    if (document.visibilityState === 'visible') refresh()
  }
  onMounted(() => document.addEventListener('visibilitychange', onChange))
  onBeforeUnmount(() => document.removeEventListener('visibilitychange', onChange))
}
