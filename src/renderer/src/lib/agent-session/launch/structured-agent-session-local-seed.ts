import { resolveCodexProvider } from '../../../../../shared/agent-accounts/codex/codex-providers'
import { THIRD_PARTY_CODEX } from '../../../../../shared/agent-launch/catalog/agent-destination'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { structuredLaunchSeedOptions } from '../../../../../shared/native-chat/input/session-options/native-chat-session-option-defaults'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'

export function localStructuredLaunchSeed(
  settings: GlobalSettings | null | undefined,
  agent: TuiAgent,
  codexProviderId?: string,
  resuming = false
): Record<string, string> | undefined {
  const seed = structuredLaunchSeedOptions(
    resuming || agent === THIRD_PARTY_CODEX
      ? { ...settings, agentLaunchChoices: undefined }
      : settings,
    agent,
    resuming ? 'configured' : 'chat'
  )
  if (agent !== THIRD_PARTY_CODEX || resuming || !codexProviderId || !settings) {
    return seed
  }
  const provider = resolveCodexProvider(settings, codexProviderId)
  if (!provider) {
    return seed
  }
  const effort = provider.modelCapabilities?.find((row) => row.id === provider.model)?.defaultEffort
  return { ...seed, model: provider.model, ...(effort ? { effort } : {}) }
}
