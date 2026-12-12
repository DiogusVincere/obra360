import { createClient } from '@supabase/supabase-js'
import { config } from '@/shared/config'
import { guardedFetch } from './pinnedUser'
import type { Database } from '@/shared/types/database'

/**
 * Chave da sessão no localStorage, explícita (o app confere se há token guardado). O valor é o mesmo padrão do
 * supabase-js (`sb-<primeiro rótulo do host>-auth-token`), então quem já está logado continua logado.
 */
export const AUTH_STORAGE_KEY = `sb-${new URL(config.supabaseUrl).hostname.split('.')[0]}-auth-token`

// Cliente único (chave pública "anon"). Toda autorização é garantida por RLS no banco.
export const supabase = createClient<Database>(config.supabaseUrl, config.supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce',
    storageKey: AUTH_STORAGE_KEY },
  // Envio da fila preso ao dono da operação (ver pinnedUser.ts).
  global: { fetch: guardedFetch(undefined, config.supabaseUrl) },
})
