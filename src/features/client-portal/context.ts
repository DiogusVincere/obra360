import type { ComputedRef, InjectionKey } from 'vue'
import type { PortalProjectDetail } from './api'

export type PortalProjectContext = {
  project: ComputedRef<PortalProjectDetail | null>
  openHiddenWorkHelp: () => void
  announce: (message: string) => void
}

export const PORTAL_PROJECT_KEY: InjectionKey<PortalProjectContext> = Symbol('portal-project')
