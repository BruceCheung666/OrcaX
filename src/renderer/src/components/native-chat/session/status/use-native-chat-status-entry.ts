import { useShallow } from '@/store/shallow'
import { useAppStoreEntry, useAppStoreFields } from '@/store/use-app-store-keys'
import { findTabAgentEntry } from './native-chat-tab-agent-entry'

export function useNativeChatStatusEntry(
  terminalTabId: string,
  preferredPaneKey: string | undefined
) {
  const entry = useAppStoreFields(
    ['agentStatusByPaneKey'],
    useShallow((state) =>
      preferredPaneKey
        ? state.agentStatusByPaneKey.get(preferredPaneKey)
        : findTabAgentEntry(state.agentStatusByPaneKey, terminalTabId)
    )
  )
  const paneKey = preferredPaneKey ?? entry?.paneKey ?? `${terminalTabId}:`
  const launch = useAppStoreEntry('agentLaunchConfigByPaneKey', paneKey)
  const boundCodex = entry?.launchAttested !== false && !!launch?.launchConfig.codexProviderId
  return { entry, paneKey, boundCodex }
}
