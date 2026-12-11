// Liga a fila offline da equipe (ADR-0003): handlers por recurso e sincronização. Carregado por lazy.ts.
import { supabase } from '@/services/supabase'
import { registerRdoHandlers } from '@/features/daily-reports/offline'
import { registerPhotoHandlers } from '@/features/photos/offline'
import { registerWbsHandlers } from '@/features/wbs/offline'
import { flush, freezeSubmissions, resetSyncState, setUserProvider, startSync } from './sync'

export { flush, freezeSubmissions, resetSyncState }

export function start() {
  // A sessão local basta para saber de quem são as pendências, mesmo sem rede.
  setUserProvider(async () => (await supabase.auth.getSession()).data.session?.user.id ?? null)
  registerWbsHandlers()
  registerRdoHandlers()
  registerPhotoHandlers()
  startSync()
}
