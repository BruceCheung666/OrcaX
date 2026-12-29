import { useHostCodexProviderNames } from '@/runtime/agent-launch-settings/use-host-agent-launch-preferences'
import { executionHostIdForStructuredTarget } from '@/runtime/native-chat/session-ownership/structured-agent-session-owner'
import type { NativeChatHarnessSwitchControl } from './session/options/structured/native-chat-harness-switch-contract'
import type { NativeChatStructuredViewProps } from './native-chat-view-types'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import { createContext, useContext, useMemo } from 'react'

export const NativeChatCodexProviders = createContext<{
  codexProviderId?: string
  names?: ReadonlyMap<string, string>
}>({})

export function useNativeChatCodexProviderNames(): ReadonlyMap<string, string> | undefined {
  return useContext(NativeChatCodexProviders).names
}

export function useNativeChatAgentLabel(agent?: string, codexProviderId?: string): string {
  const names = useNativeChatCodexProviderNames()
  return agent ? structuredAgentLabel(agent, codexProviderId, names) : ''
}

export function useChatCodexProviders(
  {
    target,
    agent,
    codexProviderId
  }: Pick<NativeChatStructuredViewProps, 'target' | 'agent' | 'codexProviderId'>,
  selection?: NativeChatHarnessSwitchControl | null
) {
  const needsNames =
    codexProviderId ||
    selection?.selectedCodexProviderId ||
    selection?.queuedSwitch?.codexProviderId
  const names = useHostCodexProviderNames(
    needsNames ? executionHostIdForStructuredTarget(target) : null
  )
  const codexProviders = useMemo(() => ({ codexProviderId, names }), [codexProviderId, names])
  return { codexProviders, agentLabel: structuredAgentLabel(agent, codexProviderId, names) }
}
