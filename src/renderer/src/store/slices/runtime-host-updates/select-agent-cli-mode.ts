import type { AppState } from '../../types'
import { resolveAgentCliUpdateMode } from '../../../../../shared/updater/agent-cli-update-mode'

export function selectAgentCliMode({ settings }: AppState) {
  return resolveAgentCliUpdateMode(settings)
}
