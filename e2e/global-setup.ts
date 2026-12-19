import { execSync } from 'node:child_process'

export default function globalSetup() {
  execSync('npx supabase db query -f e2e/service-role.sql', { stdio: 'inherit' })
}
