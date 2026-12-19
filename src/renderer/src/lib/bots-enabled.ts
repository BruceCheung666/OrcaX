import type { AppState } from '@/store/types'

export function selectBotsEnabled(state: Pick<AppState, 'settings'>): boolean {
  return state.settings?.botsEnabled !== false
}
