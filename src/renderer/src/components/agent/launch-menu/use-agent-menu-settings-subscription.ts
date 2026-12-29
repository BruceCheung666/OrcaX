import { selectedClaudeAccount } from '#shared/native-chat/input/session-options/native-chat-session-option-defaults'
import type { AgentLaunchPreferences } from '@/runtime/agent-launch-settings/host-agent-launch-preferences-resource'
import { useShallow } from '@/store/shallow'
import { useAppStateValue } from '@/store/retained-views/app-state-view'

/** Re-renders a picker when a desktop setting its rows read changes, and nothing else. */
export function useAgentMenuSettingsSubscription(launchChoicesAreDesktop: boolean): void {
  useAppStateValue(
    useShallow((state) => [
      state.settings?.defaultTuiAgent,
      state.settings?.disabledTuiAgents,
      state.settings?.agentDefaultSurface,
      state.settings?.nativeChatProviders,
      state.settings?.codexProviders,
      state.settings?.defaultCodexProviderId,
      state.settings?.agentDefaultArgs,
      state.settings?.agentPermissionDefault,
      state.settings?.agentPermissionOverrides,
      state.settings?.nativeChatSessionOptions,
      selectedClaudeAccount(state.settings),
      // A host's own launch choices come from its snapshot, not these settings.
      launchChoicesAreDesktop ? state.settings?.agentLaunchChoices : undefined,
      state.settings?.nativeChatPermissionMode
    ])
  )
}

export function agentMenuPreferences(
  settings?: Partial<AgentLaunchPreferences> | null
): AgentLaunchPreferences {
  return {
    defaultTuiAgent: settings?.defaultTuiAgent,
    disabledTuiAgents: settings?.disabledTuiAgents,
    agentLaunchChoices: settings?.agentLaunchChoices,
    codexProviders: settings?.codexProviders,
    defaultCodexProviderId: settings?.defaultCodexProviderId
  }
}
