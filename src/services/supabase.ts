import { createClient } from '@supabase/supabase-js'
import { config } from '@/shared/config'
import type { Database } from '@/shared/types/database'

// Cliente único (chave pública "anon"). Toda autorização é garantida por RLS no banco.
export const supabase = createClient<Database>(config.supabaseUrl, config.supabaseAnonKey, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
})
