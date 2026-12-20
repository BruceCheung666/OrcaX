import { mobileDestinationLabel } from '../../../agents/mobile-codex-providers'
import { tuiAgentDisplayName } from '../../../../../src/shared/agent-launch/catalog/tui-agent-display-names'
import type { CodexProvidersSettings } from '../../../../../src/shared/agent-accounts/codex/codex-providers'
import { useCallback, useRef, useSyncExternalStore } from 'react'
import type { AgentSessionStatusSummary } from '../../../../../src/shared/agent-session/agent-session-wire'
import { structuredTargetSelectionsEqual } from '../../../../../src/shared/agent-session/lifecycle/provider-switch/agent-session-provider-switch'
import type { StructuredAgentSessionTargetSelection } from '../../../../../src/shared/agent-session/requests/structured-agent-session-send-mutation'
import type { RpcClient } from '../../../transport/rpc/rpc-client-contract'
import { mobileStructuredSessionStatusFeed } from './mobile-structured-session-status-feed'

type HostExecutionArgs = {
  client: RpcClient | null
  sessionId: string | null
  enabled: boolean
}

const noSubscription = (): (() => void) => () => {}

// Only trust the host's report while its status-feed capability and transport are live.
function useHostSummaryValue<T>(
  { client, sessionId, enabled }: HostExecutionArgs,
  pick: (summary: AgentSessionStatusSummary | undefined) => T
): T {
  const feed = enabled && client && sessionId ? mobileStructuredSessionStatusFeed(client) : null
  const subscribe = useCallback(
    (listener: () => void) => (feed ? feed.subscribe(listener) : noSubscription()),
    [feed]
  )
  const read = (): T => pick(feed && sessionId ? feed.getSnapshot().get(sessionId) : undefined)
  return useSyncExternalStore(subscribe, read, read)
}

export function useMobileStructuredSessionHostStopping(args: HostExecutionArgs): boolean {
  return useHostSummaryValue(
    args,
    (summary) => summary?.status === 'working' && summary.stopping === true
  )
}

export function useMobileStructuredSessionHostExecutionPhase(
  args: HostExecutionArgs
): AgentSessionStatusSummary['hostExecutionPhase'] {
  return useHostSummaryValue(args, (summary) => summary?.hostExecutionPhase)
}

/** The folder the host runs this chat in when it pinned one (a floating chat's, or the workspace
 *  sub-folder a conversation was adopted from). */
export function useMobileStructuredSessionLaunchDirectory(
  args: HostExecutionArgs
): string | undefined {
  return useHostSummaryValue(args, (summary) => summary?.launchDirectory)
}

export const useMobileStructuredSessionHostAgent = (args: HostExecutionArgs): string | null =>
  useHostSummaryValue(args, (s) => s?.agent ?? null)

export const useMobileStructuredSessionHostDestination = (args: HostExecutionArgs) =>
  useHostSummaryValue(args, (summary) => summary)

export function useMobileStructuredSessionStagedTargetSelection(
  args: HostExecutionArgs
): StructuredAgentSessionTargetSelection | null | undefined {
  const cached = useRef<StructuredAgentSessionTargetSelection | null | undefined>(undefined)
  return useHostSummaryValue(args, (s) => {
    const next = s === undefined ? undefined : (s.stagedTargetSelection ?? null)
    const prev = cached.current
    return prev === next ||
      (prev != null && next != null && structuredTargetSelectionsEqual(prev, next))
      ? prev
      : (cached.current = next)
  })
}

export const useMobileStructuredSessionHostContext = (
  args: HostExecutionArgs & {
    fallbackAgent: string | null
    codexProviderId?: string
    providerSettings?: CodexProvidersSettings
  }
) => {
  const live = useMobileStructuredSessionHostDestination(args)
  const effectiveAgent = live?.agent ?? args.fallbackAgent
  const effectiveCodexProviderId = live ? live.codexProviderId : args.codexProviderId
  const agentName = effectiveAgent
    ? mobileDestinationLabel(
        effectiveAgent,
        tuiAgentDisplayName(effectiveAgent) ?? effectiveAgent,
        effectiveCodexProviderId,
        args.providerSettings
      )
    : undefined
  return {
    destination: { agent: effectiveAgent, codexProviderId: effectiveCodexProviderId },
    agentName,
    stagedTargetSelection: useMobileStructuredSessionStagedTargetSelection(args),
    hostStopping: useMobileStructuredSessionHostStopping(args)
  }
}
