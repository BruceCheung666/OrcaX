import { useCallback, useMemo } from 'react'
import { useAppStore } from '@/store'
import { rememberChosenModel } from '@/lib/agent-session/options/native-chat-session-option-settings-write'
import { isTuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent-config'
import { validSessionDestination } from '#shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  pendingCreationChatAgent,
  pendingCreationCodexProviderId,
  pendingCreationOpensNativeChat,
  type PendingWorktreeCreation
} from '@/lib/workspace/creation/pending-worktree-creation'
import { useHarnessSwitchAvailability } from '@/components/native-chat/session/options/structured/use-harness-switch-availability'
import type { NativeChatHarnessSwitchControl } from '@/components/native-chat/session/options/structured/use-native-chat-harness-switch'

export function usePendingNativeChatHarnessSwitch(
  entry: PendingWorktreeCreation | undefined,
  target: RuntimeClientTarget | null,
  worktreeId: string | undefined
): NativeChatHarnessSwitchControl | null {
  const agent = pendingCreationChatAgent(entry)
  const codexProviderId = pendingCreationCodexProviderId(entry)
  const creationId = entry?.creationId
  const { released, supported, unavailable } = useHarnessSwitchAvailability(target)
  const switchTo = useCallback(
    async (
      nextAgent: string,
      nextOptions?: Readonly<Record<string, string>>,
      _modelLabel?: string,
      _confirmedHomeSwitch?: boolean,
      nextProviderId?: string
    ): Promise<boolean> => {
      const store = useAppStore.getState()
      const current = creationId ? store.pendingWorktreeCreations[creationId] : undefined
      if (
        !current ||
        current.status !== 'creating' ||
        current.chatInputHandedOff ||
        !pendingCreationOpensNativeChat(current) ||
        !released ||
        !isTuiAgent(nextAgent) ||
        !validSessionDestination(nextAgent, nextProviderId) ||
        pendingCreationChatAgent(current) !== agent ||
        pendingCreationCodexProviderId(current) !== codexProviderId
      ) {
        return false
      }
      const same = nextAgent === agent && nextProviderId === codexProviderId
      if (unavailable) {
        return same
      }
      if (!supported) {
        return false
      }
      if (same) {
        return true
      }
      store.updatePendingWorktreeCreation(current.creationId, {
        chatLaunchPick: {
          agent: nextAgent,
          ...(nextProviderId ? { codexProviderId: nextProviderId } : {}),
          options: nextOptions ? { ...nextOptions } : {}
        }
      })
      if (target) {
        rememberChosenModel(target, nextAgent, nextOptions, current.creationId)
      }
      return true
    },
    [agent, codexProviderId, creationId, released, supported, target, unavailable]
  )
  const canSwitch =
    entry !== undefined &&
    agent !== null &&
    target !== null &&
    released &&
    entry.status === 'creating' &&
    entry.chatInputHandedOff !== true &&
    pendingCreationOpensNativeChat(entry)
  return useMemo<NativeChatHarnessSwitchControl | null>(() => {
    if (!canSwitch || !agent || !target) {
      return null
    }
    if (!supported && !unavailable) {
      return null
    }
    return {
      activeAgent: agent,
      activeCodexProviderId: codexProviderId,
      selectedCodexProviderId: codexProviderId,
      ...(unavailable ? { unavailable } : {}),
      pendingSwitch: null,
      selectedAgent: agent,
      switching: false,
      target,
      ...(worktreeId ? { worktreeId } : {}),
      switchTo
    }
  }, [agent, codexProviderId, canSwitch, supported, switchTo, target, unavailable, worktreeId])
}
