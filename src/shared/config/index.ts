// Configuração pública do app. Nunca colocar segredos aqui (AGENTS.md §6).
import { contactEmail } from '@/shared/lib/contactEmail'

function required(name: string, value: string | undefined): string {
  if (!value) throw new Error(`Variável de ambiente ausente: ${name}`)
  return value
}

export const config = {
  appName: import.meta.env.VITE_APP_NAME || 'Obra360',
  /** E-mail do canal do titular (LGPD, US-33). Definido na implantação; vazio mostra um texto neutro (PrivacyContact.vue). */
  privacyContactEmail: contactEmail(import.meta.env.VITE_PRIVACY_CONTACT_EMAIL),
  supabaseUrl: required('VITE_SUPABASE_URL', import.meta.env.VITE_SUPABASE_URL),
  supabaseAnonKey: required('VITE_SUPABASE_ANON_KEY', import.meta.env.VITE_SUPABASE_ANON_KEY),
  timeZone: 'America/Sao_Paulo',
  locale: 'pt-BR',
} as const
